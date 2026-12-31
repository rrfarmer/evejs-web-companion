import test from "node:test";
import assert from "node:assert/strict";
import { advanceRackTimers, rackSlotBusy, rackStopping, type RackTimers, cycleRamp, groupPulse, reactivationDial, reloadRamp } from "./legacyTimers.ts";

test("group rings share a pulse, pause with the simulation and use wall time without a park", () => {
  const start = { wall: 1000, sim: 90000 };
  assert.equal(groupPulse(start, start), 1);
  const trough = { wall: 5000, sim: start.sim + 500 * Math.PI };
  assert.equal(groupPulse(start, trough), 0.4);
  assert.equal(groupPulse(start, { ...trough, wall: 12000 }), 0.4);
  assert.equal(groupPulse(start, { ...trough, sim: start.sim + 1000 * Math.PI }), 1);
  assert.equal(groupPulse(start, { wall: start.wall + 500 * Math.PI, sim: undefined }), 0.4);
});

const drive = {
  source: "server", startedAtMs: 5000, repeating: true, durationMs: 7500,
  simulation: { start: 100000, observed: 100500 },
} as const;

test("a late first sweep starts at zero and absorbs up to a second of latency in half a cycle", () => {
  const p = (sim: number, observed = 100500) => cycleRamp({ ...drive, simulation: { start: 100000, observed } }, { wall: 5100, sim })?.fraction;
  assert.equal(p(100500), 0);
  assert.equal(p(102375), 2125 / 7500);
  assert.equal(p(104250), 4250 / 7500);
  assert.equal(p(101000, 101000), 0);
  assert.equal(p(101001, 101001), 1001 / 7500);
  assert.equal(p(99900, 99900), 0);
  assert.equal(p(99900, 100500), 0);
});

test("a rack tracks a paused, dilated or skipped simulation without rounding or starting a second one-shot", () => {
  const p = (wall: number, sim: number, repeating = true) => cycleRamp({ ...drive, repeating }, { wall, sim })?.fraction;
  assert.equal(p(15000, 105001), 5001 / 7500);
  assert.equal(p(150000, 105001), p(15000, 105001));
  assert.equal(p(151000, 105101), 5101 / 7500);
  assert.equal(p(152000, 130001), 1 / 7500);
  assert.equal(p(152000, 130001, false), 1);
});

test("winding down follows the requested cycle across slow and paused frames", () => {
  const stop = { wall: 80000, sim: 109000 };
  const end = (wall: number, sim: number) => cycleRamp(drive, { wall, sim }, stop)?.windingDown;
  assert.deepEqual(end(80000, 109000), { startedAtMs: 78500, durationMs: 7500 });
  assert.deepEqual(end(91000, 109000), { startedAtMs: 89500, durationMs: 7500 });
  assert.deepEqual(end(99000, 114999), { startedAtMs: 91501, durationMs: 7500 });
  assert.equal(end(99010, 115000), null);
  assert.equal(end(99020, 115005), null);
  assert.equal(cycleRamp(drive, { wall: 99020, sim: 115005 }, stop)?.fraction, null);
  assert.equal(cycleRamp(drive, { wall: 99020, sim: 115005 })?.fraction, 5 / 7500);
  assert.equal(cycleRamp(drive, stop, { ...stop, wall: 4200 })?.windingDown, null);
});

test("untimed and stopped effects stay dark, and the receipt clock backs a missing simulation sample", () => {
  const wall = 5249;
  for (const sim of [0, -1, undefined, Infinity, NaN]) assert.equal(cycleRamp(drive, { wall, sim })?.fraction, 249 / 7500);
  const clock = { wall, sim: 100005 };
  assert.equal(cycleRamp({ ...drive, simulation: undefined }, clock)?.fraction, 249 / 7500);
  assert.equal(cycleRamp({ ...drive, simulation: { start: 100000, observed: null } }, clock)?.fraction, 5 / 7500);
  assert.equal(cycleRamp(null, clock), null);
  assert.equal(cycleRamp({ ...drive, startedAtMs: null }, clock), null);
  assert.equal(cycleRamp({ ...drive, simulation: undefined, startedAtMs: 5300 }, clock), null);
  for (const durationMs of [0, -1, NaN, Infinity]) assert.equal(cycleRamp({ ...drive, durationMs }, clock), null);
});


test("a reactivation dial begins full, follows simulation steps and disappears at the boundary", () => {
  const period = [10_000, 160_000] as const;
  assert.deepEqual(reactivationDial(period, 9_200), { remainingMs: 150_000, angle: "360.0deg" });
  assert.deepEqual(reactivationDial(period, 10_000), { remainingMs: 150_000, angle: "360.0deg" });
  assert.deepEqual(reactivationDial(period, 122_500), { remainingMs: 37_500, angle: "90.0deg" });
  assert.equal(reactivationDial(period, 159_999)?.remainingMs, 1);
  assert.equal(reactivationDial(period, 160_000), null);
  assert.equal(reactivationDial(period, 171_000), null);
});

test("a reload ramp drains unless a longer reactivation covers the wait", () => {
  const reload = { startedAtMs: 1000, durationMs: 4000 };
  assert.equal(reloadRamp(null, 2000), null);
  assert.equal(reloadRamp(reload, 999), null);
  assert.equal(reloadRamp(reload, 1000), 1);
  assert.equal(reloadRamp(reload, 4000), .25);
  assert.equal(reloadRamp(reload, 4000, reactivationDial([500, 1501], 500)), null);
  assert.equal(reloadRamp(reload, 4000, reactivationDial([500, 1500], 500)), .25);
  assert.equal(reloadRamp(reload, 5000), null);
});

test("missing clocks and invalid or absent periods never yield a timer or epoch-sized label", () => {
  for (const now of [0, -1, NaN, Infinity]) assert.equal(reactivationDial([1000, 2000], now), null);
  for (const period of [undefined, null, [0, 2000], [1200, 1000], [1500, 1500], [1, Infinity], [NaN, 1000]] as const) {
    assert.equal(reactivationDial(period, 500), null);
  }
});

test("the dashed reactivation ring advances on every frame from one fixed expiry", () => {
  const period = [10_000, 160_000] as const;
  const slot: RackTimers = { reactivationPeriod: period, reactivation: reactivationDial(period, 10_000) };
  for (const sim of [10_045, 10_074, 10_285, 10_312, 10_340]) {
    assert.equal(advanceRackTimers(slot, { wall: sim * 2, sim }), true);
    assert.equal(slot.reactivation?.remainingMs, period[1] - sim);
    assert.equal(slot.reactivation?.angle, ((period[1] - sim) * 360 / 150000).toFixed(1) + "deg");
    assert.equal(rackSlotBusy(slot, { wall: sim * 2, sim }), false);
  }
  advanceRackTimers(slot, { wall: 1000000, sim: 10340 });
  assert.equal(slot.reactivation?.remainingMs, 149660);
  advanceRackTimers(slot, { wall: 1000001, sim: 160000 });
  assert.equal(slot.reactivation, null);
});

test("the dial keeps its last reading during a missing simulation sample", () => {
  const period = [10000, 15000] as const;
  const slot: RackTimers = { reactivationPeriod: period, reactivation: reactivationDial(period, 11200) };
  for (const sim of [undefined, NaN, 0]) {
    advanceRackTimers(slot, { wall: 101000, sim });
    assert.equal(slot.reactivation?.remainingMs, 3800);
  }
  advanceRackTimers(slot, { wall: 101010, sim: 13000 });
  assert.equal(slot.reactivation?.remainingMs, 2000);
});

test("a delayed stop and a reload stay busy through a paused clock and finish on the same frame as their sweeps", () => {
  for (const key of ["windingDown", "reload"] as const) {
    const slot: RackTimers = { [key]: { startedAtMs: 1000, startedAtSimMs: 7000, durationMs: 5000 } };
    for (const wall of [20000, 60000]) {
      const now = { wall, sim: 7100 };
      assert.equal(rackSlotBusy(slot, now), true);
      assert.equal(rackStopping(slot, now), key === "windingDown");
      advanceRackTimers(slot, now);
      assert.equal(slot[key]?.startedAtMs, wall - 100);
    }
    const end = { wall: 60001, sim: 12000 };
    assert.equal(rackSlotBusy(slot, end), false);
    assert.equal(rackStopping(slot, end), false);
    assert.equal(advanceRackTimers(slot, end), true);
    assert.equal(slot[key], null);
    assert.equal(advanceRackTimers(slot, end), false);
  }
});

test("a pending cycle stop checks its simulation boundary between equipment reads", () => {
  const slot: RackTimers = { cycleTimer: { source: drive, asked: { wall: 6000, sim: 106000 } } };
  advanceRackTimers(slot, { wall: 9000, sim: 107000 });
  assert.equal(slot.cycle, 7000 / 7500);
  assert.equal(slot.windingDown?.durationMs, 7500);
  assert.equal(rackSlotBusy(slot, { wall: 90000, sim: 107499 }), true);
  assert.equal(rackSlotBusy(slot, { wall: 90001, sim: 107500 }), false);
  assert.equal(rackStopping(slot, { wall: 90000, sim: 107499 }), true);
  assert.equal(rackStopping(slot, { wall: 90001, sim: 107500 }), false);
  advanceRackTimers(slot, { wall: 90001, sim: 107500 });
  assert.equal(slot.windingDown, null);
  assert.equal(slot.cycle, null);
});

test("a longer reload remains visible between server samples as both timers drain", () => {
  const slot: RackTimers = { reactivationPeriod: [1000, 5000],
    reload: { startedAtMs: 2000, startedAtSimMs: 1000, durationMs: 4050 } };
  for (const sim of [1400, 1700, 2050, 4988]) {
    const wall = 9000 + sim;
    advanceRackTimers(slot, { wall, sim });
    assert.equal(reloadRamp(slot.reload, wall, slot.reactivation), (5050 - sim) / 4050);
  }
});

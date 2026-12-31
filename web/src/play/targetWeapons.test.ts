import assert from "node:assert/strict";
import test from "node:test";
import { jamNoticed, jamRemaining, jammersWithout, NO_BUFFS, slotTimerRings } from "../bridge/buffBar.ts";
import { targetWeapons } from "./targetWeapons.ts";

const sim = 1_700_000_000_000;
const notice = {
  sourceID: 11, moduleID: 41, targetID: 21, jammingType: "electronic",
  active: true, receivedAtMs: 1000, startSimMs: sim, durationMs: 20_000,
};
const ecm = { itemID: 41, typeID: 1957, groupID: 201, active: true, targetID: 21 };
const gun = { itemID: 42, typeID: 561, groupID: 74, active: true, targetID: 21 };
const label = (seconds: number) => `${seconds} s`;
const success = jamNoticed(NO_BUFFS, notice, 11, sim + 3000);

test("an ECM attempt stays dim until paid success while unrelated weapons remain bright", () => {
  assert.deepEqual(targetWeapons([ecm, gun], [], 11, 21, 1000, sim, label), [
    { itemID: 41, typeID: 1957, ecm: { fraction: 0, hint: "" } }, { itemID: 42, typeID: 561 },
  ]);
  assert.equal(success.jamTimers.size, 0);
  assert.deepEqual(targetWeapons([ecm], success.activeJams, 11, 21, 1000, sim + 3000, label)[0]?.ecm,
    { fraction: 0.85, hint: "17 s" });
});

test("confirmation can precede activation and the cycle follows simulation time at half speed", () => {
  const pending = [{ ...ecm, active: false, targetID: null }];
  const icons = (offset: number) => targetWeapons(pending, success.activeJams, 11, 21,
    1000 + 2 * offset, sim + 3000 + offset, label);
  assert.deepEqual(icons(12_000)[0]?.ecm, { fraction: 0.25, hint: "5 s" });
  assert.equal(icons(16_999)[0]?.ecm?.hint, "0.1 s");
  assert.deepEqual(icons(17_000), []);
  assert.equal(jamRemaining(success.activeJams[0]!, 400_000, sim + 5000), 15_000);
  assert.equal(jamRemaining(success.activeJams[0]!, 6000), 15_000);
});

test("a timer belongs to one source, module, target and effect", () => {
  for (const other of [{ sourceID: 12 }, { moduleID: 42 }, { targetID: 22 }, { jammingType: "ewTargetPaint" }]) {
    const cycles = [{ ...success.activeJams[0]!, ...other }];
    assert.equal(targetWeapons([ecm], cycles, 11, 21, 1500, sim + 3200, label)[0]?.ecm?.fraction, 0);
    assert.equal(targetWeapons([gun], cycles, 11, 21, 1500, sim + 3200, label)[0]?.ecm, undefined);
  }
  assert.deepEqual(targetWeapons([ecm], success.activeJams, 11, 22, 1600, sim + 4200, label), []);
  assert.deepEqual(jammersWithout(success, id => id !== 21).activeJams, []);
  assert.equal(jamNoticed(NO_BUFFS, notice, 99, sim), NO_BUFFS);
});

test("a delayed renewal cannot displace a newer countdown and expired starts are ignored", () => {
  assert.equal(jamNoticed(NO_BUFFS, notice, 11, sim + 20_000), NO_BUFFS);
  const next = { ...notice, startSimMs: sim + 20_000, receivedAtMs: 45_000 };
  const renewed = jamNoticed(success, next, 11, sim + 22_000);
  assert.equal(renewed.activeJams.length, 1);
  assert.equal(jamNoticed(renewed, next, 11, sim + 23_000), renewed);
  assert.equal(jamNoticed(renewed, notice, 11, sim + 24_000), renewed);
  assert.equal(jamRemaining(renewed.activeJams[0]!, 70_000, sim + 35_500), 4500);
  const end = jamNoticed(renewed, { ...next, active: false, durationMs: 0 }, 11, sim + 36_000);
  assert.deepEqual(end.activeJams, []);
});

test("the victim sees each successful jammer count down from receipt to its own deadline", () => {
  const one = jamNoticed(NO_BUFFS, notice, 21, sim + 3000);
  const second = { ...notice, moduleID: 42, startSimMs: sim + 5000, receivedAtMs: 5000 };
  const both = jamNoticed(one, second, 21, sim + 6000);
  const timers = both.jamTimers.get("electronic")!;
  const rings = (at: number, wall: number) => slotTimerRings(timers, undefined, wall, 0, sim + at);
  assert.deepEqual(rings(6000, 5000), [
    { key: "11:41:21", left: 14 / 17 }, { key: "11:42:21", left: 1 },
  ]);
  // Paused, then slowed. The older timer keeps running under the newer one.
  assert.deepEqual(rings(6000, 13_000), rings(6000, 5000));
  assert.deepEqual(rings(15_000, 31_000), [
    { key: "11:41:21", left: 5 / 17 }, { key: "11:42:21", left: 10 / 19 },
  ]);
  assert.deepEqual(rings(20_000, 41_000), [{ key: "11:42:21", left: 5 / 19 }]);
  assert.deepEqual(rings(25_000, 51_000), []);
  const kept = jamNoticed(both, { ...second, active: false }, 21, sim + 16_000);
  assert.deepEqual(slotTimerRings(kept.jamTimers.get("electronic"), undefined, 33_000, 0, sim + 16_000),
    [{ key: "11:41:21", left: 4 / 17 }]);
  const clean = jamNoticed(kept, { ...notice, active: false }, 21, sim + 19_000);
  assert.equal(clean.jamTimers.size, 0);
});

test("renewing a single module preserves other sources, timed buffs and the full outbound cycle", () => {
  const first = jamNoticed(NO_BUFFS, notice, 21, sim);
  const both = jamNoticed(first, { ...notice, sourceID: 12 }, 21, sim);
  const refreshed = jamNoticed(both, { ...notice, startSimMs: sim + 4000, receivedAtMs: 6000 }, 21, sim + 5000);
  const buff = { fromMs: sim + 1000, endMs: sim + 11_000 };
  const timers = refreshed.jamTimers.get("electronic");
  assert.deepEqual(slotTimerRings(timers, buff, 8000, 2000, sim + 6000), [
    { key: "dbuff", left: 0.5 }, { key: "12:41:21", left: 0.7 }, { key: "11:41:21", left: 18 / 19 },
  ]);
  assert.deepEqual(slotTimerRings(timers, buff, 21_000, 2000, sim + 20_000), [
    { key: "11:41:21", left: 4 / 19 },
  ]);
  assert.deepEqual(targetWeapons([ecm], refreshed.activeJams, 11, 21, 8000, sim + 6000, label)[0]?.ecm,
    { fraction: 0.9, hint: "18 s" });
  assert.deepEqual(slotTimerRings(success.jamTimers.get("electronic"), undefined, 9000, 0, sim + 7000), []);
});

test("untimed jams fall back to receipt and use a simulation clock if available", () => {
  const untimed = { ...notice, startSimMs: undefined };
  const wall = jamNoticed(NO_BUFFS, untimed, 21);
  const timed = jamNoticed(NO_BUFFS, untimed, 21, sim);
  assert.deepEqual(slotTimerRings(wall.jamTimers.get("electronic"), undefined, 16_000, -3000),
    [{ key: "11:41:21", left: 0.25 }]);
  assert.deepEqual(slotTimerRings(timed.jamTimers.get("electronic"), undefined, 16_000, 0, sim + 5000),
    [{ key: "11:41:21", left: 0.75 }]);
  assert.deepEqual(slotTimerRings(wall.jamTimers.get("electronic"), undefined, 21_000, 0), []);
  assert.deepEqual(slotTimerRings(undefined, { fromMs: 3000, endMs: 3200 }, 1000, 0), [{ key: "dbuff", left: 1 }]);
});

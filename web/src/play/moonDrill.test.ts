import test from "node:test";
import assert from "node:assert/strict";
import { createMoonLaser, createMoonScheduleWatch } from "../app/moonSchedule.ts";
import { decodeMoonDrillEffect, fractureDeadline } from "../bridge/moonDrillFx.ts";
import type { MoonSchedule } from "../bridge/moonMining.ts";
import { createSignal } from "../store/signals.ts";
import { drillTimeLeft, moonDrillState, onlineMoonDrill } from "./moonDrill.ts";

test("the original pilot retains an acknowledged order through the five seconds after the chunk disappears", () => {
  const laser = createMoonLaser();
  const pull = { id: null, startedAtMs: 100, readyAtMs: 1000, automaticAtMs: 90_000, yieldMultiplier: 1 };
  const cycle = { structureID: 9, pull, endsAtMs: 32_000 };
  laser.current.set(cycle);
  laser.confirm(cycle);
  laser.leave();
  assert.equal(laser.current.get(), null);
  laser.schedule(9, { pull, calendarEventID: null, nowMs: 30_000 }, null);
  assert.deepEqual(laser.current.get(), { ...cycle, recovered: true });
  laser.leave();
  laser.schedule(9, { pull: { ...pull, startedAtMs: 850 }, calendarEventID: null, nowMs: 31_000 }, null);
  assert.equal(laser.current.get(), null);
});

const seat = { shipID: 9, structureID: 9, docked: true };
const refinery = { id: 9, canControl: true };
const drill = { itemID: 41, typeID: 45009, online: true, groupID: null, charge: null };
const slot = { family: "service" as const, index: 0, module: drill };
const fit = { activeShipID: 9, slots: [slot] };
const idle = { pull: null, calendarEventID: null, nowMs: 1000 };
const pull = { id: null, startedAtMs: 1000, readyAtMs: 9000, automaticAtMs: 22000, yieldMultiplier: 1 };
const running = { ...idle, pull };
test("a replayed drill effect uses scene time and recognises the byte keys in Destiny graphicInfo", () => {
  const bytes = (word: string) => Buffer.from(word).toJSON();
  const trigger = (phase: string, sequence = "moon_mining", typeID = 45009) => [
    9, 41, typeID, 123, null, Buffer.from("effects.MultiEffect"), false, true, 1, -1, null, null,
    116444736050000000n,
    { type: "dict", entries: [
      [bytes("sequence"), bytes(sequence)], [bytes("phase"), bytes(phase)],
      ["moonID", 40143237], [bytes("effectStarted"), 116444736050000000n],
    ] },
  ];
  const effect = decodeMoonDrillEffect(trigger("fracture_phase"));
  assert.deepEqual(effect, { structureID: 9, moduleID: 41, chunkID: 123, moonID: 40143237,
    phase: "fracture_phase", startedAtSimMs: 5000 });
  assert.equal(fractureDeadline(effect!, 17_000, 1_000_000), 1_018_000);
  assert.equal(fractureDeadline(effect!, 35_000, 1_000_000), null);
  assert.equal(fractureDeadline(effect!, 100, 1_000_000), null);
  for (const phase of ["tractor_phase", "stasis_phase"]) {
    assert.equal(fractureDeadline(decodeMoonDrillEffect(trigger(phase))!, 19_000, 1_000_000), null);
  }
  assert.equal(decodeMoonDrillEffect(trigger("other")), null);
  assert.equal(decodeMoonDrillEffect(trigger("fracture_phase", "unrelated")), null);
  assert.equal(decodeMoonDrillEffect(trigger("fracture_phase", "moon_mining", 1)), null);
  const ended = trigger("fracture_phase");
  ended[7] = false;
  assert.equal(decodeMoonDrillEffect(ended), null);
});

test("a fracture on the matching structure restores against a ready pull in either arrival order", () => {
  const effect = { structureID: 9, moduleID: 41, chunkID: 123, moonID: 40143237,
    phase: "fracture_phase" as const, startedAtSimMs: 2000 };
  const schedule = { ...running, nowMs: 16_000 };
  for (const order of ["schedule", "effect"]) {
    const laser = createMoonLaser();
    if (order === "schedule") laser.schedule(9, schedule, null);
    laser.receive(effect, 8000, 16_000);
    if (order === "effect") laser.schedule(9, schedule, null);
    const expected = { structureID: 9, pull, endsAtMs: 40_000, recovered: true };
    assert.deepEqual(laser.current.get(), expected);
    laser.receive(effect, 8000, 19_000);
    assert.deepEqual(laser.current.get(), expected);
    laser.leave();
    assert.equal(laser.current.get(), null);
    laser.schedule(9, { ...running, nowMs: 29_000 }, null);
    assert.deepEqual(laser.current.get(), expected);
    laser.schedule(9, idle, laser.current.get());
    assert.equal(laser.current.get(), null);
    laser.schedule(9, schedule, null);
    assert.equal(laser.current.get(), null);
  }
});

test("a remote fracture cannot inhibit another structure, a future extraction or an expired effect", () => {
  const laser = createMoonLaser();
  const effect = { structureID: 9, moduleID: 41, chunkID: 123, moonID: 40143237,
    phase: "fracture_phase" as const, startedAtSimMs: 2000 };
  laser.receive(effect, 8000, 16_000);
  laser.schedule(10, { ...running, nowMs: 16_000 }, null);
  assert.equal(laser.current.get(), null);
  laser.schedule(9, { ...running, pull: { ...pull, readyAtMs: 24_000 }, nowMs: 25_000 }, null);
  assert.equal(laser.current.get(), null);
  laser.schedule(9, { ...running, nowMs: 40_001 }, null);
  assert.equal(laser.current.get(), null);

});

test("the legacy Moon Drill follows online service changes on the controlled hull", () => {
  assert.equal(onlineMoonDrill(refinery, seat, fit), 41);
  for (const status of [null, { ...seat, shipID: 3 }, { ...seat, structureID: 8 }, { ...seat, docked: false }]) {
    assert.equal(onlineMoonDrill(refinery, status, fit), null);
  }
  assert.equal(onlineMoonDrill({ ...refinery, canControl: false }, seat, fit), null);
  assert.equal(onlineMoonDrill(refinery, seat, { ...fit, activeShipID: 5 }), null);
  for (const module of [null, { ...drill, typeID: 1 }, { ...drill, online: false }]) {
    assert.equal(onlineMoonDrill(refinery, seat, { ...fit, slots: [{ ...slot, module }] }), null);
  }
  for (const other of [{ ...slot, present: false }, { ...slot, family: "high" as const }]) {
    assert.equal(onlineMoonDrill(refinery, seat, { ...fit, slots: [other] }), null);
  }
});

test("the dial opens the scheduler only when stopped and fires only during the ready window", () => {
  assert.equal(moonDrillState(9, null, 0, null).action, null);
  assert.equal(moonDrillState(9, idle, 0, null).action, "schedule");
  const mid = moonDrillState(9, running, 5000, null);
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.stage, "pulling");
  assert.equal(mid.action, null);
  assert.equal(moonDrillState(9, running, 8999, null).action, null);
  assert.equal(moonDrillState(9, running, 9000, null).action, "fracture");
  assert.equal(moonDrillState(9, running, 22000, null).action, null);
  assert.equal(drillTimeLeft(90_120_000), "1d 1h 2m");
});

test("a local fracture ramp belongs to the same structure and pull until the server clears it", () => {
  const cycle = { structureID: 9, pull, endsAtMs: 40_000 };
  const state = moonDrillState(9, running, 25_000, cycle);
  assert.equal(state.stage, "fracturing");
  assert.equal(state.progress, 0.5);
  assert.equal(state.action, null);
  assert.equal(moonDrillState(9, running, 45_000, cycle).progress, 1);
  assert.equal(moonDrillState(9, idle, 25_000, cycle).stage, "idle");
  assert.equal(moonDrillState(4, running, 11_000, cycle).stage, "ready");
  assert.equal(moonDrillState(9, running, 11_000, { ...cycle, pull: { ...pull, readyAtMs: 100 } }).stage, "ready");
});

test("a dial and window share one poll, adjust cached time and coalesce notifications during reads", async t => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 100 });
  const revision = createSignal(0);
  const answers: Array<(value: MoonSchedule) => void> = [];
  const watch = createMoonScheduleWatch(revision, () => new Promise(resolve => answers.push(resolve)));
  const dial: number[] = [], window: number[] = [];
  const stop = watch(9, value => dial.push(value.schedule?.nowMs ?? -1));
  assert.equal(answers.length, 1);
  revision.set(1);
  revision.set(2);
  answers[0]!(idle);
  await Promise.resolve();
  assert.deepEqual(dial, []);
  assert.equal(answers.length, 2);
  answers[1]!(running);
  await Promise.resolve();
  assert.deepEqual(dial, [1000]);
  t.mock.timers.tick(500);
  const close = watch(9, value => window.push(value.schedule?.nowMs ?? -1));
  assert.deepEqual(window, [1500]);
  t.mock.timers.tick(4500);
  assert.equal(answers.length, 3);
  close(); close();
  answers[2]!({ ...idle, nowMs: 6000 });
  await Promise.resolve();
  assert.deepEqual(window, [1500]);
  assert.deepEqual(dial, [1000, 6000]);
  t.mock.timers.tick(5000);
  stop();
  answers[3]!(idle);
  revision.set(3);
  t.mock.timers.tick(10000);
  await Promise.resolve();
  assert.equal(answers.length, 4);
  assert.deepEqual(dial, [1000, 6000]);
});

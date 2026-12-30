import test from "node:test";
import assert from "node:assert/strict";
import { createMoonScheduleWatch } from "../app/moonSchedule.ts";
import type { MoonSchedule } from "../bridge/moonMining.ts";
import { createSignal } from "../store/signals.ts";
import { drillTimeLeft, moonDrillState, onlineMoonDrill } from "./moonDrill.ts";

const seat = { shipID: 9, structureID: 9, docked: true };
const refinery = { id: 9, canControl: true };
const drill = { itemID: 41, typeID: 45009, online: true, groupID: null, charge: null };
const slot = { family: "service" as const, index: 0, module: drill };
const fit = { activeShipID: 9, slots: [slot] };
const idle = { pull: null, calendarEventID: null, nowMs: 1000 };
const pull = { id: null, startedAtMs: 1000, readyAtMs: 9000, automaticAtMs: 22000, yieldMultiplier: 1 };
const running = { ...idle, pull };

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

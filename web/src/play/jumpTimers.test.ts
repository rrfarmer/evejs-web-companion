import test from "node:test";
import assert from "node:assert/strict";
import { decodeJumpTimers, jumpTimerViews, jumpInterval, nextActivation } from "./jumpTimers.ts";

const t = 1_798_000_000_000;
const ticks = (ms: number) => ({ type: "long", value: String(116444736000000000n + BigInt(ms) * 10_000n) });

test("the jump timers use the server's sample time and expire independently", () => {
  const timers = decodeJumpTimers([ticks(t + 120_000), ticks(t + 1_200_000), ticks(t)]);
  assert.deepEqual(timers, { activationMs: t + 120_000, fatigueMs: t + 1_200_000, updatedMs: t });
  assert.deepEqual(jumpTimerViews(timers, t + 90_000), [
    { kind: "jumpFatigue", remainingMs: 1_110_000, maxMs: 1_200_000 },
    { kind: "jumpActivation", remainingMs: 30_000, maxMs: 120_000 },
  ]);
  assert.deepEqual(jumpTimerViews(timers, t + 120_000).map(v => v.kind), ["jumpFatigue"]);
  assert.deepEqual(jumpTimerViews(timers, t + 1_200_000), []);
  assert.deepEqual(jumpTimerViews(decodeJumpTimers([null, ticks(t + 250), ticks(t)]), t),
    [{ kind: "jumpFatigue", remainingMs: 250, maxMs: 250 }]);
});

test("a pilot with no timers has an empty reading, malformed dates are ignored", () => {
  const none = decodeJumpTimers([null, null, null]);
  assert.deepEqual(none, { activationMs: null, fatigueMs: null, updatedMs: null });
  assert.deepEqual(jumpTimerViews(none, t), []);
  for (const raw of [null, {}, [], [null, null], [ticks(t), null, null], [false, null, ticks(t)], [1.5, null, ticks(t)],
    ["18446744073709551615", null, ticks(t)]]) assert.equal(decodeJumpTimers(raw), null);
  assert.deepEqual(jumpTimerViews(decodeJumpTimers([ticks(t), null, ticks(t + 10)]), t - 10), []);
});

test("jump fatigue predicts one time or a range for the current hull", () => {
  assert.deepEqual(nextActivation(10_000, { 867: 7 }), { minimum: 60, maximum: 480 });
  assert.deepEqual(nextActivation(1_200_000, { 867: 8, 1971: 0.25 }), { minimum: 120, maximum: 180 });
  assert.deepEqual(nextActivation(3_000_000, { 867: 8, 1971: 0.25 }), { minimum: 300, maximum: 300 });
  assert.equal(nextActivation(20_000, {}), null);
  assert.equal(nextActivation(20_000, { 867: 3.5, 1971: NaN }), null);
  assert.equal(nextActivation(-1, { 867: 7 }), null);
  assert.equal(jumpInterval(59.999), "00:59");
  assert.equal(jumpInterval(187), "03:07");
  assert.equal(jumpInterval(18_000), "05:00:00");
});

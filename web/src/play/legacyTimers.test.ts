import test from "node:test";
import assert from "node:assert/strict";
import { reactivationDial, reloadRamp } from "./legacyTimers.ts";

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

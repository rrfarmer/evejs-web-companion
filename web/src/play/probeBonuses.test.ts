import assert from "node:assert/strict";
import test from "node:test";
import { probePercent, probeValue, readProbePerformance } from "./probeBonuses.ts";

const strength = { base: 44, total: 113.4375, modules: 10, ship: 50, skills: 56.25, boosters: 0, implants: 0 };

test("the palette ignores absent or partial bonuses without hiding other valid metrics", () => {
  assert.equal(readProbePerformance({ strength: {} }), null);
  assert.equal(readProbePerformance({ strength: { ...strength, total: Infinity } }), null);
  assert.deepEqual(readProbePerformance({ strength, deviation: { ...strength, ship: null } }),
    { strength, deviation: null, duration: null });
  assert.equal(readProbePerformance({ duration: { ...strength, base: 10000, total: 5625 } })?.duration?.ship, null);
});

test("scan totals use points, AU and seconds and a near-zero percentage has no sign", () => {
  assert.equal(probeValue("strength", strength.total), "113.4");
  assert.equal(probeValue("deviation", 0.0703125), "0.070 AU");
  assert.equal(probeValue("deviation", 0.052734375), "0.053 AU");
  assert.equal(probeValue("duration", 10000, true), "10s");
  assert.equal(probeValue("duration", 5625), "6s");
  assert.equal(probePercent(56.25), "+56.25%");
  assert.equal(probePercent(-43.75), "-43.75%");
  assert.equal(probePercent(-1e-15), "0.00%");
});

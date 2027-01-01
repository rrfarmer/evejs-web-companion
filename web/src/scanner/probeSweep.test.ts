import assert from "node:assert/strict";
import test from "node:test";
import { analysisSwipe, probeAnalysis, probeArrivals, QUICK_SWIPE } from "./probeSweep.ts";

test("the swipe starts on analysis and follows simulation milliseconds at the time of the notice", () => {
  assert.deepEqual(probeAnalysis(30002187, 4000, null, 715), { solarSystemID: 30002187, began: 715, duration: 4000 });
  assert.deepEqual(analysisSwipe(probeAnalysis(30002187, 4000, 0.5, 715)!),
    { travel: 8500, fade: 500, flash: 300, out: 500, restore: 700 });
  assert.equal(probeAnalysis(30002187, 4000, 0.05, 715)?.duration, 40000);
  assert.equal(probeAnalysis(30002187, 4000, NaN, 715)?.duration, 4000);
  assert.equal(probeAnalysis(null, 4000, 1, 715), null);
  for (const invalid of [0, null, undefined, NaN, Infinity, -1]) assert.equal(probeAnalysis(1, invalid, 1, 1), null);
});

test("only new anomaly and signature IDs in tracker updates receive the short highlight", () => {
  const site = (targetID: string | null) => ({ siteID: 1, targetID, position: null, fields: {} });
  const before = { anomalies: [site("ABC-100")], signatures: [site("XYZ-210")] };
  const after = {
    anomalies: [site("ABC-100"), site("ABC-101")],
    signatures: [site(null), site("XYZ-211"), site("XYZ-211")],
  };
  const sig = "OnSignalTrackerSignatureUpdate";
  assert.deepEqual(probeArrivals(null, after, sig), []);
  assert.deepEqual(probeArrivals(before, after, "OnSignalTrackerFullState"), []);
  assert.deepEqual(probeArrivals(before, after, "OnSignalTrackerStructureUpdate"), []);
  assert.deepEqual(probeArrivals(before, after, "OnSignalTrackerAnomalyUpdate"), ["ABC-101"]);
  assert.deepEqual(probeArrivals(before, after, sig), ["XYZ-211"]);
  assert.deepEqual(probeArrivals(after, { ...after, signatures: [] }, sig), []);
  assert.deepEqual(QUICK_SWIPE, { travel: 1000, fade: 150, flash: 90, out: 150, restore: 210 });
});

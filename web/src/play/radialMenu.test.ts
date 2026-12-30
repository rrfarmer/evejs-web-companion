import assert from "node:assert/strict";
import test from "node:test";
import { withinModuleRange } from "./legacyHudLayout.ts";
import { radialRanges, rangeAt, rangeShareAt, WARP_RANGES } from "./radialMenu.ts";

const orbit = { label: "Orbit", icon: "", ranges: radialRanges(500, 30000), defaultRange: 7500 };

test("a near release uses the pilot's own default, then the stepped selection takes over", () => {
  assert.equal(rangeAt(orbit, 85), 7500);
  assert.equal(rangeShareAt(orbit, 85), null);
  assert.equal(rangeAt(orbit, 98), 500);
  assert.equal(rangeAt(orbit, 110), 500);
  assert.equal(rangeShareAt(orbit, 110), 0);
  assert.equal(rangeAt(orbit, 301), 30000);
  assert.equal(rangeShareAt(orbit, 301), 1);
  assert.equal(rangeAt({ label: "Info", icon: "" }, 160), undefined);
});

test("every radial step can be reached including the ends of the own-ship and warp menus", () => {
  for (const [ranges, low, high] of [[radialRanges(50, 100000), 50, 100000],
    [radialRanges(500, 100000), 500, 100000], [WARP_RANGES, 0, 100000], [orbit.ranges, 500, 30000]] as const) {
    const option = { ...orbit, ranges };
    assert.equal(ranges[0], low);
    assert.equal(ranges.at(-1), high);
    assert.deepEqual(ranges.map((_, i) => rangeAt(option, 110 + (i + .5) * 190 / ranges.length)), ranges);
  }
});

test("legacy range preview includes the falloff edge and ignores unloaded or unknown reach", () => {
  assert.equal(withinModuleRange(7500, [5000, 2500]), true);
  assert.equal(withinModuleRange(7501, [5000, 2500]), false);
  assert.equal(withinModuleRange(0, [5000, 0]), true);
  assert.equal(withinModuleRange(1, [0, 1500]), false);
  for (const invalid of [Infinity, NaN, -1]) {
    assert.equal(withinModuleRange(invalid, [5000, 2500]), false);
    assert.equal(withinModuleRange(0, [invalid, 2500]), false);
  }
  assert.equal(withinModuleRange(0, [5000, NaN]), false);
});

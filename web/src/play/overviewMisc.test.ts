import assert from "node:assert/strict";
import test from "node:test";
import { BracketRanges, overviewMisc } from "./overviewMisc.ts";

test("brackets refresh after a second regardless of frame count, with immediate hover changes", () => {
  const marks = new BracketRanges(), settings = overviewMisc();
  assert.ok(marks.update(10, settings, 33750, null));
  for (let frame = 1; frame <= 144; frame++) assert.equal(marks.update(10 + 6 * frame, { ...settings }, 33750, null), false);
  assert.ok(marks.update(950, settings, 33750, 50000));
  assert.ok(marks.update(990, settings, 33750, null));
  assert.equal(marks.update(1009, settings, 33750, null), false);
  assert.ok(marks.update(1010, settings, 33750, null));
  assert.ok(marks.update(6453, settings, 33750, null));
  assert.equal(marks.update(6454, settings, 33750, null), false);
});

test("a scanner can reach past lock range but only targetable brackets brighten", () => {
  const marks = new BracketRanges(), settings = overviewMisc();
  marks.update(1, settings, 33750, 50000);
  assert.equal(marks.marker(6, 33750), "module");
  assert.equal(marks.marker(6, 33751), null);
  assert.ok(marks.update(2, settings, 33750, 11250));
  assert.equal(marks.marker(6, 11250), "module");
  assert.equal(marks.marker(6, 11251), "target");
  assert.equal(marks.marker(6, 33750), "target");
  assert.ok(marks.update(3, settings, 10000, 11250));
  assert.equal(marks.marker(6, 11250), null);
  assert.ok(marks.update(4, settings, null, 11250));
  assert.equal(marks.marker(6, 0), null);
});

test("the Overview's category and global switches also apply while hovering a module", () => {
  const marks = new BracketRanges(), settings = overviewMisc();
  marks.update(1, settings, 10000, 5000);
  for (const category of [6, 11, 18, 87]) assert.equal(marks.marker(category, 4200), "module");
  for (const category of [25, 3, null]) assert.equal(marks.marker(category, 4200), null);
  assert.ok(marks.update(2, { ...settings, inRangeShips: false, inRangeNPCs: false, inRangeDrones: false }, 10000, 5000));
  for (const category of [6, 11, 18]) assert.equal(marks.marker(category, 4200), null);
  assert.equal(marks.marker(87, 4200), "module");
  assert.ok(marks.update(3, { ...settings, inRange: false }, 10000, 5000));
  assert.equal(marks.marker(87, 4200), null);
  assert.ok(marks.update(4, settings, 10000, 5000));
  assert.equal(marks.marker(6, 0), "module");
});

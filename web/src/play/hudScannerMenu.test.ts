import test from "node:test";
import assert from "node:assert/strict";
import { scannerActions, scannerButtonDisabled, scannerSlice } from "./hudScannerMenu.ts";
import { ZARZAKH } from "../bridge/systemRestrictions.ts";

test("the scanner wheel is disabled in Zarzakh but stays available where only D-scan is blocked", () => {
  assert.equal(scannerButtonDisabled(ZARZAKH), true);
  for (const id of [null, 30_002_187, 32_000_001, 34_000_001, 36_000_001]) {
    assert.equal(scannerButtonDisabled(id), false);
  }
});

test("the scanner has four 90 degree actions clockwise from the top", () => {
  const directions = [[0, -40], [32, 11], [12, 38], [-96, 44]];
  assert.deepEqual(directions.map(([x, y]) => scannerActions[scannerSlice(x!, y!)!]!.command),
    ["OpenMoonScan", "OpenDirectionalScanner", "CmdToggleSolarSystemMap", "ToggleProbeScanner"]);
  assert.equal(scannerSlice(90, 89), 1);
  assert.equal(scannerSlice(89, 90), 2);
});

test("a click or a slight slip stays in the scanner center without dispatching", () => {
  assert.equal(scannerSlice(0, 0), null);
  assert.equal(scannerSlice(-8, 8), null);
  assert.equal(scannerSlice(NaN, 20), null);
});

test("the first scanner press accepts a long drag, but a second press must end in the ring", () => {
  for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    const slice = scannerSlice(x * 35, y * 35);
    assert.notEqual(slice, null);
    for (const start of [{ x: 0, y: 0 }, null]) {
      assert.equal(scannerSlice(x * 14, y * 14, start), null);
      assert.equal(scannerSlice(x * 15, y * 15, start), slice);
      assert.equal(scannerSlice(x * 54, y * 54, start), slice);
      assert.equal(scannerSlice(x * 55, y * 55, start), start ? slice : null);
      assert.equal(scannerSlice(x * 200, y * 200, start), start ? slice : null);
    }
  }
});

test("scanner boundaries follow radial distance even where two button images meet", () => {
  assert.equal(scannerSlice(10, -10, null), null);
  assert.equal(scannerSlice(-22, -22, null), 0);
  assert.equal(scannerSlice(36, -38, null), 0);
  assert.equal(scannerSlice(38, -36, null), 1);
  assert.equal(scannerSlice(39, -38, null), null);
  assert.equal(scannerSlice(Infinity, 0), null);
});

test("a click on a displaced wheel or the button rim does not select the slice under the pointer", () => {
  for (const press of [{ x: 16, y: 0 }, { x: -30, y: -26 }, { x: 35, y: 39 }]) {
    assert.equal(scannerSlice(press.x, press.y, press), null);
    assert.equal(scannerSlice(press.x + 3, press.y - 2, press), null);
    assert.equal(scannerSlice(0, -92, press), 0);
    assert.equal(scannerSlice(0, 0, press), null);
  }
});

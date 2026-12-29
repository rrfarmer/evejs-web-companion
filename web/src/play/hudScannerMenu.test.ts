import test from "node:test";
import assert from "node:assert/strict";
import { scannerActions, scannerSlice } from "./hudScannerMenu.ts";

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

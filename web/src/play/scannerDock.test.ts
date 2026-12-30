import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readScannerDock, saveScannerDock, scannerPanelSize } from "./scannerDock.ts";

const memory = () => {
  const entries = new Map<string, string>();
  return { getItem: (k: string) => entries.get(k) ?? null, setItem: (k: string, v: string) => { entries.set(k, v); } };
};

test("the scanner starts inside the system map and a pilot can switch independently", () => {
  const storage = memory();
  const fresh = { embedded: true, width: 362, fraction: 0.5 };
  assert.deepEqual(readScannerDock(10, storage), fresh);
  const windowed = { embedded: false, width: 502, fraction: 0.71 };
  saveScannerDock(10, windowed, storage);
  assert.deepEqual(readScannerDock(10, storage), windowed);
  assert.deepEqual(readScannerDock(11, storage), fresh);
  saveScannerDock(null, windowed, storage);
  assert.deepEqual(readScannerDock(null, storage), fresh);
});

test("invalid settings cannot push the scanner outside its original resizing limits", () => {
  const storage = memory();
  saveScannerDock(1, { embedded: true, width: 74, fraction: -1 }, storage);
  assert.deepEqual(readScannerDock(1, storage), { embedded: true, width: 362, fraction: 0.32 });
  saveScannerDock(1, { embedded: false, width: 632, fraction: 1.2 }, storage);
  assert.deepEqual(readScannerDock(1, storage), { embedded: false, width: 600, fraction: 1 });
  for (const getItem of [() => "{", () => '{"width":"670","fraction":"n","embedded":"0"}', () => { throw new Error("unavailable"); }]) {
    assert.deepEqual(readScannerDock(1, { ...storage, getItem }), { embedded: true, width: 362, fraction: 0.5 });
  }
});

test("the map keeps a camera area and the controls stay reachable in a short window", () => {
  const panel = { embedded: true, width: 546, fraction: 0.5 };
  assert.deepEqual(scannerPanelSize(panel, 900, 600), { width: 546, height: 283 });
  assert.deepEqual(scannerPanelSize(panel, 400, 300), { width: 304, height: 192 });
  assert.deepEqual(scannerPanelSize(panel, 0, 0), { width: 0, height: 0 });
  assert.deepEqual(scannerPanelSize(panel, 900, 600), { width: 546, height: 283 });
});

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readScannerDock, saveScannerDock, scannerPanelSize, scannerSplitSize, scannerShortcutTarget, setScannerPanel } from "./scannerDock.ts";

const defaults = { embedded: true, probeEmbedded: true, directionalOpen: false, probeOpen: false, width: 362, fraction: 0.5 };

const memory = () => {
  const entries = new Map<string, string>();
  return { getItem: (k: string) => entries.get(k) ?? null, setItem: (k: string, v: string) => { entries.set(k, v); } };
};

test("the scanner starts inside the system map and a pilot can switch independently", () => {
  const storage = memory();
  const fresh = defaults;
  assert.deepEqual(readScannerDock(10, storage), fresh);
  const windowed = { ...defaults, embedded: false, width: 502, fraction: 0.71 };
  saveScannerDock(10, windowed, storage);
  assert.deepEqual(readScannerDock(10, storage), windowed);
  assert.deepEqual(readScannerDock(11, storage), fresh);
  saveScannerDock(null, windowed, storage);
  assert.deepEqual(readScannerDock(null, storage), fresh);
});

test("invalid settings cannot push the scanner outside its original resizing limits", () => {
  const storage = memory();
  saveScannerDock(1, { ...defaults, embedded: true, width: 74, fraction: -1 }, storage);
  assert.deepEqual(readScannerDock(1, storage), { ...defaults, embedded: true, width: 362, fraction: 0.32 });
  saveScannerDock(1, { ...defaults, embedded: false, width: 632, fraction: 1.2 }, storage);
  assert.deepEqual(readScannerDock(1, storage), { ...defaults, embedded: false, width: 600, fraction: 1 });
  for (const getItem of [() => "{", () => '{"width":"670","fraction":"n","embedded":"0"}', () => { throw new Error("unavailable"); }]) {
    assert.deepEqual(readScannerDock(1, { ...storage, getItem }), { ...defaults, embedded: true, width: 362, fraction: 0.5 });
  }
});

test("the map keeps a camera area and the controls stay reachable in a short window", () => {
  const panel = { ...defaults, embedded: true, width: 546, fraction: 0.5 };
  assert.deepEqual(scannerPanelSize(panel, 900, 600), { width: 546, height: 283 });
  assert.deepEqual(scannerPanelSize(panel, 400, 300), { width: 304, height: 192 });
  assert.deepEqual(scannerPanelSize(panel, 0, 0), { width: 0, height: 0 });
  assert.deepEqual(scannerPanelSize(panel, 900, 600), { width: 546, height: 283 });
});

test("existing directional window settings leave the probe scanner docked by default", () => {
  const storage = memory();
  const legacy = { embedded: false, fraction: .63, width: 454 };
  storage.setItem("companion.play.mapDirectionPanel.11", JSON.stringify(legacy));
  const layout = readScannerDock(11, storage);
  assert.deepEqual(layout, { ...defaults, ...legacy });
  setScannerPanel(layout, "probe", "open");
  setScannerPanel(layout, "directional", "open");
  saveScannerDock(11, layout, storage);
  const next = readScannerDock(11, storage);
  assert.ok(next.directionalOpen && next.probeOpen);
  setScannerPanel(next, "probe", "float");
  assert.ok(next.directionalOpen && next.embedded);
  assert.ok(!next.probeEmbedded && !next.probeOpen);
  setScannerPanel(next, "directional", "close");
  assert.ok(next.embedded && !next.directionalOpen);
  saveScannerDock(11, next, storage);
  assert.deepEqual(readScannerDock(11, storage), next);
  assert.deepEqual(readScannerDock(10, storage), defaults);
});

test("a floating scanner cannot reappear in the map from stale flags", () => {
  const settings = { ...defaults, embedded: false, probeEmbedded: false, directionalOpen: true, probeOpen: true };
  const saved = readScannerDock(42, { ...memory(), getItem: () => JSON.stringify(settings) });
  assert.equal(saved.probeOpen, false);
  assert.equal(saved.directionalOpen, false);
});

test("two scanners share the saved split and keep the bottom controls in view", () => {
  const wide = { ...defaults, width: 589, fraction: 1 };
  assert.deepEqual(scannerSplitSize(wide, 920, 1234), { width: 589, height: 960, lower: 236, gap: 4 });
  assert.deepEqual(scannerSplitSize(wide, 400, 383), { width: 304, height: 172, lower: 173, gap: 4 });
  for (let h = 0; h <= 1100; h += 11) {
    const { height, lower, gap } = scannerSplitSize(wide, 530, h);
    assert.ok(lower >= 0 && height >= 0);
    assert.equal(height + lower + gap, Math.max(0, h - 34));
    if (h >= 422) assert.ok(height >= 192 && lower >= 192);
  }
  assert.equal(scannerPanelSize(wide, 920, 1234).height, 1200);
});

test("probe filters have priority on the map unless the directional controls have focus", () => {
  assert.equal(scannerShortcutTarget(true, true, false), "probe");
  assert.equal(scannerShortcutTarget(true, true, true), "directional");
  assert.equal(scannerShortcutTarget(false, true, false), "directional");
  assert.equal(scannerShortcutTarget(true, false, true), "probe");
  assert.equal(scannerShortcutTarget(false, false, false), null);
});

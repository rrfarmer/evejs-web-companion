import { test } from "node:test";
import assert from "node:assert/strict";
import type { ResultRow } from "../bridge/probeResults.ts";
import {
  MIN_RESULT_WIDTH, PROBE_COLUMNS, fitProbeColumns, loadProbeLayout, nextProbeSort,
  resizeProbeColumn, saveProbeLayout, sortedProbeRows,
} from "./probeResultColumns.ts";

const base = loadProbeLayout(null);
const [, distance, id, name] = PROBE_COLUMNS;
const row = (id: string, attrs: Partial<ResultRow>): ResultRow => ({
  id, distance: null, group: "", icon: "", name: "", certainty: 0, prevCertainty: 0,
  signal: "", isPerfect: false, typeName: "", scanGroupName: "", copyPercent: "", ...attrs,
});

test("result headers start at ID ascending and only flip direction on a repeated column", () => {
  assert.deepEqual(base.sort, { column: "id", ascending: true });
  const down = nextProbeSort(base.sort, "id");
  assert.deepEqual(nextProbeSort(down, "signalStrength"), { column: "signalStrength", ascending: false });
  assert.deepEqual(nextProbeSort(down, "id"), base.sort);
});

test("the six native sort keys use raw distances, displayed names, bracket paths and capped signals", () => {
  const rows = [
    row("A", { distance: 11, certainty: 1, name: "C", icon: "b", group: "A", signal: "100%" }),
    row("B", { distance: 3, certainty: 1.4, name: "B", icon: "c", group: "A", signal: "140%" }),
    row("C", { distance: 100, certainty: 0.9, name: "X", icon: "a", group: "C", signal: "90%" }),
    row("D", { signal: "0%", name: "A", icon: "d", group: "B" }),
  ];
  const expected = { icon: "CABD", distance: "DBAC", id: "ABCD", name: "DBAC", group: "ABDC", signalStrength: "DCAB" };
  for (const { key } of PROBE_COLUMNS) {
    assert.equal(sortedProbeRows(rows, { column: key, ascending: true }).map(r => r.id).join(""), expected[key]);
  }
  assert.deepEqual(sortedProbeRows(rows, { column: "signalStrength", ascending: false }), rows);
  assert.equal(rows.map(r => r.id).join(""), "ABCD");
});

test("docking leaves the full right-aligned signal visible without sacrificing the default ID", () => {
  assert.equal(MIN_RESULT_WIDTH, 296);
  assert.deepEqual(fitProbeColumns(base, 406), { distance: 70, id: 60, name: 100 });
  assert.deepEqual(fitProbeColumns(base, 340), { distance: 64, id: 60, name: 70 });
  assert.deepEqual(fitProbeColumns(base, 250), { distance: 50, id: 30, name: 70 });
});

test("a narrower panel preserves preferences for undocking, and drags can reclaim compressed space", () => {
  const wide = resizeProbeColumn(base, name, 221, 720);
  const docked = fitProbeColumns(wide, 344);
  assert.deepEqual(docked, { distance: 68, id: 60, name: 70 });
  const resized = resizeProbeColumn(wide, distance, 62, 344);
  assert.deepEqual(fitProbeColumns(resized, 344), { distance: 62, id: 60, name: 76 });
  assert.deepEqual(fitProbeColumns(resized, 720), { distance: 62, id: 60, name: 221 });
  assert.equal(fitProbeColumns(resizeProbeColumn(resized, name, null, 720), 720).name, 100);
  assert.equal(resizeProbeColumn(base, id, 9999, 344).widths.id, 78);
  assert.equal(resizeProbeColumn(base, distance, 1, 344).widths.distance, 50);
  assert.deepEqual(base.widths, {});
});

test("a deliberate narrow-panel drag still takes precedence at that panel size", () => {
  const chosen = resizeProbeColumn(base, name, 94, 340);
  assert.equal(fitProbeColumns(chosen, 340).name, 94);
  assert.deepEqual(fitProbeColumns(chosen, 334), { distance: 58, id: 60, name: 70 });
  assert.equal(fitProbeColumns(chosen, 340).name, 94);
});

test("the ID, name and distance widths always leave room for group, bracket and the warp control", () => {
  for (const col of [distance, id, name]) {
    const layout = resizeProbeColumn(base, col, 1550, 2000);
    for (let panel = 274.9; panel <= 701; panel += 3) {
      const w = fitProbeColumns(layout, panel);
      assert.ok(w.id >= 30 && w.name >= 70 && w.distance >= 50);
      assert.ok(16 + w.id + w.name + w.distance + 70 + 60 <= Math.max(296, panel));
    }
  }
});

test("per-pilot layout survives closing, importing recognised widths until that pilot saves", () => {
  const old = "companion.ui.columnWidths.probescannerwindow_resultScrollList";
  const saved = new Map([[old, JSON.stringify({ id: 54, name: "bad", icon: 64, distance: 0 })]]);
  const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); } };
  const first = loadProbeLayout(12, storage);
  assert.deepEqual(first.widths, { id: 54, distance: 50 });
  const changed = resizeProbeColumn({ ...first, sort: nextProbeSort(first.sort, "id") }, name, 110, 430);
  saveProbeLayout(12, changed, storage);
  saveProbeLayout(null, changed, storage);
  assert.equal(saved.size, 2);
  assert.deepEqual(loadProbeLayout(12, storage), changed);
  assert.deepEqual(loadProbeLayout(13, storage), first);
  assert.deepEqual(loadProbeLayout(null, storage), base);
});

test("a malformed or unavailable preferences store does not prevent scanning", () => {
  const denied = () => { throw Error("unavailable"); };
  assert.deepEqual(loadProbeLayout(1, { getItem: denied }), base);
  assert.doesNotThrow(() => saveProbeLayout(1, base, { setItem: denied }));
  assert.deepEqual(loadProbeLayout(1, { getItem: () => "broken" }), base);
  const strange = loadProbeLayout(1, { getItem: () => JSON.stringify({
    widths: { id: 2000, name: -3, distance: null }, preferred: "group", sort: { column: "missing", ascending: false },
  }) });
  assert.deepEqual(strange.widths, { id: 1600, name: 70 });
  assert.deepEqual(strange.sort, base.sort);
  assert.equal(strange.preferred, undefined);
});

import test from "node:test";
import assert from "node:assert/strict";
import { MIN_WARP_DISTANCE, PROBE_RESULT_LABELS as labels } from "../bridge/probeResults.ts";
import { probePopupOrigin, probeResultMenu } from "./probeResultMenu.ts";

function menu(selected: string[], accurate = true, distance: number | null = 1e10) {
  const calls: unknown[] = [];
  const row = { id: "QHB-001", name: "Glass Nebula", distance };
  const entries = probeResultMenu(row, [{id: "HKZ-001"}, row], new Set(selected), accurate, 10000, {
    word: () => null, distance: String,
    align: id => calls.push(["align", id]),
    warp: (id, range) => calls.push(["warp", id, range]),
    bookmark: (id, title) => calls.push(["save", id, title]),
    ignore: ids => calls.push(["ignore", ids]),
    ignoreOthers: ids => calls.push(["others", ids]),
  });
  return { calls, lookup: (path: string) => entries.find(e => e?.path === path) };
}

test("a scanner menu navigates to one result and ignores selected rows still in the list", () => {
  const { calls, lookup } = menu(["HKZ-001", "HIDDEN", "QHB-001"]);
  lookup(labels.warpToWithinDistance)!.run!();
  lookup(labels.warpToWithinMenu)!.sub!.find(s => s?.label === "Within 30000")!.run!();
  lookup(labels.alignTo)!.run!();
  lookup(labels.bookmarkLocation)!.run!();
  lookup(labels.ignoreResult)!.run!();
  lookup(labels.ignoreOtherResults)!.run!();
  assert.deepEqual(calls, [
    ["warp", "QHB-001", 10000], ["warp", "QHB-001", 30000], ["align", "QHB-001"],
    ["save", "QHB-001", "QHB-001 Glass Nebula"],
    ["ignore", ["HKZ-001", "QHB-001"]], ["others", ["HKZ-001", "QHB-001"]],
  ]);
});

test("right-clicking outside a selection targets just that row and respects scan certainty and warp range", () => {
  const { calls, lookup } = menu(["HKZ-001"], false);
  lookup(labels.ignoreResult)!.run!();
  assert.deepEqual(calls, [["ignore", ["QHB-001"]]]);
  for (const path of [labels.alignTo, labels.bookmarkLocation, labels.warpToWithinDistance, labels.warpToWithinMenu]) {
    assert.equal(lookup(path), undefined);
  }
  for (const range of [null, MIN_WARP_DISTANCE, 0]) {
    const near = menu([], true, range);
    assert.equal(near.lookup(labels.warpToWithinDistance), undefined);
    assert.equal(near.lookup(labels.warpToWithinMenu), undefined);
    assert.ok(near.lookup(labels.bookmarkLocation));
  }
});

test("probe filter choices and the editor stay within the flight desktop", () => {
  const button = { top: 164, bottom: 188, right: 752 };
  const menu = { offsetWidth: 238, offsetHeight: 222 };
  assert.deepEqual(probePopupOrigin(button, menu, 800, 510, false), { x: 514, y: 190 });
  assert.deepEqual(probePopupOrigin({ top: 413, bottom: 438, right: 97 }, menu, 800, 510, false), { x: 8, y: 189 });
  assert.deepEqual(probePopupOrigin(button, menu, 800, 510, true), { x: 281, y: 144 });
  assert.deepEqual(probePopupOrigin(button, { offsetWidth: 230, offsetHeight: 354 }, 360, 370, false), { x: 122, y: 8 });
});

import test from "node:test";
import assert from "node:assert/strict";
import { MAX_WATCHLIST, parseSavedWatches, placeWatchMembers, sortWatchMembers, watchColumns } from "./fleetWatchlist.ts";

test("watch columns preserve layout, remove stale duplicates and append new members on the left", () => {
  const saved = { left: [5, 33, 4, 4], right: [33, 5, 2, 8] };
  const members = [2, 4, 5, 8, 6, 6, 7];
  assert.deepEqual(watchColumns(members, saved), { left: [5, 4, 6, 7], right: [2, 8] });
  assert.deepEqual(watchColumns(members, saved, false), { left: [5, 4, 2, 8, 6, 7], right: [] });
  assert.deepEqual(watchColumns([], saved), { left: [], right: [] });
});

test("dropping above a row accounts for earlier selected rows, across either column", () => {
  const old = { left: [5, 4, 6, 7], right: [2, 8] };
  assert.deepEqual(placeWatchMembers(old, [4], "left", 3), { left: [5, 6, 4, 7], right: [2, 8] });
  assert.deepEqual(placeWatchMembers(old, [7], "left", 0), { left: [7, 5, 4, 6], right: [2, 8] });
  assert.deepEqual(placeWatchMembers(old, [6, 2, 2], "right", 1), { left: [5, 4, 7], right: [6, 2, 8] });
  assert.deepEqual(placeWatchMembers(old, [5, 4], "right"), { left: [6, 7], right: [2, 8, 5, 4] });
  assert.deepEqual(placeWatchMembers(old, [4], "left", 1), old);
  assert.deepEqual(old, { left: [5, 4, 6, 7], right: [2, 8] });
});

test("sort by name moves only selected rows to the first selected position", () => {
  const old = { left: [1, 2, 3, 4], right: [5, 6, 7] };
  const name = (id: number) => ["", "Zulu", "Beta", "Delta", "alpha", "omega", "epsilon", "Beta"][id]!;
  assert.deepEqual(sortWatchMembers(old, [4, 2, 99], name), { left: [1, 4, 2, 3], right: [5, 6, 7] });
  assert.deepEqual(sortWatchMembers(old, [7, 6], name), { left: [1, 2, 3, 4], right: [5, 7, 6] });
  assert.deepEqual(sortWatchMembers(old, [7, 2, 4], name), { left: [1, 4, 2, 7, 3], right: [5, 6] });
  assert.equal(sortWatchMembers(old, [1, 88], name), old);
});

test("fleet membership expires strictly after three days and malformed saved data is isolated", () => {
  const now = 1_800_000_000_000;
  const at = now - 3 * 86400000;
  const keep = { at, members: [12, 10], columns: { left: [10], right: [12] } };
  const raw = JSON.stringify({
    17: { ...keep, members: [12, -3, 10, null, "10", 12, 1.2, 0, Number.MAX_SAFE_INTEGER + 1] },
    18: { ...keep, at: at - 1 },
    19: { at, members: "bad" },
    20: { members: [2] },
    21: null,
    0: keep, "other": keep,
  });
  assert.deepEqual(parseSavedWatches(raw, now), { 17: keep });
  for (const bad of [null, "null", "[", "42"]) assert.deepEqual(parseSavedWatches(bad, now), {});
});

test("corrupt overlong membership cannot exceed the 100 pilot limit", () => {
  const members = Array.from({ length: 125 }, (_, i) => i + 1);
  const kept = parseSavedWatches(JSON.stringify({ 5: { at: 10, members } }), 10)[5];
  assert.ok(kept);
  assert.equal(kept.members.length, MAX_WATCHLIST);
  assert.deepEqual(kept.columns.left, members.slice(0, 100));
});

import test from "node:test";
import assert from "node:assert/strict";
import { arrangeClones, clonePreferences, cloneValue, jumpTimeLeft, type CloneLocation } from "./jumpCloneList.ts";

function row(id: number, name: string, location: string, kind: CloneLocation, count: number) {
  return { name, location, kind, clone: { id, name, locationID: 1000 + id, implants: Array<number>(count).fill(9941) } };
}
const entries = [
  row(1, "Bravo", "Yulai", "station", 1),
  row(2, "charlie", "abaddon", "ship", 3),
  row(3, "Alpha", "Stacmon", "station", 1),
  row(4, "Delta", "Perimeter", "structure", 2),
];
const options = clonePreferences(null);

test("jump clone filters apply to location kinds and keep unresolved locations out of the ships list", () => {
  const all = [...entries, row(5, "Echo", "Unknown", "unknown", 0)];
  assert.equal(arrangeClones(all, null, options).length, 5);
  for (const [filter, ids] of [["ship", [2]], ["station", [3, 1]], ["structure", [4]]] as const) {
    assert.deepEqual(arrangeClones(all, null, { ...options, filter }).map(e => e.clone.id), ids);
  }
});

test("sort by location, name or implant count with ties by location and the local body pinned", () => {
  for (const [arrange, ascending, descending] of [
    ["location", [1, 2, 4, 3], [1, 3, 4, 2]],
    ["name", [1, 3, 2, 4], [1, 4, 2, 3]],
    ["implants", [1, 3, 4, 2], [1, 2, 4, 3]],
  ] as const) {
    const ids = (descending: boolean) => arrangeClones(entries, 1001, { ...options, arrange, descending }).map(e => e.clone.id);
    assert.deepEqual(ids(false), ascending);
    assert.deepEqual(ids(true), descending);
  }
  assert.deepEqual(arrangeClones(entries, null, { ...options, arrange: "implants" }).map(e => e.clone.id), [3, 1, 4, 2]);
  assert.deepEqual(entries.map(e => e.clone.id), [1, 2, 3, 4]);
});

test("invalid clone panel preferences cannot hide the roster", () => {
  for (const v of ["?", "null", "[]", '{"filter":"none","arrange":true,"descending":2,"expanded":[-1,0,"2"]}']) {
    assert.deepEqual(clonePreferences(v), options);
  }
  const prefs = { filter: "station", arrange: "implants", descending: true, expanded: [7, 3, 7] };
  assert.deepEqual(clonePreferences(JSON.stringify(prefs)), { ...prefs, expanded: [7, 3] });
});

test("unknown market prices are distinct from an empty clone, and the remote timer includes seconds", () => {
  const prices = new Map([[9941, 200000], [9943, null]]);
  assert.equal(cloneValue([], null), 0);
  assert.equal(cloneValue([9941], null), null);
  assert.equal(cloneValue([9943], prices), null);
  assert.equal(cloneValue([9941, 9943], prices), 200000);
  assert.equal(jumpTimeLeft(19 * 3600), "19h 00m 00s");
  assert.equal(jumpTimeLeft(65), "0h 01m 05s");
});

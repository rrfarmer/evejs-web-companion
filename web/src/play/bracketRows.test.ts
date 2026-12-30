import test from "node:test";
import assert from "node:assert/strict";
import { BracketUpdates, bracketRowText } from "./bracketRows.ts";

test("overlap values follow replacement snapshots and a moving site every half second", () => {
  const rows = new BracketUpdates<{ itemID: number; distance: number }>();
  const readings = new Map<number, number>();
  for (const id of [10, 20]) rows.objects.set(id, e => readings.set(id, e.distance));
  const sites: number[] = [];
  let distance = 150_000;
  rows.sites.push(() => { sites.push(distance); return true; });
  const first = [{ itemID: 10, distance: 3_448_000 }, { itemID: 20, distance: 71 }];
  const last = [{ itemID: 20, distance: 72 }, { itemID: 99, distance: 7 }, { itemID: 10, distance: 31 }];
  assert.equal(rows.refresh(1280, first), true);
  distance = 84_000;
  assert.equal(rows.refresh(1779, last), true);
  assert.deepEqual([...readings], [[10, 3_448_000], [20, 71]]);
  assert.equal(rows.refresh(1780, last), true);
  assert.deepEqual([...readings], [[10, 31], [20, 72]]);
  assert.deepEqual(sites, [150_000, 84_000]);
  assert.equal(rows.refresh(2280, last.slice(0, 2)), false);
});

test("a retired sensor marker ends a list even without ordinary brackets", () => {
  const rows = new BracketUpdates();
  let present = true;
  rows.sites.push(() => present);
  assert.equal(rows.refresh(0, []), true);
  present = false;
  assert.equal(rows.refresh(500, []), false);
});

test("compact distances stay beside the name, wide rows use a column and neither retains stale readings", () => {
  assert.deepEqual(bracketRowText("Relay", 31, true), { label: "Relay 31 m", column: "" });
  assert.deepEqual(bracketRowText("Relay", 31, false), { label: "Relay", column: "31 m" });
  for (const metres of [0, -1, NaN, Infinity]) {
    for (const compact of [true, false]) assert.deepEqual(bracketRowText("Relay", metres, compact), { label: "Relay", column: "" });
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { Tethers } from "./tether.ts";

const guid = "effects.Tethering";
const info = { targetRadius: 500, linkBarrier: 2500 };
const fx = (ship: unknown, structure: unknown, start: unknown, data: unknown = info, name: unknown = guid) =>
  [ship, null, null, structure, null, name, false, start, true, -1, null, null, 0, data];

test("full state, repeat and repair use one protective link on each ship", () => {
  const grid = new Tethers();
  const enc = new TextEncoder();
  const data = new Map(Object.entries(info).map(([k, v]) => [enc.encode(k), v]));
  grid.hear(fx(4n, 7n, true, data, enc.encode(guid)));
  const first = grid.active.get(4);
  assert.deepEqual(first, { shipID: 4, structureID: 7, ...info });
  grid.hear(fx(4, 7, 1));
  grid.hear(fx(4, 7, true, info, "effects.TetheringRepair"));
  grid.hear(fx(4, 7, false, null, "effects.TetheringRepair"));
  grid.hear(fx(9, 7, true));
  assert.equal(grid.active.get(4), first);
  assert.equal(grid.active.size, 2);
  grid.hear(fx(9, 7, 0, null));
  assert.deepEqual([...grid.active.keys()], [4]);
});

test("a stale stop cannot drop a replacement link, while a full state clears all the old links", () => {
  const grid = new Tethers();
  grid.hear(fx(4, 7, true));
  grid.hear(fx({ type: "long", value: "4" }, 8, 1,
    { type: "object", args: { type: "dict", entries: Object.entries(info) } }));
  grid.hear(fx(4, 7, false, null));
  assert.equal(grid.active.get(4)?.structureID, 8);
  grid.reset();
  assert.equal(grid.active.size, 0);
  grid.hear(fx(4, 7, true));
  grid.hear(fx(8, 9, true));
  grid.hear(fx(5, 10, true));
  grid.prune(new Map<number | bigint, unknown>([[4n, {}], [7, {}], [8, {}], [10, {}]]));
  assert.deepEqual([...grid.active.keys()], [4]);
});

test("an incomplete effect cannot replace a valid tether", () => {
  const grid = new Tethers();
  grid.hear(fx(4, 7, true));
  for (const args of [[], fx(null, 8, 1), fx(4, 0, 1), fx(4, 4, 1), fx(4, 8, null), fx(4, 7, "false"),
    fx(4, 8, 1, null), fx(4, 8, 1, { ...info, linkBarrier: Infinity }),
    fx(4, 8, 1, { ...info, targetRadius: NaN })]) grid.hear(args);
  assert.deepEqual([...grid.active.values()], [{ shipID: 4, structureID: 7, ...info }]);
});

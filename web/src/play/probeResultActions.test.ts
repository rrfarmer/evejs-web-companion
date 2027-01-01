import { test } from "node:test";
import assert from "node:assert/strict";
import { probeResultTarget } from "./probeResultActions.ts";

const id = "CDE-712";
const pos = [50, -8, 300] as const;
const center = { x: 50, y: -8, z: 300 };

test("the probe row uses its reported solar position while multiple markers each use their own point", () => {
  const visible = [{ id, pos, data: [[40, -8, 200], [60, -8, 400]] as const }];
  assert.deepEqual(probeResultTarget(visible, id), center);
  assert.deepEqual(probeResultTarget(visible, id, 0), { x: 40, y: -8, z: 200 });
  assert.deepEqual(probeResultTarget(visible, id, 1), { x: 60, y: -8, z: 400 });
  for (const n of [-1, 0.2, 2, NaN]) assert.equal(probeResultTarget(visible, id, n), null);
});

test("the first marker of a resolved point, sphere or two-probe circle can be focused", () => {
  for (const data of [pos, 10_000, { point: pos, normal: [0, 1, 0] as const, radius: 500 }]) {
    const visible = [{ id, pos, data }];
    assert.deepEqual(probeResultTarget(visible, id, 0), center);
    assert.equal(probeResultTarget(visible, id, 1), null);
  }
});

test("a marker follows the new scan while removed, filtered or malformed positions cannot aim", () => {
  assert.equal(probeResultTarget([], id), null);
  assert.equal(probeResultTarget([{ id: "another", pos, data: pos }], id), null);
  assert.equal(probeResultTarget([{ id, pos, data: null }], id), null);
  assert.equal(probeResultTarget([{ id, pos: null, data: 100 }], id, 0), null);
  assert.equal(probeResultTarget([{ id, pos, data: [] }], id), null);
  assert.equal(probeResultTarget([{ id, pos, data: [] }], id, 0), null);
  assert.equal(probeResultTarget([{ id, pos: [0, Infinity, 0], data: 100 }], id), null);
  assert.deepEqual(probeResultTarget([{ id, pos, data: [1, 2, 3] }], id, 0), { x: 1, y: 2, z: 3 });
});

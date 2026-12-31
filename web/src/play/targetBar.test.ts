import test from "node:test";
import assert from "node:assert/strict";
import { arrangeTargetRows, miningGaugeSegments, targetBarOrigin } from "./targetBar.ts";

test("Combat View widens existing locks and restores their original order without dropping a target", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(arrangeTargetRows(ids, [], 843, 884, false), { cardWidth: 110, rows: [[1, 2, 3, 4, 5, 6, 7], [8]] });
  const view = arrangeTargetRows(ids, [], 843, 884, true);
  assert.deepEqual(view, { cardWidth: 160, rows: [[1, 2, 3, 4, 5], [6, 7, 8]] });
  const narrowed = arrangeTargetRows([2, 3, 4, 5, 6, 7, 8, 9], view.rows, 640, 650, true);
  assert.deepEqual(narrowed.rows, [[2, 3, 4], [6, 7, 8], [5, 9]]);
  assert.deepEqual(arrangeTargetRows(ids, [], 640, 400, false).rows, [[1, 2, 3, 4, 5], [6, 7, 8]]);
});

test("target rows hold their places, including an empty row above another lock", () => {
  const previous = [[1, 2, 3], [4]];
  assert.deepEqual(arrangeTargetRows([4], previous, 500, 500, true).rows, [[], [4]]);
  assert.deepEqual(arrangeTargetRows([4, 5], previous, 500, 500, true).rows, [[5], [4]]);
  assert.deepEqual(arrangeTargetRows([4, 5], previous, 240, 220, true).rows, [[4]]);
  assert.deepEqual(arrangeTargetRows([], previous, 240, 220, true).rows, []);
});

test("the gunner's first lock clears the structure controls, including after wrapping", () => {
  const item = { left: 858, top: 16, width: 566 };
  assert.deepEqual(targetBarOrigin(item, 1440, 900), { baseLeft: 597, baseTop: 16, toLeft: true, toTop: false });
  assert.deepEqual(targetBarOrigin({ ...item, reservedTop: 68 }, 1440, 900),
    { baseLeft: 597, baseTop: 68, toLeft: true, toTop: false });
  assert.equal(targetBarOrigin({ ...item, left: 390, reservedTop: 116 }, 960, 650).baseTop, 116);
  assert.equal(targetBarOrigin({ ...item, top: 140, reservedTop: 68 }, 1440, 900).baseTop, 140);
});

test("bottom and left Selected Item positions keep their own direction", () => {
  const item = { left: 50, top: 820, width: 407, reservedTop: 70 };
  assert.deepEqual(targetBarOrigin(item, 1440, 900), { baseLeft: 442, baseTop: 80, toLeft: false, toTop: true });
  assert.equal(targetBarOrigin(null, 1440, 900).baseTop, 16);
});

test("the mining gauge separates yield, residue and critical bonus from remaining ore", () => {
  const reading = {
    originalQuantity: 200,
    remainingQuantity: 100,
    extraction: { atMs: 1, yieldQuantity: 50, residueQuantity: 25, criticalQuantity: 50 },
  };
  assert.deepEqual(miningGaugeSegments(reading, true), {
    remaining: 0.5,
    segments: [
      { kind: "yield", left: 0.5, width: 0.25 },
      { kind: "residue", left: 0.75, width: 0.125 },
      { kind: "critical", left: 0.875, width: 0.125 },
    ],
  });
  assert.deepEqual(miningGaugeSegments(reading, false), { remaining: 0.5, segments: [] });
  assert.deepEqual(miningGaugeSegments({
    originalQuantity: 1000, remainingQuantity: 0,
    extraction: { atMs: 1, yieldQuantity: 1, residueQuantity: 0, criticalQuantity: 0 },
  }, true), { remaining: 0, segments: [{ kind: "yield", left: 0, width: 0.02 }] });
});

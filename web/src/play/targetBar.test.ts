import test from "node:test";
import assert from "node:assert/strict";
import { miningGaugeSegments, targetBarOrigin } from "./targetBar.ts";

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

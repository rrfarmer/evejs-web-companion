import assert from "node:assert/strict";
import test from "node:test";
import { CapacitorLayers, capacitorBlinkCell, capacitorLayout } from "./legacyCapacitor.ts";
import { overshot } from "./hudAnimation.ts";

type Ring = { columns: number; charge: number };
function setup() {
  const layers = new CapacitorLayers<Ring>();
  function at(t: number) {
    const rows: { charge: number; values: number[] }[] = [];
    layers.paint(t, (ring, alpha) => rows.push({
      charge: ring.charge,
      values: Array.from({ length: ring.columns }, (_, i) => Math.round(alpha(i) * 1000) / 1000),
    }));
    return rows;
  }
  return { layers, at };
}

test("capacitor columns follow hull capacity and the blink marks the last full cell in reverse order", () => {
  for (const absent of [null, -100, 0, 49.9, Infinity, NaN]) assert.equal(capacitorLayout(absent, .5).columns, 0);
  for (const unknown of [null, NaN, Infinity]) assert.equal(capacitorLayout(812.5, unknown).columns, 0);
  assert.equal(capacitorLayout(812.5, 0).columns, 16);
  assert.deepEqual(capacitorLayout(812.5, .501), { columns: 16, width: 12, degrees: 22.5, visible: 32, blink: 32, proportion: .5 });
  assert.deepEqual([0, .156, .994, .996, 1.2].map(n => capacitorLayout(812.5, n).blink), [null, 54, 1, null, null]);
  assert.equal(capacitorLayout(50, .5).width, 16);
  assert.equal(capacitorLayout(650, .5).width, 14);
  assert.equal(capacitorLayout(24000, .5).columns, 18);
  assert.equal(capacitorLayout(812.5, NaN).visible, 0);
});

test("the capacitor glow tracks the row, changes column and disappears at both limits", () => {
  const at = (charge: number | null) => capacitorBlinkCell(capacitorLayout(812.5, charge));
  for (const empty of [null, 0, .01, 1]) assert.equal(at(empty), null);
  assert.deepEqual(at(.02), { rotation: 337.5, top: 15, width: 7 });
  assert.deepEqual(at(.49), { rotation: 180, top: 5, width: 11 });
  assert.deepEqual(at(.50), { rotation: 180, top: 0, width: 13 });
  assert.deepEqual(at(.52), { rotation: 157.5, top: 15, width: 7 });
  assert.deepEqual(at(.99), { rotation: 0, top: 5, width: 11 });
});

test("a late capacity starts one clockwise sweep while subsequent charge changes keep its phase", () => {
  const { layers, at } = setup();
  layers.set(10, { columns: 0, charge: 0 }, 10, false);
  assert.equal(layers.animating, false);
  layers.set(10, { columns: 4, charge: 22 }, 500, false);
  assert.deepEqual(at(1499)[0]!.values, [0, 0, 0, 0]);
  assert.deepEqual(at(1700)[0]!.values, [.55, 0, 0, 0]);
  layers.set(10, { columns: 4, charge: 31 }, 1810, false);
  assert.deepEqual(at(1950), [{ charge: 31, values: [1, .55, 0, 0] }]);
  for (let frame = 2100; frame < 3250; frame += 100) at(frame);
  assert.deepEqual(at(3250)[0]!.values, [1, 1, 1, 1]);
  assert.equal(layers.animating, false);
  assert.equal(overshot(.4), 1.1);
  assert.equal(overshot(1), 1);
});

test("a replacement with the same capacity sheds the old charge with separate column delays", () => {
  const { layers, at } = setup();
  layers.set(11, { columns: 2, charge: 50 }, 0, false);
  for (let frame = 0; frame <= 4000; frame += 100) at(frame);
  const delays = [0, .8];
  layers.set(12, { columns: 2, charge: 99 }, 4100, false, () => delays.shift()!);
  assert.deepEqual(at(4150), [{ charge: 50, values: [.5, 1] }, { charge: 99, values: [0, 0] }]);
  assert.deepEqual(at(4450)[0]!.values, [0, .5]);
  assert.deepEqual(at(4600), [{ charge: 99, values: [0, 0] }]);
  assert.deepEqual(at(5300)[0]!.values, [.55, 0]);
});

test("an interrupted entry cannot flash unrevealed columns and reduced motion displays only the new hull", () => {
  const { layers, at } = setup();
  layers.set(11, { columns: 2, charge: 50 }, 0, false);
  at(1200);
  layers.set(12, { columns: 2, charge: 99 }, 1200, false, () => 0);
  assert.deepEqual(at(1250)[0]!.values, [.275, 0]);
  layers.set(13, { columns: 3, charge: 100 }, 1260, true);
  assert.equal(layers.animating, false);
  assert.deepEqual(at(1260), [{ charge: 100, values: [1, 1, 1] }]);
});

test("a blocked undock frame cannot skip every intermediate column", () => {
  const { layers, at } = setup();
  layers.set(11, { columns: 4, charge: 100 }, 0, false);
  assert.deepEqual(at(100)[0]!.values, [0, 0, 0, 0]);
  const first = at(6000)[0]!.values;
  assert.ok(first[0]! > 0 && first[0]! < 1);
  assert.deepEqual(first.slice(1), [0, 0, 0]);
  assert.deepEqual(at(9000)[0]!.values.slice(2), [0, 0]);
  for (let frame = 9100; frame <= 10500; frame += 100) at(frame);
  assert.equal(layers.animating, false);
});

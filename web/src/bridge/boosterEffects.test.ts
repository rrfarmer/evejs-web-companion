import test from "node:test";
import assert from "node:assert/strict";
import { boosterEffects, penaltyScale } from "./boosterEffects.ts";
import type { DogmaStatic } from "./dogma/location.ts";

const dose = { typeID: 15457, durationMs: 3600000, slot: 1, expiryMs: 2300000000000, sideEffectIDs: [2735] };
const modifier = (modifyingAttributeID: number) => ({ modifyingAttributeID, modifiedAttributeID: null, skillTypeID: null,
  groupID: null, operation: 6, func: "ItemModifier", domain: "shipID" });
const data: DogmaStatic = {
  attributes: {},
  types: { 15457: {
    groupID: 303, categoryID: 20, requiredSkills: [], attributes: [[554, -7.5], [1141, -20], [1143, -20]],
    effects: [2735, 2737, 5555, 132, 1185, 9999, 8888],
  } },
  effects: {
    2735: { category: 0, chanceAttributeID: 1091, modifiers: [modifier(1141), modifier(1141)] },
    2737: { category: 0, chanceAttributeID: 1089, modifiers: [modifier(1143)] },
    1185: { category: 0, chanceAttributeID: null, modifiers: [modifier(554)] },
    132: { category: 0, chanceAttributeID: null, modifiers: null },
    5555: { category: 1, chanceAttributeID: null, modifiers: null },
    9999: { category: 7, chanceAttributeID: null, modifiers: null },
  },
};

test("the effective control skill and implant scale the applied penalty, never the benefit", () => {
  assert.equal(penaltyScale(0, -5, 0), 1);
  assert.equal(penaltyScale(5, -5, 0), 0.75);
  const factor = penaltyScale(5, -5, -5);
  assert.equal(factor, 0.75 * 0.95);
  const rows = boosterEffects(data, dose, factor);
  assert.ok(Math.abs(rows[2]!.amount! - 14.25) < 1e-10);
  assert.deepEqual(rows, [
    { penalty: false, effectID: 1185, attributeID: 554, amount: 7.5 },
    { penalty: false, effectID: 9999 },
    { penalty: true, effectID: 2735, attributeID: 1141, amount: rows[2]!.amount },
  ]);
});

test("skip possible penalties without a roll, duplicate modifiers, non-passive and unwanted effects", () => {
  const rows = boosterEffects(data, { ...dose, sideEffectIDs: [] }, 1);
  assert.deepEqual(rows.map(line => line.effectID), [1185, 9999]);
  assert.deepEqual(boosterEffects(data, { ...dose, typeID: 92 }, 1), []);
});

test("report a confirmed penalty without guessing its value when the pilot modifier is unavailable", () => {
  assert.equal(penaltyScale(6, -5, 0), null);
  assert.equal(penaltyScale(3, -50, 0), null);
  assert.equal(penaltyScale(4, -5, NaN), null);
  assert.deepEqual(boosterEffects(data, dose, null).at(-1), { effectID: 2735, penalty: true, attributeID: 1141 });
});

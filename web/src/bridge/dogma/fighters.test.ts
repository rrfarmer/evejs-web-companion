import assert from "node:assert/strict";
import test from "node:test";
import { DogmaLocation, type DogmaStatic, type DogmaTypeFacts } from "./location.ts";
import { fighterFigures, totalFighterDps, type FighterAbilitySlot } from "./fighters.ts";

function fixture() {
  const type = (categoryID: number, attributes: DogmaTypeFacts["attributes"]): DogmaTypeFacts => ({
    groupID: 1, categoryID, attributes, effects: [], requiredSkills: [],
  });
  const effect = { category: 1, chanceAttributeID: null, modifiers: null };
  const data: DogmaStatic = {
    types: {
      11: type(6, []),
      12: type(87, [[2178, 2], [2177, 2000], [2171, 8], [2174, 2], [2179, 4400], [2180, 1000],
        [2226, 3], [2233, 5000], [2227, 10], [2234, 9000], [76, 40000], [564, 750], [552, 90]]),
    },
    effects: {
      6430: { ...effect, durationAttributeID: 2177, rangeAttributeID: 2179, falloffAttributeID: 2180 },
      6465: { ...effect, durationAttributeID: 2233, rangeAttributeID: 2234 },
      6435: { ...effect, rangeAttributeID: 2179 },
    },
    attributes: {},
  };
  const location = new DogmaLocation(data);
  const ship = location.loadItem("100", 11, {});
  const fighter = location.loadFighter(ship, "200", 12, 159, 6);
  const slot = (abilityID: number): FighterAbilitySlot => ({
    abilityID, cooldownSeconds: null, chargeCount: null, rearmTimeSeconds: null,
  });
  const abilities = () => [slot(1), slot(2), slot(17)];
  return { location, ship, fighter, abilities, slot };
}

test("the squadron card splits Fitting's DPS, applies live values and follows the surviving count", () => {
  const { location, ship, fighter, abilities } = fixture();
  const accurate = (it: typeof fighter, id: number) => id === 2178 ? 3 : location.value(it, id);
  const full = fighterFigures(location, fighter, 6, abilities, accurate);
  assert.deepEqual(full, {
    attacks: [
      { slot: 0, abilityID: 1, dps: 90, optimal: 4400, falloff: 1000 },
      { slot: 2, abilityID: 17, dps: 36, optimal: 9000, falloff: 0 },
    ],
    targeting: 40000, resolution: 750, signature: 90,
  });
  assert.equal(totalFighterDps(location, ship, abilities, accurate), full.attacks.reduce((sum, a) => sum + a.dps, 0));
  const partial = fighterFigures(location, fighter, 4, abilities, accurate);
  assert.deepEqual(partial.attacks.map(a => a.dps), [60, 24]);
  assert.equal(fighter.stacksize, 6);
});

test("a support ability keeps its range without inventing damage or a missing slot", () => {
  const { location, fighter, slot } = fixture();
  const result = fighterFigures(location, fighter, 2, () => [slot(2), slot(1), null], (it, id) => location.value(it, id));
  assert.deepEqual(result.attacks, [{ slot: 0, abilityID: 2, dps: 0, optimal: 4400, falloff: 0 }]);
  assert.deepEqual(fighterFigures(location, fighter, 2, () => null, () => 0).attacks, []);
});

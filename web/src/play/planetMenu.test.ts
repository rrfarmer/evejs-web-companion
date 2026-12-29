import assert from "node:assert/strict";
import test from "node:test";
import { planetDestinations } from "./planetMenu.ts";

const planetID = 40176368;
const office = { groupID: 1025, itemID: 1990000102, planetID };
const skyhook = { groupID: 4736, itemID: 1990000103, planetID };

test("orbital menu picks the linked office and Skyhook, independent of the item number", () => {
  const grid = [
    { groupID: 1106, itemID: 1_200_000_000_000 + planetID, planetID },
    { ...office, itemID: 7, planetID: planetID + 1 },
    { ...skyhook, itemID: 8, planetID: planetID + 1 },
    { ...office, itemID: 9, isMoribund: true },
    { ...skyhook, itemID: 10, isMoribund: true },
    skyhook, office,
  ];
  assert.deepEqual(planetDestinations(planetID, grid, null), { office, skyhook, moons: null });
  assert.deepEqual(planetDestinations(planetID, grid.slice(0, 5), []), { office: undefined, skyhook: undefined, moons: [] });
});

test("orbital menu follows office replacements and removals without a cached destination", () => {
  const replacement = { ...office, itemID: 1995000100 };
  assert.equal(planetDestinations(planetID, [office], []).office, office);
  assert.equal(planetDestinations(planetID, [replacement], []).office, replacement);
  assert.equal(planetDestinations(planetID, [skyhook], []).office, undefined);
  assert.equal(planetDestinations(planetID, [{ ...office, planetID: null }], []).office, undefined);
});

test("moons follow map parent and orbit index, including a warp destination without a local ball", () => {
  const moon = { itemID: planetID - 500, groupID: 8, name: "Moon 99" };
  const row = { itemID: moon.itemID, groupID: 8, orbitID: planetID, orbitIndex: 2 };
  const far = planetID + 900;
  const { moons } = planetDestinations(planetID, [moon], [
    row, { ...row, itemID: far, orbitIndex: 1 },
    { ...row, itemID: planetID + 1, orbitID: planetID + 2 },
    { ...row, itemID: planetID + 2, groupID: 15 },
    { ...row, itemID: planetID + 3, orbitIndex: null },
  ]);
  assert.deepEqual(moons, [{ itemID: far, index: 1, entity: undefined }, { itemID: moon.itemID, index: 2, entity: moon }]);
});

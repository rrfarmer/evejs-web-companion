"use strict";

// A solar system's asteroid belts from the SDE (src/systemBelts.js): the
// belt steps add these to the scene a ship on a station's grid sees.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createSystemBelts, beltName } = require("../src/systemBelts");

function sdeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "system-belts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "mapSolarSystems.jsonl"), [
    { _key: 30002784, name: { en: "Tintoh", de: "Tintoh" }, constellationID: 20000408 },
    { _key: 30000001, name: { en: "Tanoo" } },
  ].map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "mapAsteroidBelts.jsonl"), [
    { _key: 40176647, celestialIndex: 6, orbitIndex: 1, position: { x: 507437015040.0, y: -33975951360.0, z: -621859676160.0 }, radius: 95839.5, solarSystemID: 30002784, statistics: { density: 1 }, typeID: 15 },
    { _key: 40176635, celestialIndex: 3, orbitIndex: 1, position: { x: 48266158080.0, y: -3238010880.0, z: 151764049920.0 }, radius: 24968.5, solarSystemID: 30002784, typeID: 15 },
    { _key: 40000003, celestialIndex: 1, orbitIndex: 2, position: { x: 1, y: 2, z: 3 }, radius: 10, solarSystemID: 30000001, typeID: 15 },
  ].map((row) => JSON.stringify(row)).join("\n") + "\n");
  return dir;
}

test("a system's belts, named as the client names them, with their map places", async (t) => {
  const read = createSystemBelts(sdeDir(t));
  const belts = await read(30002784);
  assert.deepEqual(belts.map((belt) => belt.itemID), [40176635, 40176647]);
  assert.deepEqual(belts[0], {
    itemID: 40176635,
    name: "Tintoh III - Asteroid Belt 1",
    position: { x: 48266158080, y: -3238010880, z: 151764049920 },
    radius: 24968.5,
  });
  assert.equal(belts[1].name, "Tintoh VI - Asteroid Belt 1");
  assert.equal((await read(30000001))[0].name, "Tanoo I - Asteroid Belt 2");
});

test("a system without belts answers an empty list", async (t) => {
  const read = createSystemBelts(sdeDir(t));
  assert.deepEqual(await read(30099999), []);
});

test("an SDE that cannot be read answers null, not an empty list", async () => {
  const read = createSystemBelts(path.join(os.tmpdir(), "no-such-sde-dir-for-belts"), { onError() {} });
  assert.equal(await read(30002784), null);
});

test("belt names: roman numerals for the planet, the belt's own number", () => {
  assert.equal(beltName("Jita", 4, 1), "Jita IV - Asteroid Belt 1");
  assert.equal(beltName("Amarr", 12, 3), "Amarr XII - Asteroid Belt 3");
});

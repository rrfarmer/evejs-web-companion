import assert from "node:assert/strict";
import test from "node:test";
import { dockedSystemMap } from "./dockedSystemMap.ts";

const system = 30002187;
const station = {
  itemID: 60008494, typeID: 2502, groupID: null, orbitID: 40000004, celestialIndex: 8, orbitIndex: 1,
  position: [-10, 0, 8] as const,
};
const moon = { ...station, itemID: 40000004, typeID: 14, groupID: 8, orbitID: 40000002, position: [-7, 0, 4] as const };
const structure = {
  structureID: 100000000101, typeID: 35832, groupID: 1657, itemName: "Local HQ", solarSystemID: system,
  orbitID: 40000001, connector: false, x: -10, y: -12, z: 13, celestialIndex: null, orbitIndex: null,
};

test("the docked marker and distances use the station, including its zero coordinate", () => {
  const map = dockedSystemMap(system, station.itemID, [station, moon], [structure]);
  assert.deepEqual(map.ego, { x: -10, y: 0, z: 8 });
  assert.equal(map.byID.get(station.itemID)?.groupID, 15);
  assert.equal(map.byID.get(moon.itemID)?.orbitID, 40000002);
  assert.equal(map.distance(moon.itemID), 5);
  assert.equal(map.distance(structure.structureID), 13);
  assert.equal(map.distance(station.itemID), 0);
});

test("a structure berth resolves from the directory and excludes structures from other systems", () => {
  const map = dockedSystemMap(system, structure.structureID, [station], [
    structure, { ...structure, structureID: 100000000212, solarSystemID: system + 1 },
  ]);
  assert.deepEqual(map.ego, { x: -10, y: -12, z: 13 });
  assert.equal(map.distance(station.itemID), 13);
  assert.equal(map.celestials.length, 2);
  assert.equal(map.byID.get(structure.structureID)?.source, "Local HQ");
});

test("a missing berth leaves the location marker and distances absent", () => {
  const map = dockedSystemMap(system, station.itemID, [moon, { ...station, position: [NaN, 0, 0] }], []);
  assert.equal(map.celestials.length, 1);
  assert.equal(map.ego, null);
  assert.equal(map.distance(moon.itemID), null);
});

"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "wc-sde-system-objects-"));
const sdeDir = path.join(scratch, "sde");
process.env.EVE_LOCAL_FLIGHT = "1";
process.env.EVESHARPER_ROOT = scratch;
process.env.EVE_LOCAL_RESOURCES = "";
test.after(() => {
  const resolved = fs.realpathSync(scratch);
  assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
  assert.match(path.basename(resolved), /^wc-sde-system-objects-/);
  fs.rmSync(resolved, { recursive: true, force: true });
});

const system = 30000001;
const neighbor = 30000002;
const star = 40000001;
const planet = 40000002;
const belt = 40000003;
const moon = 40000004;
const gate = 50000001;
const station = 60000001;

fs.mkdirSync(sdeDir);
const tables = {
  mapStars: [{ _key: star, solarSystemID: system, typeID: 45041 }, { _key: 40000009, solarSystemID: neighbor, typeID: 45041 }],
  mapPlanets: [{ _key: planet, solarSystemID: system, typeID: 11, orbitID: star, celestialIndex: 1,
    position: { x: -432195568000, y: 1.25, z: 0 } }],
  mapMoons: [{ _key: moon, solarSystemID: system, typeID: 14, orbitID: planet, celestialIndex: 1, orbitIndex: 1,
    uniqueName: { de: "Benannter Mond", en: "Named moon" } }],
  mapAsteroidBelts: [{ _key: belt, solarSystemID: system, typeID: 15, orbitID: planet, celestialIndex: 1, orbitIndex: 2 }],
  mapStargates: [{ _key: gate, solarSystemID: system, typeID: 29624, destination: { solarSystemID: neighbor, stargateID: 50000002 } }],
  npcStations: [{ _key: station, solarSystemID: system, typeID: 2502, orbitID: moon, celestialIndex: 1, orbitIndex: 1,
    position: { x: 42, y: -230.75, z: 3400 } }],
};
for (const [name, rows] of Object.entries(tables)) {
  fs.writeFileSync(path.join(sdeDir, `${name}.jsonl`), rows.map(row => JSON.stringify(row)).join("\n") + "\n");
}

const { createApp } = require("../src/server");
const { createInProcessFetch } = require("../src/inProcessFetch");
const { createSdeSystemObjects } = require("../src/clientData/sdeSystemObjects");
const account = { username: "map-qa", accountID: 1, role: "0", banned: false };

function request(options = {}) {
  const app = createApp({
    eveStore: { getAccount: async () => account },
    eveGatewayClient: {},
    webAuth: { verifySessionToken: () => ({ ...account, sessionID: "map-qa" }) },
    staticData: { getType: id => id === 2502 ? { groupID: 15 } : null },
    clientBuiltData: {},
    sdeSystemObjects: createSdeSystemObjects(sdeDir),
    ...options,
  });
  const baseUrl = "http://sde-map.test";
  const fetch = createInProcessFetch(app, { baseUrl, fetch: () => assert.fail("Unexpected external request") });
  return id => fetch(new URL(`/api/client-data/system-objects/${id}`, baseUrl), {
    headers: { authorization: "Bearer fixture" },
  });
}

test("the local system map can identify a mining moon before a beacon appears on grid", async () => {
  const read = request({ clientBuiltData: {
    miningMoons: async id => {
      assert.equal(id, system);
      return new Set([moon, planet]);
    },
  } });
  const { objects } = await (await read(system)).json();
  assert.deepEqual(objects.filter(row => row.hasMiningBeacon).map(row => row.itemID), [moon]);
});

test("the system-objects API preserves map fields from the SDE without a client", async () => {
  const read = request();
  const response = await read(system);
  assert.equal(response.status, 200);
  const object = (itemID, typeID, groupID, orbitID = null, celestialIndex = null, orbitIndex = null) =>
    ({ itemID, typeID, groupID, orbitID, celestialIndex, orbitIndex });
  assert.deepEqual(await response.json(), {
    ok: true,
    available: true,
    objects: [
      object(star, 45041, 6), object(planet, 11, 7, star, 1), object(belt, 15, 9, planet, 1, 2),
      { ...object(moon, 14, 8, planet, 1, 1), name: "Named moon" },{ ...object(gate, 29624, 10), destinationID: neighbor },
      object(station, 2502, 15, moon, 1, 1),
    ],
  });
  assert.deepEqual((await (await read(neighbor)).json()).objects, [object(40000009, 45041, 6)]);
  assert.deepEqual(await (await read(30000003)).json(), { ok: true, available: true, objects: [] });
  assert.equal((await read(42)).status, 400);
});

test("the position option returns finite SDE coordinates for the docked map", async () => {
  const read = request();
  const { objects } = await (await read(`${system}?position=1`)).json();
  const coordinates = id => objects.find(row => row.itemID === id).position;
  assert.deepEqual(coordinates(star), [0, 0, 0]);
  assert.deepEqual(coordinates(planet), [-432195568000, 1.25, 0]);
  assert.deepEqual(coordinates(station), [42, -230.75, 3400]);
  assert.equal(coordinates(moon), undefined);
});

test("an available client map retains precedence and localized celestial names", async () => {
  const read = request({
    clientBuiltData: { systemObjects: () => ({ celestials: [{
      celestialID: planet, celestialNameID: 123, typeID: 11, groupID: 7, orbitID: star,
      celestialIndex: 1, orbitIndex: null,
    }], stations: [] }) },
    clientWords: { messages: ids => { assert.deepEqual(ids, [123]); return { 123: "Named planet" }; } },
  });
  const response = await read(system);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).objects.map(row => [row.itemID, row.name]), [[planet, "Named planet"]]);
});

test("an incomplete SDE remains unavailable", async () => {
  const partial = path.join(scratch, "partial");
  fs.mkdirSync(partial);
  fs.copyFileSync(path.join(sdeDir, "mapStars.jsonl"), path.join(partial, "mapStars.jsonl"));
  const read = createSdeSystemObjects(partial, { retryMs: 0 });
  assert.equal(await read(system), null);
  // Once the rest of the tables arrive, the next read finds them.
  for (const name of Object.keys(tables)) fs.copyFileSync(path.join(sdeDir, `${name}.jsonl`), path.join(partial, `${name}.jsonl`));
  assert.equal((await read(system)).celestials.length, 5);
});

test("a broken SDE table is reported once and not re-read on every request", async () => {
  const broken = path.join(scratch, "broken");
  fs.mkdirSync(broken);
  for (const name of Object.keys(tables)) fs.copyFileSync(path.join(sdeDir, `${name}.jsonl`), path.join(broken, `${name}.jsonl`));
  fs.appendFileSync(path.join(broken, "mapMoons.jsonl"), "{\"_key\": 4000");
  const errors = [];
  const read = createSdeSystemObjects(broken, { retryMs: 60_000, onError: error => errors.push(error) });
  assert.equal(await read(system), null);
  assert.equal(await read(system), null);
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof SyntaxError);
});

test("an unreadable client map falls back to the SDE", async () => {
  const read = request({ clientBuiltData: { systemObjects: () => { throw new Error("unable to open database file"); } } });
  const response = await read(neighbor);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).objects.map(row => row.itemID), [40000009]);
});

test("the SDE reader can be supplied to createApp", async () => {
  const read = request({ sdeSystemObjects: async () => ({ celestials: [], stations: [{
    stationID: station, typeID: 2502, orbitID: null, celestialIndex: null, orbitIndex: null,
  }] }) });
  assert.deepEqual((await (await read(system)).json()).objects.map(row => row.itemID), [station]);
});

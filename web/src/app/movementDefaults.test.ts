import assert from "node:assert/strict";
import test from "node:test";
import { createClientStore } from "../store/clientStore.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";
import type { JsonValue } from "../bridge/wire.ts";
import { movementDefaults, validDefaultDistance } from "./movementDefaults.ts";
import { flightBody, SOLAR_SYSTEM_ID } from "./botFixtures.ts";

function setup() {
  const store = createClientStore();
  const saved = new Map<string, string>();
  function pilot(characterID: number) {
    store.apply({ type: "character/online", character: { characterID, characterName: "Test", stationID: null, structureID: null,
      solarSystemID: SOLAR_SYSTEM_ID, corporationID: 98000000 }, station: null });
  }
  function fly(shipTypeID: number, shipID = 700) {
    const { flight } = flightBody(false) as { flight: Record<string, JsonValue> };
    store.apply({ type: "flight/status", status: decodeFlightStatus({ ...flight, shipID, shipTypeID }) });
  }
  const key = (name: string) => store.station.get().online?.characterID + "." + name;
  const defaults = () => movementDefaults(store, name => saved.get(key(name)) ?? null, (name, value) => saved.set(key(name), value));
  return { store, saved, pilot, fly, defaults };
}

test("orbit and keep follow the ship type, falling back to the pilot's most recent choice on a new type", () => {
  const { pilot, fly, defaults, saved } = setup();
  const { distance, setDistance } = defaults();
  pilot(31);
  fly(621);
  assert.equal(distance("Orbit"), 1000);
  setDistance("Orbit", 7500);
  setDistance("KeepAtRange", 1500);
  fly(601);
  assert.equal(distance("Orbit"), 7500);
  assert.equal(distance("KeepAtRange"), 1500);
  setDistance("Orbit", 5500);
  setDistance("KeepAtRange", 50);
  fly(621, 900);
  assert.equal(distance("Orbit"), 7500);
  assert.equal(distance("KeepAtRange"), 1500);
  assert.deepEqual(JSON.parse(saved.get("31.defaultTypeOrbitDist")!), { 0: 5500, 601: 5500, 621: 7500 });
  fly(16240);
  assert.equal(distance("Orbit"), 5500);
  assert.equal(distance("KeepAtRange"), 50);
  pilot(32);
  fly(601);
  assert.equal(distance("Orbit"), 1000);
  assert.equal(distance("KeepAtRange"), 1000);
  setDistance("Orbit", 20000);
  pilot(31);
  fly(601);
  assert.equal(distance("Orbit"), 5500);
  assert.equal(defaults().distance("KeepAtRange"), 50);
});

test("warp stays per pilot across hulls and updates existing subscribers through a login change", () => {
  const { store, pilot, fly, defaults, saved } = setup();
  const { distance, warpDistance, keepWarpDistance } = defaults();
  const changes: number[] = [];
  const stop = warpDistance.subscribe(value => changes.push(value));
  keepWarpDistance(50000);
  assert.equal(saved.size, 0);
  pilot(31);
  fly(621);
  keepWarpDistance(15001);
  fly(601);
  assert.equal(distance("WarpTo"), 15001);
  assert.deepEqual(JSON.parse(saved.get("31.defaultTypeWarpToDist")!), { 0: 15001 });
  store.apply({ type: "character/offline" });
  pilot(32);
  keepWarpDistance(70000);
  pilot(31);
  assert.equal(warpDistance.get(), 15001);
  stop();
  keepWarpDistance(50000);
  assert.deepEqual(changes, [0, 15001, 0, 70000, 15001]);
});

test("range dictionaries ignore broken values, preserve other hulls and stay usable without browser storage", () => {
  const { store, pilot, fly, defaults, saved } = setup();
  pilot(31);
  fly(601);
  saved.set("31.defaultTypeKeepAtRangeDist", '{"0":2000,"601":-3,"621":35000}');
  saved.set("31.defaultTypeWarpToDist", '{"0":-1,"601":5000}');
  saved.set("31.defaultTypeOrbitDist", 'unreadable');
  const { distance, setDistance } = defaults();
  assert.equal(distance("KeepAtRange"), 2000);
  assert.equal(distance("Orbit"), 1000);
  assert.equal(distance("WarpTo"), 0);
  setDistance("KeepAtRange", 10000);
  assert.deepEqual(JSON.parse(saved.get("31.defaultTypeKeepAtRangeDist")!), { 0: 10000, 601: 10000, 621: 35000 });
  const noStorage = movementDefaults(store, () => null, () => {});
  noStorage.setDistance("Orbit", 500);
  assert.equal(noStorage.distance("Orbit"), 500);
  assert.throws(() => setDistance("KeepAtRange", Infinity), /distance/);
});

test("a custom default respects the native orbit, keep and warp limits", () => {
  for (const [kind, min, max] of [["Orbit", 500, 1000000], ["KeepAtRange", 50, 1000000], ["WarpTo", 0, 100000]] as const) {
    for (const value of [min, max]) assert.equal(validDefaultDistance(kind, value), true);
    for (const value of [min - 1, min + 0.25, max + 1, null, String(min), NaN, Infinity]) assert.equal(validDefaultDistance(kind, value), false);
  }
});

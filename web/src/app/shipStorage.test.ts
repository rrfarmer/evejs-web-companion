import test from "node:test";
import assert from "node:assert/strict";
import { decodeFlightStatus } from "../bridge/flight.ts";
import { decodeSpaceSnapshot } from "../bridge/space.ts";
import { canLaunchLootShip, canScoopVessel, readSharedBay, shipInWarp, storageCandidate, storageOffer, type StorageScene } from "./shipStorage.ts";

const pilot = { characterID: 140000001, corporationID: 98000000, allianceID: 99000000,
  characterName: "Pilot", stationID: null, structureID: null, solarSystemID: 30000142 };
const location = { shipID: 9001, solarSystemID: pilot.solarSystemID, inSpace: true };
const flight = decodeFlightStatus({ ...location, shipTypeID: 601, shipGroupID: 237 });

test("a bay uses movement from the same active ship and system, with flight status for missing or blind grids", () => {
  const status = { ...flight, shipMode: "WARP" };
  const grid = decodeSpaceSnapshot({ ...location, ship: { itemID: flight.shipID, mode: "STOP" } });
  assert.equal(shipInWarp(status, grid), false);
  assert.equal(shipInWarp(null, grid), false);
  assert.equal(shipInWarp({ ...status, docked: true }, grid), false);
  for (const stale of [undefined, null, { ...grid, stateValid: false }, { ...grid, inSpace: false },
    { ...grid, shipID: 21 }, { ...grid, solarSystemID: 30002187 }, { ...grid, ship: null },
    { ...grid, ship: { ...grid.ship!, mode: null } }, { ...grid, ship: { ...grid.ship!, itemID: 21 } }]) {
    assert.equal(shipInWarp(status, stale), true);
  }
  const now = { ...grid, ship: { ...grid.ship!, mode: "WARP" } };
  assert.equal(shipInWarp(flight, now), true);
  assert.equal(shipInWarp(flight, { ...now, stateValid: false }), false);
});
const position = (x: number) => ({ x, y: 0, z: 0 });
const active = { itemID: 9001, isSelf: true, categoryID: 6, groupID: 237, ownerID: pilot.characterID,
  typeID: 601, radius: 10, position: position(0) };
const host = { itemID: 9002, categoryID: 6, groupID: 941, typeID: 28606, ownerID: 140000002, corporationID: 98000002,
  radius: 500, position: position(5509) };
const tower = { itemID: 9003, categoryID: 23, groupID: 365, typeID: 16213, radius: 200, position: position(15000) };
const array = { ...host, categoryID: 23, groupID: 363, typeID: 12235, ownerID: pilot.corporationID };
const scene = (target = host, fleet = false): StorageScene => ({
  pilot, flight, snapshot: decodeSpaceSnapshot({ ...location, entities: [active, target, tower] }),
  inFleetWith: id => fleet && id === host.ownerID,
});
const attributes = async (typeID: number, attribute: number) =>
  typeID === host.typeID && attribute === 907 ? 1 : undefined;

test("wrecks and the hangar container can launch packaged non-modular ships, ordinary cans require assembly", () => {
  const wreck = { ...host, typeID: 33489, categoryID: 2, groupID: 186 };
  const can = { ...wreck, typeID: 23, groupID: 12 };
  const hangar = { ...can, typeID: 41567 };
  const packed = { itemID: 9010, typeID: 601, categoryID: 6, groupID: 237, quantity: 2,
    flagID: 4, locationID: 9002, singleton: false };
  const assembled = { ...packed, quantity: 1, singleton: true };
  const allowed = (parent: typeof wreck, row: typeof packed, world = scene(parent)) =>
    canLaunchLootShip(world, { itemID: parent.itemID, typeID: parent.typeID, rows: [row], capacity: null, error: null }, row.itemID);
  for (const row of [packed, assembled]) {
    assert.equal(allowed(wreck, row), true);
    assert.equal(allowed(hangar, row), true);
    assert.equal(allowed(can, row), false);
    for (const flagID of [0, 5]) {
      assert.equal(allowed(wreck, { ...row, flagID }), false);
      assert.equal(allowed(hangar, { ...row, flagID }), true);
      assert.equal(allowed(can, { ...row, flagID }), row.singleton);
    }
    assert.equal(allowed(wreck, { ...row, groupID: 963 }), row.singleton);
    assert.equal(allowed(hangar, { ...row, groupID: 963 }), row.singleton);
    assert.equal(allowed({ ...can, groupID: 340 }, { ...row, flagID: 5 }), false);
  }
  for (const change of [{ locationID: 9004 }, { flagID: 90 }, { categoryID: 2 }, { itemID: 9002 },
    { itemID: 9001 }, { groupID: 0 }, { quantity: 0 }, { quantity: 2 }, { blueprintCopy: true }]) {
    assert.equal(allowed(wreck, { ...assembled, ...change }), false, JSON.stringify(change));
  }
  const world = scene(wreck);
  for (const other of [{ ...world, pilot: null }, { ...world, flight: null }, scene(host), { ...world, snapshot: null },
    { ...world, flight: { ...flight, structureID: flight.shipID } }, { ...world, flight: { ...flight, docked: true } },
    { ...world, snapshot: { ...world.snapshot!, stateValid: false } }, { ...world, snapshot: { ...world.snapshot!, shipID: 123 } },
    { ...world, snapshot: { ...world.snapshot!, solarSystemID: 30002187 } }]) {
    assert.equal(allowed(wreck, packed, other), false);
  }
});

test("scooping into a maintenance bay depends on the active service and a different live non-capsule ship", () => {
  const target = { ...host, isSelf: false };
  assert.equal(canScoopVessel(target, active.itemID, 1), true);
  for (const unavailable of [undefined, null, 0, -1]) assert.equal(canScoopVessel(target, active.itemID, unavailable), false);
  for (const other of [undefined, active, { ...target, itemID: active.itemID }, { ...target, isMoribund: true },
    { ...target, groupID: 29 }, { ...target, groupID: null }, { ...array, isSelf: false }]) {
    assert.equal(canScoopVessel(other, active.itemID, 1), false);
  }
});
const denied = async () => { throw new Error("unrelated pilot or own ship must not request grants"); };
const resolve = (data: StorageScene) => storageOffer(() => data, host.itemID, attributes, denied);

test("fleet hangars use attribute 911 and their own grants, and recheck membership after configuration arrives", async () => {
  const fleet = scene({ ...host, position: position(18000) }, true);
  const corp = scene({ ...host, corporationID: pilot.corporationID });
  const own = scene({ ...host, ownerID: pilot.characterID });
  const hasHangar = async (typeID: number, attribute: number) => {
    assert.deepEqual([typeID, attribute], [host.typeID, 911]);
    return 1;
  };
  const resolveFleet = (data: StorageScene, key: string) =>
    storageOffer(() => data, host.itemID, hasHangar, async () => ({ [key]: true }), "fleet");
  assert.equal((await resolveFleet(fleet, "FleetHangar_AllowFleetAccess"))?.kind, "fleet");
  assert.equal((await resolveFleet(corp, "FleetHangar_AllowCorpAccess"))?.kind, "fleet");
  assert.equal(await resolveFleet(corp, "SMB_AllowCorpAccess"), null);
  assert.equal(await resolveFleet(fleet, "FleetHangar_AllowCorpAccess"), null);
  assert.equal(await storageOffer(() => own, host.itemID, attributes, denied, "fleet"), null);
  assert.equal((await storageOffer(() => own, host.itemID, hasHangar, denied, "fleet"))?.kind, "fleet");
  assert.equal(storageCandidate(scene(array), array.itemID, "fleet"), null);
  let live = fleet;
  const lost = await storageOffer(() => live, host.itemID, hasHangar, async () => {
    live = scene();
    return { FleetHangar_AllowFleetAccess: true };
  }, "fleet");
  assert.equal(lost, null);
});

test("a different maintenance ship requires service access and a strict 5 km surface range", async () => {
  assert.equal(await resolve(scene()), null);
  assert.equal(await resolve(scene({ ...host, position: position(5510) }, true)), null);
  const fleet = () => scene(host, true);
  const corp = () => scene({ ...host, corporationID: pilot.corporationID });
  const allowed = async (read: () => StorageScene, key: string) =>
    (await storageOffer(read, host.itemID, attributes, async () => ({ [key]: true })))?.kind === "ship";
  assert.ok(await allowed(fleet, "SMB_AllowFleetAccess"));
  assert.ok(await allowed(corp, "SMB_AllowCorpAccess"));
  assert.ok(!await allowed(fleet, "SMB_AllowCorpAccess"));
  assert.ok(!await allowed(corp, "SMB_AllowFleetAccess"));
  assert.ok(!await allowed(fleet, "FleetHangar_AllowFleetAccess"));
  assert.equal(await resolve({ ...scene({ ...host, corporationID: 1000009 }), pilot: { ...pilot, corporationID: 1000009 } }), null);
  assert.equal(await storageOffer(fleet, host.itemID, async () => 0, denied), null);
});

test("own maintenance bay bypasses range and grants but never a ship, pod, structure or grid mismatch", async () => {
  const own = scene({ ...host, ownerID: pilot.characterID, position: position(20000) });
  assert.equal((await resolve(own))?.destinationID, 9002);
  assert.equal(storageCandidate(own, 9001), null);
  for (const change of [{ shipID: 9002 }, { shipIsCapsule: true }, { shipGroupID: 29 },
    { structureID: 9001 }, { docked: true }, { solarSystemID: 30000140 }]) {
    assert.equal(await resolve({ ...own, flight: { ...flight, ...change } }), null);
  }
  assert.equal(await resolve({ ...own, snapshot: null }), null);
  assert.equal(await resolve({ ...own, pilot: null }), null);
});

test("an anchored array admits owners and allies, including inside the linked tower's shield", async () => {
  assert.equal((await resolve(scene(array)))?.kind, "array");
  assert.equal(await resolve(scene({ ...array, ownerID: 98000002 })), null);
  const ally = { ...array, ownerID: 98000002, allianceID: pilot.allianceID };
  assert.ok(await resolve(scene(ally)));
  const free = { ...array, isFree: true };
  assert.equal(await resolve(scene(free)), null);
  const remote = { ...array, position: position(9000), controlTowerID: 9003 };
  assert.equal(await resolve(scene(remote)), null);
  for (const radius of [15000, 15001]) {
    const result = await storageOffer(() => scene(remote), host.itemID, async (type, key) => {
      assert.deepEqual([type, key], [tower.typeID, 680]);
      return radius;
    }, denied);
    assert.equal(!!result, radius > 15000);
  }
});

test("a slow ship configuration never transfers permission across a change of owner, fleet or pilot", async () => {
  for (const next of [scene(), scene({ ...host, ownerID: pilot.characterID }),
    { ...scene(host, true), pilot: { ...pilot, characterID: 140000003 } }]) {
    let now = scene(host, true);
    const offer = await storageOffer(() => now, host.itemID, attributes, async id => {
      assert.equal(id, 9002);
      now = next;
      return { SMB_AllowFleetAccess: true };
    });
    assert.equal(offer, null);
  }
});

test("opening a bay differs from storing at the configuration boundary and the control tower shield", async () => {
  const far = scene({ ...host, position: position(5510) }, true);
  const allow = async () => ({ SMB_AllowFleetAccess: true });
  assert.equal(await storageOffer(() => far, host.itemID, attributes, allow), null);
  assert.ok(await storageOffer(() => far, host.itemID, attributes, allow, "open"));
  const near = scene(array);
  assert.ok(await resolve(near));
  assert.equal(await storageOffer(() => near, host.itemID, attributes, denied, "open"), null);
  const linked = { ...array, controlTowerID: tower.itemID };
  for (const radius of [15000, 15001]) {
    const open = await storageOffer(() => scene(linked), host.itemID, async () => radius, denied, "open");
    assert.equal(!!open, radius > 15000);
  }
});

test("an array asks for flag None and discards unrelated cargo without requesting a ship's bay capacity", async () => {
  const offer = await resolve(scene(array));
  assert.ok(offer);
  const row = { itemID: 9111, locationID: array.itemID, flagID: 0, typeID: 601, categoryID: 6, quantity: -1 };
  const container = await readSharedBay(offer, async (...args) => {
    assert.deepEqual(args, ["invbroker", "List", [], { flag: 0 }, array.itemID]);
    return { type: "list", items: [row, { ...row, itemID: 9112, flagID: 90, typeID: 602 }] };
  }, async ids => {
    assert.deepEqual(ids, [601]);
    return {};
  }, async () => { throw new Error("unexpected dogma request"); });
  assert.deepEqual(container.rows.map(r => [r.itemID, r.volume]), [[9111, null]]);
  assert.equal(container.capacity, null);
  await assert.rejects(readSharedBay(offer, async () => null, async () => ({}), async () => 0), /could not be read/);
});

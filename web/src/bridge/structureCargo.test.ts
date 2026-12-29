import { test } from "node:test";
import assert from "node:assert/strict";
import type { InventoryItemRow } from "../store/types.ts";
import type { Ask } from "./ask.ts";
import type { JsonValue } from "./wire.ts";
import {
  changeStructureCargo, fittedFighterCapacity, readStructureCargo, structureBayAccepts, structureBayVolume, structurePlaces, type StructureCargo,
} from "./structureCargo.ts";

const station = 1990001011, corp = 98000001, pilot = 140000002;
const fuel: InventoryItemRow = { itemID: 121, typeID: 4051, groupID: 1136, categoryID: 4, quantity: 10, singleton: false,
  flagID: 4, locationID: station, ownerID: pilot, volume: 5 };
const ammo = { ...fuel, itemID: 123, typeID: 215, groupID: 85, categoryID: 8, volume: 0.0025 };
const core = { ...fuel, itemID: 124, typeID: 56201, groupID: 4086, categoryID: 66, quantity: 1 };
const fighters = { ...fuel, itemID: 125, typeID: 23059, groupID: 1652, categoryID: 87, quantity: 2 };
const blocks = { ...fuel, itemID: 126, flagID: 172, ownerID: corp, quantity: 3 };
const cargo: StructureCargo = { structureID: station, typeID: 35832, ownerID: corp, pilotID: pilot,
  fighterCapacity: 12000, rows: [fuel, blocks, ammo, core, fighters] };

function recording() {
  const sent: Parameters<Ask>[] = [];
  const act: Ask = async (...args) => { sent.push(args); return null; };
  return { act, sent };
}

const self: JsonValue = { type: "packedrow", fields: { itemID: station, typeID: 35832, ownerID: corp } };
const read = (ask: Ask, current = () => {}) => readStructureCargo({
  ask, current, capacity: async () => cargo.fighterCapacity, volumes: async () => ({ 4051: 5 }),
}, station, pilot);

test("a dockable structure has a core, ammo and fuel, and a fighter bay only when the hull has capacity", () => {
  assert.deepEqual(structurePlaces(0), [4, 5, 172, 180]);
  assert.deepEqual(structurePlaces(12000), [4, 5, 158, 172, 180]);
  assert.equal(structureBayAccepts(5, ammo), true);
  assert.equal(structureBayAccepts(158, fighters), true);
  assert.equal(structureBayAccepts(172, fuel), true);
  assert.equal(structureBayAccepts(180, core), true);
  assert.equal(structureBayAccepts(180, fuel), false);
});

test("occupied bay volume includes each stack and stays unknown when volume is missing", () => {
  assert.equal(structureBayVolume([]), 0);
  assert.equal(structureBayVolume([{ ...fighters, volume: 2000 }, { ...fighters, volume: 2000, quantity: 123 }]), 250000);
  assert.equal(structureBayVolume([fighters, { ...fighters, volume: null }]), null);
  assert.equal(structureBayVolume([{ ...fighters, volume: NaN }]), null);
});

test("fighter bay volume uses the active gunner's applied attribute and preserves a real zero", () => {
  const gunner = { activeShipID: station, shipAttributes: { 2055: 250000 } };
  assert.equal(fittedFighterCapacity(station, gunner), 250000);
  assert.equal(fittedFighterCapacity(station + 1, gunner), null);
  assert.equal(fittedFighterCapacity(station, { activeShipID: station }), null);
  assert.equal(fittedFighterCapacity(station, { ...gunner, shipAttributes: { 2055: 0 } }), 0);
  assert.equal(fittedFighterCapacity(station, { ...gunner, shipAttributes: { 2055: NaN } }), null);
});

test("lists are bound to the same structure and filtered by owner, location and flag", async () => {
  const seen: number[] = [];
  const result = await read(async (service, method, args, kwargs, of) => {
    assert.equal(service, "invbroker"); assert.equal(of, station); assert.deepEqual(args, []);
    if (method === "GetSelfInvItem") return self;
    assert.equal(method, "List"); seen.push(Number(kwargs?.flag));
    return { type: "list", items: [fuel, blocks, { ...blocks, itemID: 127, ownerID: pilot },
      { ...blocks, itemID: 128, locationID: station + 1 }, { ...fuel, itemID: 129, ownerID: corp },
      { ...fighters, itemID: 130, flagID: 159, ownerID: corp }].map(row => ({ type: "packedrow", fields: { ...row } })) };
  });
  assert.deepEqual(seen, [4, 5, 158, 172, 180]);
  assert.deepEqual(result.rows.map(r => [r.itemID, r.volume]), [[121, 5], [126, 5]]);
  assert.equal(result.ownerID, corp);
});

test("missing identities, malformed inventories and a released control seat cannot look like an empty bay", async () => {
  await assert.rejects(read(async () => null), /identify/);
  await assert.rejects(read(async (_, method) => method === "GetSelfInvItem" ? self : null), /read/);
  let attached = true;
  await assert.rejects(read(async (_, method) => {
    if (method === "GetSelfInvItem") return self;
    attached = false;
    return { type: "list", items: [] };
  }, () => { if (!attached) throw new Error("released"); }), /released/);
});

test("fuel transfers, split and merge bind both directions to the structure using flags 172 and 4", async () => {
  const { act, sent } = recording();
  await changeStructureCargo(act, cargo, { kind: "move", rows: [fuel], to: 172, quantity: 7 });
  await changeStructureCargo(act, cargo, { kind: "move", rows: [blocks], to: 4 });
  await changeStructureCargo(act, cargo, { kind: "move", rows: [blocks], to: 172, quantity: 1 });
  await changeStructureCargo(act, cargo, { kind: "move", rows: [blocks], to: 4, mergeInto: fuel.itemID, quantity: 2 });
  await changeStructureCargo(act, cargo, { kind: "stack", flag: 172 });
  assert.deepEqual(sent, [
    ["invbroker", "Add", [121, station], { qty: 7, flag: 172 }, station],
    ["invbroker", "Add", [126, station], { qty: 3, flag: 4 }, station],
    ["invbroker", "Add", [126, station], { qty: 1, flag: 172 }, station],
    ["invbroker", "MultiMerge", [[[126, 121, 2]], station], null, station],
    ["invbroker", "StackAll", [172], null, station],
  ]);
});

test("charge, fighter and single core placements use their own bay flags", async () => {
  const { act, sent } = recording();
  const ammo2 = { ...ammo, itemID: 128, quantity: 1 };
  await changeStructureCargo(act, { ...cargo, rows: [...cargo.rows, ammo2] }, { kind: "move", rows: [ammo, ammo2], to: 5 });
  await changeStructureCargo(act, cargo, { kind: "move", rows: [fighters], to: 158 });
  await changeStructureCargo(act, cargo, { kind: "move", rows: [core], to: 180 });
  assert.deepEqual(sent, [
    ["invbroker", "MultiAdd", [[128, 123], station], { flag: 5 }, station],
    ["invbroker", "Add", [125, station], { qty: 2, flag: 158 }, station],
    ["invbroker", "Add", [124, station], { qty: 1, flag: 180 }, station],
  ]);
});

test("reject wrong types, stale selections, absent bays, invalid counts and removal of an installed core without a write", async () => {
  const { act, sent } = recording();
  const move = (row: InventoryItemRow, quantity?: number) =>
    changeStructureCargo(act, cargo, { kind: "move", rows: [row], to: 172, quantity });
  for (const row of [ammo, { ...fuel, quantity: 9 }, { ...fuel, ownerID: corp }, { ...fuel, flagID: 5 }]) await assert.rejects(move(row));
  for (const n of [0, 0.5, -1, 11]) await assert.rejects(move(fuel, n));
  await assert.rejects(changeStructureCargo(act, cargo, { kind: "move", rows: [fuel, fuel], to: 172 }));
  await assert.rejects(changeStructureCargo(act, { ...cargo, fighterCapacity: 0 }, { kind: "move", rows: [fighters], to: 158 }));
  const installed = { ...core, itemID: 500, ownerID: corp, flagID: 180 };
  const occupied = { ...cargo, rows: [...cargo.rows, installed] };
  await assert.rejects(changeStructureCargo(act, occupied, { kind: "move", rows: [core], to: 180 }));
  await assert.rejects(changeStructureCargo(act, occupied, { kind: "move", rows: [installed], to: 4 }));
  assert.deepEqual(sent, []);
});

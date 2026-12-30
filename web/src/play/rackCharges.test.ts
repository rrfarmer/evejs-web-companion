import test from "node:test";
import assert from "node:assert/strict";
import { cargoModule, rackOrigin, rackInventoryDrop, rackChargePortion, rackChargeStacks, rackDestination } from "../bridge/rackCharges.ts";
import { reloadRefreshes } from "../app/reloadRefreshes.ts";
import type { InventoryItemRow } from "../store/types.ts";

const shipID = 1990000000, pilot = 140000001;
const row = (itemID: number, typeID: number, quantity: number, categoryID = 8, flagID: number | null = 143): InventoryItemRow => ({
  itemID, typeID, groupID: 83, categoryID, quantity, singleton: quantity < 0, flagID, locationID: shipID,
});

test("a second reload cannot delay the first, simultaneous rounds share a refresh and ship changes clear it", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const times: number[] = [];
  const refresh = reloadRefreshes(async () => times.push(Date.now()));
  refresh.start(10000);
  refresh.start(1000);
  refresh.start(1000);
  t.mock.timers.tick(1749);
  assert.deepEqual(times, []);
  t.mock.timers.tick(1);
  assert.deepEqual(times, [2750]);
  t.mock.timers.tick(9000);
  assert.deepEqual(times, [2750, 11750]);
  refresh.start(0);
  refresh.clear();
  t.mock.timers.tick(2000);
  assert.deepEqual(times, [2750, 11750]);
});

test("the rack takes an inventory selection and a known hold, never a free-standing type icon", () => {
  const items = [{ itemID: 11, typeID: 185 }];
  const good = JSON.stringify(items);
  for (const source of [{ kind: "cargo" }, { kind: "shipBay", bay: "ammo" }, { kind: "structureBay", structureID: shipID, flag: 5 }]) {
    assert.deepEqual(rackInventoryDrop(good, JSON.stringify(source)), { items, source });
  }
  for (const source of [{ kind: "copied" }, { kind: "structureBay", structureID: shipID, flag: 158 },
      { kind: "shipBay", bay: "arbitrary" }, { kind: "shipBay", bay: "__proto__" }]) {
    assert.equal(rackInventoryDrop(good, JSON.stringify(source)), null);
  }
  for (const bad of ["", "[", "[]", "[null]", "{}", JSON.stringify([...items, ...items]),
      JSON.stringify([{ typeID: 185 }]), JSON.stringify([{ itemID: -1, typeID: 185 }])]) {
    assert.equal(rackInventoryDrop(bad, '{"kind":"cargo"}'), null);
  }
});

test("an empty slot considers only the leading cargo row and validates it against the active ship", () => {
  const ammo = row(1, 185, 7, 8, 5), module = row(2, 484, 1, 7, 5);
  const selection = [module, ammo], hold = [ammo, module];
  assert.equal(cargoModule(selection, hold, shipID), 2);
  assert.equal(cargoModule(hold, hold, shipID), null);
  assert.equal(cargoModule([], hold, shipID), null);
  assert.equal(cargoModule(selection, hold, shipID + 1), null);
  assert.equal(cargoModule(selection, [{ ...module, flagID: 143 }], shipID), null);
  assert.equal(cargoModule(selection, [{ ...module, typeID: 485 }], shipID), null);
  assert.equal(cargoModule(selection, [{ ...module, quantity: 0 }], shipID), null);
  const structureModule = row(3, 47323, -1, 66, 5);
  assert.equal(cargoModule([structureModule], [structureModule], shipID), 3);
});

test("a ship cannot load from the station in space and gunners cannot use a previous control seat", () => {
  assert.equal(rackOrigin({ kind: "hangar" }, shipID, false), null);
  assert.equal(rackOrigin({ kind: "cargo" }, shipID, true), null);
  assert.deepEqual(rackOrigin({ kind: "shipBay", bay: "ammo" }, shipID, false), { key: "ammo", flag: 143 });
  const source = { kind: "structureBay" as const, structureID: shipID, flag: 5 as const };
  assert.equal(rackOrigin(source, shipID + 1, true), null);
  assert.deepEqual(rackOrigin(source, shipID, true), { key: "structure", flag: 5 });
});

test("a mixed drag takes just the first charge type and uses the current hold read", () => {
  const rows = [row(1, 34, 100, 4), row(2, 178, 9), row(3, 185, 57), row(4, 185, 7)];
  const items = [rows[0]!, rows[3]!, rows[1]!, rows[2]!];
  const found = rackChargeStacks(items, rows, shipID, 143);
  assert.deepEqual(found.map(r => r.itemID), [4, 3]);
  assert.deepEqual(rackChargeStacks(items, rows.slice(0, 3), shipID, 143), []);
  assert.deepEqual(rackChargeStacks(items, rows, shipID, 5), []);
  assert.deepEqual(rackChargeStacks(items, rows, shipID + 1, 143), []);
  assert.deepEqual(rackChargeStacks([{ itemID: 2, typeID: 185 }], rows, shipID, 143), []);
  const used = row(7, 230, -1, 8, null);
  assert.equal(rackChargeStacks([used], [used], shipID, 143)[0]?.quantity, 1);
});

test("a Shift drop starts with smaller stacks and splits only the last partial donor", () => {
  const rows = [row(1, 185, 36), row(2, 185, 12), row(3, 185, 17)];
  assert.deepEqual(rackChargePortion(rows, 8), { ids: [], split: { itemID: 2, quantity: 8 } });
  assert.deepEqual(rackChargePortion(rows, 32), { ids: [2, 3], split: { itemID: 1, quantity: 3 } });
  assert.deepEqual(rackChargePortion(rows, 65), { ids: [2, 3, 1], split: null });
  for (const q of [-1, 0, .5, 66, NaN]) assert.equal(rackChargePortion(rows, q), null);
  assert.deepEqual(rows.map(r => r.quantity), [36, 12, 17]);
});

test("only flag cruisers default to a specialized ammo hold, structures name the owning corporation's cargo", () => {
  assert.deepEqual(rackDestination(shipID, pilot, 28, null), { ammoHold: false, destination: [shipID, pilot, 5] });
  assert.deepEqual(rackDestination(shipID, pilot, 1972, null), { ammoHold: true, destination: [shipID, pilot, 143] });
  assert.deepEqual(rackDestination(shipID, pilot, 1657, 98000001), { ammoHold: true, destination: [shipID, 98000001, 5] });
});

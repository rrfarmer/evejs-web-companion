import assert from "node:assert/strict";
import test from "node:test";
import { ammoMenu } from "../bridge/ammoMenu.ts";
import type { DogmaStatic } from "../bridge/dogma/location.ts";
import type { FittingSlot } from "../store/types.ts";
import { offlineActivation, weaponTray } from "./weaponTray.ts";
import { rackHeatControl, slotHeatState } from "./legacyHeat.ts";

const gun = (itemID: number, typeID = 561, online = true, groupID = 74): FittingSlot => ({
  family: "high", index: itemID - 1, module: { itemID, typeID, online, groupID, charge: null },
});

test("group-all needs a pair of matching, online high-slot weapons", () => {
  const tray = weaponTray({});
  for (const slots of [[], [gun(1)], [gun(1), gun(2, 562)], [gun(1), gun(2, 561, false)],
    [gun(1, 1, true, 999), gun(2, 1, true, 999)], [gun(1), { ...gun(2), family: "mid" as const }]]) {
    assert.equal(tray.canGroup(slots), null);
  }
  assert.equal(tray.canGroup([gun(1), gun(2)]), true);
  assert.equal(tray.size(1), 1);
});

test("a linked bank exposes only its master and unlinks even when the master is fitted last", () => {
  const tray = weaponTray({ 3: [1, 2] });
  const slots = [gun(1), gun(2, 561, false), gun(3), gun(4, 562)];
  assert.equal(tray.canGroup(slots), false);
  const visible = slots.map(s => s.module!.itemID).filter(id => !tray.isMember(id));
  assert.deepEqual(visible, [3, 4]);
  assert.deepEqual(visible.map(tray.size), [3, 1]);
  assert.equal(weaponTray({}).canGroup(slots), true);
});

test("an offline or missing member disables the whole bank and the worst damage stays visible", () => {
  const tray = weaponTray({ 3: [1, 2] });
  const master = gun(3).module!;
  const guns = [gun(1), gun(2), gun(3)];
  const values = { 1: 0.6, 2: 0.18, 3: 0.4, 4: 1 };
  assert.deepEqual(tray.condition(master, guns, values, new Set()), { online: true, damage: 0.6, bankOverloaded: false });
  assert.deepEqual(tray.condition(master, [gun(1), gun(2, 561, false), gun(3)], values, new Set()), { online: false, damage: 0.6, bankOverloaded: false });
  assert.deepEqual(tray.condition(master, guns.slice(1), values, new Set()), { online: false, damage: 0.6, bankOverloaded: false });
  assert.deepEqual(tray.condition(gun(3, 561, false).module!, guns, {}, new Set()), { online: false, damage: 0, bankOverloaded: false });
  assert.deepEqual(tray.condition(master, guns, { 2: 1 }, new Set()), { online: false, damage: 1, bankOverloaded: false });
  assert.deepEqual(tray.condition(master, guns, {}, new Set()), { online: true, damage: 0, bankOverloaded: false });
});

test("burnout alone disables the affected module before the offline flag arrives", () => {
  const tray = weaponTray({});
  const slots = [gun(1), gun(2)];
  const damage = { 1: 1, 2: 0.18 };
  assert.deepEqual(tray.condition(slots[0]!.module!, slots, damage, new Set()), { online: false, damage: 1, bankOverloaded: null });
  assert.deepEqual(tray.condition(slots[1]!.module!, slots, damage, new Set()), { online: true, damage: 0.18, bankOverloaded: null });
});

test("rack heat stays controllable after either linked gun burns out, but the trigger remains disabled", () => {
  const tray = weaponTray({ 1: [2] });
  const slots = [gun(1), gun(2)];
  for (const failed of [1, 2]) {
    const other = failed === 1 ? 2 : 1;
    for (const hot of [true, false]) {
      const damage = { [failed]: 1, [other]: 0.79875 };
      const condition = tray.condition(slots[0]!.module!, slots, damage, new Set(hot ? [other] : []));
      const button = { itemID: 1, index: 0, overloadable: true, ...condition };
      assert.equal(slotHeatState(button), "Disabled");
      assert.deepEqual(rackHeatControl([button]), { activationID: 1, active: hot });
      assert.equal(tray.canGroup(slots, damage), null);
    }
  }
});

test("both weapons burn out together, repair in station and return online one at a time", () => {
  const tray = weaponTray({ 1: [2] });
  const read = (slots: FittingSlot[], damage: Record<number, number>) => ({
    itemID: 1, index: 0, overloadable: true, groupSize: tray.size(1),
    ...tray.condition(slots[0]!.module!, slots, damage, new Set([1, 2])),
  });
  const ruined = { 1: 1, 2: 1 };
  const offline = [gun(1, 561, false), gun(2, 561, false)];
  // The damage update and the fitting update can arrive in either order.
  for (const state of [read([gun(1), gun(2)], ruined), read(offline, {}), read(offline, ruined)]) {
    assert.equal(slotHeatState(state), "Disabled");
    assert.deepEqual(rackHeatControl([state]), { activationID: null, active: false });
    assert.equal(offlineActivation(state, false)?.dialog, "ClickOffllineGroup");
    assert.equal(offlineActivation(state, true), null);
  }
  assert.equal(read(offline, ruined).damage, 1);
  assert.equal(tray.canGroup(offline, ruined), null);
  const repaired = read(offline, {});
  assert.equal(repaired.damage, 0);
  assert.equal(repaired.online, false);
  const one = read([gun(1), offline[1]!], {});
  assert.equal(offlineActivation(one, false)?.dialog, "ClickOffllineGroup");
  assert.equal(offlineActivation({ online: false }, false)?.dialog, "ClickOffllineModule");
  const ready = read([gun(1), gun(2)], {});
  assert.equal(ready.groupSize, 2);
  assert.equal(offlineActivation(ready, false), null);
  assert.equal(tray.canGroup([gun(1), gun(2)]), false);
});

test("a split heat state leaves the rack off until all working members are hot", () => {
  const tray = weaponTray({ 1: [2, 3] });
  const slots = [gun(1), gun(2), gun(3)];
  const button = (hot: number[]) => ({ itemID: 1, index: 0, overloadable: true,
    ...tray.condition(slots[0]!.module!, slots, {}, new Set(hot)) });
  assert.equal(rackHeatControl([button([1, 2])]).active, false);
  assert.equal(rackHeatControl([button([1, 2, 3])]).active, true);
  assert.equal(rackHeatControl([{ ...button([1, 2, 3]), overloadable: false }]).activationID, null);
});

test("group-all remains available for a split type, but each different type gets its own bank", () => {
  const guns = [gun(1), gun(2), gun(3), gun(4)];
  assert.equal(weaponTray({ 1: [2], 3: [4] }).canGroup(guns), true);
  assert.equal(weaponTray({ 1: [2, 3] }).canGroup(guns), true);
  assert.equal(weaponTray({ 1: [2], 3: [4] }).canGroup([gun(1), gun(2), gun(3, 562), gun(4, 562)]), false);
});

test("the ammunition menu needs at least one compatible charge for each gun in the bank", () => {
  const data: DogmaStatic = {
    effects: {}, attributes: {},
    types: {
      561: { attributes: [[604, 85], [128, 1]], effects: [], groupID: 74, categoryID: 7, requiredSkills: [] },
      221: { attributes: [[128, 1]], effects: [], groupID: 85, categoryID: 8, requiredSkills: [] },
    },
  };
  const choices = (bankCount: number, stacksize: number) => ammoMenu(data, {
    moduleTypeID: 561, charge: null, usedChargeTypeID: null, reloading: false, bankCount,
    module: { maxRange: null, falloff: null },
    cargo: [{ itemID: 4, typeID: 221, groupID: 85, stacksize, singleton: false }],
    usable: () => true, nameOf: () => "Plutonium Charge S",
  }).map(e => e.kind);
  assert.deepEqual(choices(weaponTray({}).size(1), 1), ["load"]);
  assert.deepEqual(choices(weaponTray({ 1: [2] }).size(1), 1), []);
  assert.deepEqual(choices(weaponTray({ 1: [2] }).size(1), 2), ["load"]);
});

test("ammo lines align up to two leading damage types and name the current unload destination", () => {
  const data: DogmaStatic = {
    effects: {}, attributes: {},
    types: {
      484: { attributes: [[604, 83], [128, 1], [38, 1]], effects: [], groupID: 55, categoryID: 7, requiredSkills: [] },
      185: { attributes: [[128, 1], [161, .01], [114, 8], [117, 1], [116, 3]], effects: [], groupID: 83, categoryID: 8, requiredSkills: [] },
      178: { attributes: [[128, 1], [161, .01], [117, 4], [118, 4]], effects: [], groupID: 83, categoryID: 8, requiredSkills: [] },
      179: { attributes: [[128, 1], [161, .01], [116, 5], [118, 0]], effects: [], groupID: 83, categoryID: 8, requiredSkills: [] },
    },
  };
  const menu = (ammoHold: boolean, reloading = false) => ammoMenu(data, {
    moduleTypeID: 484, charge: { typeID: 185, quantity: 5, rangeMultiplier: null, falloffMultiplier: null },
    usedChargeTypeID: 185, reloading, bankCount: 1, ammoHold,
    module: { maxRange: null, falloff: null },
    cargo: [185, 178, 179].map(typeID => ({ itemID: typeID + 1, typeID, groupID: 83, stacksize: 10, singleton: false })),
    usable: () => true, nameOf: String,
  });
  const lines = menu(true);
  const icons = lines.flatMap(line => line.kind === "load" ? [line.damageAttributes] : []);
  assert.deepEqual(icons, [[114, 116], [118, 117], [116, null]]);
  assert.equal(lines.find(line => line.kind === "unload")?.label, "UI/Inflight/ModuleRacks/UnloadToAmmoHold");
  assert.equal(menu(false).find(line => line.kind === "unload")?.label, "UI/Inflight/ModuleRacks/UnloadToCargo");
  assert.equal(menu(true, true).some(line => line.kind === "unload"), false);
});

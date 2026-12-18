// The module browser's filters and its order (fittingHardware.ts), against what the client's browser lists.

import test from "node:test";
import assert from "node:assert/strict";

import type { DogmaTypeFacts } from "../bridge/dogma/location.ts";
import { DEFAULT_MODULE_FILTERS, fittingWindowWidth } from "./fittingPanels.ts";
import {
  decodeFittingModuleType, hardwareShown, hardwareSlot, sampleTypes, shipTakes, sortedGroups, typeOrder, typesUnder, type HardwareGroup, type HardwareShip,
} from "./fittingHardware.ts";

const facts = (over: Partial<DogmaTypeFacts>): DogmaTypeFacts =>
  ({ groupID: 1, categoryID: 7, attributes: [], effects: [], ...over }) as unknown as DogmaTypeFacts;
const LOW = 11, HIGH = 12, MID = 13, RIG = 2663, SUBSYSTEM = 3772, LAUNCHER = 40, TURRET = 42;
/** A frigate: 2 low, 3 mid, 3 high (2 turrets, no launcher), 3 small rigs, no drones. */
const frigate: HardwareShip = {
  typeID: 601, modular: false,
  facts: facts({ groupID: 25, categoryID: 6, attributes: [[12, 2], [13, 3], [14, 3], [102, 2], [101, 0], [1137, 3], [1547, 1], [283, 0]] }),
};

test("a module's slot is its effect's, a drone's and a charge's their category's", () => {
  assert.equal(hardwareSlot(facts({ effects: [LOW] })), "low");
  assert.equal(hardwareSlot(facts({ effects: [MID] })), "mid");
  assert.equal(hardwareSlot(facts({ effects: [TURRET, HIGH] })), "high");
  assert.equal(hardwareSlot(facts({ effects: [RIG] })), "rig");
  assert.equal(hardwareSlot(facts({ effects: [SUBSYSTEM] })), "subsystem");
  assert.equal(hardwareSlot(facts({ categoryID: 18 })), "drone");
  assert.equal(hardwareSlot(facts({ categoryID: 8 })), "charge");
  assert.equal(hardwareSlot(facts({})), null);
});

test("the ship takes only what it has a place for", () => {
  assert.equal(shipTakes(frigate, facts({ effects: [HIGH, TURRET] })), true);
  assert.equal(shipTakes(frigate, facts({ effects: [HIGH, LAUNCHER] })), false, "no launcher hardpoint");
  assert.equal(shipTakes(frigate, facts({ effects: [RIG], attributes: [[1547, 1]] })), true);
  assert.equal(shipTakes(frigate, facts({ effects: [RIG], attributes: [[1547, 2]] })), false, "a medium rig");
  assert.equal(shipTakes(frigate, facts({ categoryID: 18 })), false, "no drone bay");
  assert.equal(shipTakes(frigate, facts({ effects: [SUBSYSTEM] })), false);
  assert.equal(shipTakes(frigate, facts({ effects: [LOW], fitsShipGroups: [26] })), false, "another group's module");
  assert.equal(shipTakes(frigate, facts({ effects: [LOW], fitsShipGroups: [26], fitsShipTypes: [601] })), true);
});

test("a capital module is too big for a smaller hull, not for a capital one", () => {
  const plate = facts({ effects: [LOW], attributes: [[161, 4000]] });
  assert.equal(shipTakes(frigate, plate), false);
  assert.equal(shipTakes({ ...frigate, facts: facts({ ...frigate.facts, groupID: 485 }) }, plate), true, "a dreadnought");
});

test("the filters: slots, skills, and what is left of the ship", () => {
  const module = facts({ effects: [MID], attributes: [[50, 20], [30, 5]] });
  const all = { ...DEFAULT_MODULE_FILTERS, ship: false };
  assert.equal(hardwareShown(module, all, null, null, null), true);
  assert.equal(hardwareShown(module, { ...all, low: true }, null, null, null), false);
  assert.equal(hardwareShown(module, { ...all, low: true, mid: true }, null, null, null), true);
  assert.equal(hardwareShown(facts({ effects: [SUBSYSTEM] }), { ...all, rig: true }, null, null, null), true);
  assert.equal(hardwareShown(module, { ...all, skills: true }, null, null, false), false);
  assert.equal(hardwareShown(module, { ...all, skills: true }, null, null, null), true, "the skills are not read yet");
  assert.equal(hardwareShown(module, { ...all, resources: true }, null, { cpu: 19, power: 9, calibration: 0 }, null), false);
  assert.equal(hardwareShown(module, { ...all, resources: true }, null, { cpu: 20, power: 9, calibration: 0 }, null), true);
});

test("groups of groups stand before those of types, and a group is judged by a few of its types", () => {
  const types = (...ids: number[]) => ids.map((typeID) => ({ typeID, name: `type ${typeID}` })) as unknown as HardwareGroup["types"];
  const group = (name: string, own: HardwareGroup["types"], groups: HardwareGroup[] = []): HardwareGroup => ({ id: 1, name, icon: null, groups, types: own });
  const plates = group("Armor Plates", types(1, 2, 3, 4, 5)), hull = group("Hull", types(), [plates]);
  assert.deepEqual(sortedGroups([plates, hull, group("Alpha", types(9))]).map((g) => g.name), ["Hull", "Alpha", "Armor Plates"]);
  assert.deepEqual(sampleTypes([hull]), [1, 3, 5]);
  assert.deepEqual(typesUnder(hull).map((t) => t.typeID), [1, 2, 3, 4, 5]);
});

test("the plain module stands first, then its variations, then Tech II", () => {
  assert.equal(typeOrder(facts({ attributes: [[422, 1], [633, 0]] })), 0);
  assert.equal(typeOrder(facts({ attributes: [[422, 1], [633, 3]] })), 1);
  assert.equal(typeOrder(facts({ attributes: [[422, 2], [633, 5]] })), 2);
});

test("a dragged module is its type alone", () => {
  assert.equal(decodeFittingModuleType("0"), null);
  assert.equal(decodeFittingModuleType("not a type"), null);
});

test("the window is as wide as its open panels (GetWindowWidth)", () => {
  assert.equal(fittingWindowWidth({ left: "browser", right: true }), 1392);
  assert.equal(fittingWindowWidth({ left: "", right: true }), 992);
  assert.equal(fittingWindowWidth({ left: "", right: false }), 712);
});

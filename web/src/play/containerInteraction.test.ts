import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { SpaceComponents } from "../space/deployables.ts";
import { activateCargoTarget, FITTING_SERVICE_LABEL, arrayRangeTypes, gridInventory, primaryInventory, selectedCargo, spaceServices } from "./containerInteraction.ts";
import { objectMenu, radialCommand } from "./spaceRadialActions.ts";

const authority = { kind: "container", typeID: 85362, groupID: 306 };
const wreck = { kind: "wreck", typeID: 26557, groupID: 186 };
const mission = { kind: "container", typeID: 19580, groupID: 952 };
const trader = { kind: "container", typeID: 34502, groupID: 952 };
const gate = { kind: "stargate", typeID: 16, groupID: 10 };

test("Selected Item offers the native cargo entry and disables it while the pilot warps", () => {
  assert.equal(selectedCargo(authority, false), "enabled");
  assert.equal(selectedCargo(wreck, false), "enabled");
  assert.equal(selectedCargo(mission, false), "enabled");
  assert.equal(selectedCargo(authority, true), "disabled");
  assert.equal(selectedCargo(trader, false), "disabled");
  assert.equal(selectedCargo(gate, false), "hidden");
});

test("double-click opens nearby loot, approaches mission containers and aligns at warp distance", () => {
  assert.equal(activateCargoTarget(authority, 149_999), "open");
  assert.equal(activateCargoTarget(authority, 150_000), "align");
  assert.equal(activateCargoTarget(wreck, 2_500), "open");
  assert.equal(activateCargoTarget(mission, 2_400), "approach");
  assert.equal(activateCargoTarget(mission, 150_000), "align");
  assert.equal(activateCargoTarget(gate, 2_400), "approach");
});

const depot = { kind: "deployable", typeID: 33474, groupID: 1246, ownerID: 123, componentActive: true };
const components: SpaceComponents = {
  deploy: new Map(), activate: new Set([33474, 33477]),
  cargoBay: new Map([[33474, [2500, false]], [33477, [2500, true]], [75932, [2500, true]]]),
  fitting: new Map([[33474, 3000]]), scoop: new Set([33474]),
};
const pilot = { flying: true, ownerID: 123, warping: false, distance: 3000 };

test("a depot keeps its radial positions during activation and only gives its pilot access", () => {
  const waiting = { cargoSlot: true, fittingSlot: true, scoopSlot: true, canOpen: false, canFit: false };
  assert.deepEqual(spaceServices({ ...depot, componentActive: false }, components, pilot), waiting);
  assert.deepEqual(spaceServices({ ...depot, componentActive: undefined }, components, pilot), waiting);
  assert.deepEqual(spaceServices(depot, components, { ...pilot, ownerID: 456 }), waiting);
  assert.deepEqual(spaceServices(depot, components, { ...pilot, flying: false }), waiting);
  assert.deepEqual(spaceServices(depot, components, pilot), { ...waiting, canOpen: true, canFit: true });
});

test("depot fitting rechecks the exact service radius, reinforcement and removal", () => {
  for (const distance of [3000.1, Infinity, -1, NaN]) {
    const actions = spaceServices(depot, components, { ...pilot, distance });
    assert.equal(actions.canOpen, true);
    assert.equal(actions.canFit, false);
  }
  assert.equal(spaceServices({ ...depot, isMoribund: true }, components, pilot).canFit, false);
  for (const state of [[true, 123], { type: "tuple", items: [1, 123] }]) {
    const slim = new Map([["component_reinforce", state]]);
    assert.equal(spaceServices(depot, components, { ...pilot, slim }).canFit, false);
  }
  const slim = new Map([["component_reinforce", [false, null]]]);
  assert.equal(spaceServices(depot, components, { ...pilot, slim }).canFit, true);
});

test("public bays, construction sites and traders use distinct paths", () => {
  const publicBay = { ...depot, ownerID: 456, typeID: 33477 };
  assert.equal(spaceServices(publicBay, components, pilot).canOpen, true);
  assert.equal(spaceServices({ ...publicBay, componentActive: false }, components, pilot).canOpen, false);
  const slim = new Map([["component_underConstruction_progress", 0]]);
  for (const target of [trader, { ...publicBay, typeID: 75932 }]) {
    const state = spaceServices(target, components, target === trader ? pilot : { ...pilot, slim });
    assert.equal(state.cargoSlot, false);
    assert.equal(state.canOpen, false);
  }
});

test("warp and structure control disable the cargo command for cans and wrecks", () => {
  for (const e of [authority, wreck, mission]) {
    assert.equal(spaceServices(e, components, pilot).canOpen, true);
    assert.equal(spaceServices(e, components, { ...pilot, warping: true }).canOpen, false);
    assert.equal(spaceServices(e, components, { ...pilot, flying: false }).canOpen, false);
  }
});

test("the open wheel drops a fitting command if the pilot leaves range before release", () => {
  let distance = 3000, opens = 0;
  const menu = () => objectMenu(spaceServices(depot, components, { ...pilot, distance }).canFit
    ? [{ path: FITTING_SERVICE_LABEL, label: "Use Fitting Service", run: () => { opens++; } }] : []);
  const wheel = () => radialCommand(menu(), menu)(FITTING_SERVICE_LABEL, "Use Fitting Service", "");
  const available = wheel();
  available.run?.();
  assert.equal(opens, 1);
  distance++;
  available.run?.();
  assert.equal(opens, 1);
  assert.equal(wheel().disabled, true);
});

const gridItem = (itemID: number, x: number, other: Partial<Parameters<typeof gridInventory>[0][number]> = {}) => ({
  ...depot, itemID, isSelf: false, name: null, position: { x, y: 0, z: 0 }, radius: 10, categoryID: 22, ...other,
});
const own = gridItem(1, 0, { isSelf: true, radius: 90 });

test("the grid contributes owned and public bays without opening them, then removable cans in opening order", () => {
  const grid = [own, gridItem(2, 2600, { kind: null }), gridItem(3, 45, { ownerID: 66 }),
    gridItem(4, 2600.01, { typeID: 33477, ownerID: 66 }), gridItem(5, 2500, wreck), gridItem(6, 45, authority)];
  assert.deepEqual(gridInventory(grid, components, 123, []).map(t => t.entity.itemID), [2, 4]);
  assert.deepEqual(gridInventory(grid, components, 123, [2, 3, 6, 20, 5, 6]).map(t =>
    [t.entity.itemID, t.removable, t.inRange]), [[2, false, true], [4, false, false], [6, true, true], [5, true, true]]);
  assert.deepEqual(gridInventory(grid, components, null, []).map(t => t.entity.itemID), [4]);
});

test("maintenance ships enter the temporary tree only when opened, and still observe transfer range", () => {
  const host = gridItem(2, 2600, { kind: "ship", typeID: 28606, categoryID: 6, groupID: 941 });
  assert.deepEqual(gridInventory([own, host], components, 123, []), []);
  const open = gridInventory([own, host], components, 123, [2]);
  assert.deepEqual(open.map(t => [t.entity.itemID, t.removable, t.inRange]), [[2, true, true]]);
  const far = { ...host, position: { x: 2601, y: 0, z: 0 } };
  assert.equal(gridInventory([own, far], components, 123, [2])[0]?.inRange, false);
  assert.deepEqual(gridInventory([own, { ...host, isMoribund: true }], components, 123, [2]), []);
});

test("an array in the tree uses its operational distance or the associated tower's shield", () => {
  const array = gridItem(2, 4200, { typeID: 12235, groupID: 363, categoryID: 23, controlTowerID: 3 });
  const tower = gridItem(3, 18000, { typeID: 16213, groupID: 365, categoryID: 23 });
  const grid = [own, array, tower];
  assert.equal(arrayRangeTypes(grid, []), "");
  assert.equal(arrayRangeTypes(grid, [2]), "12235,16213");
  const check = (distance: number, radius: number) =>
    gridInventory(grid, components, 123, [2], { 12235: { 715: distance }, 16213: { 680: radius } })[0]?.inRange;
  assert.equal(check(4100, 0), true);
  assert.equal(check(4099, 18000), false);
  assert.equal(check(4099, 18001), true);
});

test("a bay stays in the tree during activation but movement and missing geometry restrict access", () => {
  const waiting = gridItem(2, 250, { componentActive: false });
  const active = gridItem(2, 250);
  const entries = (target: typeof active) => gridInventory([own, target], components, 123, []);
  assert.equal(entries(waiting)[0]?.inRange, false);
  assert.equal(entries(active)[0]?.surface, 150);
  assert.equal(entries(active)[0]?.inRange, true);
  assert.equal(entries({ ...active, geometryAvailable: false })[0]?.inRange, false);
  assert.equal(gridInventory([active], components, 123, [2])[0]?.inRange, false);
  assert.deepEqual(entries({ ...active, isMoribund: true }), []);
  assert.deepEqual(gridInventory([own], components, 123, [2]), []);
});

test("opening from space respects the tree setting while an explicit separate window survives Shift release", () => {
  assert.equal(primaryInventory(true, false), true);
  assert.equal(primaryInventory(false, false), false);
  assert.equal(primaryInventory(true, true), false);
  assert.equal(primaryInventory(true, false, "secondary"), false);
  assert.equal(primaryInventory(true, true, "primary"), true);
});

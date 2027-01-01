import test from "node:test";
import assert from "node:assert/strict";
import type { FighterPanel } from "../bridge/fighterControls.ts";
import { slotKey, type AbilityState } from "../bridge/fighterAbilities.ts";
import { fighterDistance, watchFighterMotion, fighterDashes, fighterReading, fighterGeometry, fighterRackPlan, fighterPosition, sameTube, squadronOnGrid, tubeProgress } from "./legacyFighters.ts";
import { fighterDropItem } from "../ui/fighterTubeDrop.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "../ui/droneGroups.ts";

const shipID = 1990000520;
const stock = [{ itemID: shipID + 1, typeID: 23059, quantity: 4 }, { itemID: shipID + 8, typeID: 23059, quantity: 6 }] as const;
const fighterBay = { kind: "shipBay", bay: "fighter" };
function drag(from: unknown, items: unknown) {
  return { getData: (type: string) => {
    if (type === INV_FROM_DRAG_TYPE) return JSON.stringify(from);
    if (type === INV_ITEMS_DRAG_TYPE) return JSON.stringify(items);
    return "";
  } };
}

test("a tube uses the first selected bay stack and never substitutes a later row", () => {
  const panel = { shipID, stock, structure: false };
  assert.equal(fighterDropItem(panel, drag(fighterBay, [...stock].reverse())), stock[1].itemID);
  for (const first of [null, { ...stock[0], itemID: 8 }, { ...stock[0], typeID: 40346 }, { itemID: String(stock[0].itemID), typeID: 23059 }]) {
    assert.equal(fighterDropItem(panel, drag(fighterBay, [first, stock[1]])), null);
  }
  assert.equal(fighterDropItem({ ...panel, stock: null }, drag(fighterBay, stock)), null);
  assert.equal(fighterDropItem(panel, drag(fighterBay, [])), null);
  assert.equal(fighterDropItem(panel, { getData: () => "{" }), null);
});

test("carrier and structure tubes accept inventory only from the controlled fighter bay", () => {
  const panel = { shipID, stock, structure: true };
  const bay = { kind: "structureBay", structureID: shipID, flag: 158 };
  assert.equal(fighterDropItem(panel, drag(bay, stock)), stock[0].itemID);
  assert.equal(fighterDropItem({ ...panel, structure: false }, drag(bay, stock)), null);
  for (const from of [fighterBay, { ...bay, flag: 5 }, { ...bay, structureID: shipID + 2 }, null]) {
    assert.equal(fighterDropItem(panel, drag(from, stock)), null);
  }
  assert.equal(fighterDropItem({ ...panel, structure: false }, drag({ ...fighterBay, bay: "drone" }, stock)), null);
});

test("the loading ring follows simulation time and can resume in the middle of refuelling", () => {
  const period = [1000, 6000] as const;
  assert.equal(tubeProgress(period, 0), null);
  assert.equal(tubeProgress(period, 500), 0);
  assert.equal(tubeProgress(period, 2250), 0.25);
  assert.equal(tubeProgress(period, 3500), 0.5);
  assert.equal(tubeProgress(period, 7000), 1);
  assert.equal(tubeProgress([4000, 4000], 3000), null);
  assert.equal(tubeProgress(undefined, 2000), null);
});

test("a tray follows the gauges, flips vertically and shrinks only when needed", () => {
  const screen = { w: 1440, h: 900 };
  const attach = { top: false, compass: false, offset: 0 };
  const regular = fighterGeometry(3, screen, attach, null);
  assert.deepEqual(regular, { x: 804, y: 624, width: 298, height: 266, scale: 1 });
  assert.deepEqual(fighterGeometry(3, screen, { top: true, compass: true, offset: -21 }, { x: 10, y: 11 }),
    { ...regular, x: 799, y: 10 });
  const small = fighterGeometry(5, { w: 900, h: 500 }, attach, null);
  assert.ok(small.scale < 1 && small.x + small.width * small.scale <= 900 && small.y >= 0);
});

test("detached location is kept inside the desktop and ignores damaged preferences", () => {
  const screen = { w: 1440, h: 900 };
  const initial = fighterGeometry(2, screen, null, null);
  assert.deepEqual(initial, { x: 720, y: 390, width: 212, height: 266, scale: 1 });
  for (const raw of [null, "bad", "[]", "null", '{"x":1,"y":"4"}']) assert.equal(fighterPosition(raw), null);
  const where = fighterPosition('{"x":-8,"y":1400}');
  assert.deepEqual(fighterGeometry(2, screen, null, where), { ...initial, x: 0, y: 634 });
});

test("each fighter starts on velocity and keeps its own three-second samples while another tube changes", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first: string[] = [], second: string[] = [];
  let movement = { speed: 1432.8, distance: 1830 };
  const endFirst = watchFighterMotion(() => movement, text => first.push(text));
  t.mock.timers.tick(2000);
  const endSecond = watchFighterMotion(() => movement, text => second.push(text));
  movement = { speed: 3100.5, distance: 12543 };
  t.mock.timers.tick(999);
  assert.deepEqual(first, ["1,432 m/s"]);
  t.mock.timers.tick(1);
  assert.deepEqual(first, ["1,432 m/s", "12 km"]);
  assert.deepEqual(second, ["1,432 m/s"]);
  movement = { speed: 978, distance: 1710.9 };
  t.mock.timers.tick(2000);
  assert.deepEqual(second, ["1,432 m/s", "1,710 m"]);
  endSecond();
  t.mock.timers.tick(3000);
  assert.deepEqual(first, ["1,432 m/s", "12 km", "978 m/s"]);
  assert.equal(second.length, 2);
  endFirst();
});

test("a delayed fighter sample still stays visible for three seconds", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const values: string[] = [];
  const stop = watchFighterMotion(() => ({ speed: 20, distance: 54 }), text => values.push(text));
  t.mock.timers.tick(3900);
  t.mock.timers.tick(2999);
  assert.deepEqual(values, ["20 m/s", "54 m"]);
  t.mock.timers.tick(1);
  stop();
  assert.deepEqual(values, ["20 m/s", "54 m", "20 m/s"]);
});

test("missing fighter positions show Unknown without resetting the next sample", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let seen = false;
  const values: string[] = [];
  const stop = watchFighterMotion(() => seen ? { speed: 24, distance: -31 } : null, text => values.push(text));
  seen = true;
  t.mock.timers.tick(3000);
  stop();
  assert.deepEqual(values, ["Unknown", "0 m"]);
  assert.equal(fighterDistance(9999.9), "9,999 m");
  assert.equal(fighterDistance(10_000), "10 km");
  assert.equal(fighterDistance(149_597_870_700), "1.0 AU");
});

test("a survivor inherits the flight's position but never its dead wingmate's health reading", () => {
  const live = { shield: .044, distance: 1817, speed: 0, damageTick: 104 };
  const critical = fighterReading(6, live);
  assert.equal(critical?.shield, .044);
  const loss = fighterReading(5, { ...live, distance: 1818 }, critical);
  assert.equal(loss?.distance, 1818);
  assert.equal(loss?.shield, null);
  assert.equal(fighterReading(5, live, loss)?.shield, null);
  const survivor = fighterReading(5, { ...live, damageTick: 105, shield: .918 }, loss);
  assert.equal(survivor?.shield, .918);
  assert.equal(fighterReading(5, { ...live, damageTick: 106, shield: 0 }, survivor)?.shield, 0);
  assert.equal(fighterReading(5, null, survivor), null);
  assert.equal(fighterReading(6, live)?.shield, .044);
});

test("each fighter has a dash, with a damage band on the last live fighter only", () => {
  for (const [shield, color] of [[0, "#cc0000"], [.33, "#ff9900"], [.67, "#fff200"], [.99, "#d4ebff"]] as const) {
    const dashes = fighterDashes(2, 3, true, shield);
    assert.deepEqual(dashes.map(d => d.color), ["#d4ebff", color, "#000"]);
    assert.ok(dashes[0]!.start > 138 && dashes[2]!.start + dashes[2]!.span < 403);
  }
  assert.equal(fighterDashes(1, undefined, false, .1)[0]!.color, "#78bf42");
  assert.deepEqual(fighterDashes(0, undefined, true, null), []);
});

function fixture(): FighterPanel {
  const slot = { abilityID: 7, targetMode: "itemTargeted" as const, cooldownSeconds: null, chargeCount: null, rearmTimeSeconds: null };
  return {
    shipID: 8, inSpace: true, structure: false, stock: null, selected: new Set([11, 12, 13, 14]), shipSelected: false,
    slots: new Map([[1, [slot]], [2, [{ ...slot, abilityID: 9, targetMode: "untargeted" }]]]),
    tubes: [11, 12, 13, 14].map((itemID, i) => ({
      flag: 159 + i, task: i === 3 ? "READY" : "INSPACE",
      squadron: { itemID, tubeFlagID: 159 + i, typeID: i === 2 ? 2 : 1, squadronSize: 4 },
    })),
    incoming: [],
    abilities: new Map([11, 12, 13].map(id => [slotKey(id, 0), { cycle: null, charges: null, pending: null, cooldown: null }])),
    loading: false, busy: false, error: null, warning: null,
  };
}

test("a tray command needs the current carrier and a matching live fighter on its grid", () => {
  const t = fixture().tubes[0]!;
  const fighter = { itemID: 11, typeID: 1, categoryID: 87 };
  const grid = { ship: { itemID: 8 }, entities: [fighter] };
  for (const task of ["INSPACE", "LANDING", "RECALLING"] as const) {
    assert.equal(squadronOnGrid(8, { ...t, task }, grid), true);
  }
  for (const task of ["READY", "REFUELLING", "LAUNCHING", "EMPTY"] as const) {
    assert.equal(squadronOnGrid(8, { ...t, task }, grid), false);
  }
  assert.equal(squadronOnGrid(8, { ...t, squadron: null }, grid), false);
  assert.equal(squadronOnGrid(9, t, grid), false);
  assert.equal(squadronOnGrid(8, t, null), false);
  assert.equal(squadronOnGrid(8, t, { ...grid, ship: null }), false);
  for (const diff of [{ itemID: 12 }, { typeID: 7 }, { categoryID: 6 }, { isMoribund: true }]) {
    assert.equal(squadronOnGrid(8, t, { ...grid, entities: [{ ...fighter, ...diff }] }), false);
  }
});

test("a fighter menu follows its assignment through damage and expires on release, landing or ship changes", () => {
  const p = fixture(), tube = p.tubes[0]!;
  const before = tube.squadron!;
  const same = (change: Partial<FighterPanel>) => sameTube({ ...p, ...change }, 8, tube);
  assert.ok(same({ tubes: [{ ...tube, squadron: { ...before, squadronSize: 3 } }] }));
  assert.ok(!same({ tubes: [{ ...tube, squadron: { ...before, itemID: 19 } }] }));
  assert.ok(!same({ tubes: [{ ...tube, task: "LANDING" }] }));
  assert.ok(!same({ tubes: [] }));
  assert.ok(!same({ shipID: 9 }));
  assert.ok(!same({ inSpace: false }));
  const empty = { ...tube, task: "EMPTY" as const, squadron: null };
  assert.ok(sameTube({ ...p, tubes: [empty] }, 8, empty));
  assert.ok(!sameTube(p, 8, empty));
});

test("a mixed propulsion key sends the Firbolg drives and Siren afterburner together", () => {
  const p = fixture();
  const drive = { ...p.slots.get(2)![0]!, abilityID: 4 };
  const slots = new Map([[1, [drive]], [2, [{ ...drive, abilityID: 9 }]]]);
  const plan = fighterRackPlan({ ...p, slots }, false, "high", 0, null, 100);
  assert.equal(plan.stop, false);
  assert.deepEqual(plan.groups.map(g => g.map(use => use.id)), [[11, 12, 13]]);
});

test("stopping a mixed slot uses one targetless command, leaving cooling fighters alone", () => {
  const p = fixture();
  const abilities = new Map([...p.abilities].map(([key, state]) => [key, key === slotKey(12, 0)
    ? { ...state, cooldown: [80, 180] as const }
    : { ...state, cycle: { start: 50, duration: 110 } }]));
  const plan = fighterRackPlan({ ...p, abilities }, false, "high", 0, null, 100);
  assert.equal(plan.stop, true);
  assert.deepEqual(plan.groups.map(g => g.map(use => use.id)), [[13, 11]]);
});

test("an aimed key keeps point, self and locked targets separate and skips a missing slot", () => {
  const p = fixture();
  const slots = new Map(p.slots);
  slots.set(3, [{ ...slots.get(1)![0]!, abilityID: 5, targetMode: "pointTargeted" }]);
  const tubes = p.tubes.map((t, i) => i === 1 ? { ...t, squadron: { ...t.squadron!, typeID: 3 } } : t);
  const plan = () => fighterRackPlan({ ...p, slots, tubes }, false, "high", 0, null, 0);
  assert.deepEqual(plan().groups.map(g => g.map(use => use.id)), [[13], [11], [12]]);
  slots.set(2, [null]);
  assert.deepEqual(plan().groups.map(g => g.map(use => use.id)), [[11], [12]]);
});

const bombPanel = () => {
  const p = fixture();
  const slots = new Map(p.slots);
  const rack = slots.get(1)![0]!;
  slots.set(1, [{ ...rack, abilityID: 7, displayNameID: 513544, targetMode: "pointTargeted", disallowInHighSec: true, disallowInLowSec: true }]);
  slots.set(2, [{ ...rack, abilityID: 34, targetMode: "itemTargeted" }]);
  return { ...p, slots };
};

test("a restricted bomb cannot open a point picker or block the light squadron's rocket", () => {
  const p = bombPanel();
  const orders = (security: number, group = p.selected) =>
    fighterRackPlan({ ...p, selected: group }, false, "high", 0, null, 100, security).groups.map(g => g.map(x => x.id));
  assert.deepEqual(orders(0.9, new Set([11, 12])), []);
  assert.deepEqual(orders(0.9), [[13]]);
  assert.deepEqual(orders(0.3), [[13]]);
  assert.deepEqual(orders(0), [[13], [11, 12]]);
});

test("a blocked key reports the fighter and the security band once, only if there is no other order", () => {
  const p = bombPanel(), selected = new Set([11, 12]);
  const forKey = (security: number, family: "high" | "mid" = "high") =>
    fighterRackPlan({ ...p, selected }, false, family, 0, null, 100, security);
  assert.deepEqual(forKey(.45).blocked, {
    dialog: "CannotActivateAbilityDisallowedInHighSec", fighterTypeID: 1, abilityNameID: 513544,
  });
  assert.equal(forKey(.435).blocked?.dialog, "CannotActivateAbilityDisallowedInLowSec");
  assert.equal(forKey(.045).blocked, null);
  assert.equal(forKey(.9, "mid").blocked, null);
  assert.equal(fighterRackPlan(p, false, "high", 0, null, 100, .9).blocked, null);
  assert.equal(fighterRackPlan({ ...p, selected, shipSelected: true }, true, "high", 0, false, 100, .9).blocked, null);
});

test("restricted idle fighters do not strand an active ability, and stopping never needs permission to start", () => {
  const p = bombPanel();
  const abilities = new Map(p.abilities);
  const active = { ...abilities.get(slotKey(13, 0))!, cycle: { start: 90, duration: 120 } };
  abilities.set(slotKey(13, 0), active);
  const plan = () => fighterRackPlan({ ...p, abilities }, false, "high", 0, null, 100, .9);
  assert.equal(plan().stop, true);
  assert.deepEqual(plan().groups.map(g => g.map(x => x.id)), [[13]]);
  abilities.set(slotKey(11, 0), active);
  assert.deepEqual(plan().groups.map(g => g.map(x => x.id)), [[13, 11]]);
});

test("a pending start counts as active for the group but receives no duplicate or premature stop", () => {
  const p = fixture();
  const abilities = new Map(p.abilities);
  const row = abilities.get(slotKey(11, 0))!;
  abilities.set(slotKey(11, 0), { ...row, cycle: { start: 10, duration: 150 } });
  abilities.set(slotKey(12, 0), { ...row, pending: { kind: "start" } });
  const plan = () => fighterRackPlan({ ...p, abilities }, false, "high", 0, null, 100);
  assert.deepEqual(plan().groups.map(g => g.map(x => x.id)), [[13]]);
  abilities.set(slotKey(13, 0), { ...row, cooldown: [40, 180] });
  assert.equal(plan().stop, true);
  assert.deepEqual(plan().groups.map(g => g.map(x => x.id)), [[11]]);
});

test("the attached fighter rack takes the key and groups selected deployed fighters by target mode", () => {
  const p = fixture();
  const plan = fighterRackPlan(p, false, "high", 0, false, 100);
  assert.deepEqual(plan.groups.map(g => g.map(use => use.id)), [[13], [11, 12]]);
  assert.equal(plan.stop, false);
  assert.equal(plan.module, false);
  assert.equal(fighterRackPlan(p, false, "mid", 0, false, 100).groups.length, 0);
  assert.equal(fighterRackPlan(p, false, "low", 0, false, 100).module, false);
  assert.equal(fighterRackPlan(p, false, "high", 7, false, 100).groups.length, 0);
});

test("a detached tray gives the ship the key only when selected or no deployed fighter is selected", () => {
  const p = fixture();
  const plan = (state: FighterPanel, module: boolean) => fighterRackPlan(state, true, "high", 0, module, 100);
  assert.equal(plan(p, false).module, false);
  assert.equal(plan({ ...p, selected: new Set([14]) }, false).module, true);
  assert.equal(plan({ ...p, shipSelected: true }, false).module, true);
  assert.equal(plan({ ...p, shipSelected: true }, true).module, false);
  const idle: AbilityState = { cycle: null, pending: null, charges: 1, cooldown: null };
  const active = { ...idle, cooldown: [30, 180] as const, cycle: { start: 50, duration: 110 } };
  const abilities = new Map<string, AbilityState>([[slotKey(11, 0), active],
    [slotKey(12, 0), { ...idle, cooldown: [10, 180] }], [slotKey(13, 0), { ...active, pending: { kind: "stop" } }]]);
  const selected = { ...p, shipSelected: true, abilities };
  assert.deepEqual(plan(selected, true).groups.map(g => g.map(use => use.id)), [[11]]);
  assert.equal(plan(selected, false).groups.length, 0);
  assert.equal(plan(selected, true).module, true);
  assert.equal(plan(selected, true).stop, true);
  abilities.set(slotKey(12, 0), { ...idle, charges: 0 });
  assert.deepEqual(plan(selected, true).groups, []);
  abilities.set(slotKey(12, 0), idle);
  assert.deepEqual(plan(selected, true).groups.map(g => g.map(use => use.id)), [[12]]);
});

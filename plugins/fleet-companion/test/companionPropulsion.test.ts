import test from "node:test";
import assert from "node:assert/strict";

import { freshLadderMemory, type CompanionLadderMemory, type FleetCompanionObservation } from "../lib/fleetCompanionLoop.ts";
import {
  KEEP_UP_LIGHT_BEHIND_M,
  KEEP_UP_STAND_DOWN_SPEED_SHARE,
  KEEP_UP_STOP_BEHIND_M,
  keepUpWithCommander,
  TRAVEL_PROPS_CAP_LIGHT_AT,
  TRAVEL_PROPS_CAP_STOP_BELOW,
  travelCapAllows,
  missileRatsOnGrid,
  orbitingAgainstMissiles,
  propsBecause,
  propsOnThisGrid,
  propsWanted,
} from "../lib/companionPropulsion.ts";
import type { PropulsionModule } from "../../../web/src/nav/propulsion.ts";
import { SHORT_RAT, TYPE_SHORT_RAT, companionObs, fightGrid } from "./fightFixtures.test-util.ts";

const AB: PropulsionModule = { itemID: 11, typeID: 90000910, kind: "afterburner" };
const MWD: PropulsionModule = { itemID: 12, typeID: 90000911, kind: "microwarpdrive" };
const UNKNOWN: PropulsionModule = { itemID: 13, typeID: 90000912, kind: null };
const TYPE_MISSILE = 604;
const MISSILE = { ...SHORT_RAT, missile: true };

function grid(
  typeIDs: readonly number[],
  facts: FleetCompanionObservation["ratCombatByTypeID"],
  hostileOnGrid: boolean | null = true,
): FleetCompanionObservation {
  return companionObs({
    snapshot: fightGrid({ rats: typeIDs.map((typeID, i) => ({ itemID: 200100 + i, typeID, x: 5_000 })) }),
    ratCombatByTypeID: facts,
    hostileOnGrid,
  });
}

const FACTS = { [TYPE_SHORT_RAT]: SHORT_RAT, [TYPE_MISSILE]: MISSILE };

test("propsBecause: the chat word first, rung 8's hold next, travel only without one", () => {
  const base = { held: null, ownHold: false, closing: false, missileOrbit: false, travel: false };
  assert.equal(propsBecause({ ...base, held: true }), "held-on");
  assert.equal(propsBecause({ ...base, held: false, closing: true, travel: true }), "held-off");
  assert.equal(propsBecause({ ...base, ownHold: true, closing: true, missileOrbit: true }), "closing");
  assert.equal(propsBecause({ ...base, ownHold: true, missileOrbit: true }), "missile-orbit");
  assert.equal(propsBecause({ ...base, ownHold: true, travel: true }), "none", "travel is not asked under rung 8's order");
  assert.equal(propsBecause({ ...base, travel: true }), "travel");
  assert.equal(propsBecause(base), "none");
  assert.deepEqual(
    (["held-on", "held-off", "closing", "missile-orbit", "travel", "falling-behind", "outpaced", "caught-up", "cap-saved", "none"] as const)
      .map(propsWanted),
    [true, false, true, true, true, true, true, false, false, false],
  );
});

test("propsBecause: keep-up and the travel capacitor are asked of travel only, and never beat the chat word or closing", () => {
  const travel = { held: null, ownHold: false, closing: false, missileOrbit: false, travel: true };
  assert.equal(propsBecause({ ...travel, keepUp: "falling-behind" }), "falling-behind");
  assert.equal(propsBecause({ ...travel, keepUp: "outpaced" }), "outpaced");
  assert.equal(propsBecause({ ...travel, keepUp: "keeping-up" }), "caught-up");
  assert.equal(propsBecause({ ...travel, keepUp: "unknown" }), "caught-up");
  assert.equal(propsBecause({ ...travel, keepUp: "falling-behind", travelCap: false }), "cap-saved");
  assert.equal(propsBecause({ ...travel, travelCap: false }), "cap-saved", "any travel, not only the formation");
  assert.equal(propsBecause({ ...travel, keepUp: "keeping-up", travelCap: false }), "caught-up", "not wanted at all comes first");
  assert.equal(propsBecause({ ...travel, held: true, keepUp: "keeping-up", travelCap: false }), "held-on");
  assert.equal(propsBecause({ ...travel, held: false, keepUp: "outpaced" }), "held-off");
  assert.equal(propsBecause({ ...travel, closing: true, travelCap: false }), "closing");
  assert.equal(propsBecause({ ...travel, ownHold: true, missileOrbit: true, travelCap: false }), "missile-orbit");
  assert.equal(propsBecause({ ...travel, travel: false, keepUp: "falling-behind" }), "none");
  // Aligning beats every automatic cause, and only the chat word beats it.
  assert.equal(propsBecause({ ...travel, aligning: true, closing: true, keepUp: "outpaced" }), "aligning");
  assert.equal(propsBecause({ ...travel, aligning: true, held: true }), "held-on");
  assert.equal(propsBecause({ ...travel, aligning: true, held: false }), "held-off");
  assert.equal(propsWanted("aligning"), false);
});

test("keepUpWithCommander: the gap lights past 5 km and stands down inside 1 km; a faster commander lights at once", () => {
  const at = (behindM: number | null, burning: boolean, commanderSpeedMps: number | null = 0, baseSpeedMps: number | null = 150) =>
    keepUpWithCommander({ behindM, commanderSpeedMps, baseSpeedMps, burning });
  // Unlit: keeps up until the gap passes 5 km.
  assert.equal(at(-500, false), "keeping-up");
  assert.equal(at(KEEP_UP_LIGHT_BEHIND_M, false), "keeping-up");
  assert.equal(at(KEEP_UP_LIGHT_BEHIND_M + 1, false), "falling-behind");
  // Lit: keeps burning down to 1 km.
  assert.equal(at(2_000, true), "falling-behind");
  assert.equal(at(KEEP_UP_STOP_BEHIND_M, true), "keeping-up");
  // Outpaced: unlit needs the commander faster AND past the range.
  assert.equal(at(100, false, 151), "outpaced");
  assert.equal(at(0, false, 200), "keeping-up");
  assert.equal(at(100, false, 150), "keeping-up");
  // Lit: stays lit while the commander holds 90 per cent of our own top speed.
  assert.equal(at(-200, true, 150 * KEEP_UP_STAND_DOWN_SPEED_SHARE), "outpaced");
  assert.equal(at(-200, true, 150 * KEEP_UP_STAND_DOWN_SPEED_SHARE - 1), "keeping-up");
  // Unknowns: no base or no commander speed leaves the gap alone to decide; no gap is unknown.
  assert.equal(at(100, false, 300, null), "keeping-up");
  assert.equal(at(100, false, null), "keeping-up");
  assert.equal(at(null, true, 300), "unknown");
});

test("travelCapAllows: half to light, 40 per cent to keep, the operator's floor wins, unreadable does not gate", () => {
  assert.equal(travelCapAllows(TRAVEL_PROPS_CAP_LIGHT_AT, false, 0.2), true);
  assert.equal(travelCapAllows(TRAVEL_PROPS_CAP_LIGHT_AT - 0.01, false, 0.2), false);
  assert.equal(travelCapAllows(0.45, true, 0.2), true);
  assert.equal(travelCapAllows(TRAVEL_PROPS_CAP_STOP_BELOW - 0.01, true, 0.2), false);
  assert.equal(travelCapAllows(0.55, false, 0.6), false);
  assert.equal(travelCapAllows(null, false, 0.9), true);
});

test("missileRatsOnGrid: known missile rats only, with hostiles on grid", () => {
  assert.equal(missileRatsOnGrid(grid([TYPE_MISSILE], FACTS)), true);
  assert.equal(missileRatsOnGrid(grid([TYPE_SHORT_RAT, TYPE_MISSILE], FACTS)), true);
  assert.equal(missileRatsOnGrid(grid([TYPE_SHORT_RAT], FACTS)), false);
  assert.equal(missileRatsOnGrid(grid([TYPE_MISSILE], {})), false);
  assert.equal(missileRatsOnGrid(grid([TYPE_MISSILE], null)), false);
  assert.equal(missileRatsOnGrid(grid([TYPE_MISSILE], { [TYPE_MISSILE]: { ...MISSILE, missile: null } })), false);
  assert.equal(missileRatsOnGrid(grid([TYPE_MISSILE], FACTS, false)), false);
  assert.equal(missileRatsOnGrid(grid([TYPE_MISSILE], FACTS, null)), false);
  assert.equal(missileRatsOnGrid(companionObs({ hostileOnGrid: true, ratCombatByTypeID: FACTS })), false);
});

test("orbitingAgainstMissiles needs flight auto, a standing order and a missile rat", () => {
  const observed = grid([TYPE_MISSILE], FACTS);
  const holding: CompanionLadderMemory = {
    ...freshLadderMemory(),
    flightMode: "auto",
    combatPosition: { ...freshLadderMemory().combatPosition, hold: {} as never },
  };
  assert.equal(orbitingAgainstMissiles(observed, holding), true);
  assert.equal(orbitingAgainstMissiles(observed, { ...holding, flightMode: "follow" }), false);
  assert.equal(orbitingAgainstMissiles(observed, { ...holding, combatPosition: freshLadderMemory().combatPosition }), false);
  assert.equal(orbitingAgainstMissiles(grid([TYPE_SHORT_RAT], FACTS), holding), false);
});

test("propsOnThisGrid: hostiles narrow the rack to afterburners and flag a running MWD or null-kind", () => {
  const fitted = [MWD, UNKNOWN, AB];
  const observed = grid([TYPE_SHORT_RAT], FACTS);
  const none = propsOnThisGrid(fitted, new Set<number>(), observed, freshLadderMemory());
  assert.deepEqual(none.modules, [AB]);
  assert.equal(none.standDown, null);
  assert.deepEqual(propsOnThisGrid(fitted, new Set([MWD.itemID]), observed, freshLadderMemory()).standDown, MWD);
  assert.deepEqual(propsOnThisGrid(fitted, new Set([UNKNOWN.itemID]), observed, freshLadderMemory()).standDown, UNKNOWN);
  // A running afterburner is never a stand-down.
  assert.equal(propsOnThisGrid(fitted, new Set([AB.itemID]), observed, freshLadderMemory()).standDown, null);
});

test("propsOnThisGrid: no hostiles, an unreadable flag, or a commander's word hands over the whole rack", () => {
  const fitted = [MWD, AB];
  const running = new Set([MWD.itemID]);
  for (const flag of [false, null]) {
    const result = propsOnThisGrid(fitted, running, grid([TYPE_SHORT_RAT], FACTS, flag), freshLadderMemory());
    assert.deepEqual(result, { modules: fitted, standDown: null });
  }
  for (const propsHeld of [true, false]) {
    const result = propsOnThisGrid(fitted, running, grid([TYPE_SHORT_RAT], FACTS), { ...freshLadderMemory(), propsHeld });
    assert.deepEqual(result, { modules: fitted, standDown: null });
  }
});

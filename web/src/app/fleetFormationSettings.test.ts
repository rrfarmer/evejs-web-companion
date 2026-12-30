import assert from "node:assert/strict";
import test from "node:test";
import { fleetFormationSettings } from "./fleetFormationSettings.ts";
import {
  allowedFormation, DEFAULT_FLEET_FORMATION, FLEET_FORMATIONS, FORMATION_DISTANCE_SKILL, FORMATION_SIZE,
  FORMATION_SKILL, FORMATION_SPACING, formationLevels,
} from "../bridge/fleetFormations.ts";
import { warpFleetToMember, warpToFleetMember, warpToMissionLocation, warpToItem, warpToBookmark, warpToScanResult, warpToMoonMiningPoint } from "../bridge/movementWrites.ts";
import { fleetCommand, spaceWarpMember } from "../bridge/fleetWarpMenu.ts";
import type { FleetCenterState, SpaceSnapshot } from "../store/types.ts";
import { fleetWarpCommands } from "../ui/fleetWarpCommands.ts";
import type { AppFlow } from "./flow.ts";
import type { Ask } from "../bridge/ask.ts";
import { createClientStore } from "../store/clientStore.ts";

const arrow = { formationType: 4, formationSpacing: 4_000, formationSize: 100_000 };

test("ship destinations use the actual pilot only for a fellow member, even for an owner's other objects", () => {
  const members = [{ charID: 51, role: 1 }, { charID: 52, role: 4 }];
  const fleet = { availability: "ready", authoritativeFleetID: 72, fleet: { initState: { value: { members } } } } as unknown as FleetCenterState;
  const snapshot = { inSpace: true, entities: [
    { itemID: 1, categoryID: 6, characterID: 51, isSelf: true },
    { itemID: 2, categoryID: 6, characterID: 52 },
    { itemID: 3, categoryID: 18, characterID: 52 },
    { itemID: 4, categoryID: 6, characterID: 53 },
    { itemID: 5, categoryID: 6, ownerID: 52 },
  ] } as unknown as SpaceSnapshot;
  assert.deepEqual([1,2,3,4,5].map(id => spaceWarpMember(fleet, snapshot, id)), [null, 52, null, null, null]);
  assert.equal(spaceWarpMember({ ...fleet, availability: "unavailable" }, snapshot, 2), null);
  assert.equal(fleetCommand(fleet, 52), null);
  assert.equal(fleetCommand(fleet, null), null);
  for (const [role, group] of [[1, "fleet"], [2, "wing"], [3, "squad"]] as const) {
    members[0]!.role = role;
    assert.deepEqual(fleetCommand(fleet, 51), { group, fleetID: 72 });
  }
});

test("a group order follows the bookmark, item, known site and unknown scan label routes", async () => {
  const calls: unknown[] = [];
  const act: Ask = async (...args) => { calls.push(args); return null; };
  const now = async () => ({ inSpace: true, solarSystemID: 30002187, shipID: 1990000001 });
  const read = async () => ({ structures: [], anomalies: [{ targetID: "ABC-123", siteID: 351001 }] });
  await warpToItem(act, now, 60002569, 15_001, arrow);
  await warpToMoonMiningPoint(act, now, 40000123, 15_001, arrow);
  await warpToBookmark(act, now, 15001, 15_001, arrow);
  await warpToScanResult(act, now, null, read, "ABC-123", 15_001, arrow);
  await warpToScanResult(act, now, null, read, "ABC-456", 15_001, arrow);
  await assert.rejects(warpToItem(act, now, 1990000001, 0, arrow));
  await assert.rejects(warpToScanResult(act, now, null, read, "ABC-456", 7.5, arrow));
  assert.deepEqual(calls, [["item", 60002569], ["moonMiningPoint", 40000123], ["bookmark", 15001], ["item", 351001], ["scan", "ABC-456"]]
    .map(target => ["beyonce", "CmdWarpToStuff", target, { minRange: 15_001, fleet: true, fleetFormationSettings: arrow }]));
});

test("group menus use the pilot's range, and stale orders cannot follow a fleet, ship, system or role change", () => {
  const pilot = { charID: 51, role: 3 };
  const fleet = { authoritativeFleetID: 123, availability: "ready", fleet: { initState: { value: { members: [pilot] } } } };
  const status = { inSpace: true, solarSystemID: 3, shipID: 4 };
  const store = {
    station: { get: () => ({ online: { characterID: 51 } }) }, flight: { get: () => ({ status }) },
    fleet: { get: () => fleet }, words: { get: () => ({ templates: {} }) },
  } as unknown as ReturnType<typeof createClientStore>;
  const orders: unknown[] = [];
  const flow = {
    requestWords() {}, fleetFormation: { get: () => arrow }, warpDistance: { get: () => 15001 },
    warpFleet: async (...args: unknown[]) => { orders.push(args); },
    keepWarpDistance: (r: number) => { orders.push(r); },
  } as unknown as AppFlow;
  const target = { kind: "scan" as const, id: "ABC-123" };
  let live = true;
  const [main, within] = fleetWarpCommands(store, flow, target, () => live);
  assert.match(main!.label, /Squad.*Arrow/);
  main!.run!();
  within!.sub![6]!.run!();
  within!.sub!.at(-1)!.sub![1]!.run!();
  live = false;
  main!.run!();
  live = true;
  pilot.role = 4;
  main!.run!();
  assert.deepEqual(fleetWarpCommands(store, flow, target), []);
  pilot.role = 3;
  fleet.authoritativeFleetID++;
  main!.run!();
  fleet.authoritativeFleetID--;
  status.shipID++;
  main!.run!();
  status.shipID--;
  status.solarSystemID++;
  main!.run!();
  assert.deepEqual(orders, [[target, 15001], [target, 100000], 10000]);
});

test("each shape and distance step has its own skill cap, including the two hidden controls", () => {
  assert.deepEqual(FLEET_FORMATIONS.map(row => [row.name, row.usesSize, row.usesSpacing]), [
    ["Point", false, false], ["Sphere", true, false], ["Plane", true, true],
    ["Wall", true, true], ["Arrow", true, true], ["Relative", false, false],
  ]);
  for (let shape = 0; shape <= 5; shape++) for (let distance = 0; distance <= 5; distance++) {
    const skills = [{ typeID: FORMATION_SKILL, level: shape }, { typeID: FORMATION_DISTANCE_SKILL, level: distance }];
    const request = { formationType: 5, formationSpacing: 10_000, formationSize: 100_000 };
    assert.deepEqual(allowedFormation(request, formationLevels(skills)), {
      formationType: shape, formationSpacing: FORMATION_SPACING[distance], formationSize: FORMATION_SIZE[distance],
    });
  }
  assert.deepEqual(allowedFormation(arrow, formationLevels(null)), DEFAULT_FLEET_FORMATION);
  assert.deepEqual(allowedFormation({ ...arrow, formationSpacing: 17 }, { shape: 4, distance: 2 }),
    { formationType: 4, formationSpacing: 3_000, formationSize: 30_000 });
});

test("fleet choices survive unread skills and role changes without crossing pilot boundaries", () => {
  const store = createClientStore();
  function login(characterID: number) {
    store.apply({ type: "character/online", character: {
      characterID, characterName: "Pilot", stationID: null, structureID: null, solarSystemID: 30002187, corporationID: 1,
    }, station: null } as never);
  }
  function skills(level: number | null) {
    const rows = level === null ? null : [FORMATION_SKILL, FORMATION_DISTANCE_SKILL].map(typeID =>
      ({ typeID, level, name: "Skill", groupName: "Group", rank: 1, skillPoints: 0, levelSkillPoints: [], inTraining: false }));
    store.apply({ type: "skills/loaded", characterName: "Pilot", totalSkillPoints: 0, freeSkillPoints: 0, skills: rows, queue: null, clockOffsetMs: 0 });
  }
  const kept = new Map<string, string>();
  const key = (name: string) => store.station.get().online?.characterID + ":" + name;
  const { fleetFormation, keepFleetFormation, needsFormationSkills } = fleetFormationSettings(store,
    name => kept.get(key(name)) ?? null, (name, value) => kept.set(key(name), value));
  const shapes: number[] = [];
  const off = fleetFormation.subscribe(value => shapes.push(value.formationType));
  login(1);
  skills(5);
  keepFleetFormation(arrow);
  assert.equal(kept.get("1:setFleetFormation"), "4");
  assert.equal(kept.get("1:setFleetFormationSpacing"), "4000");
  assert.equal(kept.get("1:setFleetFormationSize"), "100000");
  skills(null);
  assert.equal(needsFormationSkills(), true);
  assert.deepEqual(fleetFormation.get(), DEFAULT_FLEET_FORMATION);
  skills(5);
  assert.deepEqual(fleetFormation.get(), arrow);
  store.apply({ type: "character/offline" });
  login(2);
  skills(1);
  keepFleetFormation(arrow);
  assert.deepEqual(fleetFormation.get(), DEFAULT_FLEET_FORMATION);
  keepFleetFormation({ formationType: 1, formationSize: 20_000 });
  assert.equal(fleetFormation.get().formationType, 1);
  store.apply({ type: "character/offline" });
  login(1);
  skills(5);
  assert.deepEqual(fleetFormation.get(), arrow);
  skills(2);
  assert.deepEqual(fleetFormation.get(), { formationType: 2, formationSpacing: 3_000, formationSize: 30_000 });
  assert.equal(kept.get("1:setFleetFormation"), "2");
  assert.equal(kept.get("2:setFleetFormation"), "1");
  assert.ok(shapes.includes(4) && shapes.includes(1) && shapes.includes(2));
  off();
});

test("commander, personal member and mission orders preserve the distinct native arguments", async () => {
  const calls: unknown[] = [];
  const act: Ask = async (...args) => { calls.push(args); return null; };
  const now = async () => ({ inSpace: true, solarSystemID: 30002187, shipID: 1990000001 });
  await warpFleetToMember(act, now, 140000002, 30_000, arrow);
  await warpToFleetMember(act, now, 140000002, 30_000);
  await warpToMissionLocation(act, now, { locationType: "dungeon", locationNumber: 1, agentID: 3000001, referringAgentID: null }, 0, true, arrow);
  assert.deepEqual(calls, [
    ["beyonce", "CmdWarpToStuff", ["char", 140000002], { minRange: 30_000, fleet: true, fleetFormationSettings: arrow }],
    ["beyonce", "CmdWarpToStuff", ["char", 140000002], { minRange: 30_000 }],
    ["agentMgr", "WarpToLocation", ["dungeon", 1, { type: "real", value: 0 }, false, null, arrow], undefined, 3000001],
  ]);
});

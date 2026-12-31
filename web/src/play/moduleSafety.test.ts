import assert from "node:assert/strict";
import test from "node:test";
import { defaultTypeEffect, rackChargeIssue, relevantModuleEffect } from "../bridge/dogmaWrites.ts";
import type { DogmaEffectFacts, DogmaStatic, DogmaTypeFacts } from "../bridge/dogma/location.ts";
import { fighterSafety, moduleSafety, safetyWarning, safetyWarningRow, type TargetSafetyInput } from "./targetSafety.ts";

const pilotID = 140000001, ownerID = 140000002;
const target = { ownerID, characterID: ownerID, groupID: 26, corporationID: 98000222 };
const relations = {
  corporationID: 98000111, allianceID: null, warFactionID: null, fleetMembers: new Set<number>(), contacts: null, wars: [], now: 0n,
};
const input: TargetSafetyInput = { pilotID, systemID: 30002187, security: .91, safety: 2, target, relations };
const gun = { category: 2, isOffensive: true, rangeAttributeID: 54 };
const assistance = { category: 2, isAssistance: true };

test("targeted effects warn on the active lock and re-evaluate safety and a new engagement", () => {
  assert.equal(moduleSafety(gun, { ...input, target: undefined }), null);
  assert.equal(moduleSafety(gun, input), "criminal");
  assert.equal(moduleSafety(gun, { ...input, safety: 0 }), null);
  assert.equal(moduleSafety(gun, { ...input, security: .4 }), "suspect");
  assert.equal(moduleSafety(gun, { ...input, security: .4, safety: 1 }), null);
  assert.equal(moduleSafety(gun, { ...input, relations: { ...relations, engagedWith: new Set([ownerID]) } }), null);
  assert.equal(moduleSafety(gun, { ...input, systemID: 30100032, safety: 0 }), "starter");
  const member = { ...input, target: { ...target, corporationID: relations.corporationID } };
  assert.deepEqual(moduleSafety(gun, member), { checkCorporation: relations.corporationID });
  assert.equal(safetyWarning(moduleSafety(gun, member)), null);
  for (const allowed of [true, false]) {
    assert.equal(moduleSafety(gun, { ...member, friendlyFire: { corporationID: relations.corporationID, allowed } }), allowed ? null : "criminal");
  }
});

test("remote assistance reads recipient flags rather than aggression rights", () => {
  const marked = (key: "criminals" | "suspects") => ({ ...input, relations: { ...relations, [key]: new Set([ownerID]) } });
  assert.equal(moduleSafety(assistance, input), null);
  assert.equal(moduleSafety(assistance, marked("criminals")), "criminal");
  assert.equal(moduleSafety(assistance, { ...marked("criminals"), safety: 1 }), "criminal");
  assert.equal(moduleSafety(assistance, marked("suspects")), "suspect");
  assert.equal(moduleSafety(assistance, { ...marked("suspects"), safety: 1 }), null);
  assert.equal(moduleSafety(assistance, { ...marked("criminals"), security: 0 }), null);
  assert.equal(moduleSafety(assistance, { ...marked("suspects"), pilotID: ownerID }), null);
  assert.equal(moduleSafety(gun, marked("suspects")), null);
});

test("only ranged offensive area effects warn without a target", () => {
  const area = { ...gun, category: 1 };
  const context = { ...input, target: undefined };
  assert.equal(moduleSafety(area, context), "criminal");
  assert.equal(moduleSafety(area, { ...context, security: .4, safety: 1 }), "criminal");
  assert.equal(moduleSafety(area, { ...context, security: -.3 }), null);
  assert.equal(moduleSafety(area, { ...context, systemID: 30100084, safety: 0 }), "starter");
  assert.equal(moduleSafety({ ...area, rangeAttributeID: null }, input), null);
  assert.equal(moduleSafety({ ...area, isOffensive: false }, input), null);
  assert.equal(moduleSafety(null, input), null);
});

test("targeting and safety share charge resolution for launchers and focused disruption", () => {
  const type = (defaultEffectID: number): DogmaTypeFacts => ({
    defaultEffectID, groupID: null, categoryID: null, effects: [defaultEffectID], attributes: [], requiredSkills: [],
  });
  const effect = (name: string, category = 1): DogmaEffectFacts => ({ name, category, chanceAttributeID: null, modifiers: null });
  const data: DogmaStatic = {
    types: { 1: type(101), 2: type(3380), 3: type(42), 4: type(73), 5: { ...type(73), defaultEffectID: null }, 6: type(999) }, attributes: {},
    effects: {
      101: effect("useMissiles"), 3380: effect("warpDisruptSphere"), 42: { ...effect("turretFitted"), ...gun },
      73: { ...effect("missile"), ...gun },
    },
  };
  assert.equal(defaultTypeEffect(data, 1)?.name, "useMissiles");
  assert.equal(defaultTypeEffect(data, 2)?.name, "warpDisruptSphere");
  assert.equal(defaultTypeEffect(data, 3)?.rangeAttributeID, 54);
  assert.equal(defaultTypeEffect(data, 9), null);
  assert.equal(defaultTypeEffect(null, 9), null);
  assert.equal(relevantModuleEffect(data, 1, null), null);
  assert.equal(relevantModuleEffect(data, 1, 4)?.name, "missile");
  assert.equal(relevantModuleEffect(data, 2, null)?.name, "warpDisruptSphere");
  assert.equal(relevantModuleEffect(data, 2, 4)?.name, "missile");
  assert.equal(relevantModuleEffect(data, 3, 4)?.name, "turretFitted");
  assert.equal(relevantModuleEffect(null, 3, 4), null);
  assert.equal(moduleSafety(relevantModuleEffect(data, 1, 4), input), "criminal");
  assert.equal(rackChargeIssue(data, 1, null), "NoCharges");
  assert.equal(rackChargeIssue(data, 1, 4), null);
  assert.equal(rackChargeIssue(data, 2, null), null);
  assert.equal(rackChargeIssue(data, 2, 5), "NoCharges");
  assert.equal(rackChargeIssue(data, 3, null), null);
  assert.equal(rackChargeIssue(data, 1, 6), null);
  assert.equal(rackChargeIssue(null, 1, null), null);
  for (const type of [32799, 32801, 32803]) assert.equal(rackChargeIssue(data, 3, type), "orbital");
});

test("the same warning has a short text label, local words and a tinted icon in both trays", () => {
  for (const level of ["criminal", "suspect"] as const) {
    const row = safetyWarningRow(level, (_, args) => "local " + args.color);
    assert.equal(row.iconSize, 16);
    assert.equal(row.iconTint, level === "criminal" ? "#dd0000" : "#fbb338");
    assert.ok(row.text.includes("local " + row.iconTint));
    assert.ok(row.text.toLowerCase().includes(level + " action"));
  }
});

test("NPC space components enforce the same suspect and criminal thresholds on guns and fighters", () => {
  const npcFlags = new Map([[110, "suspect"], [120, "criminal"]] as const);
  const npc = { ownerID: 1000009, typeID: 110 };
  const base = { ...input, npcFlags, target: npc };
  for (const check of [(row: TargetSafetyInput) => moduleSafety(gun, row),
    (row: TargetSafetyInput) => fighterSafety({ ...row, offensive: true })]) {
    assert.equal(check(base), "suspect");
    assert.equal(check({ ...base, safety: 1 }), null);
    assert.equal(check({ ...base, security: 0 }), null);
    assert.equal(check({ ...base, target: { ...npc, typeID: 120 }, safety: 1 }), "criminal");
    assert.equal(check({ ...base, target: { ...npc, typeID: 120 }, safety: 0 }), null);
    assert.equal(check({ ...base, target: { ...npc, typeID: 130 } }), null);
    assert.equal(check({ ...base, target: { ...npc, groupID: 10 } }), "criminal");
  }
  assert.equal(fighterSafety({ ...base, offensive: false }), null);
});

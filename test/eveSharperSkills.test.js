"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createPilotSkills, skillFields } = require("../src/gamePort/pilotSkills");
const { buildSkillSheet } = require("../src/gamePort/skillSheet");
const { wireToBridgeJson } = require("../src/gamePort/bridgeJson");

// SkillEventRouter.Entry, with deliberately reordered named state.
function entry(level, points, virtual = null) {
  return { type: "objectex2", header: [
    [{ type: "token", value: "characterskills.common.character_skill_entry.CharacterSkillEntry" }],
    { type: "dict", entries: [
      [Buffer.from("_virtualSkillLevel"), virtual], [Buffer.from("_typeID"), 3300n],
      ["_skillRank", 1], ["_skillPoints", points], ["_trainedSkillLevel", level],
    ] },
  ], list: [], dict: [] };
}
const sheet = skill => ({ type: "dict", entries: [[3300n, skill]] });
const given = skills => ({
  characterID: 42, characterName: "Pilot", skills, allSkills: skills, queue: { type: "list", items: [] },
  attributes: null, freeSkillPoints: 10, typeName: () => "Skill", typeGroupName: () => "Group",
  typeAttribute: () => null, now: () => 1000,
});

test("the bridge and flight sheet agree on named skill state, requirements and totals", async () => {
  const { buildSkillSheet: browserSheet, skillLevelsOf, effectiveSkillLevel, skillTypeIDs } =
    await import("../web/src/bridge/skillSheet.ts");
  const { decodeSkills } = await import("../web/src/bridge/boundSkills.ts");
  const raw = sheet(entry(5, 256000n));
  const json = wireToBridgeJson(raw);
  for (const rendered of [buildSkillSheet(given(raw)), browserSheet(given(json))]) {
    assert.equal(rendered.totalSkillPoints, 256010);
    assert.equal(rendered.skills.length, 1);
    assert.equal(rendered.skills[0].level, 5);
  }
  assert.equal(skillLevelsOf(json).get(3300).trainedSkillLevel, 5);
  assert.deepEqual(skillTypeIDs(json), [3300]);
  assert.equal(effectiveSkillLevel(json, 3300), 5);
  assert.equal(decodeSkills(json)[0].skillPoints, "256000");
  const virtual = wireToBridgeJson(sheet(entry(null, null, 4)));
  assert.equal(effectiveSkillLevel(virtual, 3300), 4);
  assert.equal(skillLevelsOf(virtual).get(3300).injected, false);
  assert.deepEqual(skillTypeIDs(virtual), []);
  assert.equal(decodeSkills(virtual)[0].trainedSkillLevel, null);
});

test("retiring a trained level with an active virtual grant keeps named state until removal", () => {
  const skills = createPilotSkills();
  for (const name of ["skills", "allSkills"]) skills.keep(name, sheet(entry(5, 256000n)));
  assert.equal(skills.effectiveLevel(3300), 5);
  const grant = entry(-1, -1, 4);
  skills.feed({ method: "OnServerSkillsChanged", args: [sheet(grant), null, 10n] });
  assert.equal(skills.effectiveLevel(3300), 4);
  assert.deepEqual(skillFields(grant), [3300n, -1, -1, 1, 4]);
  const kept = skills.read("skills").entries[0][1];
  assert.equal(kept.header[1].type, "dict");
  assert.deepEqual(skillFields(kept), [3300n, null, null, 1, 4]);
  skills.feed({ method: "OnServerSkillsRemoved", args: [sheet(entry(-1, -1)), 11n] });
  for (const name of ["skills", "allSkills"]) assert.deepEqual(skills.read(name).entries, []);
});

test("a partial skill or unrelated instance is never counted as injected", async () => {
  const { readSkillFields } = await import("../web/src/bridge/wire.ts");
  const partial = entry(5, 100);
  partial.header[1].entries.pop();
  const other = entry(5, 100);
  other.header[0][0].value = "other";
  for (const value of [other, partial]) {
    assert.equal(skillFields(value), null);
    assert.equal(readSkillFields(wireToBridgeJson(value)), null);
  }
});

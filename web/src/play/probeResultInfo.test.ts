import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_RESULTS_HISTORY, injectResults, lastResults, registerResults, resultRows, sitesAsProbeResults, SCAN_GROUP, SITE_TYPE,
  type ProbeResultEntry, type ResultWording,
} from "../bridge/probeResults.ts";
import { probeResultInfo, specialCombatSite } from "./probeResultInfo.ts";

const weak: ProbeResultEntry = {
  id: "ABC-123", scanGroupID: SCAN_GROUP.signatures, groupID: null, typeID: null,
  strengthAttributeID: null, dungeonID: null, dungeonNameID: null, archetypeID: null, itemID: null,
  factionID: null, difficulty: 4, certainty: 0.249, data: 1, pos: [1, 2, 3],
};
const wording: ResultWording = {
  words: (label, args) => label.endsWith("/Level") ? `Level ${args?.level}` : label.split("/").at(-1)!,
  groupName: id => id === 25 ? "Frigate" : null,
  typeName: id => id === 500 ? "Ship name" : `Equipment ${id}`,
  messageText: id => id === 72 ? "Special site" : null,
};

test("the first weak hit is anonymous, then a weaker follow-up keeps knowledge from the 25% hit", () => {
  // The system scan populates both IDs with the generic signature group before
  // the first scan. Neither is sufficient to identify the site's class.
  const initial = injectResults(EMPTY_RESULTS_HISTORY, sitesAsProbeResults([], [
    { targetID: weak.id, position: weak.pos, fields: { deviation: 2 } },
  ]));
  let history = registerResults(initial, [weak]);
  const [first] = lastResults(history);
  assert.equal(first?.groupID, 502);
  assert.equal(first?.typeID, 502);
  assert.equal(resultRows([first!], null, wording)[0]?.name, "CosmicSignature");
  assert.deepEqual(probeResultInfo(lastResults(history)[0]!, wording),
    { title: "UnknownSite", detail: "UnknownSiteTooltip", level: "", icon: false });
  assert.equal(resultRows(lastResults(history), null, wording)[0]?.group, "");
  history = registerResults(history, [{ ...weak, certainty: 0.25, strengthAttributeID: SITE_TYPE.data, groupID: 502 }]);
  history = registerResults(history, [weak]);
  const [followUp] = lastResults(history);
  assert.equal(followUp?.certainty, 0.249);
  assert.deepEqual(probeResultInfo(followUp!, wording),
    { title: "DataSite", detail: "DataSiteTooltip", level: "Level IV", icon: true });
  assert.equal(resultRows([followUp!], null, wording)[0]?.group, "DataSite");
});

test("the six exploration classes resolve installed label pairs without inventing equipment text", () => {
  for (const [strengthAttributeID, title] of [
    [211, "OreSite"], [209, "GasSite"], [210, "RelicSite"], [208, "DataSite"], [1908, "Wormhole"], [1136, "CombatSite"],
  ] as const) {
    const result = probeResultInfo({ ...weak, strengthAttributeID, difficulty: null }, wording);
    assert.deepEqual(result, { title, detail: title + "Tooltip", level: "", icon: true });
  }
});

test("translated equipment placeholders preserve surrounding text and select the matching Show Info type", () => {
  for (const [strengthAttributeID, argument, typeID] of [
    [208, "data_analyzer", 22175], [210, "relic_analyzer", 22177], [209, "relic_analyzer", 25266],
  ] as const) {
    const info = probeResultInfo({ ...weak, strengthAttributeID }, {
      ...wording, words: (label, args) => label.endsWith("Tooltip") ? `Use ${args?.[argument]} here.` : wording.words(label, args),
    });
    assert.deepEqual(info?.equipment, { name: `Equipment ${typeID}`, typeID, before: "Use ", after: " here." });
  }
});

test("special combat sites include siege complexes, using local archetype messages when available", () => {
  const siege = { ...weak, groupID: 502, strengthAttributeID: SITE_TYPE.combat, archetypeID: 83 };
  assert.equal(specialCombatSite(siege), 83);
  assert.equal(probeResultInfo(siege, wording, 72)?.detail, "Special site");
  assert.equal(probeResultInfo(siege, wording)?.title, "FactionalWarfareSite");
  assert.equal(resultRows(lastResults(registerResults(EMPTY_RESULTS_HISTORY, [siege])), null, wording)[0]?.group,
    "FactionalWarfareSite - CombatSite");
  assert.equal(probeResultInfo({ ...siege, archetypeID: 70 }, wording, 999)?.detail, "CombatSiteTooltip");
  assert.equal(specialCombatSite({ ...siege, strengthAttributeID: SITE_TYPE.ore }), null);
  assert.equal(specialCombatSite({ ...siege, archetypeID: 999 }), null);
});

test("combat probes progress from unknown to group to type without site difficulty", () => {
  const ship = { ...weak, scanGroupID: SCAN_GROUP.ships };
  assert.equal(probeResultInfo(ship, wording)?.detail, "UnknownSiteTooltip");
  assert.equal(probeResultInfo({ ...ship, groupID: 25 }, wording)?.detail, "UnknownType");
  assert.deepEqual(probeResultInfo({ ...ship, groupID: 25, typeID: 500 }, wording),
    { title: "Frigate", detail: "Ship name", level: "", icon: false });
  assert.equal(probeResultInfo({ ...weak, strengthAttributeID: 99999 }, wording), null);
});

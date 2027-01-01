import test from "node:test";
import assert from "node:assert/strict";
import { gateHazard, gateIconRows, gateInfoWords } from "./gateInformation.ts";

test("only the five hazardous security transitions warn in gate information", () => {
  const values = [1, 0.45, 0.4, 0, null];
  const hazards = values.flatMap(from => values.filter(to => gateHazard(from, to)).map(to => [from, to]));
  assert.deepEqual(hazards, [[1, 0.4], [1, 0], [0.45, 0.4], [0.45, 0], [0.4, 0]]);
  assert.equal(gateHazard(0.95, 0.45), false);
  assert.equal(gateHazard(0.0001, -0.02), true);
});

test("a closed notice has its own symbol and the caution triangle belongs to the affected rows", () => {
  const codes = ["GATE_CLOSED", "TRAFFIC_HIGH", "SEC_0_3", "FW_NORMAL", "SOV_CONTESTED"];
  const rows = gateIconRows(codes, true);
  assert.deepEqual(rows.map(row => row.code), codes);
  assert.deepEqual(rows.map(row => row.hazard), [false, true, true, false, true]);
  assert.equal(rows[0]?.path, "res:/UI/Texture/classes/gatenotifications/stargate_trafficcontrol_closed.dds");
  assert.equal(rows[2]?.path, "res:/UI/Texture/classes/gatenotifications/stargate_systemsecurity_0_3.dds");
  assert.equal(gateIconRows(codes, false)[2]?.hazard, false);
  assert.deepEqual(gateIconRows([], true), []);
});

test("only the 27 recognized symbols request textures and their text from the client", () => {
  const codes = ["INCursion", "INCURSION", ...[0, 1, 2].map(stage => "TRIGLAVIAN_INVASION_LEVEL_" + stage),
    "FW_NORMAL", "FW_CONTESTED", "SOV_NORMAL", "SOV_CONTESTED", "DANGER_NORMAL", "DANGER_CAUTION", "DANGER_HIGH",
    "GATE_CLOSED", "GATE_OPEN", "TRAFFIC_LOW", "TRAFFIC_MEDIUM", "TRAFFIC_HIGH",
    ...Array.from({ length: 10 }, (_, i) => "SEC_0_" + i), "SEC_1_0",
    "SEC_1_1", "SEC_0_3/extra", "../outside", "constructor", "__proto__"];
  const rows = gateIconRows(codes, false);
  assert.equal(rows.length, 27);
  assert.equal(rows.filter(row => row.hazard).length, 8);
  assert.equal(new Set(rows.map(row => row.path)).size, 27);
  for (const row of rows) assert.ok(gateInfoWords.includes(row.label));
});

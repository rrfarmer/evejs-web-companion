import test from "node:test";
import assert from "node:assert/strict";
import { combatNoticeShown, decodeCombatNotice } from "../bridge/combatNotices.ts";
import { COMBAT_LOG_WORDS, combatNoticeText } from "./combatText.ts";

const hull = 1990001554;
const values = (amount: unknown = 81.6, type: unknown = 3598, id: unknown = hull) =>
  ({ type: "dict", entries: [["amount", amount], ["type", type], ["specialObject", id]] });
const disabled = (...settings: string[]) => (setting: string) => !settings.includes(setting);

test("only known combat dialogs consume a typed module, a hull and the delivered quantity", () => {
  const key = "OnRemoteShieldBoostSource";
  const fields = values({ type: "real", value: 81.6 }, 3598, { type: "long", value: String(hull) });
  assert.deepEqual(decodeCombatNotice([key, fields]), { key, counterpartID: hull, amount: 81.6, moduleTypeID: 3598 });
  assert.equal(decodeCombatNotice(["OnEnergyNeutDefender", values(0)])?.amount, 0);
  for (const args of [
    [], [key], [key, values(null)], [key, values(-1)], [key, values(NaN)], [key, values(42, 0)],
    [key, values(42, 1, { type: "long", value: "9999999999999999999" })], [key, values(42, 1, 0)],
    ["AttackHits", fields], ["toString", fields], ["__proto__", fields], ["OnECMJamAttacker"],
  ]) assert.equal(decodeCombatNotice(args), null);
});

test("incoming assistance is Mine and outgoing is Others, independently of the damage and space toggles", () => {
  for (const action of ["ShieldBoost", "ArmorRepair", "HullRepair", "CapacitorTransmitter"] as const) {
    for (const direction of ["Source", "Target"] as const) {
      const key = `OnRemote${action}${direction}` as const;
      assert.ok(COMBAT_LOG_WORDS.includes(`dialog:${key}/body`));
      assert.equal(combatNoticeShown(key, disabled("remoteAssistanceMessages")), false);
      assert.equal(combatNoticeShown(key, disabled("remoteAssistanceMessagesMine")), direction === "Source");
      assert.equal(combatNoticeShown(key, disabled("remoteAssistanceMessagesOthers")), direction === "Target");
      assert.ok(combatNoticeShown(key, disabled("energyWarfareMessages", "damageMessages", "damageMessageShowInspaceNotifications")));
    }
  }
});

test("the energy switch covers Nosferatu and neutralizers in each direction and leaves ECM alone", () => {
  for (const effect of ["EnergyNos", "EnergyNeut", "ECMJam"] as const) {
    for (const side of ["Attacker", "Defender"] as const) {
      const key = `On${effect}${side}` as const;
      const row = decodeCombatNotice([key, values()]);
      assert.ok(row && COMBAT_LOG_WORDS.includes(`dialog:${row.key}/body`));
      assert.equal(combatNoticeShown(key, disabled("energyWarfareMessages")), effect === "ECMJam");
      assert.ok(combatNoticeShown(key, disabled("remoteAssistanceMessages")));
      assert.equal(row.amount, effect === "ECMJam" ? null : 81.6);
    }
  }
});

test("remote transfer text uses a bracket caption and the actual transfer, with no second hit amount", () => {
  const key = "OnRemoteShieldBoostTarget";
  const notice = decodeCombatNotice([key, values()]);
  assert.ok(notice);
  const words = { [`dialog:${key}/body`]: "<b>{[numeric]amount, decimalPlaces=0}</b>{faintColor}{fontMarkUpStart} HP {fontMarkUpEnd}{specialObject} - {[item]type.name}" };
  const names = { "type:3598": "Medium Remote Shield Booster II" };
  const line = combatNoticeText(notice, "Pilot<br>Thorax", { names, words, fontSize: 10 });
  assert.equal(line.text, "82 HP Pilot Thorax - Medium Remote Shield Booster II");
  assert.match(line.markup, /<color=0x77ffffff><font size=10>/);
  assert.equal(combatNoticeText(notice, null, { names, words, fontSize: 14 }).text, "82 HP Some object - Medium Remote Shield Booster II");
});

test("a jam uses the local module name without manufacturing damage or exposing unresolved substitutions", () => {
  const key = "OnECMJamDefender";
  const notice = decodeCombatNotice([key, { type: "dict", entries: [["specialObject", hull], ["type", 1955]] }]);
  assert.ok(notice && notice.amount === null);
  const words = { [`dialog:${key}/body`]: "{fontMarkUpStart}{specialObject}{fontMarkUpEnd} - {[item]type.name}" };
  const line = combatNoticeText(notice, "Local Wing", { names: { "type:1955": "Jammer" }, words, fontSize: 14 });
  assert.deepEqual(line, { markup: "<font size=12>Local Wing</font> - Jammer", text: "Local Wing - Jammer" });
  assert.equal(combatNoticeText(notice, null, { names: {}, words: {}, fontSize: 14 }).text, "Type 1955 · Some object");
});

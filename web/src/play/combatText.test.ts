import test from "node:test";
import assert from "node:assert/strict";
import { decodeCombatDamage } from "../bridge/combatDamage.ts";
import { combatNames, combatText, type CombatContact, type CombatTextOptions } from "./combatText.ts";

const source = 1990000555;
const pilot = 140000002;
const contact: CombatContact = { name: "Local Wing", typeID: 621, playerCorporation: 98000001 };
const gone: CombatContact = { name: null, typeID: null, playerCorporation: null };
const labels: CombatTextOptions = {
  names: {
    "type:561": "Railgun", "type:621": "Caracal", "type:2454": "Hobgoblin I",
    [`owner:${pilot}`]: "Wing", "type:119": "Launcher",
  },
  ticker: "WING", fontSize: 14, show: () => false,
  words: {
    "dialog:AttackHits/body": "to {target}{extraNameText}",
    "dialog:AttackHitsBanked/body": "group to {target}{extraNameText}",
    "dialog:AttackHitsR/body": "from {source}{extraNameText}",
    "dialog:AttackHitsRD/body": "from {owner}{extraNameText}",
    "dialog:AttackMissR/body": "{source} missed you",
    "UI/Inflight/HitQuality4": "Penetrates",
  },
};
const payload = (fields: Record<string, unknown>) => ({ type: "dict", entries: Object.entries(fields) });
function shot(fields: Record<string, unknown>) {
  const damage = decodeCombatDamage(payload({
    attackType: "me", weapon: 561, hitQuality: 4, damage: { type: "real", value: 20.6 },
    damageAttributes: { type: "dict", entries: [[117, 12], [116, 0], [118, { type: "real", value: 8.6 }], [114, 0]] },
    ...fields,
  }), 200);
  assert.ok(damage);
  return { ...damage, id: 1 };
}

test("a grouped shot carries its target through the log with optional in-space detail and positive damage channels", () => {
  const d = shot({ target: { type: "long", value: String(source) }, targetOwnerID: pilot, isBanked: true });
  assert.equal(d.otherPartyID, source);
  assert.equal(d.targetOwnerID, pilot);
  assert.equal(d.routing?.targetID, source);
  const line = combatText(d, contact, labels);
  assert.equal(line.text, "21 group to Local Wing[WING](Caracal) - Railgun - Penetrates");
  assert.equal(line.notification, "group to Local Wing");
  assert.deepEqual(line.damage, { amount: 20.6, color: "#00ffff" });
  assert.deepEqual(line.icons.map(icon => icon.split("/").at(-1)), ["Kinetic.png", "Thermal.png"]);
  assert.deepEqual(combatText(d, contact, { ...labels, show: () => true }).notification,
    "group to Local Wing[WING](Caracal) - Railgun - Penetrates");
});

test("one hit names a pilot's turret, with no trailing separator before a weapon name is available", () => {
  const d = shot({ attackType: "otherPlayer", source, attackerID: source, owner: [2, pilot], sourceCharID: pilot });
  assert.equal(d.direction, "taken");
  assert.equal(d.attackerID, source);
  assert.equal(d.ownerKind, "owner");
  assert.deepEqual(d.routing, { observed: false, targetID: null, hasOwner: true, sourceID: source });
  const line = combatText(d, contact, { ...labels, names: {}, words: {} });
  assert.equal(line.text, "21 from Local Wing[WING]");
  assert.equal(line.damage?.color, "#cc0000");
  assert.equal(combatText(d, gone, labels).text, "21 from Wing - Railgun - Penetrates");
});

test("a departing weapon and a disappearing target retain their fallback pilot names", () => {
  const taken = shot({ attackType: "otherPlayerWeapons", attackerID: source, source, sourceCharID: pilot, weapon: 2454 });
  const dealt = shot({ target: source, targetOwnerID: pilot, hitQuality: 7 });
  assert.deepEqual(combatNames(taken, gone), [{ kind: "type", id: 2454 }, { kind: "owner", id: pilot }]);
  assert.match(combatText(taken, gone, labels).text, /from Wing - Hobgoblin I/);
  assert.equal(combatText(dealt, gone, labels).text, "21 to Wing - Railgun");
});

test("an NPC missile uses its launcher type even when the dictionary lacks source", () => {
  const d = shot({ attackType: "otherPlayer", owner: { type: "list", items: [4, 119] }, attackerID: source });
  assert.equal(d.otherPartyID, source);
  assert.equal(d.routing?.sourceID, null);
  assert.equal(d.ownerKind, "type");
  assert.ok(combatNames(d, gone).some(ref => ref.kind === "type" && ref.id === 119));
  assert.match(combatText(d, gone, labels).text, /from Launcher/);
});

test("a miss retains the weapon without damage colour, amount or icons", () => {
  const d = shot({ attackType: "otherPlayerWeapons", source, hitQuality: 0, damage: 0 });
  const line = combatText(d, contact, labels);
  assert.equal(line.text, "Local Wing missed you - Railgun");
  assert.equal(line.damage, null);
  assert.deepEqual(line.icons, []);
});

test("malformed or unsupported payloads cannot become fake zero-damage shots", () => {
  for (const invalid of [null, {}, payload({ damage: null }), payload({ damage: NaN }), payload({ damage: -2 }),
    payload({ damage: { type: "real", value: null } }), payload({ damage: 12, attackType: "unknown" })]) {
    assert.equal(decodeCombatDamage(invalid, 0), null);
  }
});

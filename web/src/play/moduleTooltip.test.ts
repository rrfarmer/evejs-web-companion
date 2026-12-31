// The module tooltip's rows as the 3698585 client builds them (ModuleButtonTooltip.LoadTooltip on the new HUD's
// slots, read through gridcheck's client eval on an Ibis): its templates as the client's localization holds them.
import test from "node:test";
import assert from "node:assert/strict";
import { getAttributeDisplay } from "../app/api.ts";
import { formatTemplate } from "../bridge/clientWords.ts";
import { fmtDist } from "../space/overview.ts";
import { MODULE_TOOLTIP_ATTRIBUTES, moduleRangeParts, moduleTooltipRows, reloadCountdown, waitingForCharge, type ModuleTooltipFacts } from "./moduleTooltip.ts";
import { genericTooltipDelay, moduleTooltipDelay, tooltipWait } from "./radialSettings.ts";

test("a reload keeps expected charges pending until its simulation clock catches up", () => {
  const reload = { chargeTypeID: 222, durationMs: 10000, startedAtMs: 100, startedAtSimMs: 5000 };
  assert.equal(waitingForCharge(reload, undefined, false, 20000, 6000), true);
  assert.equal(waitingForCharge(reload, 221, true, 20000, 14999), true);
  assert.equal(waitingForCharge(reload, 221, true, 20000, 15000), false);
  assert.equal(waitingForCharge(reload, 222, false, 20000, 15500), true);
  assert.equal(waitingForCharge(reload, 222, true, 20000, 15500), false);
  assert.equal(waitingForCharge(reload, undefined, false, 20000), false);
});

test("the legacy and preview racks use the module delay, independent of the general tooltip slider", () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const settings = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => settings.get(key) ?? null,
  } });
  try {
    const key = "companion.play.tooltipDelayModule";
    settings.set("companion.play.tooltipDelayGeneric", "8");
    assert.equal(genericTooltipDelay(), 8);
    assert.equal(moduleTooltipDelay(), 700);
    assert.equal(tooltipWait(moduleTooltipDelay(), false), 700);
    assert.equal(tooltipWait(moduleTooltipDelay(), true), 140);
    settings.set(key, "975.8");
    assert.equal(moduleTooltipDelay(), 975);
    assert.equal(tooltipWait(moduleTooltipDelay(), true), 195);
    settings.set(key, "-1");
    assert.equal(moduleTooltipDelay(), 5);
    assert.equal(tooltipWait(moduleTooltipDelay(), true), 1);
    settings.set(key, "9000");
    assert.equal(moduleTooltipDelay(), 3005);
    settings.set(key, "unreadable");
    assert.equal(moduleTooltipDelay(), 700);
    assert.equal(genericTooltipDelay(), 8);
  } finally {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

const TEMPLATES: Record<string, string> = {
  "UI/Inflight/ModuleRacks/ModuleDamaged": "{percentageNum}% damaged",
  "UI/Inflight/ModuleRacks/Tooltips/ModuleRepairing": " (repairing)",
  "UI/Inflight/ModuleRacks/Tooltips/RepairTimeLeft": "Time to repair",
  "UI/Inflight/ModuleRacks/Range": "Range within {optimalRange}",
  "UI/Inflight/ModuleRacks/AreaOfEffect": "Area of effect {range}",
  "UI/Inflight/ModuleRacks/MaxRange": "Maximum range {maxRange}",
  "UI/Inflight/ModuleRacks/OptimalRange": "Optimal range within {optimalRange}",
  "UI/Inflight/ModuleRacks/OptimalRangeAndFalloff": "Falloff range within {falloffPlusOptimal}<br>Optimal range within {optimalRange}",
  "UI/Inflight/ModuleRacks/Tooltips/MiningAmountPerTime2": "{[numeric]amount, decimalPlaces=0} m³ per {duration} ({[numeric]amountPerSec, decimalPlaces=1} m³/s)",
  "UI/Inflight/ModuleRacks/Tooltips/MaxVelocityWithAndWithoutPropulsion": "Max Velocity without: {[numeric]maxVelocity} m/s\nMax Velocity with: {[numeric]maxVelocityWithBonus} m/s",
  "UI/Inflight/ModuleRacks/Tooltips/WeaponAccuracyScore": "{activeName}: {[numeric]activeValue, decimalPlaces=2, useGrouping}",
  "UI/Inflight/ModuleRacks/Tooltips/ValuePercentageWithAttributeName": "{activeName} {activeValue}%",
  "/Carbon/UI/Common/WrittenDateTimeQuantityShort/Second": "{value}s",
  "UI/Inflight/ModuleRacks/DamagePerSecond": "Damage Per Second {[numeric]dps, decimalPlaces=1}",
  "UI/Inflight/ModuleRacks/Tooltips/OneDamageTypeText": "{[numeric]activeValue, decimalPlaces=0} HP {activeName}",
  "UI/Inflight/ModuleRacks/Tooltips/DotEffectDuration": "{attributeName}: {duration}",
  "UI/Inflight/ModuleRacks/Tooltips/DamageTypesHeader": "Damage caused",
  "UI/Inflight/ModuleRacks/Tooltips/DamageHitpoints": "{[numeric]activeValue, decimalPlaces=0} HP",
};
const word = (label: string, args: Readonly<Record<string, unknown>>) =>
  TEMPLATES[label] === undefined ? null : formatTemplate(TEMPLATES[label]!, args as never, { nameOf: () => null } as never);

function facts(over: Partial<ModuleTooltipFacts> & { attrs?: Record<number, number>; ship?: Record<number, number> }): ModuleTooltipFacts {
  return {
    typeID: 0, rangeAttributeID: 54, typeName: "", groupID: null, numInGroup: 0, shortcut: null, damagePercent: 0, repairing: false, charge: null,
    attr: (id) => over.attrs?.[id] ?? null, shipAttr: (id) => over.ship?.[id] ?? null, chargeAttr: () => null,
    launcher: false, turret: false, active: false, attributeIcon: () => null, attributeName: () => "Turret Tracking",
    typeIcon: () => null, ...over,
  };
}

test("rack display data reaches the final row even when the local reader caps each request at 32", async () => {
  const ids = Array.from({ length: 65 }, (_, i) => i + 1);
  const requests: number[][] = [];
  const result = await getAttributeDisplay([...ids, 65, 0, -7, 4.5], { fetch: async input => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.equal(url.pathname, "/api/client-data/attribute-display");
    const batch = url.searchParams.get("attributeIDs")!.split(",").map(Number);
    requests.push(batch);
    return Response.json({ ok: true, available: true, attributes: Object.fromEntries(batch.slice(0, 32).map(id =>
      [id, id === 33 ? null : { displayNameID: id + 1000, iconFile: "res:/icon" + id }])) });
  } });
  assert.deepEqual(requests.map(batch => batch.length), [32, 32, 1]);
  assert.deepEqual(requests.flat(), ids);
  assert.equal(result.attributes.size, ids.length);
  assert.equal(result.attributes.get(33), null);
  assert.deepEqual(result.attributes.get(65), { displayNameID: 1065, iconFile: "res:/icon65" });
});

test("the rack requests display metadata for bonuses, sensors, resistances and clocks", () => {
  const used = new Set<number>();
  const look = (id: number) => { used.add(id); return "attribute" + id; };
  const base = facts({
    attr: () => 1.25, shipAttr: () => 1, active: true, countdownText: "00:05",
    reactivationText: "00:10", reloadText: "00:03", attributeName: look, attributeIcon: look,
    charge: { typeID: 1, groupID: 1, quantity: 1, name: "Charge" },
  });
  const text = (label: string) => label;
  for (const groupID of [60, 77, 80, 208, 213, 291, 316, 330, 379, 481, 515, 650, 1154]) {
    moduleTooltipRows({ ...base, groupID }, text, fmtDist);
  }
  assert.deepEqual([...used].filter(id => !MODULE_TOOLTIP_ATTRIBUTES.includes(id)), []);
  assert.ok(used.has(306) && used.has(554) && used.has(566) && used.has(984) && used.has(974));
});

test("Standup disruption batteries choose their bonus rows by type, even in the same group", () => {
  const attrs = { 566: -22, 309: -25, 1027: 9, 349: -8, 351: -10, 767: 0, 547: -4, 596: -3, 847: -7, 848: 4, 554: 30 };
  const bonuses = (typeID: number, groupID = 1719) => moduleTooltipRows(facts({
    typeID, groupID, attrs, attributeName: id => "stat" + id, attributeIcon: id => "/icon" + id,
  }), word, fmtDist).slice(1);
  const damp = bonuses(35941);
  assert.deepEqual(damp.map(row => row.text), ["stat566 -22%", "stat309 -25%", "stat1027 9%"]);
  assert.deepEqual(damp, bonuses(1968, 208));
  const disrupt = bonuses(35945);
  assert.deepEqual(disrupt.map(row => row.icon), [349, 351, 547, 596, 847, 848].map(id => "/icon" + id));
  assert.deepEqual(disrupt, bonuses(2108, 291));
  const paint = bonuses(35947);
  assert.deepEqual(paint.map(row => row.text), ["stat554 30%"]);
  assert.deepEqual(paint, bonuses(12709, 379));
  assert.deepEqual(bonuses(999999), []);
});

test("cargo and ship scanners use their own range attributes, independent of scan quality", () => {
  for (const [typeID, groupID, rangeAttributeID] of [[442, 47, 126], [443, 48, 125]] as const) {
    const module = facts({ typeID, groupID, rangeAttributeID, attrs: { 54: 1000, [rangeAttributeID]: 50000, 510: 30000 } });
    assert.deepEqual(moduleRangeParts(module), [50000, 0]);
    assert.equal(moduleTooltipRows(module, word, fmtDist)[1]?.text, "Range within 50 km");
  }
});

test("the smartbomb shows its effect radius and a local module ignores unrelated range values", () => {
  const wave = facts({ groupID: 72, rangeAttributeID: 99, attrs: { 99: 5000 } });
  assert.deepEqual(moduleRangeParts(wave), [5000, 0]);
  assert.equal(moduleTooltipRows(wave, word, fmtDist)[1]?.text, "Area of effect 5,000 m");
  const local = facts({ rangeAttributeID: null, attrs: { 54: 18000, 158: 3000 } });
  assert.deepEqual(moduleRangeParts(local), [0, 0]);
  assert.equal(moduleTooltipRows(local, word, fmtDist).length, 1);
  assert.deepEqual(moduleRangeParts({ ...local, rangeAttributeID: 99 }), [0, 0]);
});

test("remote support uses effectiveness falloff while a gun uses ordinary falloff", () => {
  const attrs = { 54: 4000, 158: 1100, 2044: 6500 };
  assert.deepEqual(moduleRangeParts(facts({ groupID: 41, attrs })), [4000, 6500]);
  assert.deepEqual(moduleRangeParts(facts({ groupID: 74, attrs })), [4000, 1100]);
});

test("a launcher's range comes from the live charge, capped for auto-targeting missiles and absent for probes", () => {
  const charge = { typeID: 210, groupID: 384, quantity: 1, name: "Scourge Light Missile" };
  const missile = facts({ groupID: 509, rangeAttributeID: null, launcher: true, charge, attrs: { 54: 1000 },
    chargeAttr: id => id === 281 ? 5000 : id === 37 ? 4000 : null });
  assert.deepEqual(moduleRangeParts(missile), [20000, 0]);
  assert.ok(moduleTooltipRows(missile, word, fmtDist).some(row => row.text === "Maximum range 20 km"));
  assert.deepEqual(moduleRangeParts({ ...missile, chargeAttr: id => id === 2700 ? 12000 : missile.chargeAttr(id) }), [12000, 0]);
  for (const groupID of [479, 492]) assert.deepEqual(moduleRangeParts({ ...missile, charge: { ...charge, groupID } }), [0, 0]);
  assert.deepEqual(moduleRangeParts({ ...missile, chargePending: true }), [0, 0]);
  assert.deepEqual(moduleRangeParts({ ...missile, charge: null }), [0, 0]);
});

test("a mining laser: its name and shortcut, its optimal range, its amount per cycle (Civilian Miner)", () => {
  const rows = moduleTooltipRows(facts({ typeID: 3651, typeName: "Civilian Miner", groupID: 54, shortcut: "F2", turret: true,
    attrs: { 54: 10000, 73: 10000, 77: 6.9 } }), word, (m) => fmtDist(m));
  assert.deepEqual(rows.map((r) => [r.text, r.shortcut ?? null, r.iconSize]), [
    ["<b>Civilian Miner</b>", "F2", 26],
    ["Optimal range within 10 km", null, 24],
    ["7 m³ per 10s (0.7 m³/s)", null, 24],
  ]);
});

test("reload uses the live ring clock, including the last fraction, until it expires", () => {
  const words = { "/Carbon/UI/Common/DateTimeQuantity/DateTimeShort2Elements": "{value1}:{value2}" };
  const reload = { chargeTypeID: 222, durationMs: 61000, startedAtMs: 100, startedAtSimMs: 5000 };
  assert.equal(reloadCountdown(reload, 200000, 5000, words), "01:01");
  assert.equal(reloadCountdown(reload, 300000, 5001, words), "01:00");
  assert.equal(reloadCountdown(reload, 400000, 5001, words), "01:00");
  assert.equal(reloadCountdown(reload, 400000, 65999, words), "00:00");
  assert.equal(reloadCountdown(reload, 400000, 66000, words), null);
  assert.equal(reloadCountdown(reload, 3099, undefined, words), "00:58");
  assert.equal(reloadCountdown(reload, 61100, undefined, words), null);
  assert.equal(reloadCountdown(reload, 200, 5000, {}), null);
  assert.equal(reloadCountdown(undefined, 200, 5000, words), null);
});

test("a reactivation reading uses its local attribute label ahead of a simultaneous reload", () => {
  const base = facts({ attributeName: id => id === 669 ? "Cooldown" : id === 1795 ? "Ammunition" : null, reloadText: "00:06" });
  const rows = moduleTooltipRows({ ...base, reactivationText: "02:17" }, word, fmtDist);
  assert.deepEqual(rows.slice(1).map(row => [row.text, row.value]), [["Cooldown", "02:17"], ["Ammunition", "00:06"]]);
  assert.equal(moduleTooltipRows(base, word, fmtDist).length, 2);
});

test("repairing modules round damage up and show the localized clock after the other countdowns", () => {
  const base = facts({ damagePercent: 7.001, repairing: true, repairTimeText: "00:19", attrs: { 54: 100 },
    reactivationText: "00:12", attributeName: () => null, reloadText: "00:04" });
  const rows = moduleTooltipRows(base, word, fmtDist);
  assert.match(rows[0]!.text, /8% damaged \(repairing\)/);
  assert.deepEqual(rows.slice(1).map(row => row.text), ["Range within 100 m", "Reactivation Delay", "Reload Time", "Time to repair"]);
  assert.deepEqual(rows.at(-1), { icon: null, iconSize: 24, text: "Time to repair", value: "00:19" });
  const pending = moduleTooltipRows({ ...base, chargePending: true }, word, fmtDist);
  assert.deepEqual(pending.slice(1), rows.slice(2));
  const ended = moduleTooltipRows({ ...base, damagePercent: 0, repairTimeText: null }, word, fmtDist);
  assert.doesNotMatch(ended[0]!.text, /damaged|repairing/);
  assert.equal(ended.at(-1)?.text, "Reload Time");
  const canceled = moduleTooltipRows({ ...base, damagePercent: .07 * 100, repairing: false }, word, fmtDist);
  assert.match(canceled[0]!.text, /7% damaged$/);
  assert.equal(canceled.at(-1)?.text, "Reload Time");
});

test("a crystal reports its own fractional wear on the charge row, apart from the gun's heat", () => {
  const charge = { typeID: 23071, groupID: 86, quantity: 1, name: "Imperial Navy Multifrequency S" };
  const base = facts({ groupID: 53, typeName: "Gatling Pulse Laser I", charge, damagePercent: 1.6,
    chargeAttr: id => id === 3 ? .00025 : null });
  const rows = moduleTooltipRows(base, word, fmtDist);
  assert.match(rows[0]!.text, /2% damaged$/);
  assert.equal(rows[1]!.text, "<b>Imperial Navy Multifrequency S</b><br>0.025% damaged");
  for (const facts of [{ ...base, chargePending: true }, { ...base, chargeAttr: () => 0 }, { ...base, chargeAttr: () => null }]) {
    assert.equal(moduleTooltipRows(facts, word, fmtDist)[1]!.text, "<b>Imperial Navy Multifrequency S</b>");
  }
  const empty = moduleTooltipRows({ ...base, charge: { ...charge, quantity: 0 } }, word, fmtDist);
  assert.equal(empty.length, 1);
  const mining = moduleTooltipRows({ ...base, groupID: 483, charge: { ...charge, typeID: 18036, groupID: 482, name: "Mining crystal" },
    chargeAttr: id => id === 3 ? .48 : null }, word, fmtDist);
  assert.equal(mining[1]!.text, "<b>Mining crystal</b><br>48% damaged");
  // The supplied English label rounds to whole percent. The crystal uses
  // the label's precision, unlike the module's round-up rule.
  const whole = moduleTooltipRows({ ...base, chargeAttr: id => id === 3 ? .01125 : null },
    (label, args) => label.endsWith("/ModuleDamaged") ? Math.round(Number(args.percentageNum)) + "% damaged" : word(label, args), fmtDist);
  assert.match(whole[1]!.text, /1% damaged$/);
});

test("a reload can arrive before the charge type, quantity and effective range", () => {
  const notice = { chargeTypeID: 185, startedAtMs: 5000, durationMs: 10000 };
  const empty = facts({ typeID: 484, groupID: 55, turret: true, attrs: { 54: 1000 } });
  const chargePending = waitingForCharge(notice, undefined, false, 5001);
  const rows = moduleTooltipRows({ ...empty, chargePending, reloadText: "00:09", attributeName: () => null }, word, fmtDist);
  assert.deepEqual(rows.at(-1), { icon: null, iconSize: 24, text: "Reload Time", value: "00:09" });
  assert.deepEqual(moduleRangeParts({ ...empty, chargePending }), [0, 0]);
  assert.ok(waitingForCharge(notice, 178, true, 5010));
  assert.ok(waitingForCharge(notice, 185, false, 15002));
  assert.equal(waitingForCharge(notice, 185, true, 15002), false);
  assert.equal(waitingForCharge(notice, undefined, false, 15002), false);
  assert.equal(waitingForCharge(undefined, undefined, false, 5001), false);
});

test("a reserved stack counts down without combining its damage with an empty gun's range", () => {
  const base = facts({ typeID: 484, typeName: "125mm Gatling AutoCannon I", groupID: 55, turret: true,
    attrs: { 51: 2160, 64: 2.96484375, 54: 1000 }, charge: { typeID: 185, groupID: 83, name: "EMP S", quantity: 17 },
  });
  const pending = moduleTooltipRows({ ...base, chargePending: true, reloadText: "00:02", attributeName: () => null }, word, fmtDist);
  assert.deepEqual(pending.at(-1), { icon: null, iconSize: 24, text: "Reload Time", value: "00:02" });
  assert.ok(!pending.some(row => /Damage Per Second|range within/.test(row.text)));
  const ready = moduleTooltipRows({ ...base, attr: id => id === 54 ? 500 : base.attr(id),
    chargeAttr: id => ({ 114: 9, 116: 2, 117: 1 } as Record<number, number>)[id] ?? null }, word, fmtDist);
  assert.ok(ready.some(row => row.text === "Damage Per Second 16.5"));
  assert.ok(ready.some(row => row.text === "Optimal range within 500 m"));
  assert.deepEqual(ready.find(row => row.values)?.values?.map(v => v.text), ["27 HP", "3 HP", "6 HP"]);
});

test("a loaded Breacher Pod shows its damage cap once and the effect duration", () => {
  const launcher = facts({
    typeID: 85085, typeName: "Medium Breacher Pod Launcher", groupID: 4807, launcher: true, usesMissiles: true,
    attrs: { 51: 12000, 64: 1.5 }, attributeName: id => id === 5735 ? "Damage effect duration" : null,
    charge: { typeID: 85089, groupID: null, quantity: 1, name: "SCARAB Breacher Pod M" },
    chargeAttr: id => id === 5736 ? 500 : id === 5735 ? 60000 : null,
  });
  const read = (f: ModuleTooltipFacts) => moduleTooltipRows(f, word, fmtDist).map(row => row.text)
    .filter(text => text?.startsWith("Damage"));
  assert.deepEqual(read(launcher), ["Damage Per Second 750.0", "Damage effect duration: 60s"]);
  assert.deepEqual(read({ ...launcher, charge: null }), []);
  assert.deepEqual(read({ ...launcher, chargePending: true }), []);
});

test("a turret: optimal and falloff, its damage per second and types, its tracking (Civilian Gatling Railgun)", () => {
  // The client: rate of fire 1692.8 ms, damage multiplier 1.25, thermal 2 and kinetic 3 of its own (no charge).
  const rows = moduleTooltipRows(facts({ typeID: 3638, typeName: "Civilian Gatling Railgun", groupID: 74, shortcut: "F1", turret: true,
    attrs: { 54: 5280, 158: 2100, 160: 550, 51: 1692.8, 64: 1.25, 118: 2, 117: 3 } }), word, (m) => fmtDist(m));
  assert.deepEqual(rows.map((r) => r.values ? r.values.map((v) => v.text).join(" ") : r.text), [
    "<b>Civilian Gatling Railgun</b>",
    "Falloff range within 7,380 m<br>Optimal range within 5,280 m",
    "Damage Per Second 3.7",
    "Damage caused",
    "3 HP 4 HP",
    "Turret Tracking: 550.00",
  ]);
});

test("one damage type is written by its name", () => {
  const rows = moduleTooltipRows(facts({ typeID: 1, typeName: "Gun", groupID: 74, turret: true, attributeName: () => "Kinetic damage",
    attrs: { 51: 2000, 64: 1, 117: 10 } }), word, (m) => fmtDist(m));
  assert.deepEqual(rows.slice(1).map((r) => r.text), ["Damage Per Second 5.0", "10 HP Kinetic damage"]);
});

test("an afterburner not running: the ship's velocity now and with the module's boost on its mass and addition", () => {
  // 1MN Civilian Afterburner on an Ibis: the client says 339.25 m/s without, 522.85 m/s with.
  const rows = moduleTooltipRows(facts({ typeID: 21857, typeName: "1MN Civilian Afterburner", groupID: 46, shortcut: "Alt-F1",
    attrs: { 20: 60, 567: 1500000, 796: 500000 }, ship: { 37: 339.25, 4: 1163000 } }), word, (m) => fmtDist(m));
  assert.equal(rows[1]!.text, "Max Velocity without: 339.25 m/s\nMax Velocity with: 522.85 m/s");
});

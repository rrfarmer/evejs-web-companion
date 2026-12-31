import test from "node:test";
import assert from "node:assert/strict";
import { newBuffBarLayout, NO_BUFFS, relaidBuffBar, shownBuffSlots, slotTimerRings } from "../bridge/buffBar.ts";
import { visibleDots, type DotApplication } from "../bridge/dotWeapons.ts";
import { dotHintRows, maximumHitPoints, type DotHintWriter } from "./dotWeaponHints.ts";

const write: DotHintWriter = {
  current: "Current", pending: "Pending", dps: value => value + " DPS", total: value => "Total " + value,
  interval: value => value / 1000 + "s", character: id => "Pilot " + id, target: id => "Ship " + id,
};
const hit = (changes: Partial<DotApplication> = {}): DotApplication => ({
  attackerID: 1, targetID: 21, weaponTypeID: 85085, hpRatio: 0.0049, maxDamage: 120,
  expiresMs: 21_000, active: false, ...changes,
});
const me = 5, active = hit({ active: true });
const incoming = (rows: DotApplication[]) => visibleDots(new Map([[21, rows]]), 21, me, () => true, 1000);

test("victim damage uses maximum shield, armor and hull, truncates and never exceeds the cap", () => {
  const hp = maximumHitPoints({ 263: 2500, 265: 1500, 9: 1234 });
  assert.equal(hp, 5234);
  assert.equal(maximumHitPoints({ 263: 2000, 9: 1234 }), null);
  assert.equal(maximumHitPoints({ 263: 0, 265: 0, 9: 10 }), 10);
  const dots = incoming([active]);
  const harm = (max: number | null) => dotHintRows("dotWeaponTarget", dots, max, 1000, write)[2];
  assert.deepEqual(harm(hp), { col1: "25 DPS", col2: "Pilot 1", col3: "20s", fullRowText: null });
  assert.equal(harm(100000)?.col1, "120 DPS");
  assert.equal(harm(null)?.col1, "—");
  assert.deepEqual(dotHintRows("electronic", dots, null, 1000, write), []);
});

test("the victim sees current damage and only pending hits that can take over from the same pilot", () => {
  const dots = incoming([active, hit({ expiresMs: 31_000 }), hit({ hpRatio: 0.003, expiresMs: 25_000 }),
    hit({ expiresMs: 19_000 }), hit({ attackerID: 3, hpRatio: 0.002, expiresMs: 10_000 })]);
  const rows = dotHintRows("dotWeaponTarget", dots, 10000, 1000, write);
  assert.deepEqual(rows.map(r => r.fullRowText ?? [r.col1, r.col2, r.col3]), [
    "Total 30s", "Current", ["49 DPS", "Pilot 1", "20s"], "Pending",
    ["49 DPS", "Pilot 1", "30s"], ["20 DPS", "Pilot 3", "9s"],
  ]);
});

test("the attacker sees the cap and the longest pending application per visible target, soonest first", () => {
  const rows = [active, hit({ expiresMs: 7000 }), hit({ expiresMs: 16_000 })];
  const outgoing = visibleDots(new Map([[21, rows], [22, [hit({ targetID: 22, expiresMs: 8000 })]]]), 23, 1, () => true, 1000);
  assert.equal(outgoing.latestExpiryMs, null);
  const hint = dotHintRows("dotWeaponAttacker", outgoing, 10, 1000, write);
  assert.deepEqual(hint.map(r => r.fullRowText ?? [r.col1, r.col2, r.col3]), [
    "Current", ["120 DPS", "Ship 21", "20s"], "Pending", ["120 DPS", "Ship 22", "7s"], ["120 DPS", "Ship 21", "15s"],
  ]);
});

test("incoming and outgoing slots are independent and leave at the end of the simulation timer", () => {
  const byTarget = new Map([[21, [active]], [33, [hit({ attackerID: me, targetID: 33, expiresMs: 7000 })]]]);
  let layout = newBuffBarLayout();
  function slots(at: number) {
    layout = relaidBuffBar(layout, NO_BUFFS, 55000, visibleDots(byTarget, 21, me, () => true, at));
    return shownBuffSlots(layout).sort();
  }
  assert.deepEqual(slots(1000), ["dotWeaponAttacker", "dotWeaponTarget"]);
  assert.deepEqual(slots(8000), ["dotWeaponTarget"]);
  const timer = { key: "dot" as const, fromMs: 1000, endMs: 21000 };
  assert.deepEqual(slotTimerRings([], timer, 55000, -123, 11000), [{ key: "dot", left: 0.5 }]);
  assert.deepEqual(slotTimerRings([], timer, 75000, 0, 11000), [{ key: "dot", left: 0.5 }]);
  assert.deepEqual(slotTimerRings([], timer, 3000, 8000), [{ key: "dot", left: 0.5 }]);
  assert.deepEqual(slotTimerRings([], timer, 75000, 0, 21000), []);
  assert.deepEqual(slots(21000), []);
});

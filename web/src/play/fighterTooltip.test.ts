import assert from "node:assert/strict";
import test from "node:test";
import { fighterTooltipRows } from "./fighterTooltip.ts";

const facts: Parameters<typeof fighterTooltipRows>[0] = {
  name: "Firbolg I", icon: "fighter", count: 6, shortcut: "Alt+1", status: "Ready", telemetry: null,
  figures: {
    attacks: [
      { slot: 0, abilityID: 14, dps: 73.81, optimal: 4400, falloff: 1000 },
      { slot: 2, abilityID: 17, dps: 0, optimal: 9000, falloff: 0 },
    ],
    targeting: 45000, resolution: 700, signature: 110,
  },
  abilityName: slot => slot === 0 ? "Blaster Cannon" : null,
  attribute: id => ({ icon: String(id), name: "Stat " + id }),
};
const dist = (n: number) => n + " m";

test("the card shows a ready flight's assigned count, its per-weapon ranges and targeting stats", () => {
  const rows = fighterTooltipRows(facts, () => null, dist);
  assert.deepEqual(rows.map(row => row.text), [
    "<b>6× Firbolg I</b>", "Blaster Cannon · 73.8 DPS", "Range 5400 m\nOptimal 4400 m", "Range 9000 m", "Ready",
    "Stat 76  45000 m", "Stat 564  700.0 mm", "Stat 552  110.0 m",
  ]);
  assert.equal(rows[0]!.shortcut, "Alt+1");
  assert.deepEqual(rows.slice(-3).map(row => row.icon), ["76", "564", "552"]);
});

test("a live reading of zero shields gives one damaged survivor, including when fitting is unavailable", () => {
  const rows = fighterTooltipRows({ ...facts, count: 1, figures: null, telemetry: { speed: 305.92, distance: 60, shield: 0 } },
    (name, args) => {
      if (name.endsWith("WitDamage")) {
        assert.deepEqual(args, { damagePercentage: 100, numFighters: 0 });
        return "100% damage";
      }
      return null;
    }, dist);
  assert.deepEqual(rows.map(r => r.text), ["<b>Firbolg I</b>", "<color=#ffff5555>100% damage</color>", "305 m/s · 60 m"]);
  assert.equal(rows[2]!.icon, "37");
});

test("the fighter tooltip passes unrounded DPS to the local formatter and omits damage at the healthy threshold", () => {
  for (const shield of [null, .99, 1]) {
    const rows = fighterTooltipRows({ ...facts, telemetry: { speed: 0, distance: 50, shield } }, (label, args) => {
      if (label.endsWith("DamagePerSecondAbility")) {
        assert.deepEqual(args, { abilityName: "Blaster Cannon", dps: 73.81 });
        return "Localized damage figure";
      }
      return null;
    }, dist);
    assert.equal(rows[1]!.text, "Localized damage figure");
    assert.equal(rows[4]!.text, "0 m/s · 50 m");
  }
});

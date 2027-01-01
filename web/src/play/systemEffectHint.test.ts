import assert from "node:assert/strict";
import test from "node:test";
import { getShipTraits } from "../app/api.ts";
import type { ShipTraitBonus, ShipTraitsHeld } from "../bridge/hullBrowser.ts";
import { buffHintPosition, gateHighlightPosition, timerHintPosition } from "../ui/buffHint.ts";
import { NUMBERED_EFFECT, PLAIN_EFFECT, systemEffectHint } from "./systemEffectHint.ts";

const held: ShipTraitsHeld = { traits: new Map(), unitNameIDs: new Map([[105, 600]]) };
const words = {
  [NUMBERED_EFFECT]: '<b><color="{color}">{[numeric]value, decimalPlaces=1}{unit}</color></b> {bonusText}',
  [PLAIN_EFFECT]: '<b><color="{color}">·</color></b> {bonusText}',
  "#600": "%", "#700": "<b>ship velocity</b>", "#701": "ship agility", "#702": "text only",
};
const base: ShipTraitBonus = { bonus: 30, importance: 1, isPositive: true, nameID: 700, unitID: 105 };
const penalty = { ...base, bonus: 15, nameID: 701, importance: 3, isPositive: false };

test("system effect lines sort by importance and color only the localized amount using the supplied benefit flag", () => {
  const misc = [penalty, { ...base, bonus: null, importance: 2, nameID: 702 }, base];
  assert.deepEqual(systemEffectHint({ skills: [], role: [], misc }, held, words), [
    { prefix: "", value: "30%", suffix: " ship velocity", tone: "bonus" },
    { prefix: "", value: "·", suffix: " text only", tone: "neutral" },
    { prefix: "", value: "15%", suffix: " ship agility", tone: "penalty" },
  ]);
  assert.equal(misc[0], penalty);
});

test("system effects retain the local template order, round fractions and skip missing messages", () => {
  const misc = [{ ...base, bonus: -2.25 }, { ...penalty, nameID: null }, { ...base, nameID: 723 }];
  assert.deepEqual(systemEffectHint({ skills: [], role: [], misc }, held, {
    ...words, [NUMBERED_EFFECT]: '{bonusText} <color="{color}">{[numeric]value, decimalPlaces=1}{unit}</color>',
  }), [{ prefix: "ship velocity ", value: "-2.3%", suffix: "", tone: "bonus" }]);
});

test("the ship traits read retains the system icon, false polarity and ordinary trait rows without polarity", async () => {
  const plain = { bonus: 20, importance: 1, nameID: 700, unitID: null };
  const data = await getShipTraits([30845, 601], { fetch: async input => {
    assert.equal(String(input), "/api/client-data/ship-traits?typeIDs=30845,601");
    return Response.json({ ok: true, available: true, traits: {
      30845: { iconID: 24303, misc: [base, penalty] },
      601: { role: [plain] },
    }, unitNameIDs: { 105: 600 } });
  } });
  assert.deepEqual(data.traits[30845], { iconID: 24303, skills: [], role: [], misc: [base, penalty] });
  assert.deepEqual(data.traits[601], { skills: [], role: [plain], misc: [] });
  assert.equal(data.unitNameIDs[105], 600);
  assert.deepEqual(systemEffectHint({ skills: [], role: [], misc: [plain] }, held, words),
    [{ prefix: "", value: "20", suffix: " ship velocity", tone: "neutral" }]);
});

test("timer details stay joined to the dial when the engagement list opens above a short desktop", () => {
  const dial = { left: 56, top: 194 };
  assert.deepEqual(timerHintPosition(dial, 240, 154, 900, 350), { left: 72, top: 56 });
  assert.deepEqual(timerHintPosition(dial, 240, 140, 900, 350), { left: 72, top: 210 });
  assert.deepEqual(timerHintPosition({ left: 104, top: 12 }, 300, 72, 1024, 720), { left: 120, top: 28 });
  assert.deepEqual(timerHintPosition({ left: 300, top: 140 }, 240, 280, 380, 350), { left: 140, top: 70 });
  assert.deepEqual(timerHintPosition(dial, 300, 400, 280, 350), { left: 0, top: 0 });
});

test("the lock highlight leaves the neighboring cloak visible and points at the link on narrow screens", () => {
  const dial = { left: 104, right: 136, top: 12, bottom: 44 };
  assert.deepEqual(gateHighlightPosition(dial, 204, 30, 1440, 900, false), { left: 144, top: 13, side: "right", tip: 0 });
  assert.deepEqual(gateHighlightPosition(dial, 204, 30, 1440, 900, true), { left: 104, top: 52, side: "below", tip: 16 });
  assert.deepEqual(gateHighlightPosition(dial, 204, 30, 280, 300, false), { left: 76, top: 52, side: "below", tip: 44 });
  assert.deepEqual(gateHighlightPosition({ ...dial, top: 220, bottom: 252 }, 204, 30, 280, 256, true),
    { left: 76, top: 182, side: "above", tip: 44 });
});

test("effect hints face away from the capacitor and follow a shifted HUD inside the viewport", () => {
  const slot = { top: 200, bottom: 240, left: 696, right: 744 };
  assert.deepEqual(buffHintPosition(slot, 300, 142, 1440, 900), { top: 246, left: 570 });
  assert.deepEqual(buffHintPosition({ ...slot, top: 658, bottom: 698 }, 300, 142, 1440, 900),
    { top: 510, left: 570 });
  assert.deepEqual(buffHintPosition({ ...slot, left: 2, right: 50 }, 300, 142, 1024, 720), { top: 246, left: 6 });
  assert.deepEqual(buffHintPosition({ ...slot, left: 976, right: 1024 }, 300, 142, 1024, 720), { top: 246, left: 718 });
});

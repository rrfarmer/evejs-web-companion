import assert from "node:assert/strict";
import test from "node:test";
import { get } from "svelte/store";
import { combatMessageRows, defaultMessagePosition, messageAnchor, messageRect, readMessagePosition } from "./messagePosition.ts";
import { combatAlignment, messageBoxes, resetCombatAlignment, setCombatAlignment } from "../ui/combatSettings.ts";

const area = { width: 1440, height: 900 };
const general = { width: 300, height: 32 };

test("wrapped combat messages move earlier lines above them and keep their lower edge anchored", () => {
  const rows = combatMessageRows([40, 16, 22.3, 60]);
  assert.deepEqual(rows, { offsets: [5, 45, 65, 88], height: 153 });
  const config = defaultMessagePosition("combat", 560, false);
  const rect = messageRect(config, { width: 900, height: 560 }, { width: 940, height: rows.height });
  assert.deepEqual(rect, { left: 0, top: 72, width: 900 });
  assert.deepEqual(combatMessageRows([20, 20]), { offsets: [5, 25], height: 50 });
});

test("legacy notifications use the bottom of the message, with separate defaults for each HUD edge", () => {
  for (const [height, top, generalY, combatY] of [
    [900, false, 180, 288], [560, false, 175, 225], [900, true, 675, 630], [560, true, 420, 392],
  ] as const) {
    const notice = defaultMessagePosition("general", height, top);
    assert.equal(notice.topOffset, generalY);
    assert.equal(defaultMessagePosition("combat", height, top).topOffset, combatY);
    assert.deepEqual(messageRect(notice, { ...area, height }, general), { left: 570, top: generalY - 32, width: 300 });
    assert.equal(messageRect(notice, { ...area, height }, { ...general, height: 80 }).top, generalY - 80);
  }
});

test("both localized examples fit above the legacy HUD at compact height", () => {
  for (const top of [true, false]) {
    const screen = { width: 900, height: 560 };
    const a = messageRect(defaultMessagePosition("general", 560, top, 58), screen, { width: 300, height: 58 });
    const b = messageRect(defaultMessagePosition("combat", 560, top, 52), screen, { width: 400, height: 52 });
    assert.ok(top ? a.top >= b.top + 52 + 10 : b.top >= a.top + 58 + 10);
    assert.equal(defaultMessagePosition("general", 560, top).topOffset, top ? 420 : 175);
    assert.equal(defaultMessagePosition("combat", 560, top).topOffset, top ? 392 : 225);
  }
});

test("dragging across the 200 px margin changes the anchor without a jump", () => {
  for (const [left, align] of [[0, "TOPLEFT"], [199, "TOPLEFT"], [200, "CENTERTOP"],
    [940, "CENTERTOP"], [941, "TOPRIGHT"], [1140, "TOPRIGHT"]] as const) {
    const saved = messageAnchor(left, 300, 1140, "auto");
    assert.equal(saved.align, align);
    assert.deepEqual(messageRect(saved, area, general), { left, top: 268, width: 300 });
  }
  assert.equal(messageAnchor(60, 300, 150, "auto").textAlign, "left");
  assert.equal(messageAnchor(90, 300, 150, "auto").textAlign, "right");
  assert.equal(messageAnchor(75, 300, 150, "auto").textAlign, "center");
});

test("edges survive resize, multiline combat text and explicit text alignment", () => {
  const saved = messageAnchor(1100, 630, 1140, "auto");
  assert.equal(saved.left, 40);
  assert.deepEqual(messageRect(saved, { width: 900, height: 560 }, { width: 400, height: 70 }),
    { left: 460, top: 490, width: 400 });
  assert.deepEqual(messageRect(saved, area, general), { left: 1100, top: 598, width: 300 });
  for (const a of ["right", "center", "left"] as const) {
    const anchored = messageAnchor(8, 20, 1140, a);
    assert.equal(anchored.textAlign, a);
    assert.deepEqual(messageRect(anchored, area, general), { left: 8, top: 0, width: 300 });
    assert.deepEqual(messageRect(anchored, { width: 220, height: 20 }, general), { left: 0, top: 0, width: 220 });
  }
});

test("invalid or incomplete saved positions fall back to dynamic defaults", () => {
  const p = messageAnchor(100, 100, 600, "auto");
  assert.deepEqual(readMessagePosition(JSON.stringify(p)), p);
  for (const raw of [null, "{", "null", "{}", '{"topOffset":50}', JSON.stringify({ ...p, align: "unknown" }),
    JSON.stringify({ ...p, left: "50" }), JSON.stringify({ ...p, textAlign: "auto" }), JSON.stringify({ ...p, topOffset: Infinity })]) {
    assert.equal(readMessagePosition(raw), null);
  }
});

test("resetting a pilot's alignment resets both frames without touching another pilot", () => {
  const first = messageBoxes(1101), second = messageBoxes(1102);
  const a = messageAnchor(0, 100, 600, "auto"), b = messageAnchor(600, 300, 600, "auto");
  first.general.set(a);
  first.combat.set(b);
  second.general.set(b);
  second.combat.set(a);
  assert.equal(get(messageBoxes(1101).general), a);
  assert.equal(get(first.combat), b);
  setCombatAlignment("right");
  resetCombatAlignment(1101);
  assert.equal(get(combatAlignment), "auto");
  assert.equal(get(first.combat), null);
  assert.equal(get(first.general), null);
  assert.equal(get(second.general), b);
  assert.equal(get(second.combat), a);
});

test("the old shared combat anchor is carried over once and each following edit stays with the pilot", t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const oldKey = "companion.play.damageMessages_config";
  const pos = messageAnchor(30, 230, 700, "auto");
  const saved = new Map([[oldKey, JSON.stringify(pos)]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });

  assert.equal(get(messageBoxes(null).combat), null);
  assert.equal(saved.has(oldKey), true);
  assert.deepEqual(get(messageBoxes(1201).combat), pos);
  assert.equal(saved.has(oldKey), false);
  assert.equal(saved.get(oldKey + ".1201"), JSON.stringify(pos));
  assert.equal(get(messageBoxes(1202).combat), null);
  messageBoxes(1202).general.set(pos);
  resetCombatAlignment(1201);
  assert.deepEqual([...saved.keys()], ["companion.play.generalMessages_config.1202"]);
  resetCombatAlignment(1202);
  assert.equal(saved.size, 0);
});

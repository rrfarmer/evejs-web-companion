import test from "node:test";
import assert from "node:assert/strict";
import { safetyLockReason } from "../space/crimewatch.ts";
import { safetyHint, safetyPosition, starterMapText } from "./legacySafety.ts";

test("the pointer follows both legacy HUD alignments and stays on the button near the edge", () => {
  const low = { left: 640, top: 720, bottom: 744, width: 24 };
  const bottom = safetyPosition(low, false, 1440, 900, 300);
  assert.deepEqual([bottom.left, bottom.top, bottom.pointer, bottom.down], [512, 397, 140, false]);
  const high = { ...low, left: 8, top: 104, bottom: 128 };
  const top = safetyPosition(high, true, 1280, 800, 300);
  assert.deepEqual([top.left, top.top, top.pointer, top.down], [8, 151, 16, true]);
  const small = safetyPosition({ ...high, left: 218 }, false, 250, 420, 360);
  assert.equal(small.width, 234);
  assert.ok(small.down && small.top + small.maxHeight <= 412);
});

test("safety hints use local words and distinguish safe space from high-security structure control", () => {
  const word = (label: string) => label.split("/").at(-1)!;
  assert.deepEqual(safetyHint(1, null, word), { title: "SafetyButtonPartialHint", lines: ["SafetyButtonPartialOptionHint"] });
  assert.equal(safetyHint(2, "structure", word).lines[0], "SafetyLockedToFullInHighSecStructures");
  assert.equal(safetyHint(2, "safe", word).lines[0], "SafetyLockedToFullInSafeSec");
  assert.equal(safetyHint(0, null, null).title, "Safety disabled");
});

test("the starter system lock takes precedence when a pilot also controls a structure", () => {
  assert.equal(safetyLockReason(.95, true), "safe");
  assert.equal(safetyLockReason(.95), "safe");
  assert.equal(safetyLockReason(.949), null); // Chaven
  assert.equal(safetyLockReason(1), "safe"); // Mettle
  assert.equal(safetyLockReason(.9, true), "structure");
  assert.equal(safetyLockReason(.45, true), "structure");
  assert.equal(safetyLockReason(.9), null);
  assert.equal(safetyLockReason(.449, true), null);
  assert.equal(safetyLockReason(null, true), null);
});

test("the starter note substitutes both labels without dropping the clickable words", () => {
  assert.deepEqual(starterMapText((_, own) => own),
    { before: "Safety is locked to full in this system. Show ", link: "security rules", after: " on map." });
  const values: Record<string, string> = { StarterSecSafetyMessage: "({link}) is locked.", ShowOnMap: "See {link}", LinkText: "map" };
  assert.deepEqual(starterMapText(key => values[key.split("/").at(-1)!]!), { before: "(See ", link: "map", after: ") is locked." });
});

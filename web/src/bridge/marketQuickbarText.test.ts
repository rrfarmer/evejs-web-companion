import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_QUICKBAR, addFolder, addType, importQuickbar, quickbarLines, quickbarText, typesInFolder } from "./marketQuickbar.ts";

const NAMES: Record<number, string> = { 34: "Tritanium", 35: "Pyerite", 587: "Rifter" };
const typeName = (id: number) => NAMES[id] ?? "";
const typeOf = (text: string) => Number(Object.entries(NAMES).find(([, name]) => name === text)?.[0] ?? 0) || null;

function sample() {
  const ships = addFolder(EMPTY_QUICKBAR, "Ships");
  const ore = addFolder(ships.quickbar, "Minerals");
  const deep = addFolder(ore.quickbar, "Common", ore.folder.id);
  let bar = addType(deep.quickbar, 587, ships.folder.id);
  bar = addType(bar, 34, deep.folder.id, 5000);
  bar = addType(bar, 35, 0, "cheap");
  return { bar, deep: deep.folder.id };
}

test("the quickbar is written as the client's text: folders first, a + for each step, a type's extra text in brackets", () => {
  assert.equal(quickbarText(sample().bar, typeName), ["+ Minerals", "++ Common", "-- Tritanium [5000]", "+ Ships", "- Rifter", "Pyerite [cheap]"].join("\r\n"));
});

test("that text read back is the same quickbar", () => {
  const { bar } = sample();
  const read = importQuickbar(EMPTY_QUICKBAR, quickbarLines(quickbarText(bar, typeName)), typeOf, false);
  assert.deepEqual([read.added, read.failed], [6, []]);
  assert.equal(quickbarText(read.quickbar, typeName), quickbarText(bar, typeName));
});

test("an import adds to what is there, or takes its place, and says which lines name no type", () => {
  const { bar } = sample();
  const lines = quickbarLines("+ New\n- Rifter [2]\n- Nothing Of The Kind\n");
  const added = importQuickbar(bar, lines, typeOf, false);
  assert.equal(added.quickbar.entries.length, bar.entries.length + 2);
  assert.deepEqual(added.failed, ["Nothing Of The Kind"]);
  const replaced = importQuickbar(bar, lines, typeOf, true).quickbar;
  assert.deepEqual(replaced.entries.map((entry) => [entry.id, entry.parent, entry.label, entry.extraText]), [[1, 0, "New", undefined], [2, 1, 587, 2]]);
});

test("the types of a folder alone are the ones the ticker shows", () => {
  const { bar, deep } = sample();
  assert.deepEqual(typesInFolder(bar, deep), [34]);
  assert.deepEqual(typesInFolder(bar, 0), [35]);
});

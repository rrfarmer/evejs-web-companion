import test from "node:test";
import assert from "node:assert/strict";
import { createSystemWideEffects } from "./systemWideEffects.ts";
import { newBuffBarLayout, shownBuffSlots, SYSTEM_EFFECTS_CHILD, type SystemEffectSource } from "../bridge/buffBar.ts";
import type { JsonValue } from "../bridge/wire.ts";

const item = 9941031000019, typeID = 30845;
const seat = { inSpace: true, solarSystemID: 31000019, shipID: 9001, structureID: null };
const long = (id: number) => ({ type: "long", value: String(id) });
const set = (ids: number[]) => ({
  type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items: ids }]],
});
const row = (source: number, ...effects: number[]) => [[long(source), typeID], set(effects)];
const prime = (...entries: JsonValue[]) => ({
  activeShipID: "9001", systemWideEffectsOnShip: { type: "dict", entries },
});
const start = "OnSystemWideEffectStart", stop = "OnSystemWideEffectStop";

function example() {
  let sources: readonly SystemEffectSource[] = [], updates = 0;
  const tracker = createSystemWideEffects(next => { sources = next; updates++; });
  tracker.observe(seat);
  return { ...tracker, read: () => sources, updates: () => updates };
}

test("a Dogma prime groups the set by source item and the last distinct stop removes its slot", () => {
  const t = example();
  t.beginPrime()(prime(row(item, 3, 4, 4), row(item + 1, 3), row(item + 2)));
  assert.deepEqual(t.read(), [
    { itemID: item, typeID, effectIDs: [3, 4] },
    { itemID: item + 1, typeID, effectIDs: [3] },
  ]);
  assert.equal(t.notice("OnEwarStart", []), false);
  t.notice(start, [3, long(item), typeID]);
  t.notice(stop, [3, item, typeID + 1]);
  t.notice(stop, [5, item, typeID]);
  assert.equal(t.updates(), 1);
  t.notice(stop, [3, item, typeID]);
  assert.deepEqual(t.read()[0]?.effectIDs, [4]);
  t.notice(stop, [4, long(item), typeID]);
  assert.deepEqual(t.read().map(s => s.itemID), [item + 1]);
  t.notice(stop, [3, item + 1, typeID]);
  assert.deepEqual(t.read(), []);
});

test("a late or cached GetAllInfo cannot undo the start and stop events received during a read", () => {
  const t = example(), answer = t.beginPrime();
  t.notice(start, [5, item, typeID]);
  t.notice(stop, [3, item, typeID]);
  t.notice(start, [4, item, typeID]);
  t.notice(stop, [4, item, typeID]);
  answer(prime(row(item, 3, 6)));
  assert.deepEqual(t.read()[0]?.effectIDs, [6, 5]);
  t.notice(stop, [5, item, typeID]);
  t.beginPrime()(prime(row(item, 3, 6)));
  assert.deepEqual(t.read()[0]?.effectIDs, [6]);
  assert.equal(t.needsPrime(), false);
});

test("the same hull changing systems and a pilot leaving the ship both retire old reads", () => {
  for (const away of [null, { ...seat, solarSystemID: 30000142 }, { ...seat, shipID: 9002 },
      { ...seat, inSpace: false }, { ...seat, structureID: 9001 }]) {
    const t = example(), late = t.beginPrime();
    t.notice(start, [7, item, typeID]);
    assert.equal(t.observe(seat), false);
    assert.equal(t.read().length, 1);
    t.observe(away);
    assert.deepEqual(t.read(), []);
    assert.equal(t.observe(seat), true);
    late(prime(row(item, 7)));
    t.beginPrime()({ ...prime(row(item, 7)), activeShipID: 9002 });
    assert.equal(t.read().length, 0);
    t.beginPrime()(prime(row(item, 8)));
    assert.deepEqual(t.read()[0]?.effectIDs, [8]);
  }
});

test("a missing prime, bad identity and empty or unreadable set never fabricate an icon", () => {
  const t = example();
  t.beginPrime()(null);
  t.beginPrime()({ activeShipID: 9001, systemWideEffectsOnShip: null });
  assert.ok(t.needsPrime());
  t.beginPrime()(prime(row(-1, 4), row(0, 7), row(item), [[item, typeID], { type: "list", items: [4] }]));
  for (const args of [[], [0, item, typeID], [4, -1, typeID], [3, 1e20, typeID], [4, item, null]]) t.notice(start, args);
  assert.deepEqual(t.read(), []);
  t.observe(null);
  t.notice(start, [9, item, typeID]);
  assert.deepEqual(t.read(), []);
});

test("the system effects container participates in buff ordering only while occupied", () => {
  const { children } = newBuffBarLayout();
  assert.equal(children[0], SYSTEM_EFFECTS_CHILD);
  const layout = { children: ["jam", SYSTEM_EFFECTS_CHILD, "other"], showing: new Set(["other", "jam"]) };
  assert.deepEqual(shownBuffSlots(layout), ["jam", "other"]);
  assert.deepEqual(shownBuffSlots(layout, true), ["jam", SYSTEM_EFFECTS_CHILD, "other"]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { NO_BUFFS, ewarNoticed, jamNoticed, jammersReset, jammersWithout, type BuffBarState } from "../bridge/buffBar.ts";
import { effectsByShip, overviewEffects, OVERVIEW_EFFECT_WORDS } from "./overviewEffects.ts";

const files = new Map([[2983, "res:/paint.png"], [1284, "res:/web.png"], [105, "res:/damp.png"]]);
const state: BuffBarState = { ...NO_BUFFS, iconFiles: files };
const paint = { sourceID: 20, targetID: 11, moduleID: 40, jammingType: "ewTargetPaint" };
const begin = { ...paint, started: true };
const stop = { ...paint, started: false };

test("two painters make one Overview icon until the last module stops", () => {
  const first = ewarNoticed(state, begin, 11);
  const both = ewarNoticed(first, { ...begin, moduleID: 41 }, 11);
  assert.equal(ewarNoticed(both, begin, 11), both);
  assert.equal(ewarNoticed(both, { ...stop, targetID: 99 }, 11), both);
  assert.equal(ewarNoticed(state, begin, 99), state);
  assert.equal(effectsByShip(both).get(20)?.length, 1);
  const second = ewarNoticed(both, stop, 11);
  assert.equal(effectsByShip(second).get(20)?.[0]?.label, "UI/Services/State/InflightState/Painting");
  assert.equal(effectsByShip(ewarNoticed(second, { ...stop, moduleID: 41 }, 11)).size, 0);
});

test("Overview effects are grouped by source and localized independently of the HUD", () => {
  let s = ewarNoticed(state, begin, 11);
  s = ewarNoticed(s, { ...begin, sourceID: 21, jammingType: "ewRemoteSensorDamp" }, 11);
  s = ewarNoticed(s, { ...begin, moduleID: 41, jammingType: "webify" }, 11);
  s = ewarNoticed(s, { ...begin, sourceID: 22, jammingType: "notAnEffect" }, 11);
  const indexed = overviewEffects(() => s);
  const rows = indexed();
  assert.equal(rows.size, 2);
  assert.deepEqual(rows.get(20)?.map(i => i.slot), ["webify", "ewTargetPaint"]);
  assert.equal(rows.get(21)?.[0]?.icon, files.get(105));
  for (const list of rows.values()) for (const effect of list) assert.ok(OVERVIEW_EFFECT_WORDS.includes(effect.label));
  assert.equal(indexed(), rows);
  s = { ...s, iconFiles: new Map() };
  assert.equal(indexed().size, 0);
  s = { ...s, iconFiles: files };
  assert.deepEqual(indexed(), rows);
  s = jammersReset(s);
  assert.equal(indexed().size, 0);
});

test("departures, early stops and changes of ship retire just the relevant cycles", () => {
  const jam = { ...paint, active: true, receivedAtMs: 1200, durationMs: 5000 };
  let s = jamNoticed(ewarNoticed(state, begin, 11), jam, 11);
  s = ewarNoticed(s, { ...begin, sourceID: 21 }, 11);
  s = jamNoticed(s, { ...jam, sourceID: 21 }, 11);
  assert.equal(s.activeJams.length, 2);
  assert.equal(jammersWithout(s, () => true), s);
  const kept = jammersWithout(s, id => id !== 20);
  assert.deepEqual(kept.activeJams.map(c => c.sourceID), [21]);
  assert.deepEqual(kept.jamTimers.get("ewTargetPaint")?.map(c => c.sourceID), [21]);
  assert.deepEqual([...effectsByShip(kept).keys()], [21]);
  assert.deepEqual(ewarNoticed(s, stop, 11), kept);
  assert.equal(jammersReset(kept).activeJams.length, 0);
  assert.equal(jammersReset(kept).jamTimers.size, 0);
});

import assert from "node:assert/strict";
import test from "node:test";
import { sensorPreferences } from "./sensorPreferences.ts";

test("legacy profile defaults carry over until a pilot changes a filter or the overlay", () => {
  const keys = new Map([["companion.ui.sensorSite.structure", "0"]]);
  const storage = { getItem: (k: string) => keys.get(k) ?? null, setItem: (k: string, v: string) => keys.set(k, v) };
  const scout = sensorPreferences(42, storage);
  assert.equal(scout.includes("structure"), false);
  assert.equal(scout.enabled, true);
  scout.toggle("structure");
  scout.toggleOverlay();
  const relog = sensorPreferences(42, storage);
  const pilot = sensorPreferences(43, storage);
  assert.equal(relog.enabled, false);
  assert.equal(relog.includes("structure"), true);
  assert.equal(pilot.enabled, true);
  assert.equal(pilot.includes("structure"), false);
  pilot.toggle("landmark");
  assert.equal(sensorPreferences(42, storage).includes("landmark"), true);
});

test("unavailable browser storage keeps filters and command changes live until the view closes", () => {
  const fail = () => { throw Error("unavailable"); };
  const settings = sensorPreferences(9, { getItem: fail, setItem: fail });
  const states: boolean[][] = [];
  const stop = settings.subscribe(() => states.push([settings.enabled, settings.includes("mission")]));
  settings.toggleOverlay();
  settings.toggle("mission");
  stop();
  settings.toggle("mission");
  assert.deepEqual(states, [[false, true], [false, false]]);
  assert.equal(settings.includes("mission"), true);
});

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

test("the system can suppress the overlay without rewriting the pilot's saved filters or toggle", () => {
  const saved = new Map<string, string>();
  const settings = sensorPreferences(42, { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) });
  settings.toggle("mission");
  const changes: boolean[][] = [];
  settings.subscribe(() => changes.push([settings.suppressed, settings.enabled]));
  settings.setSystem(30_002_187);
  for (const id of [30_100_000, 32_000_001, 34_000_001, 36_000_001]) {
    settings.setSystem(id);
    assert.equal(settings.suppressed, true);
    assert.equal(settings.enabled, false);
    assert.equal(settings.toggleOverlay(), false);
    settings.toggle("mission");
    assert.equal(settings.includes("mission"), false);
  }
  settings.setSystem(31_000_001);
  assert.deepEqual(changes, [[true, false], [false, true]]);
  assert.deepEqual([...saved], [["companion.ui.sensorSite.mission.42", "0"]]);
  assert.equal(settings.enabled, true);
});

test("return to normal space honors a previously disabled overlay", () => {
  const settings = sensorPreferences(9, null);
  assert.equal(settings.toggleOverlay(), true);
  settings.setSystem(30_100_000);
  assert.equal(settings.toggleOverlay(), false);
  settings.setSystem(30_002_187);
  assert.equal(settings.suppressed, false);
  assert.equal(settings.enabled, false);
  assert.equal(settings.toggleOverlay(), true);
  assert.equal(settings.enabled, true);
});

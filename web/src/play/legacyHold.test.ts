import { strict as assert } from "node:assert";
import { test } from "node:test";
import { holdChanged, holdGlow, holdKey, holdMenu, holdRows, trackedHold, TRACKED_HOLD_COLOR } from "./legacyHold.ts";

const cargo = { key: "cargo", label: "Cargo Hold", used: 250, capacity: 1000 };
const fuel = { key: "fuel", label: "Fuel Bay", used: 300, capacity: 400 };

test("a pilot's tracked bay survives the partial ship read and stays specific to that hull type", () => {
  assert.notEqual(holdKey(1, 100), holdKey(2, 100));
  assert.notEqual(holdKey(1, 100), holdKey(1, 200));
  assert.equal(holdKey(undefined, 100), null);
  assert.equal(holdKey(1, null), null);
  assert.equal(trackedHold([], "fuel"), undefined);
  assert.equal(trackedHold([cargo], "fuel"), cargo);
  assert.equal(trackedHold([cargo, fuel], "fuel"), fuel);
  assert.equal(trackedHold([fuel, cargo], "missing"), cargo);
});

test("Holds & Bays shows raw percentages and highlights only the tracked row", () => {
  assert.deepEqual(holdRows([cargo, fuel], "fuel"), [
    { label: "Cargo Hold", value: "25.00%" }, { label: "Fuel Bay", value: "75.00%", color: TRACKED_HOLD_COLOR },
  ]);
  assert.deepEqual(holdRows([{ ...cargo, used: 1200 }, { ...fuel, capacity: 0 }, { ...fuel, used: null }], "cargo")
    .map(h => h.value), ["120.00%", "0.00%", "—"]);
});

test("the cargo glow clips upward within the 32 px icon and the blink ignores initial and unchanged samples", () => {
  assert.equal(holdGlow(undefined).opacity, 0);
  assert.deepEqual(holdGlow(cargo), { top: 26, opacity: 0.24 });
  assert.equal(holdGlow({ ...cargo, used: 1 }).top, 34);
  assert.equal(holdGlow(fuel).top, 10);
  assert.deepEqual(holdGlow({ ...cargo, used: 1500 }), { top: 2, opacity: 0.6 });
  assert.equal(holdChanged(undefined, cargo), false);
  assert.equal(holdChanged(cargo, { ...cargo }), false);
  assert.equal(holdChanged(cargo, fuel), false);
  assert.equal(holdChanged({ ...cargo, used: null }, cargo), false);
  assert.equal(holdChanged(cargo, { ...cargo, used: 0 }), true);
  assert.equal(holdChanged(cargo, { ...cargo, used: 251 }), true);
  assert.equal(holdChanged(cargo, { ...cargo, capacity: 1250 }), true);
});

test("the sorted tracking submenu identifies the selection and returns the bay's actual key", () => {
  const chosen: string[] = [];
  const menu = holdMenu([fuel, cargo], "cargo", name => name + " (tracked)", key => chosen.push(key));
  assert.deepEqual(menu.map(m => m.label), ["Cargo Hold (tracked)", "Fuel Bay"]);
  menu[1]!.run();
  assert.deepEqual(chosen, ["fuel"]);
});

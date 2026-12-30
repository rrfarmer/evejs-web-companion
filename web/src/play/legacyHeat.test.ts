import test from "node:test";
import assert from "node:assert/strict";
import { heatOrder, heatTextureIndex, rackHeatControl, slotHeatState } from "./legacyHeat.ts";

const drive = { index: 1, itemID: 81, online: true, overloadable: true };
const spare = { ...drive, itemID: 82, index: 2 };
const passive = { ...drive, itemID: 80, index: 0, overloadable: false };

test("a locked online strip stays a hit target in both states and only offers the lock warning", () => {
  for (const overloaded of [true, false]) {
    const state = slotHeatState({ ...drive, overloaded });
    assert.equal(state, overloaded ? "On" : "Off");
    assert.equal(heatOrder(state, true, true), "locked");
    assert.equal(heatOrder(state, true, null), "locked");
    assert.equal(heatOrder(state, true, true, true), "locked");
    assert.equal(heatOrder(state, false, false), "disabled");
    assert.equal(heatOrder(state, false, true), overloaded ? "stop" : "start");
  }
});

test("offline, passive and unresolved modules have no heat order", () => {
  for (const m of [{ ...drive, online: false }, passive, { ...drive, overloadable: null }]) {
    const state = slotHeatState(m);
    assert.equal(state, "Disabled");
    assert.equal(heatOrder(state, false, true), "disabled");
    assert.equal(heatOrder(state, true, true), "disabled");
  }
});

test("a pending heat toggle only permits StopOverload or a warning", () => {
  assert.equal(heatOrder("Off", false, true, true), "stop");
  assert.equal(heatOrder("On", false, true, true), "stop");
  assert.equal(heatOrder("Off", true, true, true), "locked");
});

test("a mixed rack uses the first physical module and stops once every eligible module is hot", () => {
  const hot = { ...drive, overloaded: true };
  assert.deepEqual(rackHeatControl([spare, passive, hot]), { activationID: 80, active: false });
  assert.deepEqual(rackHeatControl([hot, { ...spare, overloaded: true }, passive]), { activationID: 80, active: true });
  assert.deepEqual(rackHeatControl([hot, { ...spare, online: false }]), { activationID: 81, active: true });
  assert.deepEqual(rackHeatControl([]), { activationID: null, active: false });
  assert.deepEqual(rackHeatControl([passive]), { activationID: null, active: false });
});

test("each heat gauge uses the lower texture at the exact boundary", () => {
  for (const [index, step] of [1 / 8, 3 / 8, 5 / 8, 7 / 8].entries()) {
    assert.equal(heatTextureIndex(step), index);
    assert.equal(heatTextureIndex(step + 1e-8), index + 1);
  }
  assert.equal(heatTextureIndex(0), 0);
  assert.equal(heatTextureIndex(1), 4);
});

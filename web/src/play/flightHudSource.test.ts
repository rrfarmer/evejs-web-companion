import assert from "node:assert/strict";
import test from "node:test";
import { commandFit, flightHudSource, watchRack } from "./flightHudSource.ts";

const catalyst = { activeShipID: 101, slots: [1, 2, 3, 4] };
const capsule = { activeShipID: 202, slots: [] };
const guns = { itemID: 101, banks: [[1, 2]], charge: .72 };
const pod = { itemID: 202, banks: [], charge: 1 };
const blank = { fit: null, ship: null };

test("an ejection cannot put Catalyst guns or charge on the capsule while four independent reads settle", () => {
  assert.deepEqual(flightHudSource(101, 101, catalyst, guns), { fit: catalyst, ship: guns });
  assert.deepEqual(flightHudSource(202, 101, catalyst, guns), blank);
  assert.deepEqual(flightHudSource(202, 202, { activeShipID: null }, guns), blank);
  assert.deepEqual(flightHudSource(202, 202, catalyst, guns), blank);
  assert.deepEqual(flightHudSource(202, 202, capsule, guns), blank);
  assert.deepEqual(flightHudSource(202, 202, catalyst, pod), { fit: null, ship: pod });
  assert.deepEqual(flightHudSource(202, 202, capsule, pod), { fit: capsule, ship: pod });
});

test("reboarding keeps the pod out of the rack, including when the fit arrives before the grid", () => {
  assert.deepEqual(flightHudSource(202, 101, catalyst, guns), blank);
  assert.deepEqual(flightHudSource(null, 101, catalyst, guns), blank);
  assert.deepEqual(flightHudSource(101, null, catalyst, guns), blank);
  assert.deepEqual(flightHudSource(101, 101, capsule, guns), { fit: null, ship: guns });
  assert.deepEqual(flightHudSource(101, 101, catalyst, pod), blank);
  assert.deepEqual(flightHudSource(101, 101, catalyst, null), { fit: catalyst, ship: null });
  assert.deepEqual(flightHudSource(101, 101, catalyst, guns), { fit: catalyst, ship: guns });
});

test("the feed can withdraw control while the previous frame is still on screen", () => {
  const { fit } = flightHudSource(101, 101, catalyst, guns);
  assert.equal(commandFit(fit, 101), catalyst);
  assert.equal(commandFit(fit, 202), null);
  assert.equal(commandFit(fit, null), null);
  assert.equal(commandFit(null, 101), null);
  assert.equal(commandFit(capsule, 202), capsule);
});

test("live activation, stop, weapon links and overload refresh the button on the next frame", () => {
  const changed = watchRack();
  const effects = { moduleCycles: {} };
  const ship = { itemID: 101, activeModuleIDs: [4], overloadedModuleIDs: [] as number[], weaponBanks: { 4: [5] } };
  const current = () => changed({ fit: null, ship: structuredClone(ship) }, effects);
  assert.equal(current(), true);
  assert.equal(current(), false);
  ship.activeModuleIDs = [];
  assert.equal(current(), true);
  ship.overloadedModuleIDs = [4, 5];
  assert.equal(current(), true);
  ship.weaponBanks[4] = [5, 6];
  assert.equal(current(), true);
  assert.equal(current(), false);
  assert.equal(changed({ fit: null, ship: null }, effects), true);
});

test("rack reads notice fitting, reload, stop and cycle changes independently", () => {
  const changed = watchRack();
  let fit = { activeShipID: 101, slots: [], reloads: {} };
  const effects = { moduleCycles: {}, moduleStops: {} };
  const current = () => changed({ fit, ship: null }, { ...effects });
  assert.equal(current(), true);
  fit = { ...fit };
  assert.equal(current(), false);
  fit = { ...fit, reloads: {} };
  assert.equal(current(), true);
  fit = { ...fit, slots: [] };
  assert.equal(current(), true);
  effects.moduleCycles = {};
  assert.equal(current(), true);
  effects.moduleStops = {};
  assert.equal(current(), true);
  assert.equal(current(), false);
});

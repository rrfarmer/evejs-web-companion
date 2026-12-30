import assert from "node:assert/strict";
import test from "node:test";
import { CapsuleWarning, activeAlertLevel, capacitorAlerting, capacitorChanged, damageStateChanged, initialShipAlertState, HULL, SHIELD } from "./shipAlert.ts";

test("classic HUD has no alert on session reset; recent hull damage outranks outer layers", () => {
  const fresh = initialShipAlertState();
  assert.equal(capacitorAlerting(fresh, 10), false);
  assert.equal(activeAlertLevel(fresh, 10, {}), null);

  const hit = damageStateChanged(fresh, [0.05, 0.1, 0.3], 100, {});
  assert.equal(activeAlertLevel(hit, 2099, {}), HULL);
  assert.equal(activeAlertLevel(hit, 2100, {}), null);

  const repaired = damageStateChanged(hit, [0.05, 1, 0.5], 150, {});
  assert.equal(activeAlertLevel(repaired, 151, {}), SHIELD);
  assert.equal(activeAlertLevel(repaired, 151, { shield: { enabled: false, threshold: null } }), null);
});

test("a low capacitor alerts on drain and recovery doesn't restart it", () => {
  const drained = capacitorChanged(initialShipAlertState(), 0.2, 100, {});
  assert.equal(capacitorAlerting(drained, 101), true);
  const recovered = capacitorChanged(drained, 0.25, 1_000, {});
  assert.equal(capacitorAlerting(recovered, 2_100), false);
});

test("a new capsule warns once after a hull loss even if the scene or group was missing in between", () => {
  const warning = new CapsuleWarning();
  assert.equal(warning.observe(1, 29, false), false);
  assert.equal(warning.observe(2, 237, false), false);
  assert.equal(warning.observe(null, null, false), false);
  assert.equal(warning.observe(3, null, false), false);
  assert.equal(warning.observe(3, 29, false), true);
  assert.equal(warning.observe(3, 29, false), false);
  assert.equal(warning.observe(4, 237, false), false);
  assert.equal(warning.observe(5, 29, true), false);
  assert.equal(warning.observe(5, 29, false), false);
});

test("a manual eject suppresses only its own change, even across a scene reload", () => {
  const warning = new CapsuleWarning();
  warning.observe(1, 237, false);
  warning.eject(1);
  warning.observe(1, 237, false);
  warning.observe(null, null, false);
  assert.equal(warning.observe(2, 29, false), false);
  warning.observe(1, 237, false);
  assert.equal(warning.observe(3, 29, false), true);
  warning.observe(1, 237, false);
  warning.eject(1)();
  assert.equal(warning.observe(4, 29, false), true);
  warning.observe(1, 237, false);
  warning.eject(1);
  warning.observe(5, 25, false);
  assert.equal(warning.observe(6, 29, false), true);
});

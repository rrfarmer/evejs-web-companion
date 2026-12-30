import assert from "node:assert/strict";
import test from "node:test";
import { ShipHealthSounds } from "./shipHealthSounds.ts";
import { isLevelActive, SHIELD } from "../ui/shipAlert.ts";

function recorder() {
  const events: string[] = [];
  const sounds = new ShipHealthSounds(event => events.push(event));
  return { events, sounds };
}

test("the 100% slider endpoint warns once per drop from full", () => {
  const { events, sounds } = recorder();
  const enabled = { cargoHold: { enabled: true, threshold: 1 } };
  sounds.cargo(100, 0, enabled);
  sounds.cargo(100, 1, enabled);
  sounds.cargo(100, 10, enabled);
  sounds.cargo(100, 3, enabled);
  assert.deepEqual(events, ["ui_notify_positive_08_play"]);
  sounds.cargo(100, 0, enabled);
  sounds.cargo(100, 1, enabled);
  assert.equal(events.length, 2);
});

test("threshold cues include the boundary even though the gauge animation requires a lower reading", () => {
  const { events, sounds } = recorder();
  sounds.ship(1, 1, 1, 1, {});
  sounds.ship(0.25, 0.4, 0.95, 0.3, {});
  assert.deepEqual(events, [
    "ui_notify_negative_05_play", "ui_notify_negative_03_play",
    "ui_notify_negative_01_play", "ui_notify_negative_04_play",
  ]);
  assert.equal(isLevelActive(SHIELD, 0.25, {}), false);
  sounds.ship(0.08, 0.23, 0.52, 0.17, {});
  assert.equal(isLevelActive(SHIELD, 0.08, {}), true);
  sounds.ship(0.25, 0.4, 0.95, 0.3, {});
  assert.equal(events.length, 4);
});

test("recovery rearms only the recovered channel and a missing sample is not recovery", () => {
  const { events, sounds } = recorder();
  sounds.ship(1, 1, 1, 0.75, {});
  sounds.ship(0.2, 1, 1, 0.05, {});
  sounds.ship(null, null, null, NaN, {});
  sounds.ship(0.21, 1, 1, 0.35, {});
  sounds.ship(0.18, 1, 1, 0.19, {});
  assert.deepEqual(events, ["ui_notify_negative_05_play", "ui_notify_negative_04_play", "ui_notify_negative_04_play"]);
});

test("a new ship establishes its own readings and an enable preview is not repeated at low health", () => {
  const { events, sounds } = recorder();
  sounds.ship(1, 1, 1, 1, {});
  sounds.reset();
  sounds.ship(0.01, 1, 1, 0.99, {});
  sounds.ship(0, 1, 1, 0.48, { capacitor: { enabled: false, threshold: 0.5 } });
  const custom = { capacitor: { enabled: true, threshold: 0.5 } };
  sounds.ship(0, 1, 1, 0.45, custom);
  sounds.ship(0, 1, 1, 0.4, custom);
  assert.deepEqual(events, []);
  sounds.ship(0, 1, 1, 0.72, custom);
  sounds.ship(0, 1, 1, 0.5, custom);
  assert.deepEqual(events, ["ui_notify_negative_04_play"]);
});

test("cargo uses free space, starts disabled and ignores a missing or zero-capacity hold", () => {
  const { events, sounds } = recorder();
  sounds.cargo(500, 10, {});
  sounds.cargo(500, 480, {});
  const enabled = { cargoHold: { enabled: true, threshold: null } };
  sounds.cargo(500, 490, enabled);
  sounds.cargo(500, 100, enabled);
  sounds.cargo(0, 0, enabled);
  sounds.cargo(500, null, enabled);
  sounds.cargo(undefined, 400, enabled);
  assert.deepEqual(events, []);
  sounds.cargo(500, 400, enabled);
  sounds.cargo(500, 401, enabled);
  sounds.cargo(500, 430, enabled);
  assert.deepEqual(events, ["ui_notify_positive_08_play"]);
  sounds.cargo(500, 399, enabled);
  sounds.cargo(500, 500, enabled);
  assert.equal(events.length, 2);
});

test("slider changes do not count as damage, and zero warns on exhaustion", () => {
  const { events, sounds } = recorder();
  sounds.ship(0.4, 1, 1, 1, {});
  sounds.ship(0.4, 1, 1, 1, { shield: { enabled: true, threshold: 0.45 } });
  sounds.ship(0.37, 1, 1, 1, { shield: { enabled: true, threshold: 0.45 } });
  assert.deepEqual(events, []);
  sounds.ship(0, 1, 1, 1, { shield: { enabled: true, threshold: 0 } });
  assert.deepEqual(events, ["ui_notify_negative_05_play"]);
});

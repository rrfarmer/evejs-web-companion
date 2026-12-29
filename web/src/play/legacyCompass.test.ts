import { test } from "node:test";
import assert from "node:assert/strict";
import { compassBearing } from "./legacyCompass.ts";
import { HUD_SETTING_DEFAULTS } from "../store/hudSettings.ts";

const ego = { x: -10, y: 5, z: 20 };
const look = { x: 0, y: 0, z: -1 };

test("the compass starts hidden independently of in-space scan brackets", () => {
  assert.equal(HUD_SETTING_DEFAULTS.showSensorOverlay, false);
});

test("site ticks follow camera yaw after converting the simulation's Z axis", () => {
  assert.equal(compassBearing([-10, 5, 200], ego, look)?.bearing, 0);
  assert.equal(compassBearing([20, 5, 20], ego, look)?.bearing, Math.PI / 2);
  assert.equal(compassBearing([20, 5, 20], ego, { x: 1, y: 0, z: 0 })?.bearing, 0);
  assert.equal(compassBearing([-10, 5, 200], ego, { x: 1, y: 0, z: 0 })?.bearing, -Math.PI / 2);
});

test("inclination moves the inner tick up to six pixels and emphasizes aligned sites", () => {
  const below = compassBearing([-10, -5, 20], ego, look)!;
  assert.equal(below.offset, 6);
  assert.equal(below.opacity, .5);
  assert.equal(compassBearing([-10, 15, 20], ego, look)?.offset, -6);
  assert.equal(compassBearing([-10, 15, 30], ego, { x: 0, y: 1, z: -1 })?.opacity, .9);
});

test("unresolved sites and the camera ship itself have no direction", () => {
  assert.equal(compassBearing([-10, 5, 20], ego, look), null);
  assert.equal(compassBearing([Infinity, 5, 0], ego, look), null);
});

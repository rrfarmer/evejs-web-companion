import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { DistanceZoom } from "./flightCameraMotion.ts";
import { cameraRange, closestCameraDistance, focusRadius, lockedOrbit } from "./cameraZoomLimits.ts";

test("the flight system caps the orbit and locks all camera selectors only in restricted space", () => {
  for (const system of [30002187, 31000001, 31999999, 33000000, 35000000, 37000000]) {
    assert.equal(cameraRange(system, "orbit"), 800_000);
    assert.equal(cameraRange(system, "tactical"), 700_000);
    assert.equal(lockedOrbit(system), false);
  }
  for (const mode of ["orbit", "tactical", "pov"] as const) {
    for (const system of [32000000, 32999999, 34000000, 34999999, 36000000, 36999999]) {
      assert.equal(cameraRange(system, mode), 30_000);
      assert.equal(lockedOrbit(system), true);
    }
    assert.equal(cameraRange(30100000, mode), 120_000);
    assert.equal(lockedOrbit(30100000), true);
  }
});

test("a hull uses its loaded sphere or 110 percent of the collision radius until the model arrives", () => {
  for (const radius of [undefined, null, 0, -2, NaN, Infinity]) {
    assert.equal(focusRadius(40, radius), 44);
  }
  assert.equal(focusRadius(40, 32), 32);
  for (const aspect of [1, 4 / 3, 1.6]) assert.equal(closestCameraDistance(39, 1, aspect, 800000, 0), 62);
  assert.equal(closestCameraDistance(39, 1, 3.2, 800000, 0), 122);
});

test("an oversized or invalid model cannot invert the zoom interval or lift a system cap", () => {
  for (const radius of [1e9, NaN, Infinity]) {
    assert.equal(closestCameraDistance(radius, 1, 2, 30000, 350), 350);
    assert.equal(closestCameraDistance(radius, 1, 2, 30000, 50000), 30);
  }
});

test("the zoom animation finishes at the local limit even after a large outward wheel input", () => {
  for (const system of [30002187, 30100000, 32000001]) {
    const camera = new PerspectiveCamera();
    const controls = { target: new Vector3(), minDistance: 150, maxDistance: cameraRange(system, "orbit") };
    camera.position.z = 400;
    const zoom = new DistanceZoom();
    zoom.add(camera, controls, 10);
    for (let i = 0; i < 180; i++) zoom.step(camera, controls, 1 / 60, 1);
    assert.equal(zoom.active, false);
    assert.ok(Math.abs(camera.position.z - controls.maxDistance) < 1e-6);
  }
});

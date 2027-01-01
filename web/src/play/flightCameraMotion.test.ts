import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { cameraMultiplier, normalizeCameraSliders } from "./cameraSettings.ts";
import { DistanceZoom, orbitAngle } from "./flightCameraMotion.ts";
import { planetZoomDelta } from "./viewZoom.ts";
import { gfx, onGfx, resetGfx, setGfx } from "./gfxSettings.ts";

test("graphics reset clears the sliders and vertical inversion while preserving wheel inversion", () => {
  const original = gfx();
  const readings: number[][] = [];
  const stop = onGfx(({ cameraSensitivity, cameraInertia }) => readings.push([cameraSensitivity, cameraInertia]));
  try {
    setGfx({ cameraSensitivity: 7, cameraInertia: -3.2, cameraOffset: 25, cameraInvertY: true,
      invertCameraZoom: true, cameraShakeEnabled: false, dynamicCameraMovement: false });
    resetGfx();
    assert.deepEqual(readings, [[5, -3], [0, 0]]);
    const settings = gfx();
    assert.equal(settings.cameraOffset, 0);
    assert.equal(settings.cameraInvertY, false);
    assert.equal(settings.invertCameraZoom, true);
    assert.equal(settings.dynamicCameraMovement, false);
    assert.equal(settings.cameraShakeEnabled, false);
  } finally {
    stop();
    setGfx(original);
  }
});

test("the same drag has the same orbit on different displays and inversion changes only pitch", () => {
  for (const height of [720, 900, 1440]) {
    const delta = 60 * 2 * Math.PI / height;
    assert.ok(Math.abs(orbitAngle(delta, height, false) - .72) < 1e-9);
    assert.ok(Math.abs(orbitAngle(delta, height, false, true) - .72) < 1e-9);
    assert.ok(Math.abs(orbitAngle(delta, height, true) - .36) < 1e-9);
    assert.ok(Math.abs(orbitAngle(delta, height, true, true) + .36) < 1e-9);
  }
});

function view() {
  const camera = new PerspectiveCamera(60, 1, 1, 1e13);
  const controls = { target: new Vector3(45, -38, 801), minDistance: 250, maxDistance: 800000 };
  const distance = (p: number) => controls.minDistance + p ** 9 * (controls.maxDistance - controls.minDistance);
  const measure = () => camera.position.distanceTo(controls.target);
  camera.position.copy(controls.target).addScaledVector(new Vector3(0, .6, .8), distance(.5));
  return { camera, controls, distance, measure, zoom: new DistanceZoom() };
}

test("starting Orbit tracking only widens a close view to the 45 percent zoom proportion", () => {
  const { zoom, camera, controls, measure, distance } = view();
  zoom.startTracking(camera, controls);
  assert.equal(zoom.active, false);
  const pivot = controls.target.clone();
  camera.position.copy(pivot).addScaledVector(new Vector3(0, .6, .8), distance(.22));
  zoom.startTracking(camera, controls);
  assert.equal(zoom.active, true);
  zoom.step(camera, controls, .25, 1);
  assert.ok(Math.abs(measure() - distance(.45)) < 1e-7);
  assert.deepEqual(controls.target, pivot);
  assert.equal(zoom.active, false);
});

test("sensitivity and inertia are reciprocal either side of neutral, with independent limits", () => {
  const settings = { cameraSensitivity: -6, cameraInertia: 5 };
  normalizeCameraSliders(settings);
  assert.deepEqual(settings, { cameraSensitivity: -5, cameraInertia: 3 });
  assert.deepEqual([-5, -3, -.5, 0, .5, 3, 5].map(cameraMultiplier), [1 / 6, .25, 2 / 3, 1, 1.5, 4, 6]);
  Object.assign(settings, { cameraSensitivity: Infinity, cameraInertia: NaN });
  normalizeCameraSliders(settings);
  assert.deepEqual(settings, { cameraSensitivity: 0, cameraInertia: 0 });
});

test("successive zoom commands build on the pending ninth-root fraction around a moving pivot", () => {
  const { zoom, camera, controls, measure, distance } = view();
  const dir = camera.position.clone().sub(controls.target).normalize();
  zoom.add(camera, controls, .12);
  zoom.add(camera, controls, .12);
  zoom.step(camera, controls, .05, .5);
  assert.ok(Math.abs(measure() - distance(.518)) < 1e-7);
  const shift = new Vector3(90, -90, 50);
  controls.target.add(shift);
  camera.position.add(shift);
  const pivot = controls.target.clone();
  zoom.step(camera, controls, .05, 2);
  assert.ok(Math.abs(measure() - distance(.572)) < 1e-7);
  assert.ok(camera.position.clone().sub(pivot).normalize().distanceTo(dir) < 1e-8);
  assert.deepEqual(controls.target, pivot);
});

test("planet commands move by a ninth-power zoom step and stop on manual camera input", () => {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 3.75);
  const controls = { target: new Vector3(), minDistance: 1.1, maxDistance: 4 };
  const distance = (p: number) => 1.1 + 2.9 * p ** 9;
  const start = ((3.75 - 1.1) / 2.9) ** (1 / 9);
  const zoom = new DistanceZoom();
  assert.equal(zoom.active, false);
  zoom.add(camera, controls, planetZoomDelta(-1));
  assert.equal(zoom.active, true);
  zoom.step(camera, controls, .1, .5);
  assert.ok(Math.abs(camera.position.z - distance(start - .009)) < 1e-8);
  for (let i = 0; i < 200; i++) zoom.step(camera, controls, 1 / 60, .5);
  assert.equal(zoom.active, false);
  assert.ok(Math.abs(camera.position.z - distance(start - .018)) < 1e-8);
  zoom.add(camera, controls, planetZoomDelta(1));
  zoom.step(camera, controls, .2, .5);
  assert.ok(Math.abs(camera.position.z - 3.75) < 1e-8);
  zoom.add(camera, controls, planetZoomDelta(-1));
  zoom.cancel();
  zoom.step(camera, controls, .1, .5);
  assert.equal(zoom.active, false);
  assert.ok(Math.abs(camera.position.z - 3.75) < 1e-8);
});

test("zoom stops at the ship and far limits and a subsequent frame or invalid orbit cancels it", () => {
  const { zoom, camera, controls, measure, distance } = view();
  const finish = () => { for (let i = 0; i < 120; i++) zoom.step(camera, controls, 1 / 60, 1); };
  zoom.add(camera, controls, -50);
  finish();
  assert.ok(Math.abs(measure() - distance(.2 + controls.minDistance / controls.maxDistance)) < 1e-6);
  zoom.add(camera, controls, 80);
  finish();
  assert.ok(Math.abs(measure() - controls.maxDistance) < 1e-6);
  const prior = camera.position.clone();
  zoom.add(camera, controls, -1);
  zoom.cancel();
  zoom.add(camera, controls, NaN);
  finish();
  assert.deepEqual(camera.position, prior);
  zoom.add(camera, controls, -1);
  controls.maxDistance = Infinity;
  finish();
  controls.maxDistance = 800000;
  finish();
  assert.deepEqual(camera.position, prior);
});

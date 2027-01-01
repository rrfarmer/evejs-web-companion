import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { LOOK_AT_RANGE } from "./cameraFocus.ts";
import { TACTICAL_PIVOT, TacticalTracking } from "./tacticalTracking.ts";

function scene() {
  const eye = new Vector3(0, 0, 1000), aim = new Vector3(), anchor = new Vector3();
  const station = { id: 1, position: new Vector3(600, 0, 1000) };
  const gate = { id: 2, position: new Vector3(0, 3e11, 4e11 + 1000) };
  const tracking = new TacticalTracking();
  return { eye, aim, anchor, station, gate, tracking };
}

test("Tactical tracking turns the aim from its previous bearing without moving the eye", () => {
  const { eye, aim, anchor, station, tracking } = scene();
  tracking.step(eye, aim, anchor, station, 100, 1);
  assert.equal(tracking.active, true);
  assert.deepEqual(aim, new Vector3(0, 0, 400));
  tracking.step(eye, aim, anchor, station, 1600, 1);
  assert.deepEqual(aim, new Vector3(300, 0, 700));
  station.position.y = 100;
  tracking.step(eye, aim, anchor, station, 2350, 1);
  assert.deepEqual(aim, new Vector3(525, 75, 925));
  tracking.step(eye, aim, anchor, station, 3100, 1);
  assert.deepEqual(aim, station.position);
  assert.deepEqual(eye, new Vector3(0, 0, 1000));
  assert.deepEqual(anchor, new Vector3());
});

test("distant tracking projects the ray from the eye at the look-at limit and follows a moving target", () => {
  const { eye, aim, anchor, gate, tracking } = scene();
  tracking.step(eye, aim, anchor, gate, 0, 1);
  tracking.step(eye, aim, anchor, gate, 3000, 1);
  assert.ok(Math.abs(aim.distanceTo(eye) - LOOK_AT_RANGE) < 1e-7);
  assert.ok(aim.distanceTo(new Vector3(0, 6e6, 8e6 + 1000)) < 1e-7);
  gate.position.x = 1e10;
  tracking.step(eye, aim, anchor, gate, 3200, 1);
  const ray = gate.position.clone().sub(eye).normalize();
  assert.ok(aim.clone().sub(eye).normalize().dot(ray) > .999999);
  assert.equal(gate.position.x, 1e10);
  assert.equal(eye.z, 1000);
});

test("stopping with an attachment turns back in half a second scaled by camera inertia", () => {
  const { eye, aim, anchor, station, tracking } = scene();
  tracking.step(eye, aim, anchor, station, 0, 2);
  tracking.step(eye, aim, anchor, station, 1500, 2);
  assert.deepEqual(aim, station.position);
  tracking.step(eye, aim, anchor, null, 1530, 2);
  tracking.step(eye, aim, anchor, null, 1655, 2);
  assert.deepEqual(aim, station.position.clone().multiplyScalar(.5));
  assert.equal(tracking.active, true);
  anchor.x = 15;
  tracking.step(eye, aim, anchor, null, 1780, 2);
  assert.equal(tracking.active, false);
  assert.deepEqual(aim, anchor);
});

test("stopping in detached mode retains the bearing and the short free pan pivot", () => {
  const { eye, aim, gate, tracking } = scene();
  tracking.step(eye, aim, null, gate, 1000, 1, true);
  const ray = aim.clone().sub(eye).normalize();
  tracking.step(eye, aim, null, null, 1200, 1);
  assert.equal(tracking.active, false);
  assert.ok(Math.abs(aim.distanceTo(eye) - TACTICAL_PIVOT) < 1e-8);
  assert.ok(aim.clone().sub(eye).normalize().dot(ray) > .999999);
  assert.equal(eye.z, 1000);
});

test("switching interests, clock rebases and opposing rays keep a valid sight line", () => {
  const { eye, aim, anchor, station, tracking } = scene();
  tracking.step(eye, aim, anchor, station, 5000, 1, true);
  const opposite = { id: 3, position: new Vector3(-600, 0, 1000) };
  tracking.step(eye, aim, anchor, opposite, 5100, 1);
  tracking.step(eye, aim, anchor, opposite, 1000, 1);
  assert.deepEqual(aim, station.position);
  tracking.step(eye, aim, anchor, opposite, 2500, 1);
  assert.ok(aim.distanceTo(eye) > 0);
  tracking.step(eye, aim, anchor, opposite, 4000, 1);
  assert.deepEqual(aim, opposite.position);
  tracking.reset();
  tracking.step(eye, aim, anchor, null, 4100, 1);
  assert.deepEqual(aim, opposite.position);
  assert.equal(tracking.active, false);
});

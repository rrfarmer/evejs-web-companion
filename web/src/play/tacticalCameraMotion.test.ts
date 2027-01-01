import test from "node:test";
import assert from "node:assert/strict";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { TacticalCameraMotion, cursorVector } from "./tacticalCameraMotion.ts";
import { LOOK_AT_RANGE } from "./cameraFocus.ts";
import { flightWheelDelta } from "./flightCamera.ts";

const zero = new Vector3();
const lens = { width: 1440, height: 900, x: 720, y: 450 };
const close = (n: number, expected: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(n - expected) < tolerance, String(n) + " should be " + String(expected));

function setup(z = 15000) {
  const camera = new PerspectiveCamera(MathUtils.radToDeg(1), 1.6);
  camera.position.z = z;
  camera.lookAt(zero);
  const controls = { target: new Vector3(), minDistance: 250 };
  const motion = new TacticalCameraMotion();
  const step = (dt = 1, inertia = 1) => motion.step(camera, controls, zero, zero, dt, inertia);
  const drag = (x = 10, y = -1) => motion.drag(camera, controls, x, y);
  return { camera, controls, motion, drag, step };
}

test("losing an attached target leaves the tactical eye in place without injecting a pan", () => {
  const { camera, controls, motion, step } = setup();
  const eye = camera.position.clone();
  assert.equal(motion.detach(camera, controls), true);
  assert.equal(motion.detached, true);
  step();
  assert.deepEqual(camera.position, eye);
  close(eye.distanceTo(controls.target), 100);
  assert.equal(controls.minDistance, 100);
  motion.requestFocus();
  assert.equal(motion.detach(camera, controls), false);
  assert.equal(step(), 15000);
  assert.equal(motion.detached, false);
  assert.equal(controls.minDistance, 250);
});

test("right drag moves both ends in screen axes using distance to the original focus", () => {
  const { camera, controls, motion, drag, step } = setup();
  const eye = camera.position.clone();
  assert.equal(drag(0, 0), false);
  assert.equal(drag(Infinity, 0), false);
  assert.equal(motion.detached, false);
  assert.ok(drag(40, -10));
  assert.equal(motion.detached, true);
  assert.equal(controls.minDistance, 100);
  assert.ok(camera.position.equals(eye));
  assert.equal(controls.target.z, eye.z - 100);
  const speed = .01 + .001 * 15000 ** .9;
  step(.05, .5);
  close(camera.position.x, -120 * speed * .2);
  close(camera.position.y, -30 * speed * .2);
  step();
  close(camera.position.x, -120 * speed);
  close(camera.position.y, -30 * speed);
  assert.deepEqual(camera.position.clone().sub(controls.target), new Vector3(0, 0, 100));
});

test("a detached camera stays in solar system coordinates while the ship moves underneath it", () => {
  const { camera, controls, motion, drag, step } = setup();
  drag();
  step();
  const delta = new Vector3(-185, 8, 142);
  const before = camera.position.clone(), target = controls.target.clone();
  motion.step(camera, controls, delta, zero, 1 / 60, 1);
  assert.ok(camera.position.equals(before.clone().add(delta)));
  assert.ok(controls.target.equals(target.add(delta)));
  drag(20, 0);
  step();
  close(camera.position.x, before.x + delta.x - 60 * (.01 + .001 * before.length() ** .9));
});

test("a wheel notch moves toward the cursor in camera axes and leaves the rotation radius alone", () => {
  const { camera, controls, motion, drag, step } = setup();
  camera.position.set(15000, 0, 0);
  camera.lookAt(zero);
  drag();
  step();
  const start = camera.position.clone();
  const delta = flightWheelDelta({ deltaY: -100, deltaMode: 0 });
  const pointer = { ...lens, x: 1080, y: 90 };
  motion.zoom(camera, delta, pointer);
  step();
  const moved = camera.position.clone().sub(start);
  assert.ok(moved.x < 0 && moved.y > 0 && moved.z < 0);
  close(moved.length(), Math.abs(delta) * 1.5 * (.01 + .001 * start.length() ** .9));
  close(moved.y / moved.x, -.5);
  close(moved.z / moved.x, .5);
  close(camera.position.distanceTo(controls.target), 100);
  const reversed = flightWheelDelta({ deltaY: -100, deltaMode: 0 }, true);
  motion.zoom(camera, reversed, pointer);
  const here = camera.position.clone();
  step();
  close(camera.position.clone().sub(here).normalize().dot(moved.normalize()), -1);
});

test("two-button translation uses the optical axis regardless of cursor location", () => {
  const { camera, motion, drag, step } = setup();
  drag();
  step();
  const before = camera.position.clone();
  motion.zoom(camera, -50);
  step();
  assert.equal(before.x, camera.position.x);
  assert.equal(before.y, camera.position.y);
  close(before.z - camera.position.z, 100 * (.01 + .001 * before.length() ** .9));
});

test("screen width, height and field of view drive cursor angle, hidden viewports have no ray", () => {
  assert.deepEqual(cursorVector(lens, 1), new Vector3(0, 0, 1));
  const edge = { ...lens, x: 0 };
  close(cursorVector(edge, 1)!.x, Math.SQRT1_2);
  close(cursorVector(edge, .5)!.x, Math.sin(Math.PI / 8));
  assert.equal(cursorVector({ ...lens, width: 0 }, 1), null);
  assert.equal(cursorVector({ ...lens, height: 0 }, 1), null);
  assert.equal(cursorVector({ ...lens, x: NaN }, 1), null);
});

test("return to ship or Look At drops pending motion and measures the new focus from the eye", () => {
  const { camera, controls, motion, drag, step } = setup();
  drag();
  step(.05);
  const target = new Vector3(20000, 400, 900);
  const before = camera.position.clone();
  motion.requestFocus();
  assert.equal(drag(), false);
  close(motion.step(camera, controls, zero, target, .05, 1)!, before.distanceTo(target));
  assert.equal(controls.minDistance, 250);
  assert.equal(motion.detached, false);
  motion.zoom(camera, -50);
  step();
  assert.ok(camera.position.equals(before));
  assert.equal(step(), undefined);
});

test("the 10,000 km bound preserves direction, stops outward inertia and still allows return", () => {
  const { camera, controls, motion, drag, step } = setup(LOOK_AT_RANGE * .98);
  drag(1, 0);
  motion.zoom(camera, 550);
  step();
  close(camera.position.length(), LOOK_AT_RANGE, .01);
  close(camera.position.distanceTo(controls.target), 100);
  const start = camera.position.clone();
  motion.zoom(camera, 550);
  step();
  close(start.distanceTo(camera.position), 0);
  motion.zoom(camera, -10);
  step();
  assert.ok(camera.position.length() < LOOK_AT_RANGE);
  close(camera.position.distanceTo(controls.target), 100);
});

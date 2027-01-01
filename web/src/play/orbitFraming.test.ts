import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { OrbitFraming, speedLookAhead } from "./orbitFraming.ts";
import { CameraTransit } from "./cameraTransit.ts";
import { screenCamera } from "./cameraCenter.ts";

function close(actual: Vector3, expected: Vector3) {
  assert.ok(actual.distanceTo(expected) < 1e-7, `${actual.toArray()} vs ${expected.toArray()}`);
}

function setup() {
  const camera = new PerspectiveCamera(60, 1, 1, 1e13);
  const focus = { target: new Vector3(12, 36, -8), minDistance: 200, maxDistance: 800_000 };
  camera.position.set(0, 0, 800).add(focus.target);
  camera.lookAt(focus.target);
  const subject = { radius: 130, heading: new Quaternion(), speed: 0 };
  const motion = new OrbitFraming();
  const state = {
    target: new Vector3(0, 0, -1e12).add(focus.target) as Vector3 | null,
    subject, chase: false, dynamic: true, ramp: 1, reducedMotion: false,
  };
  const step = (dt = .05, now = 0) => motion.step(camera, focus, state, now, dt);
  return { camera, focus, subject, state, motion, step };
}

test("a distant track clears the hull and caps the aim shift at 250 km", () => {
  const { focus, camera, motion, step, state } = setup();
  step();
  const amount = 200 * (1 - 600 / 799_800);
  close(motion.eye, new Vector3(-amount, 0, 0));
  close(motion.aim, new Vector3(0, 0, -250_000));
  state.target = new Vector3(30, -45, 245).add(focus.target);
  camera.position.set(0, 0, 800_000).add(focus.target);
  step();
  close(motion.eye, new Vector3());
  close(motion.aim, new Vector3(30, -45, 245));
});

test("pitch rotates the lateral eye offset in the current view plane", () => {
  const { focus, camera, motion, step } = setup();
  const direction = new Vector3(0, .6, .8);
  camera.position.copy(focus.target).addScaledVector(direction, 800);
  camera.lookAt(focus.target);
  step();
  assert.ok(Math.abs(direction.dot(motion.eye)) < 1e-7);
  close(motion.eye.clone().normalize().applyQuaternion(camera.quaternion.clone().invert()), new Vector3(-.8, -.6, 0));
});

test("the tracking ramp controls both offsets and release returns to the original view", () => {
  const { state, motion, step } = setup();
  state.ramp = 0;
  assert.equal(step(), null);
  state.ramp = .5;
  step(1 / 60);
  close(motion.aim, new Vector3(0, 0, -62_500));
  assert.ok(motion.eye.x < -49 && motion.eye.x > -50);
  state.target = null;
  step(1 / 60);
  close(motion.aim, new Vector3(0, 0, -31_250));
  state.ramp = 1;
  assert.equal(step(), null);
  state.target = new Vector3(0, 10, 0);
  state.dynamic = false;
  assert.equal(step(), null);
  state.dynamic = true;
  state.reducedMotion = true;
  state.ramp = 0;
  assert.ok(step(0));
  state.target = null;
  assert.equal(step(0), null);
});

test("the mirrored flight canvas places the hull to the left of the tracked bracket", () => {
  const { camera, focus, state, step } = setup();
  const subject = focus.target.clone(), renderer = new CameraTransit();
  renderer.render(camera, focus.target, 500, step());
  camera.updateMatrixWorld();
  const screen = screenCamera(camera, new PerspectiveCamera());
  const hull = subject.project(screen), bracket = state.target!.clone().project(screen);
  assert.ok(hull.x < -.3 && hull.x > -.6);
  assert.ok(Math.abs(bracket.x) < .01);
  assert.ok(Math.abs(hull.y - bracket.y) < 1e-7);
});

test("rendered offsets never change the next frame's pivot, zoom or transition", () => {
  const { camera, focus, step } = setup();
  const plain = camera.position.clone(), pivot = focus.target.clone(), renderer = new CameraTransit();
  const offset = step()!;
  for (let i = 0; i < 5; i++) {
    renderer.render(camera, focus.target, i, offset);
    close(camera.position, plain.clone().add(offset.eye));
    close(focus.target, pivot.clone().add(offset.aim));
    assert.ok(!renderer.blocksManual(i));
  }
  renderer.restore(camera, focus.target);
  close(camera.position, plain);
  close(focus.target, pivot);
  const start = new Vector3(1200, 100, 0);
  renderer.start(start, pivot, plain, pivot, 100, false);
  renderer.render(camera, focus.target, 100, offset);
  close(camera.position, start);
  renderer.stop(camera, focus.target);
  close(camera.position, plain);
  close(focus.target, pivot);
});

test("speed lead follows the hull after an entry ramp, saturates at the radius and skips bad speeds", () => {
  assert.equal(speedLookAhead(100, 300, 0, 2000), 0);
  assert.equal(speedLookAhead(100, 300, NaN, 2000), 0);
  assert.equal(speedLookAhead(100, 300, 350, 0), 0);
  assert.ok(Math.abs(speedLookAhead(100, 300, 350, 2000) - 100 / Math.E) < 1e-9);
  const { state, subject, motion, step } = setup();
  state.target = null;
  subject.speed = 350;
  subject.heading.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  step(1, 0);
  close(motion.aim, new Vector3());
  step(1, 1000);
  close(motion.aim, new Vector3(30 / Math.E, 0, 0));
  step(1, 2000);
  close(motion.aim, new Vector3(60 / Math.E, 0, 0));
  state.dynamic = false;
  assert.equal(step(1, 2100), null);
});

test("chasing raises the eye half a near limit and trails the motion lead", () => {
  const { state, subject, motion, step } = setup();
  subject.speed = 350;
  state.chase = true;
  step(1, 0);
  close(motion.eye, new Vector3(0, 100, 0));
  step(1, 2100);
  close(motion.eye, new Vector3(0, 100, -60 / Math.E));
  close(motion.aim, new Vector3(0, 0, 60 / Math.E));
  motion.reset();
  close(motion.eye, new Vector3());
  close(motion.aim, new Vector3());
});

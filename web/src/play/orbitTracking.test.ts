import test from "node:test";
import assert from "node:assert/strict";
import { Quaternion, Vector3 } from "three";
import { OrbitTracking } from "./orbitTracking.ts";

function close(actual: Vector3, expected: Vector3) {
  assert.ok(actual.distanceTo(expected) < 1e-7, `${actual.toArray()} vs ${expected.toArray()}`);
}

test("Orbit turns around the current focus, blending from each frame and keeping zoom", () => {
  const motion = new OrbitTracking(), focus = new Vector3(200, 100, -150);
  const eye = new Vector3(0, 0, 500).add(focus), target = new Vector3(1e12, 0, 0).add(focus);
  motion.begin(5000);
  const step = (t: number) => motion.step(eye, focus, target, null, t, false);
  step(5000);
  close(eye, new Vector3(0, 0, 500).add(focus));
  step(5375);
  const first = new Vector3(-1, 0, 3).setLength(500);
  close(eye, first.clone().add(focus));
  step(5750);
  close(eye, first.lerp(new Vector3(-500, 0, 0), .5).setLength(500).add(focus));
  step(6500);
  close(eye, new Vector3(-500, 0, 0).add(focus));
  target.set(0, -1e7, 0).add(focus);
  eye.sub(focus).setLength(1400).add(focus);
  step(6700);
  close(eye, new Vector3(0, 1400, 0).add(focus));
});

test("chasing uses the rendered hull heading even when the subject is stationary", () => {
  const motion = new OrbitTracking();
  const focus = new Vector3(32, 54, -33), eye = focus.clone().add(new Vector3(0, 200, 0));
  const heading = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  motion.begin(100);
  motion.step(eye, focus, focus, heading, 1600, false);
  close(eye, new Vector3(-200, 0, 0).add(focus));
  heading.identity();
  motion.step(eye, focus, focus, heading, 1610, false);
  close(eye, new Vector3(0, 0, -200).add(focus));
});

test("a fresh interest restarts the turn and a simulation rebase preserves elapsed time", () => {
  const motion = new OrbitTracking(), eye = new Vector3(0, 0, 720), focus = new Vector3();
  const first = new Vector3(500, 0, 0), second = new Vector3(-500, 0, 0);
  motion.begin(12000);
  motion.step(eye, focus, first, null, 13500, false);
  const before = eye.clone();
  motion.begin(15000);
  motion.step(eye, focus, second, null, 15000, false);
  close(eye, before);
  assert.ok(motion.turning(15400));
  assert.ok(motion.turning(100));
  assert.ok(!motion.turning(700));
  motion.step(eye, focus, second, null, 1200, false);
  close(eye, new Vector3(720, 0, 0));
  motion.reset();
  assert.ok(!motion.turning(1200));
});

test("coincident points, invalid coordinates and a directly opposing midpoint retain a safe eye", () => {
  const motion = new OrbitTracking(), eye = new Vector3(0, 0, 250), focus = new Vector3();
  motion.begin(100);
  for (const target of [focus, new Vector3(Infinity, 0, 0), new Vector3(0, 0, 500)]) {
    motion.step(eye, focus, target, null, 850, false);
    close(eye, new Vector3(0, 0, 250));
  }
  motion.step(eye, focus, new Vector3(0, 0, 500), null, 1600, false);
  close(eye, new Vector3(0, 0, -250));
});

test("reduced motion aims immediately without moving the subject", () => {
  const motion = new OrbitTracking(), eye = new Vector3(140, 0, 0), focus = new Vector3(40, 0, 0);
  motion.begin(0);
  motion.step(eye, focus, new Vector3(40, 100, 0), null, 0, true);
  close(eye, new Vector3(40, -100, 0));
  close(focus, new Vector3(40, 0, 0));
});

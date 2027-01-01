import test from "node:test";
import assert from "node:assert/strict";
import { Quaternion, Vector3 } from "three";
import { OrbitTracking } from "./orbitTracking.ts";

function close(actual: Vector3, expected: Vector3) {
  assert.ok(actual.distanceTo(expected) < 1e-7, `${actual.toArray()} vs ${expected.toArray()}`);
}

test("a destroyed target stays in the moving observer's view for five simulation seconds after removal", () => {
  const motion = new OrbitTracking(), position = { x: 1000, y: 500, z: 200 };
  const origin = { x: 800, y: 400, z: -50 };
  assert.equal(motion.afterRemoval(31, origin, 900), null);
  motion.exploded(31, position);
  position.x = 0;
  close(motion.afterRemoval(31, origin, 1000)!, new Vector3(200, 100, -250));
  origin.x += 100;
  close(motion.afterRemoval(31, origin, 1000)!, new Vector3(100, 100, -250));
  motion.exploded(31, position);
  close(motion.afterRemoval(31, origin, 5999)!, new Vector3(100, 100, -250));
  assert.equal(motion.afterRemoval(31, origin, 6000), null);
});

test("a linked wreck can supply the position before a terminal notice without extending the timer", () => {
  const motion = new OrbitTracking(), origin = new Vector3();
  const wreck = { x: 5, y: -10, z: 20 };
  close(motion.afterRemoval(42, origin, 1200, wreck)!, new Vector3(5, -10, -20));
  motion.exploded(42, origin);
  close(motion.afterRemoval(42, origin, 3400)!, new Vector3(5, -10, -20));
  assert.equal(motion.afterRemoval(42, origin, 6200), null);
});

test("a delayed effect waits for its model switch and the hold survives its disposal", () => {
  const motion = new OrbitTracking(), origin = new Vector3();
  motion.exploded(8, { x: 1, y: 2, z: 3 });
  assert.ok(motion.afterRemoval(8, origin, 4000));
  assert.ok(motion.afterRemoval(8, origin, 4200, undefined, 8704));
  assert.ok(motion.afterRemoval(8, origin, 13703));
  assert.equal(motion.afterRemoval(8, origin, 13704), null);
});

test("changing interest or replacing the grid cancels a pending wreck hold", () => {
  const motion = new OrbitTracking(), origin = new Vector3();
  motion.exploded(9, origin);
  assert.equal(motion.afterRemoval(10, origin, 1), null);
  motion.begin(10);
  assert.equal(motion.afterRemoval(9, origin, 11), null);
  motion.exploded(11, origin);
  assert.ok(motion.afterRemoval(11, origin, 12));
  motion.reset();
  assert.equal(motion.afterRemoval(11, origin, 13), null);
});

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

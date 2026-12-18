import assert from "node:assert/strict";
import { test } from "node:test";
import { BallFacings, type FacingBall } from "./ballFacing.ts";

const GOTO = 0, WARP = 3, TICK = 1000;
type Flying = { -readonly [K in keyof FacingBall]: FacingBall[K] };
const ballOf = (over: Partial<Flying> = {}): Flying => ({
  newPos: { x: 0, y: 0, z: 0 }, newVel: { x: 0, y: 0, z: 200 }, goto: { x: 0, y: 0, z: 1e16 },
  mass: 1e6, mode: GOTO, effectStamp: 0, collisions: [], oldTime: 0, newTime: TICK, ...over,
});

/** Draws `ball` for `seconds` at 60 frames a second, the park stepping once a second, and gives each frame's facing. */
function fly(facings: BallFacings, ball: Flying, park: { currentTime: number }, seconds: number) {
  const drawn: { yaw: number; pitch: number; roll: number }[] = [];
  for (let second = 0; second < seconds; second++) {
    park.currentTime++;
    ball.oldTime = ball.newTime;
    ball.newTime += TICK;
    for (let frame = 0; frame < 60; frame++) {
      drawn.push(facings.at(ball, { friction: 1e6, tickInterval: TICK, dt: 1, currentTime: park.currentTime }, ball.oldTime + (frame / 60) * TICK + 2 * TICK));
    }
  }
  return drawn;
}

/** A ship that flies along +z and is sent along +x; its speed points the new way at once, as from rest. */
function turn(mass: number, seconds = 30) {
  const facings = new BallFacings(), park = { currentTime: 0 }, ball = ballOf({ mass });
  fly(facings, ball, park, 3);
  ball.newVel = { x: 50, y: 0, z: 0 };
  ball.goto = { x: 1e16, y: 0, z: 0 };
  return fly(facings, ball, park, seconds);
}
const reached = (frames: readonly { yaw: number }[], part: number): number => frames.findIndex((f) => f.yaw >= (Math.PI / 2) * part) / 60;

test("a ball first seen points the way it flies", () => {
  // destiny's own test of SetBallVelocity(1, 2, 3)
  const facing = new BallFacings().at(ballOf({ newVel: { x: 1, y: 2, z: 3 }, newTime: 0 }), { friction: 1e6, tickInterval: TICK, dt: 1, currentTime: 0 }, 0);
  assert.ok(Math.abs(facing.yaw - 0.3217505543966422) < 1e-12);
  assert.ok(Math.abs(facing.pitch - -0.5639426413606289) < 1e-12);
  assert.equal(facing.roll, 0);
});

test("a ship swings round and does not jump to its new way", () => {
  const frames = turn(1e6);
  let last = 0;
  for (const { yaw } of frames) {
    assert.ok(yaw >= last - 1e-9 && yaw - last < 0.05, `${last} to ${yaw} in one frame`);
    last = yaw;
  }
  assert.ok(reached(frames, 0.5) > 0.5, "half of the turn takes longer than half a second");
  assert.ok(Math.abs(last - Math.PI / 2) < 0.01, "and it ends on its way");
});

test("a heavy ship turns slower than a light one", () => {
  assert.ok(reached(turn(1e8), 0.9) > reached(turn(1e6), 0.9) + 0.5);
});

test("a ship leans into a turn and comes level again", () => {
  const rolls = turn(1e6).map((f) => f.roll);
  assert.ok(Math.min(...rolls) < -0.1);
  assert.ok(Math.abs(rolls.at(-1)!) < 0.02);
});

test("the short way round is taken over the half turn", () => {
  const facings = new BallFacings(), park = { currentTime: 0 };
  const ball = ballOf({ newVel: { x: 10, y: 0, z: -100 }, goto: { x: 1e15, y: 0, z: -1e16 } });
  fly(facings, ball, park, 3);
  ball.newVel = { x: -10, y: 0, z: -100 };
  ball.goto = { x: -1e15, y: 0, z: -1e16 };
  for (const { yaw } of fly(facings, ball, park, 20)) assert.ok(Math.cos(yaw) < -0.9);
});

test("a ship lining up for a warp turns to its destination, not to its drift", () => {
  const facings = new BallFacings(), park = { currentTime: 0 };
  const ball = ballOf({ newVel: { x: 0, y: 0, z: 100 } });
  fly(facings, ball, park, 2);
  Object.assign(ball, { mode: WARP, effectStamp: -1, goto: { x: 1e12, y: 0, z: 0 } });
  assert.ok(Math.abs(fly(facings, ball, park, 20).at(-1)!.yaw - Math.PI / 2) < 0.02);
});

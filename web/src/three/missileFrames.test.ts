import assert from "node:assert/strict";
import test from "node:test";
import type { Ball, RemovedBall } from "virtual:destiny";
import { MissileFrames } from "./missileFrames.ts";

const id = 4200004294967303;
const vec = (x: number) => ({ x, y: 0, z: 0 });
const launch = () => {
  const frames = new MissileFrames((category, group) =>
    category === 8 && group === 384 ? "missile" : category === 8 ? "probe" : "ship");
  const slim = new Map<string, unknown>([
    ["categoryID", 8], ["groupID", 384], ["typeID", 210], ["sourceShipID", 1],
    ["launchModules", { items: [17n, 18n] }],
  ]);
  const gone: RemovedBall = { id, terminal: true, slim };
  const missile: Ball = {
    id, mode: 5, radius: 1, followId: 2n, maxVelocity: 5625, collisions: [],
    oldPos: vec(480), newPos: vec(-5145), newVel: vec(-5625),
  };
  const balls = new Map([[id, missile]]), slims = new Map([[id, slim]]);
  const live = { kind: "missile", itemID: id, typeID: 210, position: vec(170), velocity: vec(-5200) };
  return { frames, gone, balls, slims, live, missile, slim };
};

test("a launch and impact between renders leave exactly one frozen grouped shot", () => {
  const { frames, gone, balls, slims, missile, slim } = launch();
  assert.deepEqual(frames.take(4000, [], balls, slims), []);
  frames.removed([gone], balls, 4279);
  balls.clear();
  slims.clear();
  missile.oldPos!.x = 9;
  missile.newVel.x = 0;
  slim.clear();
  assert.deepEqual(frames.take(4450, [], balls, slims), [{
    itemID: id, typeID: 210, position: vec(480), velocity: vec(-5625), maxVelocity: 5625,
    targetID: 2, sourceShipID: 1, launchModules: [17, 18], collided: true,
  }]);
  assert.deepEqual(frames.take(4460, [], balls, slims), []);
});

test("terminal samples supersede stale entity rows and duplicate removal notices", () => {
  const { frames, gone, balls, slims, live } = launch();
  const [first] = frames.take(1000, [live], balls, slims);
  assert.equal(first?.collided, false);
  assert.deepEqual(first?.position, vec(170));
  frames.removed([gone, gone], balls, 1050);
  const last = frames.take(1100, [live], balls, slims);
  assert.equal(last.length, 1);
  assert.equal(last[0]?.collided, true);
  assert.equal(last[0]?.itemID, first?.itemID);
});

test("expiry, loss of visibility, absent balls, probes and untargeted fire do not invent hits", () => {
  const { frames, gone, balls, slims, missile, slim } = launch();
  frames.removed([{ ...gone, terminal: false }], balls, 200);
  frames.removed([gone], new Map(), 225);
  slim.set("groupID", 479);
  frames.removed([gone], balls, 250);
  slim.set("groupID", 384);
  missile.followId = 0;
  frames.removed([gone], balls, 300);
  assert.deepEqual(frames.take(310, [], balls, slims), []);
});

test("a live Destiny collision uses the drawn position and the targeted contact only", () => {
  const { frames, balls, slims, live, missile, slim } = launch();
  slim.set("launchModules", [20, 0, 21]);
  missile.collisions = [3n];
  assert.equal(frames.take(20, [live], balls, slims)[0]?.collided, false);
  missile.collisions = [2n];
  const [sample] = frames.take(40, [live], balls, slims);
  assert.deepEqual(sample?.position, live.position);
  assert.deepEqual(sample?.velocity, live.velocity);
  assert.deepEqual(sample?.launchModules, [20, 21]);
  assert.equal(sample?.collided, true);
});

test("grid changes, disabled graphics and long suspensions discard old projectile effects", () => {
  const { frames, balls, slims, gone } = launch();
  frames.removed([gone], balls, 200);
  frames.clear();
  assert.deepEqual(frames.take(210, [], balls, slims), []);
  frames.removed([gone], balls, 300);
  assert.deepEqual(frames.take(5300, [], balls, slims), []);
});

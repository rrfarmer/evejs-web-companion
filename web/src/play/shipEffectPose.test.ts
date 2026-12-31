import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import type { ShipFxBall } from "./shipFx.ts";
import { effectRadius, placeShipEffect } from "./shipEffectPose.ts";

const ship: ShipFxBall = {
  position: new THREE.Vector3(10, 20, 30), radius: 64, quaternion: null,
  box: { min: new THREE.Vector3(-8, -20, -50), max: new THREE.Vector3(12, 14, 35), centre: new THREE.Vector3(12, 17, 22.5) },
};
const noTarget = () => { throw Error("a centered effect should not request a target"); };
const run = (flags: number[], radius: number | null = null) => {
  const h = new THREE.Group();
  assert.ok(placeShipEffect(h, new THREE.Group(), flags, radius, ship, noTarget));
  return h;
};

test("a command burst takes its meter radius from the server and its center from the emitting model", () => {
  const encoded = { type: "Buffer", data: [...new TextEncoder().encode("graphicRadius")] };
  const info = { type: "object", args: { type: "dict", entries: [["radius", 80], [encoded, 36875]] } };
  assert.equal(effectRadius(info), 36875);
  const holder = run([7], effectRadius(info));
  assert.deepEqual(holder.position, ship.box!.centre);
  assert.deepEqual(holder.scale.toArray(), [36875, 36875, 36875]);
  assert.deepEqual(run([7, 5, 4], 5000).scale.toArray(), [5000, 5000, 5000]);
  assert.equal(effectRadius(new Map([[new TextEncoder().encode("graphicRadius"), 10000]])), 10000);
  assert.equal(effectRadius({ radius: 10000 }), null);
  for (const graphicRadius of [null, "1", NaN, Infinity, -4000, 0]) assert.equal(effectRadius({ graphicRadius }), null);
});

test("ship, target and symmetric effects without graphicRadius retain their own bounds", () => {
  const holder = new THREE.Group(), offset = new THREE.Group();
  assert.deepEqual(run([7]).scale.toArray(), [1, 1, 1]);
  assert.deepEqual(run([1, 6]).scale.toArray(), [64, 64, 64]);
  assert.deepEqual(run([1, 4]).position, ship.position);
  const scaled = ship.box!.min.clone().negate().max(ship.box!.max).multiplyScalar(1.2);
  assert.deepEqual(run([5]).scale, scaled);
  assert.deepEqual(run([8]).scale, scaled);

  const target: ShipFxBall = { position: new THREE.Vector3(200, -10, -33), radius: 31,
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2),
    ellipsoid: { center: [2, 6, -3], radius: [20, 30, 12] } };
  const place = (radius: number | null) => placeShipEffect(holder, offset, [2, 3, 8], radius, ship, () => target);
  assert.ok(place(null));
  assert.deepEqual(holder.position, target.position);
  assert.ok(holder.quaternion.equals(target.quaternion!));
  assert.deepEqual(holder.scale.toArray(), [20, 30, 12]);
  assert.deepEqual(offset.position.toArray(), [0.1, 0.2, 0.25]);
  assert.ok(place(50));
  assert.deepEqual(offset.position.toArray(), [0.04, 0.12, 0.06]);
  assert.equal(placeShipEffect(holder, offset, [2], null, ship, () => null), false);
  assert.equal(placeShipEffect(holder, offset, [7], null, null, noTarget), false);
});

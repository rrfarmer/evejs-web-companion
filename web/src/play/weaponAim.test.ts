import test from "node:test";
import assert from "node:assert/strict";
import { Ray, Vector3 } from "three";
import { pickPoint } from "./pointCommand.ts";
import { aimShot, aimVolume, sweepOffsets } from "./weaponAim.ts";
import type { PointWeapon } from "../bridge/pointWeapons.ts";

const beam: PointWeapon = { clicks: 2, effectID: 6472, shape: "cylinder", range: 200000, radius: 2500, fixed: true };
const origin = new Vector3();
const ray = (x: number, y: number) => new Ray(new Vector3(x, y, 10), new Vector3(0, 0, -1));

test("fitted weapon limits include the hull and keep the selected range through elevation", () => {
  const top = new Ray(new Vector3(600, 700, -800), new Vector3(0, -1, 0));
  const range = 206800;
  const fixed = pickPoint(top, origin, null, range, true)!;
  assert.equal(fixed.length(), range);
  const raised = pickPoint(ray(6, 4), origin, fixed, range, true)!;
  assert.ok(raised.y > 0 && Math.abs(raised.length() - range) < 1e-8);
  assert.deepEqual(pickPoint(top, origin, null, range, false)?.toArray(), [600, 0, -800]);
  assert.equal(pickPoint(top, origin, null, 500, false)?.length(), 500);
  assert.deepEqual(aimShot(new Vector3(600, 6, -800), null), { at: [600, 6, 800] });
});

test("a slash has two opposing offsets, one center and a direction chosen by the final click", () => {
  const center = new Vector3(0, 0, -156800), d = 150000 * Math.tan(Math.PI / 12);
  const slash = sweepOffsets(ray(5, 0), center, 6800)!;
  assert.deepEqual(aimShot(center, slash), { at: [d, 0, 156800], end: [-d, 0, 156800] });
  const turn = sweepOffsets(ray(0, 9), center, 6800)!;
  assert.deepEqual(aimShot(center, turn), { at: [0, d, 156800], end: [0, -d, 156800] });
  assert.deepEqual(turn.start.clone().lerp(turn.end, 0.5), center);
  assert.equal(sweepOffsets(ray(0, 0), center, 6800), null);
  assert.equal(sweepOffsets(ray(0, 9), new Vector3(0, 1000, 0), 10), null);
  assert.equal(sweepOffsets(ray(0, 9), center, 160000), null);
});

test("a projector sphere is centered on the point while a lance and cone extend from the hull", () => {
  const point = new Vector3(0, -206800, 0);
  const sphere = aimVolume({ ...beam, shape: "sphere", radius: 10000 }, point, 6800, null)!;
  assert.deepEqual(sphere.position, point);
  assert.deepEqual(sphere.scale.toArray(), [10000, 10000, 10000]);
  const cylinder = aimVolume(beam, point, 6800, null)!;
  assert.deepEqual(cylinder.position.toArray(), [0, -106800, 0]);
  assert.deepEqual(cylinder.scale.toArray(), [2500, 200000, 2500]);
  assert.ok(new Vector3(0, 1, 0).applyMatrix4(cylinder.basis).distanceTo(new Vector3(0, -1, 0)) < 1e-8);
  const cone = aimVolume({ ...beam, shape: "cone" }, new Vector3(36800, 0, 0), 6800, null)!;
  assert.equal(cone.scale.x, 30000 * Math.tan(Math.PI / 12));
  assert.equal(cone.scale.z, cone.scale.x);
});

test("the slash preview waits for its width axis and turns with the sweep without moving its origin", () => {
  const slice: PointWeapon = { ...beam, shape: "slice", clicks: 3, radius: 5000 };
  const dest = new Vector3(0, 0, 25300);
  assert.equal(aimVolume(slice, dest, 300, null), null);
  const model = aimVolume(slice, dest, 300, sweepOffsets(ray(3, 4), dest, 300))!;
  assert.deepEqual(model.position.toArray(), [0, 0, 300]);
  assert.deepEqual(model.scale.toArray(), [25000, 25000, 5000]);
  assert.ok(new Vector3(1, 0, 0).applyMatrix4(model.basis).distanceTo(new Vector3(0.6, 0.8, 0)) < 1e-8);
  assert.ok(Math.abs(model.basis.determinant() - 1) < 1e-9);
});

import test from "node:test";
import assert from "node:assert/strict";
import { Euler, Group, MathUtils, Quaternion, Vector3 } from "three";
import { orientSpaceModel, setStaticRotation } from "./spaceModelPlacement.ts";

function close(actual: Vector3, expected: Vector3) {
  assert.ok(actual.distanceTo(expected) < 1e-7, `${actual.toArray()} vs ${expected.toArray()}`);
}

function fixture(angles?: readonly [number, number, number]) {
  const holder = new Group(), model = new Group();
  orientSpaceModel(model, "station", false);
  setStaticRotation(holder, angles);
  holder.add(model);
  holder.updateMatrixWorld(true);
  return model;
}

test("a station exit stays on its authored side of the model with no map rotation", () => {
  const station = fixture();
  const offset = new Vector3(-1500, -8900, 40);
  close(offset.clone().applyMatrix4(station.matrixWorld), offset);
  close(new Vector3(0, -1, 0).transformDirection(station.matrixWorld), new Vector3(0, -1, 0));
});

test("yaw, pitch and roll apply once to both the undock position and heading", () => {
  for (const [yaw, pitch, roll] of [[206.8, 0, 0], [90, 15, 42], [0, 90, 0]] as const) {
    const station = fixture([yaw, pitch, roll]);
    const rotation = new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(pitch), MathUtils.degToRad(yaw), MathUtils.degToRad(roll), "YXZ"));
    const toView = (v: Vector3) => new Vector3(v.x, v.y, -v.z);
    for (const v of [new Vector3(-1500, -8900, -40), new Vector3(0, -1, .25).normalize()]) {
      close(toView(v).applyMatrix4(station.matrixWorld), toView(v.clone().applyQuaternion(rotation)));
    }
  }
});

test("the original dungeon placement and mobile model transforms stay intact", () => {
  const authored = new Group();
  authored.rotation.y = .25;
  orientSpaceModel(authored, "celestial", true);
  assert.equal(authored.rotation.y, .25);
  for (const kind of ["ship", "drone", "fighter"]) {
    const model = new Group();
    orientSpaceModel(model, kind, false);
    assert.equal(model.rotation.y, Math.PI);
  }
});

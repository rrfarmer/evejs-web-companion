import assert from "node:assert/strict";
import test from "node:test";
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { SpaceCamera, screenCamera, setSpaceProjection } from "./cameraCenter.ts";
import { sightAngles, sightProjection } from "./povInstrument.ts";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} differs from ${b}`);

test("the sight tracks the mirrored projection through zoom steps and desktop resizing", () => {
  const camera = new SpaceCamera(), screen = new PerspectiveCamera();
  camera.position.set(100, -40, 7);
  camera.lookAt(new Vector3(150, 200, 330));
  camera.updateMatrixWorld();
  for (const [width, height, percent] of [[1440, 900, -25], [1920, 1080, 0], [2560, 1080, 32], [1280, 1024, 65]] as const) {
    setSpaceProjection(camera, width, height, percent);
    let previous = 0;
    for (const fov of [1, 0.625, 0.25]) {
      camera.fov = MathUtils.radToDeg(fov);
      camera.updateProjectionMatrix();
      const { x, size } = sightProjection(camera, width, height);
      const project = (heightOnPlane: number) => new Vector3(0, heightOnPlane, -10)
        .applyMatrix4(camera.matrixWorld).project(screenCamera(camera, screen));
      const planeHeight = 10_000 * fov ** 0.85 / width;
      close(x, (project(0).x + 1) * width / 2);
      close(x, width / 2 * (1 + percent / 100));
      close(size, (project(planeHeight / 2).y - project(-planeHeight / 2).y) * height / 2);
      assert.ok(size > previous);
      previous = size;
    }
  }
});

test("pitch scrolls the ladder, bank moves only the outer marks and vertical headings remain finite", () => {
  const camera = new PerspectiveCamera();
  const look = (pitch: number, bank: number) => {
    const forward = new Vector3(0, Math.sin(pitch), -Math.cos(pitch));
    camera.up.set(0, Math.cos(pitch), Math.sin(pitch))
      .applyQuaternion(new Quaternion().setFromAxisAngle(forward, bank));
    camera.lookAt(forward);
    camera.updateMatrixWorld();
    return sightAngles(camera);
  };
  const level = look(0, 0);
  close(level.ladder, 0);
  close(level.bank, 0);
  for (const direction of [-1, 1]) {
    const up = look(direction * Math.PI / 6, 0);
    close(up.ladder, direction * 77.5);
    close(up.bank, 0);
    const roll = look(0, direction * Math.PI / 3);
    close(roll.ladder, 0);
    close(roll.bank, direction * Math.PI / 3);
    const vertical = look(direction * Math.PI / 2, 0);
    close(vertical.ladder, direction * 232.5);
    close(vertical.bank, 0);
  }
});

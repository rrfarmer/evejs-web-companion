import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";
import { SpaceCamera, cameraCenterPercent, cameraCenterShift, screenCamera, setSpaceProjection } from "./cameraCenter.ts";

test("Camera Center is a signed percentage of half the desktop, bounded even for stale settings", () => {
  assert.deepEqual([NaN, Infinity, -130, -0.5, 0, 130].map(cameraCenterPercent), [0, 0, -100, -0.5, 0, 100]);
  assert.equal(cameraCenterShift(1440, -25), -180);
  assert.equal(cameraCenterShift(2400, 25), 300);
});

test("wide space cameras scale the centered angle and shifted frustum independently", () => {
  const camera = new SpaceCamera();
  assert.equal(camera.near, 6);
  for (const [width, height] of [[1920, 1080], [3440, 1440], [1440, 900], [900, 1200]] as const) {
    const k = Math.min(1, 1.6 * height / width);
    for (const offset of [0, 25, -45, 0]) {
      setSpaceProjection(camera, width, height, offset);
      for (const angle of [.3, .8, 1, 1.2]) {
        camera.fov = angle * 180 / Math.PI;
        camera.updateProjectionMatrix();
        const f = offset ? 1 / (k * Math.tan(angle / 2)) : 1 / Math.tan(k * angle / 2);
        const p = camera.projectionMatrix.elements;
        assert.ok(Math.abs(p[5]! - f) < 1e-10);
        assert.ok(Math.abs(p[0]! - f * height / width) < 1e-10);
        assert.ok(Math.abs(p[8]! - offset / 100) < 1e-10);
        assert.ok(Math.abs(camera.fov * Math.PI / 180 - angle) < 1e-10);
        if (width / height <= 1.6) assert.equal(camera.zoom, 1);
      }
    }
  }
});

test("the wide view picks off-center brackets through the same mirrored projection", () => {
  const camera = new SpaceCamera(), mirror = new PerspectiveCamera();
  camera.position.set(100, 0, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const point = new Vector3(0, 9, -14);
  for (const shift of [0, -33, 47]) {
    setSpaceProjection(camera, 2560, 1080, shift);
    const view = screenCamera(camera, mirror);
    const projected = point.clone().project(view);
    const picker = new Raycaster();
    picker.setFromCamera(new Vector2(projected.x, projected.y), view);
    assert.ok(picker.ray.distanceToPoint(point) < 1e-8);
  }
});

test("the mirrored camera projects and picks the same focus after changing FOV, offset and size", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1e10), mirror = new PerspectiveCamera();
  const focus = new Vector3(-12, 3, 4), offCenter = new Vector3(-8, 4, 12);
  camera.position.set(10, 24, -53);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  const rotation = camera.quaternion.clone(), origin = camera.position.clone();
  const check = (percent: number) => {
    const displayed = screenCamera(camera, mirror);
    const projected = focus.clone().project(displayed);
    assert.ok(Math.abs(projected.x - percent / 100) < 1e-10 && Math.abs(projected.y) < 1e-10);
    for (const point of [focus, offCenter]) {
      const raw = point.clone().project(camera);
      const ndc = point.clone().project(displayed);
      assert.ok(Math.abs(raw.x + ndc.x) < 1e-10 && Math.abs(raw.y - ndc.y) < 1e-10);
      const picker = new Raycaster();
      picker.setFromCamera(new Vector2(ndc.x, ndc.y), displayed);
      assert.ok(picker.ray.distanceToPoint(point) < 1e-7);
    }
    assert.ok(camera.position.equals(origin) && camera.quaternion.equals(rotation));
  };
  for (const percent of [-42, 26, 100, -100, 0]) {
    setSpaceProjection(camera, 1440, 900, percent);
    check(percent);
    camera.fov -= 2;
    camera.updateProjectionMatrix();
    check(percent);
    setSpaceProjection(camera, 1920, 1080, percent);
    assert.equal(camera.aspect, 1920 / 1080);
    check(percent);
  }
  assert.equal(camera.view?.enabled, false);
  const normal = new PerspectiveCamera(camera.fov, 1920 / 1080, camera.near, camera.far);
  assert.ok(camera.projectionMatrix.equals(normal.projectionMatrix));
});

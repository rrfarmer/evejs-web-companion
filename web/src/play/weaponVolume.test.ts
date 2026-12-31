import test from "node:test";
import assert from "node:assert/strict";
import { Group, Ray, Vector3 } from "three";
import { sweepOffsets } from "./weaponAim.ts";
import { weaponVolume } from "./weaponVolume.ts";

test("each weapon preview moves a single mesh and releases its contours and material at the end of aim", () => {
  const group = new Group();
  const dest = new Vector3(0, 0, -32000);
  for (const shape of ["sphere", "cylinder", "cone", "slice"] as const) {
    const preview = weaponVolume({ effectID: 33, clicks: shape === "slice" ? 3 : 2, range: 30000, fixed: true, shape, radius: 2000 })!;
    const { body } = preview;
    group.add(body);
    assert.equal(body.visible, false);
    preview.update(dest, 2000, null);
    assert.equal(body.visible, shape !== "slice");
    if (shape === "slice") {
      const ray = new Ray(new Vector3(500, 300, 10), new Vector3(0, 0, -1));
      preview.update(dest, 2000, sweepOffsets(ray, dest, 2000));
    }
    group.updateMatrixWorld(true);
    assert.equal(body.visible, true);
    assert.ok(body.matrixWorld.elements.every(Number.isFinite));
    assert.ok(body.geometry.getAttribute("position").count > 10);
    const child = body.children[0]!;
    let disposed = 0;
    body.geometry.addEventListener("dispose", () => disposed++);
    body.material.addEventListener("dispose", () => disposed++);
    assert.equal(child.type, "LineSegments");
    preview.dispose();
    assert.equal(disposed, 2);
    assert.equal(group.children.length, 0);
  }
});

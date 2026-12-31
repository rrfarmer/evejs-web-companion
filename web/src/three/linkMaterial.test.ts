import assert from "node:assert/strict";
import { test } from "node:test";
import { ChildAnimator } from "./childAnimation.ts";
import type { SofChildMeshArea } from "./hullChildren.ts";
import { linkMaterial } from "./linkMaterial.ts";

function area(): SofChildMeshArea {
  return {
    name: "link", kind: "additive", index: 0, count: 1, effect: "fxlinkv5", options: {},
    params: {
      Layer1Transform: [2, 3, 0.25, 0], Layer2Transform: [1, 1, 0, 0],
      Layer1Scroll: [0.5, -0.25, 0, 0.5], Layer2Scroll: [0.25, 1, 0, 0],
    },
    textures: { Layer1Map: "first", Layer2Map: "second", LayerMaskMap: "mask" },
  };
}

test("the mask clamps while the two repeating layers stay responsive at long simulation times", () => {
  const reads: unknown[] = [];
  const mat = linkMaterial(area(), async (url, _, clamp) => {
    reads.push([url, !!clamp]);
    return null;
  });
  assert.deepEqual(reads, [["first", false], ["second", false], ["mask", true]]);
  const time = 14_000_000_000;
  mat.userData.setLinkTime(time + 0.25);
  assert.deepEqual(mat.uniforms.uv1Transform!.value.toArray(), [2, 3, 0.375, 0.4375]);
  assert.deepEqual(mat.uniforms.uv2Transform!.value.toArray(), [1, 1, 0.0625, 0.25]);
  mat.userData.setLinkTime(time + 0.5);
  assert.deepEqual(mat.uniforms.uv1Transform!.value.toArray(), [2, 3, 0.5, 0.375]);
  mat.dispose();
});

test("link colour follows the current strength in both directions, independently for each ship", () => {
  const component = (start: number, end: number) => ({ type: "Tr2CurveScalar" as const, keys: [[0, start, 0, 0], [1, end, 0, 0]] });
  const make = () => {
    const animator = new ChildAnimator();
    const mat = linkMaterial(area(), async () => null);
    animator.curveSets([{
      id: 5, name: "linkStrength", playOnLoad: false, scale: 1,
      curves: [{ type: "Tr2CurveColor", r: component(1, 0), g: component(0, 1), b: component(0, 0), a: component(1, 1) }],
      bindings: [{ source: 0, sourceCurve: null, sourceAttribute: "currentValue", destination: 6,
        destinationType: "Tr2Vector4Parameter", destinationAttribute: "value", scale: 1, offset: [0, 0, 0, 0] }],
    }]);
    const base = mat.uniforms.base!;
    animator.uniform(6, base);
    const sample = (strength: number) => {
      animator.applyTime(5, strength);
      animator.step(new Map(), { visibility: 0 });
      return base.value.toArray();
    };
    return { mat, sample, base };
  };
  const a = make(), b = make();
  assert.deepEqual(a.sample(1), [0, 1, 0, 1]);
  assert.deepEqual(b.sample(0), [1, 0, 0, 1]);
  assert.deepEqual(a.base.value.toArray(), [0, 1, 0, 1]);
  assert.deepEqual(a.sample(0), [1, 0, 0, 1]);
  assert.deepEqual(a.sample(1), [0, 1, 0, 1]);
  a.mat.dispose();
  b.mat.dispose();
});

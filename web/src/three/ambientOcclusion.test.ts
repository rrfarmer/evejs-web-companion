import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import * as THREE from "three";
import { AmbientOcclusion } from "./ambientOcclusion.ts";
import { SpaceShadowAtlas } from "./spaceShadowAtlas.ts";

function fixture(parallel = true) {
  const target = new THREE.WebGLCubeRenderTarget(4);
  let current: THREE.WebGLRenderTarget | null = target;
  let face = 3, mip = 1;
  const pending: { stages: number; finish(): void; fail(): void }[] = [];
  const checked: THREE.Material[] = [];
  const renderer = {
    properties: { get: (stage: THREE.Material) => ({ currentProgram: { getUniforms: () => checked.push(stage) } }) },
    getContext: () => ({ isContextLost: () => false }),
    extensions: { has: (name: string) => parallel && name === "KHR_parallel_shader_compile" },
    getRenderTarget: () => current, getActiveCubeFace: () => face, getActiveMipmapLevel: () => mip,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null, f = 0, m = 0) => { current = t; face = f; mip = m; },
    compileAsync: (batch: THREE.Scene) => {
      assert.notEqual(current, target);
      const mesh = batch.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>;
      assert.deepEqual(Object.keys(mesh.geometry.attributes).sort(), ["position", "uv"]);
      const stages = mesh.material.length;
      return new Promise<void>((resolve, reject) => pending.push({ stages, finish: resolve, fail: () => reject(new Error("offline")) }));
    },
  } as unknown as THREE.WebGLRenderer;
  const restored = () => {
    assert.equal(current, target);
    assert.equal(face, 3);
    assert.equal(mip, 1);
  };
  return { renderer, pending, restored, target, checked };
}

test("ambient occlusion compiles each selected set once and restores the target without waiting", async () => {
  const { renderer, pending, restored, target, checked } = fixture();
  const ao = new AmbientOcclusion();
  for (const quality of [3, 2, 1, 3, 2, 1] as const) {
    assert.equal(ao.ready(renderer, quality), false);
    restored();
  }
  assert.deepEqual(pending.map(job => job.stages), [7, 3, 4]);
  pending[1]!.finish();
  await setImmediate();
  assert.equal(checked.length, 3);
  assert.equal(ao.ready(renderer, 2), true);
  assert.equal(ao.ready(renderer, 3), false);
  pending[0]!.finish();
  pending[2]!.finish();
  await setImmediate();
  assert.equal(ao.ready(renderer, 1), true);
  assert.equal(ao.ready(renderer, 3), true);
  assert.equal(pending.length, 3);
  assert.equal(checked.length, 14);
  ao.dispose();
  target.dispose();
});

test("unsupported or rejected parallel linking falls back to the ordinary draw", async () => {
  for (const parallel of [true, false]) {
    const { renderer, pending, restored, target, checked } = fixture(parallel);
    const ao = new AmbientOcclusion();
    assert.equal(ao.ready(renderer, 3), !parallel);
    assert.equal(pending.length, Number(parallel));
    restored();
    pending[0]?.fail();
    await setImmediate();
    assert.equal(checked.length, 0);
    assert.equal(ao.ready(renderer, 3), true);
    ao.dispose();
    target.dispose();
  }
});

test("the main pass stays available while linking and a previous context cannot enable a new one", async () => {
  const { renderer, pending, target, checked } = fixture();
  const atlas = new SpaceShadowAtlas(renderer);
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 1e6);
  const scene = new THREE.Scene();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 8), new THREE.MeshStandardMaterial());
  hull.receiveShadow = true;
  hull.position.z = -100;
  scene.add(hull);
  const draw = (quality: 0 | 3) => atlas.render(scene, camera, new THREE.Vector3(0, 0, 1), false, [], [], null, quality);
  draw(0);
  assert.equal(pending.length, 0);
  draw(3);
  assert.equal(atlas.needsOpaqueNormals, false);
  atlas.releaseTargets();
  draw(3);
  assert.equal(pending.length, 2);
  pending[0]!.finish();
  await setImmediate();
  draw(3);
  assert.equal(atlas.needsOpaqueNormals, false);
  assert.equal(checked.length, 0);
  pending[1]!.finish();
  await setImmediate();
  assert.equal(checked.length, 7);
  draw(3);
  assert.equal(atlas.needsOpaqueNormals, true);
  draw(0);
  assert.equal(atlas.needsOpaqueNormals, false);
  atlas.dispose();
  hull.geometry.dispose();
  hull.material.dispose();
  target.dispose();
});

import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { SpaceShadowAtlas } from "./spaceShadowAtlas.ts";

test("the ship shadow pass stops during context loss and allocates a fresh atlas on recovery", () => {
  let lost = false;
  let draws = 0;
  const renderer = {
    getContext: () => ({ isContextLost: () => lost }),
    getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: () => {}, render: () => { draws++; },
  };
  const shadows = new SpaceShadowAtlas(renderer as unknown as THREE.WebGLRenderer);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 1e6);
  const hull = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 8), new THREE.MeshStandardMaterial());
  hull.position.z = -100;
  hull.receiveShadow = true;
  scene.add(hull);
  const draw = () => shadows.render(scene, camera, new THREE.Vector3(0, 0, 1), true, [], [], null);
  draw();
  const original = shadows.uniforms.shadowAtlas.value;
  assert.ok(original);
  assert.equal(draws, 1);
  lost = true;
  draw();
  assert.equal(draws, 1);
  shadows.releaseTargets();
  assert.equal(shadows.needsOpaqueDepth, false);
  assert.equal(shadows.uniforms.shadowAtlas.value, null);
  lost = false;
  draw();
  assert.equal(draws, 2);
  assert.ok(shadows.uniforms.shadowAtlas.value);
  assert.notEqual(shadows.uniforms.shadowAtlas.value, original);
  assert.equal(shadows.needsOpaqueDepth, true);
  shadows.dispose();
  hull.geometry.dispose();
  hull.material.dispose();
});

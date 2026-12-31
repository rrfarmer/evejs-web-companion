import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { followClip, setActivationStrength } from "../three/activation.ts";
import { DISTORTION_LAYER } from "../three/distortion.ts";
import type { Curve } from "../three/curves.ts";
import type { SofOverlay, SofOverlayFx } from "../three/hullOverlay.ts";
import type { CloakSample } from "./cloakTransition.ts";
import { applyCloak, drawCloak, releaseCloak } from "./shipCloak.ts";

function sample(time: number, revealing = false): CloakSample {
  return { graphic: "effects.CloakingCovertOps", time, revealing };
}

function ramp(start: number, end: number) {
  return { type: "Tr2CurveScalar", keys: [[0, start, 0, 0, 0, 1, 3], [6, end, 0, 0, 0, 1, 3]] } satisfies Curve;
}

const pass = (shader: string): SofOverlayFx => ({ name: shader, shader, params: {}, textures: {} });
const overlay: SofOverlay = {
  name: "sweep", opaque: [], decal: [], transparent: [pass("fxtransitionv5")],
  additive: [pass("fxcloakv5")], distortion: [pass("fxcloakdistortionv5")],
  owner: { clipSphereFactor: ramp(0, 1.2), activationStrength: ramp(1, 0) },
  curves: [
    { curve: ramp(1, 3), targets: [{ pass: "additive", index: 0, param: "FresnelFactors", comp: "y" }] },
    { curve: ramp(2, -1), targets: [{ pass: "distortion", index: 0, param: "DistortionFactors", comp: "x" }] },
  ],
};

function ship(mat = followClip(new THREE.MeshStandardMaterial({ emissiveMap: new THREE.Texture() }))) {
  const mark = new THREE.Group(), model = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  mesh.userData.areaKinds = ["opaque"];
  const child = new THREE.Mesh();
  child.layers.set(2);
  model.userData.boundingSphere = [1, 2, 3, 10];
  mark.userData.model = model;
  mark.userData.impact = { sof: { damageLocators: [[0, 1, 0, 0, 0, 0, 1]] } };
  model.add(mesh, child);
  mark.add(model);
  return { mark, model, mesh, child, mat };
}

test("the pilot's sweep and refraction run on the same reversible time without changing another hull", () => {
  const { mark, model, mesh, child, mat } = ship();
  const other = ship(mat);
  setActivationStrength(mark, .8);
  applyCloak(mark, sample(3), true, overlay);
  assert.deepEqual(mark.userData.clip.slice(0, 3), [1, 3, 3]);
  assert.equal(mark.userData.clipSphereFactor, .6);
  assert.equal(mesh.material.emissiveIntensity, .4);
  assert.equal(other.mesh.material.emissiveIntensity, 1);
  assert.equal(other.mark.userData.clip, undefined);
  assert.equal(mesh.children.length, 3);
  const [edge, wave, warp] = mesh.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  assert.equal(wave!.material.uniforms.fresnelFactors!.value.y, 2);
  assert.equal(warp!.material.uniforms.distortionFactors!.value.x, .5);
  assert.equal(warp!.layers.isEnabled(DISTORTION_LAYER), true);
  assert.equal(warp!.layers.isEnabled(0), false);

  applyCloak(mark, sample(9), true, overlay);
  assert.equal(child.layers.mask, 0);
  assert.equal(mesh.layers.mask, 0);
  assert.equal(edge!.layers.mask, 1);
  assert.equal(mark.userData.activation, 0);
  const late = new THREE.Mesh();
  model.add(late);
  applyCloak(mark, sample(10), true, overlay);
  assert.equal(late.layers.mask, 0);

  applyCloak(mark, sample(1.5, true), true, overlay);
  assert.equal(child.layers.mask, 4);
  assert.equal(mesh.layers.mask, 1);
  assert.equal(late.layers.mask, 1);
  assert.equal(wave!.material.uniforms.fresnelFactors!.value.y, 1.5);
  assert.equal(warp!.material.uniforms.distortionFactors!.value.x, 1.25);
  let disposed = 0;
  for (const draw of [edge!, wave!, warp!]) draw.material.addEventListener("dispose", () => disposed++);
  drawCloak(mark, null, true);
  releaseCloak(mark);
  assert.equal(disposed, 3);
  assert.equal(mesh.children.length, 0);
  assert.equal(mark.userData.clip, null);
  assert.equal(mark.userData.clipSphereCenter, undefined);
  assert.equal(mesh.material.emissiveIntensity, .8);
  assert.equal(mark.userData.controllerVars.ClipSphereFactor, 0);
  assert.deepEqual(model.userData.overlayAnims, {});
});

test("an observer sees the edge without the pilot's shimmer, even if the overlay arrives after the sweep", () => {
  const { mark, mesh, child } = ship();
  applyCloak(mark, sample(60), false, null);
  assert.equal(mesh.layers.mask, 0);
  applyCloak(mark, sample(60), false, overlay);
  assert.equal(mesh.children.length, 1);
  assert.equal(child.layers.mask, 0);
  assert.equal(overlay.additive.length, 1);
  applyCloak(mark, sample(60), true, overlay);
  assert.equal(mesh.children.length, 3);
  applyCloak(mark, sample(60), false, overlay);
  assert.equal(mesh.children.length, 1);
  releaseCloak(mark);
  assert.equal(child.layers.mask, 4);
  assert.equal(mesh.children.length, 0);
});

test("unloading a ship restores its original clip and releases concealed children", () => {
  const { mark, mesh, child } = ship();
  mark.userData.clipSphereCenter = [0, 2, 0];
  mark.userData.clipSphereFactor = .15;
  mark.userData.ownerActivation = .9;
  applyCloak(mark, sample(7), true, overlay);
  delete mark.userData.model;
  applyCloak(mark, sample(8), true, overlay);
  assert.equal(child.layers.mask, 4);
  assert.equal(mesh.children.length, 0);
  assert.equal(mesh.material.emissiveIntensity, .9);
  assert.equal(mark.userData.clipSphereFactor, .15);
  assert.deepEqual(mark.userData.clipSphereCenter, [0, 2, 0]);
});

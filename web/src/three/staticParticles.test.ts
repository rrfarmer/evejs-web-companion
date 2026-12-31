import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { particleObject, type SofChildParticles } from "./particles.ts";

const point = {
  kind: "transparent", effect: "1layernoatlasv2", params: { SpriteColor: [0, 0, 0, 0] },
  paramIds: { SpriteColor: 17 }, textures: { TexMapLayer1: "light" },
};
const arcs = {
  kind: "transparent", effect: "2layerdynmaskv2", params: { SpriteColor: [0, 0, 0, 0] },
  paramIds: { SpriteColor: 19 }, textures: { MaskMap: "mask", TexMapLayer1: "a", TexMapLayer2: "b" },
  path: "res:/graphics/effect/managed/space/specialfx/particles/dynamic/2layerdynmaskv2.fx",
};
const sprites: SofChildParticles = {
  k: "particles", m: [], name: "lights", geometry: "plane", meshIndex: 0, meshSystem: 0, minScreenSize: 0,
  areas: [point, arcs], systems: [], emitters: [{ type: "Tr2StaticEmitter" }], updated: [],
  staticInstances: [1, 2, 3, 0.5, 0, 1, 1, 1, 1, -3, 2, 1, 0.75, 1, -1, -1, -1, -1],
};
const plane = new THREE.PlaneGeometry();
const texture = async () => new THREE.Texture();

test("burst points share position data across both draw orders and keep separate color curves", async () => {
  for (const areas of [[point, arcs], [arcs, point]]) {
    const colors = new Map<number, THREE.IUniform>();
    const result = particleObject({ ...sprites, areas }, plane, texture, undefined,
      (id, u) => { if (u) colors.set(id, u); });
    assert.ok(result);
    await Promise.resolve();
    const layers = result.children as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[];
    assert.equal(layers.length, 2);
    assert.equal(layers[0]!.geometry, layers[1]!.geometry);
    assert.equal(layers[0]!.geometry.instanceCount, 2);
    for (const [i, mesh] of layers.entries()) {
      const u = colors.get(areas[i]!.paramIds.SpriteColor);
      assert.ok(u);
      assert.equal(mesh.material.uniforms.spriteColor, u);
      assert.equal(mesh.material.visible, true);
      assert.ok(mesh.material.uniforms.layer1?.value);
      assert.equal(mesh.geometry.getAttribute("iPos").getX(1), -3);
      assert.equal(mesh.geometry.getAttribute("iT8").getX(1), 0.75);
      assert.equal(mesh.geometry.getAttribute("iT10").getW(1), -1);
      assert.doesNotMatch(mesh.material.vertexShader, /\biLife\b|\biVel\b/);
    }
    colors.get(17)!.value.set(1, 1, 1, 1);
    assert.equal(colors.get(19)!.value.x, 0);
  }
});

test("empty fixed emitters skip drawing and a single debris pass retains its size gate", () => {
  assert.equal(particleObject({ ...sprites, staticInstances: [] }, plane, texture), null);
  const cloud = particleObject({ ...sprites, minScreenSize: 20, emitters: [], areas: [point] }, plane, texture);
  assert.ok(cloud instanceof THREE.Mesh);
  assert.equal(cloud.name, "size-gated");
  assert.equal(cloud.userData.minScreenSize, 20);
  assert.ok(cloud.userData.sphere[3] > 2);
  assert.equal(cloud.geometry.instanceCount, 2);
});

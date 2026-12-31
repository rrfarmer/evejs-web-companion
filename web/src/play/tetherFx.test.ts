import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { TetherFx, tetherStrength, type TetherGraphic } from "./tetherFx.ts";

const link = { shipID: 1, structureID: 2, targetRadius: 50, linkBarrier: 150 };
const links = new Map([[1, link]]);
const ship = { position: new THREE.Vector3(3, 8, 12), radius: 14 };
const structure = { position: new THREE.Vector3(3, 8, -88), radius: 51 };
const ball = (id: number) => id === 1 ? ship : structure;

test("the tether is strongest inside the structure and weakens towards the absolute barrier", () => {
  assert.deepEqual([0, 42, 50, 75, 100, 150, 200].map(d => tetherStrength(link, d)), [1, 1, 1, 0.75, 0.5, 0, 0]);
  assert.equal(tetherStrength({ ...link, linkBarrier: 50 }, 51), 0);
  assert.equal(tetherStrength(link, NaN), 0);
});

test("the link follows a replaced model and an origin shift, independent of the wall clock", async () => {
  const samples: number[][] = [];
  const object = new THREE.Group();
  let released = 0;
  const scene = new TetherFx(async () => ({
    object, sample: (...row) => samples.push(row), dispose: () => { released++; },
  }));
  scene.update(links, 50, ball);
  await Promise.resolve();
  scene.update(links, 1000, ball);
  const end = () => object.localToWorld(new THREE.Vector3(0, 0.5, 0));
  assert.ok(end().distanceTo(structure.position) < 1e-8);
  assert.equal(object.parent?.scale.x, 14);
  const moved = { position: new THREE.Vector3(132, 48, 2), radius: 21 };
  const dest = { position: new THREE.Vector3(132, -27, 2), radius: 51 };
  scene.update(links, 1000, id => id === 1 ? moved : dest);
  assert.ok(end().distanceTo(dest.position) < 1e-8);
  assert.equal(object.parent?.scale.z, 21);
  assert.deepEqual(samples, [[0.5, 1], [0.75, 1]]);
  assert.equal(scene.group.children.length, 1);
  scene.update(new Map(), 1100, ball);
  assert.equal(scene.group.children.length, 0);
  scene.dispose();
  assert.equal(released, 1);
});

test("missing balls and late local mesh loads cannot leave a tether behind", async () => {
  let resolve!: (graphic: TetherGraphic) => void;
  const scene = new TetherFx(() => new Promise<TetherGraphic>(done => { resolve = done; }));
  scene.update(links, 1000, () => ship);
  assert.equal(scene.group.children.length, 0);
  scene.update(links, 1100, ball);
  scene.update(links, 1200, id => id === 1 ? ship : null);
  let released = false;
  resolve({ object: new THREE.Group(), sample: () => assert.fail(), dispose: () => { released = true; } });
  await Promise.resolve();
  assert.ok(released);
  assert.equal(scene.group.children.length, 0);
});

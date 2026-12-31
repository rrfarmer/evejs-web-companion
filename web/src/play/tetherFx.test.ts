import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { Tethers } from "../bridge/tether.ts";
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

test("an arriving observer sees one beam per ship across replay, target lock and release", async () => {
  const grid = new Tethers();
  const peer = { position: new THREE.Vector3(8, 10, -12), radius: 19 };
  const scene = new TetherFx(async () => ({ object: new THREE.Group(), sample() {}, dispose() {} }));
  const signal = (id: number, start: boolean) =>
    grid.hear([id, null, null, 2, null, "effects.Tethering", false, start, true, -1, null, null, 0,
      { targetRadius: link.targetRadius, linkBarrier: link.linkBarrier }]);
  const draw = async () => {
    const lookup = (id: number) => id === 3 ? peer : ball(id);
    scene.update(grid.active, 1000, lookup);
    await Promise.resolve();
    scene.update(grid.active, 1100, lookup);
    return scene.group.children.filter(o => o.visible).map(o => o.position.toArray());
  };
  signal(3, true);
  assert.deepEqual(await draw(), [peer.position.toArray()]);
  signal(3, true);
  signal(1, true);
  assert.deepEqual(await draw(), [peer.position.toArray(), ship.position.toArray()]);
  const own = scene.group.children[1];
  signal(3, false);
  assert.deepEqual(await draw(), [ship.position.toArray()]);
  signal(3, true);
  assert.deepEqual(await draw(), [ship.position.toArray(), peer.position.toArray()]);
  assert.equal(scene.group.children[0], own);
  grid.prune(new Map([[1, {}], [2, {}]]));
  assert.deepEqual(await draw(), [ship.position.toArray()]);
  scene.dispose();
});

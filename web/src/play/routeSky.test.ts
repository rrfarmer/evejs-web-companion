import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import type { StarMapData } from "../app/api.ts";
import { securityStatusRgb } from "../bridge/systemSecurity.ts";
import { routeGeometry, RouteSky } from "./routeSky.ts";
import { routeVisualization, toggleRoutePath } from "./routeVisualization.ts";

const a = 30002187, b = 30003491, c = 30000142, d = 30002086;
const route = [a, b, c, d];
const offset = 6e17;
function star(id: number, x: number, y: number, z: number, sec = 0.7): StarMapData["systems"][number] {
  return [id, offset + x, offset + y, offset + z, 0, 0, 0, "", sec];
}
const data: StarMapData = {
  systems: [star(a, 0, 0, 0), star(b, -1024, 0, 0, 1), star(c, 0, 3072, -4096, -0.5), star(d, 0, 0, 1024)],
  jumps: [],
};
const chart = new Map(data.systems.map(row => [row[0], row]));
const next = () => new Promise<void>(resolve => setImmediate(resolve));
const size = { width: 1600, height: 900 };
const textures = () => [new THREE.Texture(), new THREE.Texture()] as const;

test("the observer, a single destination and unavailable systems never create a spurious line", () => {
  for (const path of [[], [a], [a, b], [12, b, c], [a, b, b], [a, b, a, d], [a, b, 12, d]]) {
    assert.equal(routeGeometry(chart, path), null);
  }
  const missing = routeGeometry(chart, [a, 12, b, c, 13, d])!;
  assert.equal(missing.index?.count, 6);
});

test("sky bearings use relative double-precision positions, the reflected Z axis and the HUD's security colours", () => {
  const g = routeGeometry(chart, route)!;
  assert.deepEqual(Array.from(g.getAttribute("position").array.slice(0, 3)), [1000, 0, 0]);
  assert.deepEqual(Array.from(g.getAttribute("other").array.slice(0, 3)), [0, -600, 800]);
  assert.deepEqual(Array.from(g.getAttribute("other").array.slice(-3)), [0, 0, -1000]);
  const first = g.getAttribute("colourA"), last = g.getAttribute("colourB");
  assert.deepEqual(Array.from(first.array.slice(0, 4)), [...securityStatusRgb(1).map(Math.fround), 0.25]);
  assert.deepEqual(Array.from(last.array.slice(0, 3)), securityStatusRgb(-0.5).map(Math.fround));
  assert.equal(last.getW(0), Math.fround(0.25 * (1 - 1 / 3)));
  assert.equal(last.getW(7), Math.fround(0.25 * (1 - 2 / 3)));
  assert.equal(g.index?.count, 12);
});

test("only the first fifteen upcoming systems contribute to length and opacity", () => {
  const g = routeGeometry(chart, [a, ...Array.from({ length: 29 }, (_, i) => i % 2 ? b : c)])!;
  assert.equal(g.index?.count, 6 * 14);
  assert.equal(g.getAttribute("colourB").getW(55), Math.fround(0.25 / 15));
});

test("an empty, wrong-system, disabled or one-jump path makes no resource requests", () => {
  const sky = new RouteSky();
  let reads = 0;
  const read = async () => { reads++; return data; };
  const draw = (path?: readonly number[]) => sky.update(new THREE.Scene(), a, path, read, size, 1);
  draw(); draw([a, b]); draw([b, a, c]);
  assert.ok(routeVisualization.get());
  toggleRoutePath();
  try { draw(route); } finally { toggleRoutePath(); }
  assert.equal(reads, 0);
  sky.dispose();
});

test("an in-flight resource load can only draw the latest route and follows replacement scenes", async () => {
  const pair = textures(), sky = new RouteSky(async () => pair);
  let reads = 0;
  const read = async () => { reads++; return data; };
  const scene = new THREE.Scene(), second = new THREE.Scene(), short = [a, d, c];
  sky.update(scene, a, route, read, size, 1);
  sky.update(scene, a, short, read, size, 1);
  await next();
  assert.equal(scene.children.length, 0);
  sky.update(scene, a, short, read, size, 1);
  const mesh = sky.object!;
  assert.ok(mesh);
  assert.equal(mesh.geometry.index?.count, 6);
  assert.equal(mesh.geometry.getAttribute("position").getZ(0), -1000);
  assert.equal(mesh.parent, scene);
  assert.equal(mesh.frustumCulled, false);
  assert.equal(mesh.material.depthWrite, false);
  sky.update(second, a, short, read, { width: 1920, height: 1080 }, 0.5);
  assert.equal(mesh.parent, second);
  assert.equal(mesh.material.uniforms.time!.value, 1.5);
  assert.deepEqual(mesh.material.uniforms.targetResolution!.value.toArray(), [1920, 1080]);
  let disposed = 0;
  mesh.geometry.addEventListener("dispose", () => disposed++);
  mesh.material.addEventListener("dispose", () => disposed++);
  for (const t of pair) t.addEventListener("dispose", () => disposed++);
  toggleRoutePath();
  try { sky.update(second, a, short, read, size, 1); } finally { toggleRoutePath(); }
  assert.equal(disposed, 1);
  assert.equal(second.children.length, 0);
  sky.update(second, a, short, read, size, 1);
  assert.equal(second.children.length, 1);
  sky.update(second, d, short, read, size, 1);
  assert.equal(second.children.length, 0);
  assert.equal(reads, 1);
  sky.dispose();
  sky.dispose();
  assert.equal(disposed, 4);
});

test("leaving space while loading releases both late textures and never attaches the old mesh", async () => {
  const pair = textures(), scene = new THREE.Scene();
  let finish!: (pair: ReturnType<typeof textures>) => void;
  const sky = new RouteSky(() => new Promise(resolve => { finish = resolve; }));
  let disposed = 0;
  for (const t of pair) t.addEventListener("dispose", () => disposed++);
  sky.update(scene, a, route, async () => data, size, 1);
  await next();
  sky.dispose();
  finish(pair);
  await next();
  sky.update(scene, a, route, async () => data, size, 1);
  assert.equal(disposed, 2);
  assert.equal(scene.children.length, 0);
});

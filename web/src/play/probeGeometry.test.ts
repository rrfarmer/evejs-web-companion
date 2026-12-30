import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { disposeMapObjects, drawProbeLinks, probeShell } from "./probeGeometry.ts";

test("the probe links can appear after an empty frame and shrink after recovery", () => {
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  const formation = Array.from({ length: 16 }, (_, index) => new THREE.Vector3(index, 2, -5));
  drawProbeLinks(lines, []);
  assert.equal(lines.visible, false);
  drawProbeLinks(lines, formation);
  const points = lines.geometry.getAttribute("position");
  assert.equal(lines.visible, true);
  assert.equal(lines.geometry.drawRange.count, 16);
  assert.equal(points.getX(15), 15);
  drawProbeLinks(lines, formation.slice(12));
  assert.equal(lines.geometry.drawRange.count, 4);
  assert.equal(lines.geometry.getAttribute("position"), points);
  assert.equal(points.getX(3), 15);
  drawProbeLinks(lines, []);
  assert.equal(lines.visible, false);
  disposeMapObjects(lines);
});

test("retiring an arrow and its probe disposes each shared GPU resource once", () => {
  const group = new THREE.Group();
  const sphere = probeShell(new THREE.Color());
  const handle = new THREE.Mesh(new THREE.ConeGeometry(), new THREE.MeshBasicMaterial());
  group.add(handle, handle.clone());
  const seen: string[] = [];
  handle.geometry.addEventListener("dispose", () => seen.push("head"));
  handle.material.addEventListener("dispose", () => seen.push("paint"));
  sphere.material.addEventListener("dispose", () => seen.push("shell"));
  sphere.geometry.addEventListener("dispose", () => seen.push("sphere"));
  disposeMapObjects(group, sphere);
  assert.deepEqual(seen.sort(), ["head", "paint", "shell", "sphere"]);
});

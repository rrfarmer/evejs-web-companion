import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { SensorSweep } from "./sensorSweep.ts";
import { SensorSky } from "./sensorSky.ts";

function setup() {
  const sounds: string[] = [];
  const sweep = new SensorSweep(sound => sounds.push(sound));
  const advance = (ms: number, suppressed = false) => {
    const frame = sweep.advance(ms, true, true, { x: 12, z: 3 }, { x: 1, z: 0 },
      [{ targetID: "A", kind: "anomaly", dungeonName: "", position: [12, 0, 9] }]);
    return { frame, sky: sweep.sky(suppressed) };
  };
  return { sounds, sweep, advance };
}

test("the sky reaches the marker at its calculated delay and fades out after the dial", () => {
  const { advance, sweep } = setup();
  const start = advance(0);
  assert.equal(start.sky, null);
  assert.equal(advance(4999).sky, null);
  assert.equal(advance(5125).sky?.opacity, .5);
  const delay = start.frame!.delays.get("A")!;
  assert.equal(delay, 9);
  const at = advance(delay * 1000);
  assert.equal(at.sky?.angle, Math.PI * 1.5);
  assert.equal(at.sky?.opacity, 1);
  assert.deepEqual(advance(delay * 1000).sky, at.sky);
  const end = advance(13125);
  assert.equal(sweep.running, false);
  assert.equal(end.frame, null);
  assert.equal(end.sky?.opacity, .5);
  assert.equal(end.sky?.angle, Math.PI * 2.5);
  assert.equal(advance(13250).sky, null);
});

test("suppressing the sky during a pass stops it until the next park without losing the result", () => {
  const { advance, sounds, sweep } = setup();
  advance(0, true);
  assert.ok(advance(5500).sky);
  assert.equal(advance(7200, true).sky, null);
  assert.equal(advance(9550).sky, null);
  assert.equal(sweep.running, true);
  advance(14000);
  assert.deepEqual(sounds, ["ui_scanner_start", "ui_scanner_result_anomaly", "ui_scanner_stop", "ui_scanner_result_positive"]);
  sweep.reset();
  advance(0);
  assert.equal(advance(5000, true).sky, null);
  assert.equal(advance(9500).sky, null);
  sweep.reset();
  advance(0);
  assert.ok(advance(6800).sky);
});

test("the sky is detached while idle, ignores picking and disposes both GPU resources", () => {
  const scene = new THREE.Scene(), sky = new SensorSky();
  sky.update(scene, null);
  assert.equal(scene.children.length, 0);
  sky.update(scene, { angle: 0, opacity: .75 });
  const mesh = scene.children[0] as THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  assert.equal(mesh.material.depthWrite, false);
  assert.equal(mesh.material.depthTest, true);
  assert.equal(mesh.material.uniforms.fade!.value, .75);
  assert.deepEqual(mesh.material.uniforms.heading!.value.toArray(), [1, 0]);
  assert.deepEqual(new THREE.Raycaster().intersectObject(mesh), []);
  sky.update(scene, null);
  assert.equal(scene.children.length, 0);
  sky.update(scene, { angle: Math.PI / 2, opacity: 1 });
  assert.equal(scene.children[0], mesh);
  assert.equal(mesh.material.uniforms.heading!.value.y, 1);
  let disposals = 0;
  mesh.material.addEventListener("dispose", () => disposals++);
  mesh.geometry.addEventListener("dispose", () => disposals++);
  sky.dispose();
  sky.dispose();
  assert.equal(disposals, 2);
  assert.equal(scene.children.length, 0);
});

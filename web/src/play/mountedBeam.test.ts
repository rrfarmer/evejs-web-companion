import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { beamEnds, MountedBeams } from "./mountedBeam.ts";
import { placeEveStretch } from "../three/stretchPlacement.ts";
import type { MountedPhase } from "../bridge/mountedEffects.ts";

const phase: MountedPhase = {
  shipID: 12, moduleID: 34, guid: "effects.IndicatorBeamMoving", warning: true, active: true,
  first: [1000, 0, 0], last: [0, 0, 2000], started: 4100, duration: 10000,
};
const position = new THREE.Vector3(-14000, 5, 22000);
const hull = { position, radius: 50, quaternion: null };
const near = (v: THREE.Vector3, other: THREE.Vector3) => assert.ok(v.distanceTo(other) < 1e-7, v.toArray().join(","));

test("a sweep uses the shorter arc at constant angular speed, not the chord or the pilot's camera", () => {
  const { from, to } = beamEnds(phase, hull, phase.started + 2500);
  const direction = new THREE.Vector3(Math.cos(Math.PI / 8), 0, -Math.sin(Math.PI / 8));
  near(from, position.clone().addScaledVector(direction, 50));
  near(to, position.clone().addScaledVector(direction, 1250));
  near(beamEnds(phase, hull, 14100).to, position.clone().add(new THREE.Vector3(0, 0, -2000)));
  near(beamEnds({ ...phase, last: [1000, 0, 0] }, hull, 9100).to, position.clone().add(new THREE.Vector3(1000, 0, 0)));
  assert.deepEqual(position.toArray(), [-14000, 5, 22000]);
});

test("stationary emitters follow the rotated hull's nearest local bounds but keep the system direction", () => {
  const box = { min: new THREE.Vector3(-40, -20, -80), max: new THREE.Vector3(30, 5, 70), centre: position };
  const stationary = { ...phase, last: null };
  const rotated = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const modelMatrix = new THREE.Matrix4().compose(position, rotated, new THREE.Vector3(1, 1, 2));
  const regular = beamEnds(stationary, { ...hull, box }, 9000);
  const turned = beamEnds(stationary, { ...hull, box, quaternion: rotated }, 10000);
  const scaled = beamEnds(stationary, { ...hull, box, modelMatrix }, 11000);
  near(regular.from, position.clone().add(new THREE.Vector3(48, 0, 0)));
  near(turned.from, position.clone().add(new THREE.Vector3(96, 0, 0)));
  near(scaled.from, position.clone().add(new THREE.Vector3(192, 0, 0)));
  near(turned.to, regular.to);
  near(scaled.to, regular.to);
});

test("a late graphic samples the current time, paused and replayed phases clean up their own objects", () => {
  const samples: number[] = [];
  let ready = false;
  const beams = new MountedBeams(guid => {
    if (!ready) return null;
    const object = new THREE.Group();
    object.name = guid;
    return { object, place: (_from, _to, age) => samples.push(age) };
  });
  const phases = new Map([[34, phase]]);
  const show = (now: number) => beams.update(phases, now, () => hull);
  const children = beams.group.children;
  show(4000);
  assert.equal(children.length, 0);
  show(4200);
  const line = children[0] as THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  let released = 0;
  line.geometry.addEventListener("dispose", () => released++);
  line.material.addEventListener("dispose", () => released++);
  show(5000);
  assert.equal(children[0], line);
  ready = true;
  show(8100);
  assert.equal(released, 2);
  assert.equal(children.length, 1);
  const warning = children[0];
  assert.equal(warning?.name, phase.guid);
  show(8100);
  assert.equal(children[0], warning);
  const shot = { ...phase, started: 14100, warning: false, guid: "effects.SWSlashBeamGallente" };
  phases.set(34, shot);
  show(14700);
  assert.equal(warning?.parent, null);
  assert.equal(children[0]?.name, shot.guid);
  assert.deepEqual(samples, [4, 4, 0.6]);
  phases.set(36, { ...phase, started: 15000, moduleID: 36, shipID: 99 });
  show(18000);
  assert.equal(children.length, 2);
  beams.update(phases, 18000, id => id === 99 ? null : hull);
  assert.equal(children.length, 1);
  show(24100);
  assert.equal(children.length, 1);
  assert.equal(children[0]?.name, phase.guid);
  phases.clear();
  show(24101);
  assert.equal(children.length, 0);
  phases.set(36, phase);
  show(7700);
  beams.dispose();
  assert.equal(children.length, 0);
});

test("the local -Z of both mounted stretches ends at the marker, and turret +Z stays unchanged", () => {
  const fx = new THREE.Group();
  const parts = [11, 15, 17].map(id => {
    const part = new THREE.Group();
    part.matrixAutoUpdate = false;
    part.userData.stretchPartId = id;
    fx.add(part);
    return part;
  });
  const data = { ids: { source: 11, stretch: 15, dest: 17, move: null }, destObjectScale: 3 };
  for (const now of [4100, 6600, 9100, 14100]) {
    const { from, to } = beamEnds(phase, hull, now);
    placeEveStretch(fx, data, from, to, "-Z");
    fx.updateMatrixWorld();
    near(new THREE.Vector3().applyMatrix4(parts[0]!.matrixWorld), from);
    near(new THREE.Vector3().applyMatrix4(parts[2]!.matrixWorld), to);
    near(new THREE.Vector3(0, 0, -1).applyMatrix4(parts[1]!.matrixWorld), to);
    placeEveStretch(fx, data, from, to);
    fx.updateMatrixWorld();
    near(new THREE.Vector3(0, 0, 1).applyMatrix4(parts[1]!.matrixWorld), to);
  }
});

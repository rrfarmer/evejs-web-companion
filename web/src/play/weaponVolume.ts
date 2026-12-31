import * as THREE from "three";
import type { PointWeapon } from "../bridge/pointWeapons.ts";
import { aimVolume, type Sweep } from "./weaponAim.ts";

/** A unit wedge whose centerline points along local Y. The thickness is scaled by the damage radius. */
function sliceGeometry() {
  const sector = new THREE.Shape();
  sector.moveTo(0, 0);
  sector.lineTo(Math.sin(Math.PI / 12), Math.cos(Math.PI / 12));
  sector.absarc(0, 0, 1, 5 * Math.PI / 12, 7 * Math.PI / 12, false);
  sector.lineTo(0, 0);
  return new THREE.ExtrudeGeometry(sector, { depth: 2, bevelEnabled: false, curveSegments: 16 }).translate(0, 0, -1);
}

function areaGeometry(shape: PointWeapon["shape"]) {
  switch (shape) {
    case "sphere": return new THREE.SphereGeometry(1, 48, 32);
    case "cone": return new THREE.CylinderGeometry(1, 0, 1, 48);
    case "slice": return sliceGeometry();
    case "cylinder": return new THREE.CylinderGeometry(1, 1, 1, 48);
    default: return null;
  }
}

function contours(shape: PointWeapon["shape"], area: THREE.BufferGeometry): THREE.BufferGeometry {
  if (shape === "slice") return new THREE.EdgesGeometry(area, 12);
  const pts: THREE.Vector3[] = [];
  const ring = (position: (x: number, z: number) => THREE.Vector3) => {
    for (let i = 0; i < 72; i++) for (const index of [i, i + 1]) {
      const a = Math.PI * index / 36;
      pts.push(position(Math.cos(a), Math.sin(a)));
    }
  };
  if (shape === "sphere") {
    ring((x, z) => new THREE.Vector3(x, 0, z));
    ring((x, y) => new THREE.Vector3(x, y, 0));
    ring((y, z) => new THREE.Vector3(0, y, z));
  } else {
    ring((x, z) => new THREE.Vector3(x, 0.5, z));
    const cone = shape === "cone";
    if (!cone) ring((x, z) => new THREE.Vector3(x, -0.5, z));
    for (let i = 0; i < 4; i++) {
      const x = Math.cos(i * Math.PI / 2), z = Math.sin(i * Math.PI / 2);
      pts.push(new THREE.Vector3(cone ? 0 : x, -0.5, cone ? 0 : z), new THREE.Vector3(x, 0.5, z));
    }
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/** A single preview lives for the aiming gesture. Its mesh follows the two picks and never selects a target. */
export function weaponVolume(weapon: PointWeapon) {
  const geo = areaGeometry(weapon.shape);
  if (!geo) return null;
  const material = { color: 0xff491f, transparent: true, depthWrite: false, depthTest: false, toneMapped: false };
  const body = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ ...material, opacity: 0.115, side: THREE.FrontSide }));
  const rim = new THREE.LineSegments(contours(weapon.shape, geo), new THREE.LineBasicMaterial({ ...material, opacity: 0.7 }));
  body.name = "weapon-aim-" + weapon.shape;
  body.frustumCulled = rim.frustumCulled = false;
  body.renderOrder = 4;
  rim.renderOrder = 5;
  body.visible = false;
  body.add(rim);
  return {
    body,
    update(dest: THREE.Vector3, hull: number, sweep: Sweep | null) {
      const area = aimVolume(weapon, dest, hull, sweep);
      body.visible = !!area;
      if (!area) return;
      body.position.copy(area.position);
      body.quaternion.setFromRotationMatrix(area.basis);
      body.scale.copy(area.scale);
    },
    dispose() {
      body.removeFromParent();
      geo.dispose();
      rim.geometry.dispose();
      body.material.dispose();
      rim.material.dispose();
    },
  };
}

import * as THREE from "three";
import type { SofStretch3 } from "./behaviorAgents.ts";

// TriQuaternionArcFromForward: the rotation taking -z to the direction
const MINUS_Z = new THREE.Vector3(0, 0, -1);
export const arcFromForward = (v: THREE.Vector3) => (v.lengthSq() > 0 ? new THREE.Quaternion().setFromUnitVectors(MINUS_Z, v.clone().normalize()) : new THREE.Quaternion());

/** EveStretch::UpdateVisibility. The directional graphs extend along local -Z from their
 * source. The turret firing transform uses +Z. Source and destination always share an up axis. */
export function placeEveStretch(fx: THREE.Object3D, data: Pick<SofStretch3, "ids" | "destObjectScale">,
  source: THREE.Vector3, dest: THREE.Vector3, axis: "+Z" | "-Z" = "+Z"): void {
  const dir = source.clone().sub(dest);
  const len = dir.length();
  if (len > 0) dir.divideScalar(len);
  const up = len > 0 ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir) : new THREE.Quaternion();
  const forward = arcFromForward(axis === "-Z" ? dir.negate() : dir);
  const one = new THREE.Vector3(1, 1, 1);
  const ids = data.ids;
  fx.traverse(o => {
    const id = o.userData.stretchPartId as number | undefined;
    if (id == null) return;
    if (id === ids.source) o.matrix.compose(source, up, one);
    else if (id === ids.dest) o.matrix.compose(dest, up, one.clone().multiplyScalar(data.destObjectScale));
    else if (id === ids.stretch) o.matrix.compose(source, forward, new THREE.Vector3(1, 1, len));
    else if (id === ids.move) o.matrix.compose(source, forward, one);
    else return;
    o.matrixWorldNeedsUpdate = true;
  });
}

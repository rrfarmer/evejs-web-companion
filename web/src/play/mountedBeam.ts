import * as THREE from "three";
import type { MountedPhase } from "../bridge/mountedEffects.ts";
import type { ShipFxBall } from "./shipFx.ts";

type Hull = ShipFxBall & { modelMatrix?: THREE.Matrix4 };
export interface BeamGraphic {
  object: THREE.Object3D;
  place(from: THREE.Vector3, to: THREE.Vector3, ageSeconds: number): void;
}

/** SuperWeaponAim sweeps the unit directions at constant angular speed, varying range separately.
 * Offsets in the notification are in system axes, even when the firing ship turns. */
export function beamEnds(phase: MountedPhase, hull: Hull, now: number) {
  const { first, last, started, duration } = phase;
  const dir = new THREE.Vector3(first[0], first[1], -first[2]);
  let length = dir.length();
  dir.normalize();
  if (last) {
    const end = new THREE.Vector3(last[0], last[1], -last[2]);
    const t = THREE.MathUtils.clamp((now - started) / duration, 0, 1);
    length = THREE.MathUtils.lerp(length, end.length(), t);
    const angle = Math.acos(THREE.MathUtils.clamp(dir.dot(end.normalize()), -1, 1));
    if (angle > 1e-10) dir.multiplyScalar(Math.sin((1 - t) * angle)).addScaledVector(end, Math.sin(t * angle)).normalize();
  }

  // SlashWeapon.Prepare uses nearestBounds with 1.2 times the local half-extents.
  let start = hull.radius ?? 0;
  if (hull.box) {
    const local = dir.clone();
    if (hull.modelMatrix) local.applyMatrix3(new THREE.Matrix3().setFromMatrix4(hull.modelMatrix).invert());
    else if (hull.quaternion) local.applyQuaternion(hull.quaternion.clone().invert());
    const { min, max } = hull.box;
    const face = (axis: "x" | "y" | "z") => local[axis] === 0 ? Infinity :
      1.2 * Math.max(-min[axis], max[axis]) / Math.abs(local[axis]);
    const hit = Math.min(face("x"), face("y"), face("z"));
    if (Number.isFinite(hit) && hit > 0) start = hit;
  }
  return {
    from: hull.position.clone().addScaledVector(dir, Math.min(start, length)),
    to: hull.position.clone().addScaledVector(dir, length),
  };
}

type Entry = { phase: MountedPhase; graphic: BeamGraphic | null; line: THREE.Line | null };

/** Draw only confirmed OnSpecialFX phases. Keep a line while the local graphic is loading or unavailable. */
export class MountedBeams {
  readonly group = new THREE.Group();
  private readonly entries = new Map<number, Entry>();
  private readonly load: (guid: string) => BeamGraphic | null;
  constructor(load: (guid: string) => BeamGraphic | null) { this.load = load; }

  private dropLine(entry: Entry): void {
    const line = entry.line;
    if (!line) return;
    line.removeFromParent();
    line.geometry.dispose();
    (line.material as THREE.LineBasicMaterial).dispose();
    entry.line = null;
  }

  private drop(id: number, entry: Entry): void {
    this.dropLine(entry);
    // Graphic clones share the loaded template's geometry and materials.
    entry.graphic?.object.removeFromParent();
    this.entries.delete(id);
  }

  update(phases: ReadonlyMap<number, MountedPhase>, now: number, ballOf: (id: number) => Hull | null): void {
    for (const [id, entry] of this.entries) if (phases.get(id) !== entry.phase) this.drop(id, entry);
    for (const [id, phase] of phases) {
      const age = now - phase.started;
      const hull = age >= 0 && age < phase.duration ? ballOf(phase.shipID) : null;
      let entry = this.entries.get(id);
      if (!hull) {
        if (entry) this.drop(id, entry);
        continue;
      }
      if (!entry) {
        entry = { phase, graphic: null, line: null };
        this.entries.set(id, entry);
      }
      const { from, to } = beamEnds(phase, hull, now);
      if (!entry.graphic) {
        entry.graphic = this.load(phase.guid);
        if (entry.graphic) {
          this.dropLine(entry);
          this.group.add(entry.graphic.object);
        }
      }
      if (entry.graphic) entry.graphic.place(from, to, age / 1000);
      else {
        if (!entry.line) {
          entry.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
            color: phase.warning ? 0xffab36 : 0xfff3ce, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
          }));
          entry.line.frustumCulled = false;
          this.group.add(entry.line);
        }
        entry.line.geometry.setFromPoints([from, to]);
      }
    }
  }

  dispose(): void {
    for (const [id, entry] of this.entries) this.drop(id, entry);
  }
}

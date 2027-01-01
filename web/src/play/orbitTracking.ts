import { MathUtils, Vector3, type Quaternion } from "three";
import { validCameraPosition } from "./spaceCameraPose.ts";

const TRACK_MS = 1500;
const WRECK_HOLD_MS = 5000;
type Position = { x: number; y: number; z: number };

/** ShipOrbitCamera.Track and cameraUtil.VectorLerper turn the eye around
 * the subject. Chasing uses the subject's model orientation even at rest. */
export class OrbitTracking {
  private since = -Infinity;
  private previousTime = 0;
  private readonly offset = new Vector3();
  private readonly desired = new Vector3();
  private readonly interest = new Vector3();
  private destroyed: { id: number; position: Position; releaseAt: number | null } | null = null;

  reset() {
    this.since = -Infinity;
    this.destroyed = null;
  }

  begin(now: number) {
    this.destroyed = null;
    this.since = this.previousTime = now;
  }

  /** Remember a terminal effect until the model leaves the scene. A grid
   * removal by itself can also mean warp, cloaking or docking. */
  exploded(id: number, position: Position) {
    if (this.destroyed?.id !== id)
      this.destroyed = { id, position: { ...position }, releaseAt: null };
  }

  /** ShipOrbitCamera._HandleTargetKilled. Ordinary wrecks replace the
   * model on removal. The Collection effect can keep its model longer.
   * Keep a position in system coordinates while the observer moves. */
  afterRemoval(id: number, origin: Position, now: number, wreck?: Position, switchAt?: number) {
    if (wreck) this.exploded(id, wreck);
    const loss = this.destroyed;
    if (!loss || loss.id !== id) return null;
    if (wreck) loss.position = { ...wreck };
    loss.releaseAt ??= now + WRECK_HOLD_MS;
    if (switchAt !== undefined) loss.releaseAt = Math.max(loss.releaseAt, switchAt + WRECK_HOLD_MS);
    if (now >= loss.releaseAt) {
      this.destroyed = null;
      return null;
    }
    const p = loss.position;
    return this.interest.set(p.x - origin.x, p.y - origin.y, origin.z - p.z);
  }

  private progress(now: number) {
    if (now < this.previousTime) this.since += now - this.previousTime;
    this.previousTime = now;
    return MathUtils.clamp((now - this.since) / TRACK_MS, 0, 1);
  }

  ramp(now: number) {
    return MathUtils.smoothstep(this.progress(now), 0, 1);
  }

  /** The initial part of the tracking ramp suppresses a manual turn. */
  turning(now: number) {
    return this.ramp(now) < .4;
  }

  step(eye: Vector3, focus: Vector3, target: Vector3, chase: Quaternion | null,
    now: number, reducedMotion: boolean) {
    const to = chase ? this.desired.set(0, 0, -1).applyQuaternion(chase)
      : this.desired.subVectors(focus, target);
    if (!validCameraPosition(to) || !to.lengthSq()) return;
    const offset = this.offset.subVectors(eye, focus);
    const distance = offset.length();
    if (!(distance > 0) || !Number.isFinite(distance)) return;
    const progress = reducedMotion ? 1 : this.progress(now);
    offset.lerp(to.setLength(distance), progress);
    if (offset.lengthSq() < 1e-12) return;
    offset.setLength(distance).add(focus);
    if (validCameraPosition(offset) && !offset.equals(focus)) eye.copy(offset);
  }
}

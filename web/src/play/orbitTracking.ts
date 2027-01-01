import { MathUtils, Vector3, type Quaternion } from "three";
import { validCameraPosition } from "./spaceCameraPose.ts";

const TRACK_MS = 1500;

/** ShipOrbitCamera.Track and cameraUtil.VectorLerper turn the eye around
 * the subject. Chasing uses the subject's model orientation even at rest. */
export class OrbitTracking {
  private since = -Infinity;
  private previousTime = 0;
  private readonly offset = new Vector3();
  private readonly desired = new Vector3();

  reset() {
    this.since = -Infinity;
  }

  begin(now: number) {
    this.since = this.previousTime = now;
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

import { MathUtils, Vector3, type PerspectiveCamera, type Quaternion } from "three";
import { validCameraPosition } from "./spaceCameraPose.ts";
import { orbitZoomFraction } from "./cameraZoomLimits.ts";

type Focus = { target: Vector3; minDistance: number; maxDistance: number };
type Subject = { heading: Quaternion; speed: number; radius: number };
type Framing = {
  target: Vector3 | null;
  chase: boolean;
  subject: Subject | null;
  dynamic: boolean;
  reducedMotion: boolean;
  ramp: number;
};

/** CameraSpeedOffsetter looks ahead along the rendered heading. Its two
 * second entry ramp is independent of the turn towards a tracked object. */
export function speedLookAhead(radius: number, nearest: number, speed: number, elapsed: number) {
  if (!(speed > 0 && radius > 0 && nearest > 0) || !Number.isFinite(speed + radius + nearest)) return 0;
  const max = Math.min(.95 * nearest - radius, radius);
  return Math.max(0, max) * Math.exp(-350 / speed) * MathUtils.smoothstep(elapsed, 0, 2000);
}

/** The orbit camera offsets the rendered view, leaving the zoom pivot on
 * the ship. At close range this keeps its hull clear of the tracked object. */
export class OrbitFraming {
  readonly eye = new Vector3();
  readonly aim = new Vector3();
  private readonly track = new Vector3();
  private readonly speed = new Vector3();
  private readonly goal = new Vector3();
  private activated: number | null = null;

  reset() {
    this.activated = null;
    this.eye.set(0, 0, 0);
    this.aim.set(0, 0, 0);
    this.track.set(0, 0, 0);
    this.speed.set(0, 0, 0);
  }

  step(camera: PerspectiveCamera, focus: Focus, state: Framing, now: number, dt: number) {
    this.activated ??= now;
    const { target, chase, subject, dynamic, reducedMotion, ramp } = state;
    const tracking = target !== null && !chase;
    const { minDistance, maxDistance } = focus;
    const follow = (rate: number) => reducedMotion ? 1 : MathUtils.clamp(dt * rate, 0, 1);
    const goal = this.goal;
    if (tracking && dynamic && validCameraPosition(target)) {
      goal.subVectors(target, focus.target).clampLength(0, 250_000);
    } else goal.set(0, 0, 0);
    this.track.lerp(goal, follow((tracking && dynamic ? 30 : 60) * ramp));

    if (!tracking && dynamic && subject) {
      const ahead = speedLookAhead(subject.radius, minDistance, subject.speed, now - this.activated);
      goal.set(0, 0, ahead).applyQuaternion(subject.heading);
    } else goal.set(0, 0, 0);
    this.speed.lerp(goal, follow(1));
    this.aim.addVectors(this.track, this.speed);

    if (chase && subject) {
      goal.set(0, 0, -this.speed.length()).applyQuaternion(subject.heading);
      goal.y += minDistance * .5;
    } else if (tracking && dynamic) {
      // Rotate view-up by the negative polar angle as in ShipOrbitCamera.
      // The flight canvas mirrors X, so screen-right is local negative X.
      goal.subVectors(camera.position, focus.target);
      const distance = goal.length();
      const y = distance > 0 ? MathUtils.clamp(goal.y / distance, -1, 1) : 0;
      const amount = minDistance * (1 - orbitZoomFraction(distance, minDistance, maxDistance));
      goal.set(-Math.sqrt(1 - y * y), -y, 0).applyQuaternion(camera.quaternion).multiplyScalar(amount);
    } else goal.set(0, 0, 0);
    this.eye.lerp(goal, follow(chase ? 1 : (tracking ? 30 : 60) * ramp));
    if (!validCameraPosition(this.eye) || !validCameraPosition(this.aim)) {
      this.reset();
      return null;
    }
    if (this.eye.lengthSq() + this.aim.lengthSq() < 1e-10) return null;
    return this;
  }
}

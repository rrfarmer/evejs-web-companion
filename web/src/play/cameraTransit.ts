import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import { setCameraPose, validCameraPosition } from "./spaceCameraPose.ts";
import { orbitZoomFraction } from "./cameraZoomLimits.ts";

// The three components of TacticalCamera.default_eyePosition are 40 km.
// The simulation's positive Z points along negative Z in the scene.
export function defaultTacticalEye() {
  return new Vector3(-40_000, 40_000, -40_000);
}

/** Keep the azimuth and look down at 45 degrees even when Orbit was
 * looking up at the ship. A vertical sight line has no bearing to keep. */
export function tacticalDirection(direction: Vector3) {
  const bearing = Math.hypot(direction.x, direction.z);
  const eye = bearing > 0 && validCameraPosition(direction) ? direction.clone() : defaultTacticalEye();
  eye.y = Math.hypot(eye.x, eye.z);
  return eye.normalize();
}

/** ShipOrbitCamera caches its zoom proportion. Converting through the
 * ninth root and back cancels except at the lower limit. The new focus
 * may have a very different physical radius, especially after detaching. */
export function restoredOrbitDistance(distance: number, near: number, far: number,
  { minDistance, maxDistance }: { minDistance: number; maxDistance: number }) {
  if (!(far > near) || !Number.isFinite(far) || !Number.isFinite(maxDistance))
    return MathUtils.clamp(distance, minDistance, maxDistance);
  return minDistance + orbitZoomFraction(distance, near, far) * (maxDistance - minDistance);
}

/** BaseCamera.Transit moves the rendered eye and aim by temporary offsets.
 * The underlying pose continues following the ball throughout the move.
 * Keep those offsets out of zoom limits, saved distances and the next frame. */
export class CameraTransit {
  private move: { eye: Vector3; aim: Vector3; start: number; duration: number } | null = null;
  private applied = false;
  private readonly eye = new Vector3();
  private readonly aim = new Vector3();
  private readonly visibleEye = new Vector3();
  private readonly visibleAim = new Vector3();

  get active() { return this.move !== null; }

  /** BaseSpaceCamera.IsManualControlEnabled uses the end time, even if
   * the final frame has not yet run. Camera selection stays available. */
  blocksManual(now: number) {
    return this.move !== null && now < this.move.start + this.move.duration;
  }

  start(fromEye: Vector3, fromAim: Vector3, eye: Vector3, aim: Vector3, now: number, tactical: boolean) {
    const delta = fromEye.clone().sub(eye);
    const initial = fromAim.clone();
    if (tactical) {
      const forward = fromAim.clone().sub(fromEye).normalize();
      initial.addScaledVector(forward, eye.distanceTo(aim) / 5);
    }
    this.move = {
      eye: delta, aim: initial.sub(aim), start: now,
      duration: 400 + 200 * Math.min(1, delta.length() / 100_000),
    };
  }

  restore(camera: PerspectiveCamera, target: Vector3) {
    if (!this.applied) return;
    camera.position.copy(this.eye);
    target.copy(this.aim);
    camera.lookAt(target);
    this.applied = false;
  }

  stop(camera: PerspectiveCamera, target: Vector3) {
    this.restore(camera, target);
    this.move = null;
  }

  /** A switch and dynamic framing share a single visible pose. Restore
   * the original before applying either so visual offsets never accumulate. */
  render(camera: PerspectiveCamera, target: Vector3, now: number, framing?: { eye: Vector3; aim: Vector3 } | null) {
    this.restore(camera, target);
    let amount = 1;
    if (this.move) {
      amount = 1 - MathUtils.smoothstep(now - this.move.start, 0, this.move.duration);
      if (!amount) {
        this.move = null;
        return;
      }
    }
    const offsets = this.move ?? framing;
    if (!offsets) return;
    this.eye.copy(camera.position);
    this.aim.copy(target);
    this.applied = setCameraPose(camera.position, target,
      this.visibleEye.copy(this.eye).addScaledVector(offsets.eye, amount),
      this.visibleAim.copy(this.aim).addScaledVector(offsets.aim, amount));
    if (this.applied) camera.lookAt(target);
    else this.move = null;
  }
}

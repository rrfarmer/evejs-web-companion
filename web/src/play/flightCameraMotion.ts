import { MathUtils, type PerspectiveCamera, type Vector3 } from "three";
import { setCameraDistance } from "./spaceCameraPose.ts";
import { overshot } from "./hudAnimation.ts";

/** OrbitControls normalizes a full turn to the canvas height. Restore the
 * per-pixel orbit rate, with half as much pitch as yaw (BaseCamera.Orbit). */
export function orbitAngle(angle: number, height: number, vertical: boolean, invertY = false) {
  const movement = angle * height / (2 * Math.PI);
  return orbitRadians(movement, vertical, invertY);
}

export function orbitRadians(movement: number, vertical: boolean, invertY = false) {
  return movement * (vertical ? (invertY ? -.006 : .006) : .012);
}

/** Approach in the camera's normalized coordinates with a minimum final step. */
export function approachCamera(value: number, target: number, seconds: number, rate: number, stop: number) {
  const delta = target - value;
  const step = Math.max(Math.abs(delta), stop) * seconds * rate;
  return step >= Math.abs(delta) ? target : value + Math.sign(delta) * step;
}

/** ShipPOVCameraController animates through a 10% overshoot at 40% of 350 ms.
 * Both spans are Hermite curves with zero endpoint slopes. */
export function povZoomProgress(elapsed: number) {
  return overshot(elapsed / .35);
}

type Focus = { target: Vector3; minDistance: number; maxDistance: number };

/** The orbit and tactical cameras apply input to a ninth-root distance scale.
 * Keep the requested fraction across wheel events without moving the pivot. */
export class DistanceZoom {
  private target: number | null = null;

  get active(): boolean { return this.target !== null; }

  cancel() { this.target = null; }

  private fraction(camera: PerspectiveCamera, { target, minDistance, maxDistance }: Focus) {
    const linear = (camera.position.distanceTo(target) - minDistance) / (maxDistance - minDistance);
    return MathUtils.clamp(linear, 0, 1) ** (1 / 9);
  }

  /** ShipOrbitCamera._TrackZoomOutIfTooClose uses the non-linear zoom
   * proportion, so tracking a distant gate never changes the focus point. */
  startTracking(camera: PerspectiveCamera, focus: Focus) {
    if (focus.maxDistance > focus.minDistance && Number.isFinite(focus.maxDistance)
        && this.fraction(camera, focus) < .45) this.target = .45;
  }

  add(camera: PerspectiveCamera, focus: Focus, delta: number) {
    const { minDistance, maxDistance } = focus;
    if (!Number.isFinite(delta) || !delta || !(maxDistance > minDistance) || !Number.isFinite(maxDistance)) return;
    const current = this.target ?? this.fraction(camera, focus);
    const floor = Math.min(.2 + minDistance / maxDistance, 1);
    this.target = MathUtils.clamp(current + .3 * delta, floor, 1);
  }

  step(camera: PerspectiveCamera, focus: Focus, seconds: number, inertia: number) {
    if (this.target === null || !(seconds > 0)) return;
    const { minDistance, maxDistance, target } = focus;
    if (!(maxDistance > minDistance) || !Number.isFinite(maxDistance)) { this.cancel(); return; }
    const current = this.fraction(camera, focus);
    const next = approachCamera(current, this.target, seconds, 10 * inertia, .00001);
    const distance = minDistance + next ** 9 * (maxDistance - minDistance);
    if (!setCameraDistance(camera.position, target, camera.position.clone().sub(target), distance) || next === this.target)
      this.cancel();
  }
}

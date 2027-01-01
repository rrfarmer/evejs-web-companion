import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import { setCameraPose, translateCameraPose, validCameraPosition } from "./spaceCameraPose.ts";
import { LOOK_AT_RANGE } from "./cameraFocus.ts";
import { TACTICAL_PIVOT, TacticalTracking } from "./tacticalTracking.ts";

type Controls = { target: Vector3; minDistance: number };
export type ZoomCursor = { x: number; y: number; width: number; height: number };

/** TacticalCameraController._Zoom and cameraUtil.GetPanVectorForZoomToCursor.
 * These are camera-local axes. A negative wheel notch moves down the
 * viewing ray toward the pointer, a positive one follows it back. */
export function cursorVector({ x, y, width, height }: ZoomCursor, fov: number): Vector3 | null {
  if (!(width > 0 && height > 0 && fov > 0)) return null;
  const depth = width / (2 * Math.tan(Math.PI * fov / 4));
  const direction = new Vector3(width / 2 - x, y - height / 2, depth);
  return validCameraPosition(direction) && depth > 0 ? direction.normalize() : null;
}

/** Right-drag leaves a stationary reference in the solar system. The scene
 * origin still moves with the pilot. Keep the reference, eye and rotation
 * point in the same frame as the other objects on the grid. */
export class TacticalCameraMotion {
  readonly tracking = new TacticalTracking();
  private readonly cursor = new Vector3();
  private readonly pending = new Vector3();
  private previousNear: number | null = null;
  private returning = false;

  get detached(): boolean { return this.previousNear !== null; }

  private add(camera: PerspectiveCamera, local: Vector3) {
    const speed = .01 + .001 * camera.position.distanceTo(this.cursor) ** .9;
    const delta = local.applyQuaternion(camera.quaternion).multiplyScalar(speed);
    if (validCameraPosition(delta)) this.pending.add(delta);
  }

  /** Losing the focused ball leaves Tactical where it was, with the same
   * 100 m pivot as a manual pan and no movement from a synthetic drag. */
  detach(camera: PerspectiveCamera, controls: Controls): boolean {
    if (this.returning) return false;
    if (this.detached) return true;
    const eye = camera.position;
    const forward = controls.target.clone().sub(eye);
    if (!forward.lengthSq() || !validCameraPosition(forward)) return false;
    const pivot = eye.clone().addScaledVector(forward.normalize(), TACTICAL_PIVOT);
    this.cursor.copy(controls.target);
    if (!setCameraPose(eye, controls.target, eye, pivot)) return false;
    this.previousNear = controls.minDistance;
    controls.minDistance = Math.min(TACTICAL_PIVOT, controls.minDistance);
    return true;
  }

  drag(camera: PerspectiveCamera, controls: Controls, x: number, y: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(x || y) || !this.detach(camera, controls)) return false;
    this.add(camera, new Vector3(-3 * x, 3 * y, 0));
    return true;
  }

  /** The two-button gesture supplies -10 times the vertical mouse delta.
   * Only an actual wheel notch has a pointer ray. */
  zoom(camera: PerspectiveCamera, amount: number, cursor?: ZoomCursor): void {
    if (!this.detached || this.returning || !Number.isFinite(amount) || !amount) return;
    const axis = cursor ? cursorVector(cursor, MathUtils.degToRad(camera.fov)) : new Vector3(0, 0, 1);
    if (axis) this.add(camera, axis.multiplyScalar((cursor ? 1.5 : 2) * amount));
  }

  requestFocus(): void { this.returning = this.detached; }

  reset(controls: Controls): void {
    this.tracking.reset();
    if (this.previousNear !== null) controls.minDistance = this.previousNear;
    this.previousNear = null;
    this.returning = false;
    this.pending.set(0, 0, 0);
  }

  /** A new Look At uses the eye's distance to the requested object. The
   * 100 m rotation point is temporary and shouldn't become the ship zoom. */
  step(camera: PerspectiveCamera, controls: Controls, moved: Vector3, focus: Vector3, dt: number, inertia: number): number | undefined {
    if (!this.detached) return;
    const eye = camera.position;
    if (this.returning) {
      this.reset(controls);
      return eye.distanceTo(focus);
    }
    if (moved.lengthSq() && translateCameraPose(eye, controls.target, moved)) this.cursor.add(moved);
    const remaining = this.pending.length();
    if (remaining && dt > 0 && inertia > 0) {
      if (eye.length() > .99 * LOOK_AT_RANGE && controls.target.dot(this.pending) > 0) {
        this.pending.set(0, 0, 0);
      } else {
        const portion = remaining < .001 ? 1 : Math.min(1, 8 * dt * inertia);
        const change = this.pending.clone().multiplyScalar(portion);
        if (translateCameraPose(eye, controls.target, change)) this.pending.sub(change);
        else this.pending.set(0, 0, 0);
      }
    }
    if (eye.lengthSq() > LOOK_AT_RANGE ** 2) {
      translateCameraPose(eye, controls.target, eye.clone().setLength(LOOK_AT_RANGE).sub(eye));
    }
  }
}

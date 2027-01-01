import { MathUtils, Vector3 } from "three";
import { LOOK_AT_RANGE } from "./cameraFocus.ts";
import { validCameraPosition } from "./spaceCameraPose.ts";

export const TACTICAL_PIVOT = 100; // TacticalCamera.SetAtPosToFixedDistance
type Interest = { id: number | HTMLElement; position: Vector3 };

/** TacticalCamera.Track changes the point the eye faces, leaving the eye
 * with its position animator. VectorLerper uses the previous frame's aim
 * and the current ball position, including while the ball is moving. */
export class TacticalTracking {
  private id: Interest["id"] | null = null;
  private since = 0;
  private previousTime = 0;
  private duration = 0;
  private readonly next = new Vector3();

  get active(): boolean { return this.id !== null || this.duration > 0; }

  reset() {
    this.id = null;
    this.duration = 0;
  }

  /** The caller updates the attached or free position first. A null anchor
   * means a detached view, which keeps its last bearing after tracking. */
  step(eye: Vector3, aim: Vector3, anchor: Vector3 | null, interest: Interest | null,
       now: number, inertia: number, reducedMotion = false): void {
    if (interest && !validCameraPosition(interest.position)) interest = null;
    if (!interest && !this.active) return;
    if (!interest && !anchor) {
      aim.sub(eye).setLength(TACTICAL_PIVOT).add(eye);
      this.reset();
      return;
    }

    const id = interest?.id ?? null;
    if (id !== this.id) {
      this.id = id;
      this.since = now;
      this.duration = (interest ? 3000 : 500) / inertia;
      if (interest) {
        // SetAppropriateAtPositionForRotation preserves the initial sight line.
        const distance = Math.min(LOOK_AT_RANGE, eye.distanceTo(interest.position));
        if (distance > 0) aim.sub(eye).setLength(distance).add(eye);
      }
    } else if (now < this.previousTime) {
      this.since += now - this.previousTime;
    }
    this.previousTime = now;
    const point = interest?.position ?? anchor;
    if (!point) return;
    const next = this.next.copy(point);
    if (interest && point.lengthSq() > LOOK_AT_RANGE ** 2) {
      next.sub(eye).setLength(LOOK_AT_RANGE).add(eye);
    }
    const progress = reducedMotion || !this.duration ? 1 : MathUtils.clamp((now - this.since) / this.duration, 0, 1);
    next.lerpVectors(aim, next, progress);
    // Opposite bearings can meet at the eye for a single frame.
    if (next.distanceToSquared(eye) > 1e-10 && validCameraPosition(next)) aim.copy(next);
    if (!interest && progress === 1) this.reset();
  }
}

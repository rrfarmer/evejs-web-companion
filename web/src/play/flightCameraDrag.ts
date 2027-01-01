import type { CameraMode } from "./flightCamera.ts";
import { orbitRadians } from "./flightCameraMotion.ts";

type Mouse = Pick<PointerEvent, "pointerType" | "pointerId" | "buttons" | "clientX" | "clientY">;

type DragOptions = {
  mode: CameraMode;
  sensitivity: number;
  invertY: boolean;
  invertZoom: boolean;
  tracking: boolean;
  detached?: boolean;
  lookingAround: boolean;
};

type Gesture =
  | { kind: "look" | "pan" | "orbit"; x: number; y: number }
  | { kind: "zoom"; amount: number; yaw: number; fov: boolean };

/** Mouse capture belongs to OrbitControls. Read the live button mask because
 * Pointer Events only send pointerdown for the first button of a pair. */
export class FlightCameraDrag {
  private pointer: number | null = null;
  private x = 0;
  private y = 0;
  private travel = 0;
  right = false;
  usedBoth = false;
  draggedRight = false;

  start(e: Mouse) {
    this.usedBoth = this.draggedRight = this.right = false;
    this.pointer = null;
    if (e.pointerType !== "mouse" || !(e.buttons & 3)) return;
    this.pointer = e.pointerId;
    this.x = e.clientX;
    this.y = e.clientY;
    this.travel = 0;
    this.right = !!(e.buttons & 2);
  }

  /** Chromium can release capture for the right-button context menu even
   * when the left button is still dragging after a two-button zoom. */
  continuesAfterMenu(e: Pick<Mouse, "pointerId" | "pointerType" | "buttons">) {
    return this.usedBoth && this.pointer === e.pointerId && e.pointerType === "mouse" && e.buttons === 1;
  }

  stop() {
    this.pointer = null;
    this.right = false;
    // click and contextmenu can arrive after pointerup and loss of capture.
  }

  move(e: Mouse, { mode, sensitivity, invertY, invertZoom, tracking, lookingAround, detached }: DragOptions): Gesture | null {
    if (this.pointer === null || e.pointerId !== this.pointer || e.pointerType !== "mouse") return null;
    const dx = e.clientX - this.x, dy = e.clientY - this.y;
    this.x = e.clientX;
    this.y = e.clientY;
    this.right = !!(e.buttons & 2);
    if (!(dx || dy)) return null;
    this.travel += Math.hypot(dx, dy);
    if (this.right && this.travel > 4) this.draggedRight = true;
    const left = !!(e.buttons & 1);
    const x = sensitivity * dx, y = sensitivity * dy;
    if (mode === "pov") return left ? { kind: "look", x, y: invertY ? -y : y } : null;
    if (left && this.right) {
      this.usedBoth = true;
      const fov = mode === "orbit" && lookingAround;
      // A vertical drag uses 0.005 per pixel, ten times the wheel coefficient.
      return { kind: "zoom", amount: (invertZoom ? 10 : -10) * dy,
        yaw: Math.abs(dx) > 1 && !fov && !detached ? .01 * x : 0, fov };
    }
    if (left) {
      const rate = detached ? .5 : 1;
      return { kind: "orbit", x: orbitRadians(x, false) * rate, y: orbitRadians(y, true, invertY) * rate };
    }
    if (!this.right) return null;
    if (mode === "tactical") return { kind: "pan", x, y };
    return tracking ? null : { kind: "look", x, y: invertY ? -y : y };
  }
}

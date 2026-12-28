import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { isAbyssalSystem } from "../bridge/scannerWrites.ts";
import { setCameraDistance, setCameraPose } from "./spaceCameraPose.ts";

export const cameraChoices = [
  { mode: "tactical", command: "CmdSetCameraTactical", name: "Tactical camera", icon: "tactical" },
  { mode: "orbit", command: "CmdSetCameraOrbit", name: "Orbit camera", icon: "orbit" },
  { mode: "pov", command: "CmdSetCameraPOV", name: "First person camera", icon: "first_person" },
] as const;
export type CameraMode = typeof cameraChoices[number]["mode"];

// eveuniverse.solar_systems suppresses tactical and POV in empty and hazard systems.
export function alternateCamerasAllowed(system: number | null): boolean {
  return system !== null && system !== 30100000 && !isAbyssalSystem(system) &&
    !(system >= 34000000 && system <= 34999999) && !(system >= 36000000 && system <= 36999999);
}

const ZOOM = [1, 0.625, 0.25] as const;
const LIMIT = (Math.PI - 1) / 2;
type Controls = Pick<OrbitControls, "target" | "enableRotate" | "enableZoom" | "enablePan" | "minDistance" | "maxDistance">;

/** Use the live ship's rendered orientation, including its bank. SpaceView
 * converts the simulation to Three's axes and rotates the hull by half a
 * turn, so the ship's nose points along the holder's local positive Z. */
export class FlightCamera {
  mode: CameraMode = "orbit";
  private orbit: { eye: Vector3; fov: number; near: number; far: number } | null = null;
  private readonly previousFocus = new Vector3();
  private readonly direction = new Vector3();
  private readonly eye = new Vector3();
  private readonly target = new Vector3();
  private readonly turn = new Quaternion();
  private readonly axis = new Vector3();
  private zoom = 0;
  private yaw = 0;
  private pitch = 0;

  change(next: CameraMode, camera: PerspectiveCamera, controls: Controls) {
    if (this.mode === "orbit" && next !== "orbit") this.orbit = {
      eye: camera.position.clone().sub(controls.target), fov: camera.fov, near: controls.minDistance, far: controls.maxDistance,
    };
    this.mode = next;
    this.zoom = this.yaw = this.pitch = 0;
    this.previousFocus.set(0, 0, 0);
    controls.enablePan = next === "tactical";
    controls.enableRotate = controls.enableZoom = next !== "pov";
    camera.up.set(0, 1, 0);
    if (this.orbit) {
      controls.target.set(0, 0, 0);
      controls.minDistance = this.orbit.near;
      controls.maxDistance = this.orbit.far;
      if (next === "tactical") {
        // Start far enough out to see nearby brackets. Right drag pans the
        // pivot, left drag orbits it. Reselecting the camera recentres it.
        setCameraDistance(camera.position, controls.target, this.orbit.eye, Math.max(15000, this.orbit.eye.length()));
      } else if (next === "orbit") {
        camera.position.copy(this.orbit.eye);
      }
      camera.fov = next === "orbit" ? this.orbit.fov : MathUtils.radToDeg(ZOOM[0]);
      camera.lookAt(controls.target);
      camera.updateProjectionMatrix();
      if (next === "orbit") this.orbit = null;
    }
  }

  /** Keep a tactical pan relative to its moving focus. A fresh Look At
   * clears the offset. Orbit always follows the focus exactly. */
  pivotShift(focus: Vector3, pivot: Vector3, refocus: boolean): Vector3 {
    const delta = focus.clone().sub(this.mode === "tactical" && !refocus ? this.previousFocus : pivot);
    this.previousFocus.copy(focus);
    return delta;
  }

  zoomPOV(camera: PerspectiveCamera, delta: number) {
    if (this.mode !== "pov" || !delta) return;
    this.zoom = MathUtils.clamp(this.zoom - Math.sign(delta), 0, ZOOM.length - 1);
    camera.fov = MathUtils.radToDeg(ZOOM[this.zoom]!);
    camera.updateProjectionMatrix();
  }

  freeLook(camera: PerspectiveCamera, dx: number, dy: number) {
    const scale = 0.002 * MathUtils.degToRad(camera.fov);
    this.yaw = MathUtils.clamp(this.yaw + scale * dx, -LIMIT, LIMIT);
    this.pitch = MathUtils.clamp(this.pitch + scale * dy, -LIMIT, LIMIT);
  }
  center() { this.pitch = this.yaw = 0; }

  updatePOV(camera: PerspectiveCamera, controls: Controls, holder: { position: Vector3; quaternion: Quaternion }, radius: number) {
    if (this.mode !== "pov" || !Number.isFinite(radius) || radius <= 0) return;
    const { quaternion, position } = holder;
    this.direction.set(0, 0, 1).applyQuaternion(quaternion).normalize();
    this.eye.copy(position).addScaledVector(this.direction, radius);
    // Left drag looks around the hull. Releasing returns to its heading.
    this.turn.setFromAxisAngle(this.axis.set(0, 1, 0), -this.yaw);
    this.direction.set(0, 0, 1).applyAxisAngle(this.axis.set(1, 0, 0), this.pitch)
      .applyQuaternion(this.turn).applyQuaternion(quaternion).normalize();
    this.target.copy(this.eye).addScaledVector(this.direction, radius);
    if (!setCameraPose(camera.position, controls.target, this.eye, this.target)) return;
    camera.up.set(0, 1, 0).applyQuaternion(quaternion).normalize();
    camera.lookAt(controls.target);
  }
}

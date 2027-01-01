import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { lockedOrbit, orbitFov } from "./cameraZoomLimits.ts";
import { cameraIDForSystem } from "./registeredCamera.ts";
import { setCameraDistance, setCameraPose } from "./spaceCameraPose.ts";
import { FLIGHT_KEYS } from "./flightSteering.ts";
import { approachCamera, povZoomProgress } from "./flightCameraMotion.ts";
import { TacticalCameraMotion } from "./tacticalCameraMotion.ts";
import { CameraTransit, defaultTacticalEye, restoredOrbitDistance, tacticalDirection } from "./cameraTransit.ts";
import { OrbitTracking } from "./orbitTracking.ts";
import { OrbitFraming } from "./orbitFraming.ts";

export const cameraChoices = [
  { mode: "tactical", command: "CmdSetCameraTactical", path: "Tooltips/Hud/TacticalCamera", name: "Tactical camera", icon: "tactical" },
  { mode: "orbit", command: "CmdSetCameraOrbit", path: "Tooltips/Hud/OrbitCamera", name: "Orbit camera", icon: "orbit" },
  { mode: "pov", command: "CmdSetCameraPOV", path: "Tooltips/Hud/POVCamera", name: "First person camera", icon: "first_person" },
] as const;
export type CameraMode = typeof cameraChoices[number]["mode"];

export const TRACK_COMMAND = "CmdToggleAutoTracking";
export const CAMERA_WORDS = [
  ...cameraChoices.flatMap(({ path }) => [path, path + "_description"]),
  ...Object.keys(FLIGHT_KEYS).map(command => "UI/Commands/" + command),
  "UI/Commands/" + TRACK_COMMAND, "Tooltips/Hud/FOVZoom", "Tooltips/Hud/AltPlusZoom",
  "Tooltips/Hud/Pan", "Tooltips/Hud/RightMouse",
];

/** Resolve shortcuts when the pilot opens a hint. The same bindings drive steering in SpaceView. */
export function cameraHints(mode: CameraMode, word: (key: string) => string | null, shortcut: (command: string) => string) {
  switch (mode) {
    case "tactical": return [
      { label: word("Tooltips/Hud/Pan") ?? "Pan", value: word("Tooltips/Hud/RightMouse") ?? "Right mouse button" },
    ];
    case "orbit": return [
      { label: word("Tooltips/Hud/FOVZoom") ?? "Field of view", value: word("Tooltips/Hud/AltPlusZoom") ?? "Alt + Zoom" },
      { label: word("UI/Commands/" + TRACK_COMMAND) ?? "Toggle automatic tracking", value: shortcut(TRACK_COMMAND) },
    ];
    case "pov": return Object.entries(FLIGHT_KEYS).map(([cmd, direction]) => ({
      label: word("UI/Commands/" + cmd) ?? "Steer " + direction, value: shortcut(cmd),
    }));
  }
}

// eveuniverse.solar_systems suppresses tactical and POV in empty and hazard systems.
export function alternateCamerasAllowed(system: number | null): boolean {
  return system !== null && !lockedOrbit(system);
}

/** GetZoomDz uses signed wheel units. One standard notch is 120 units. */
export function flightWheelDelta(event: Pick<WheelEvent, "deltaY" | "deltaMode">, invert = false) {
  const { deltaMode, deltaY } = event;
  const dz = deltaY * (deltaMode === 1 ? 40 : deltaMode === 2 ? 120 : 1.2);
  return (invert ? -1 : 1) * Math.sign(dz) * Math.abs(dz) ** 1.1;
}

const ZOOM = [1, 0.625, 0.25] as const;
const LIMIT = (Math.PI - 1) / 2;
type Controls = Pick<OrbitControls, "target" | "enableRotate" | "enableZoom" | "enablePan" | "minDistance" | "maxDistance">;

/** Use the live ship's rendered orientation, including its bank. SpaceView
 * converts the simulation to Three's axes and rotates the hull by half a
 * turn, so the ship's nose points along the holder's local positive Z. */
export class FlightCamera {
  mode: CameraMode = "orbit";
  readonly tactical = new TacticalCameraMotion();
  readonly transit = new CameraTransit();
  readonly orbitTracking = new OrbitTracking();
  readonly orbitFraming = new OrbitFraming();
  private readonly tacticalBearing = defaultTacticalEye();
  private tacticalRadius = this.tacticalBearing.length();
  private orbit: { eye: Vector3; fov: number; near: number; far: number } | null = null;
  private readonly previousFocus = new Vector3();
  private readonly direction = new Vector3();
  private readonly eye = new Vector3();
  private readonly target = new Vector3();
  private readonly turn = new Quaternion();
  private readonly axis = new Vector3();
  private zoom = 0;
  private wheel = 0;
  private povTransition: { initial: number; target: number; elapsed: number } | null = null;
  private fovTarget: number | null = null;
  private orbitFovBeforeZoom: number | null = null;
  private manualOrbitFov = false;
  private readonly expandedOrbitFov = new Set<ReturnType<typeof cameraIDForSystem>>();
  private yaw = 0;
  private pitch = 0;
  private yawTarget = 0;
  private pitchTarget = 0;

  change(next: CameraMode, camera: PerspectiveCamera, controls: Controls, options: {
    focus?: Vector3;
    limits?: Pick<Controls, "minDistance" | "maxDistance">;
    animateAt?: number;
  } = {}) {
    const from = this.mode;
    const oldEye = camera.position.clone(), oldTarget = controls.target.clone();
    this.transit.stop(camera, controls.target);
    const direction = camera.position.clone().sub(controls.target);
    if (from === "orbit" && next !== "orbit") {
      this.orbit = {
        eye: direction, fov: this.fovTarget === null ? camera.fov : MathUtils.radToDeg(this.fovTarget),
        near: controls.minDistance, far: controls.maxDistance,
      };
    } else if (from === "tactical") {
      this.tacticalRadius = camera.position.length();
      this.tacticalBearing.copy(direction);
    }
    this.tactical.reset(controls);
    this.orbitTracking.reset();
    this.orbitFraming.reset();
    this.mode = next;
    this.manualOrbitFov = false;
    this.povTransition = null;
    this.wheel = 0;
    this.zoom = this.yaw = this.pitch = 0;
    this.center();
    this.fovTarget = null;
    this.previousFocus.copy(options.focus ?? new Vector3());
    controls.enablePan = next === "tactical";
    controls.enableRotate = controls.enableZoom = next !== "pov";
    camera.up.set(0, 1, 0);
    if (from === "orbit" && next === "orbit") {
      this.resetOrbitFov();
      return;
    }
    if (!this.orbit) return;
    const saved = this.orbit;
    controls.target.copy(this.previousFocus);
    controls.minDistance = options.limits?.minDistance ?? saved.near;
    controls.maxDistance = options.limits?.maxDistance ?? saved.far;
    if (next === "tactical") {
      const bearing = tacticalDirection(from === "pov" ? this.tacticalBearing : oldEye.clone().sub(oldTarget));
      const distance = MathUtils.clamp(this.tacticalRadius, controls.minDistance, controls.maxDistance);
      setCameraDistance(camera.position, controls.target, bearing, distance);
    } else if (next === "orbit") {
      const bearing = direction.lengthSq() ? direction : saved.eye;
      const distance = restoredOrbitDistance(saved.eye.length(), saved.near, saved.far, controls);
      setCameraDistance(camera.position, controls.target, bearing, distance);
      this.orbit = null;
    }
    const fov = next === "orbit" ? saved.fov : MathUtils.radToDeg(ZOOM[0]);
    if (options.animateAt !== undefined && from !== "pov" && next !== "pov") {
      this.transit.start(oldEye, oldTarget, camera.position, controls.target, options.animateAt, next === "tactical");
      this.fovTarget = MathUtils.degToRad(fov);
    } else {
      camera.fov = fov;
    }
    camera.lookAt(controls.target);
    camera.updateProjectionMatrix();
  }

  /** Attached cameras follow the current focus. Retain any OrbitControls
   * touch pan until the next explicit Look At. */
  pivotShift(focus: Vector3, pivot: Vector3, refocus: boolean): Vector3 {
    const delta = focus.clone().sub(this.mode === "tactical" && !refocus ? this.previousFocus : pivot);
    this.previousFocus.copy(focus);
    return delta;
  }

  /** Call on the unshifted pose, before transit.render. Leaving Orbit
   * releases the manual lens even when its previous value is restored. */
  aimOrbitFov(camera: PerspectiveCamera, controls: Pick<Controls, "target" | "maxDistance">, system: number | null) {
    if (this.mode !== "orbit" || this.manualOrbitFov) return;
    const distance = camera.position.distanceTo(controls.target);
    if (!Number.isFinite(distance) || !(controls.maxDistance > 0)) return;
    this.orbitFovBeforeZoom = null;
    const id = cameraIDForSystem("orbit", system);
    const target = orbitFov(distance, controls.maxDistance, id, this.expandedOrbitFov.has(id));
    this.fovTarget = Math.abs(target - MathUtils.degToRad(camera.fov)) < 1e-10 ? null : target;
  }

  /** Holding Alt changes the field of view at a fixed eye position. Queue fast
   * wheel events against the pending angle, even between rendered frames. */
  zoomFov(camera: PerspectiveCamera, delta: number, system: number | null = null) {
    if (this.mode === "pov" || !Number.isFinite(delta) || !delta) return;
    if (this.mode === "orbit") {
      this.orbitFovBeforeZoom ??= MathUtils.degToRad(camera.fov);
      this.manualOrbitFov = true;
      this.expandedOrbitFov.add(cameraIDForSystem("orbit", system));
    }
    const prior = this.fovTarget ?? MathUtils.degToRad(camera.fov);
    this.fovTarget = MathUtils.clamp(prior + 0.0005 * delta, 0.3, this.mode === "orbit" ? 1.3 : 1);
  }

  resetOrbitFov() {
    if (this.mode !== "orbit" || this.orbitFovBeforeZoom === null) return;
    this.fovTarget = this.orbitFovBeforeZoom;
    this.orbitFovBeforeZoom = null;
    this.manualOrbitFov = false;
  }

  /** TacticalCamera.LookAt clears even a partially applied Alt-wheel change. */
  requestTacticalFocus() {
    if (this.mode !== "tactical") return;
    this.fovTarget = ZOOM[0];
    this.tactical.requestFocus();
  }

  stepFov(camera: PerspectiveCamera, seconds: number, inertia = 1) {
    if (!(seconds > 0)) return;
    const move = this.povTransition;
    if (move) {
      move.elapsed += seconds;
      if (move.elapsed >= .35) {
        camera.fov = move.target;
        this.povTransition = null;
      } else {
        camera.fov = MathUtils.lerp(move.initial, move.target, povZoomProgress(move.elapsed));
      }
    } else if (this.fovTarget !== null) {
      const next = approachCamera(MathUtils.degToRad(camera.fov), this.fovTarget, seconds, 10 * inertia, .001);
      camera.fov = MathUtils.radToDeg(next);
      if (next === this.fovTarget) this.fovTarget = null;
    } else return;
    camera.updateProjectionMatrix();
  }

  /** Accumulate small wheel movements, including reversals. A key or HUD
   * button requests a whole step, independent of the wheel preference. */
  wheelPOV(camera: PerspectiveCamera, delta: number, reducedMotion = false) {
    if (this.mode !== "pov" || !Number.isFinite(delta)) return false;
    this.wheel += delta;
    if (Math.abs(this.wheel) <= 120) return false;
    return this.zoomPOV(camera, this.wheel, reducedMotion);
  }

  zoomPOV(camera: PerspectiveCamera, direction: number, reducedMotion = false) {
    if (this.mode !== "pov" || !Number.isFinite(direction) || !direction) return false;
    this.wheel = 0;
    const next = MathUtils.clamp(this.zoom - Math.sign(direction), 0, ZOOM.length - 1);
    if (this.zoom === next) return false;
    this.zoom = next;
    const target = MathUtils.radToDeg(ZOOM[next]!);
    this.povTransition = reducedMotion ? null : { initial: camera.fov, target, elapsed: 0 };
    if (reducedMotion) {
      camera.fov = target;
      camera.updateProjectionMatrix();
    }
    return true;
  }

  get lookingAround() { return this.yawTarget !== 0 || this.pitchTarget !== 0; }

  /** Both kinds of free look leave the eye in place. Orbit turns about the
   * world's up axis. In first person the axes bank with the hull. */
  freeLook(camera: PerspectiveCamera, dx: number, dy: number, focus?: Vector3) {
    if (this.mode === "tactical" || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const pov = this.mode === "pov";
    const scale = (pov ? .002 : .005) * MathUtils.degToRad(camera.fov);
    const horizontal = pov ? LIMIT : Math.PI;
    this.yawTarget = MathUtils.clamp(this.yawTarget + scale * dx, -horizontal, horizontal);
    const vertical = pov ? LIMIT : .3 * Math.PI;
    let low = -vertical, high = vertical;
    if (!pov && focus) {
      const polar = this.direction.subVectors(focus, camera.position).angleTo(camera.up);
      low = Math.min(0, Math.max(low, .05 - polar));
      high = Math.max(0, Math.min(high, Math.PI - .05 - polar));
    }
    this.pitchTarget = MathUtils.clamp(this.pitchTarget + scale * dy, low, high);
  }

  center() { this.pitchTarget = this.yawTarget = 0; }

  stepLook(seconds: number, inertia: number) {
    if (!(seconds > 0)) return;
    const dx = this.yawTarget - this.yaw, dy = this.pitchTarget - this.pitch;
    const distance = Math.hypot(dx, dy);
    if (!distance) return;
    const amount = 5 * inertia * seconds * Math.max(1, .0001 / distance);
    if (amount >= 1) {
      this.yaw = this.yawTarget;
      this.pitch = this.pitchTarget;
    } else {
      this.yaw += dx * amount;
      this.pitch += dy * amount;
    }
  }

  /** Apply after OrbitControls has restored the ordinary look-at pose. */
  updateOrbitLook(camera: PerspectiveCamera) {
    if (this.mode !== "orbit" || !(this.yaw || this.pitch)) return;
    camera.rotateOnWorldAxis(camera.up, -this.yaw);
    camera.rotateX(-this.pitch);
  }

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

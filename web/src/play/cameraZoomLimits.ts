import { cameraIDForSystem } from "./registeredCamera.ts";
import type { CameraMode } from "./flightCamera.ts";

/** The regular orbit uses 800 km. The two location-specific cameras are
 * locked, and TacticalCamera inherits the 700 km BaseSpaceCamera range. */
export function cameraRange(system: number | null, mode: CameraMode): number {
  switch (cameraIDForSystem(mode, system)) {
    case "shiporbitabyssalspace": return 30_000;
    case "shiporbithazard": return 120_000;
    case "tactical": return 700_000;
    default: return 800_000;
  }
}

export function lockedOrbit(system: number | null): boolean {
  return cameraIDForSystem("orbit", system) !== "shiporbit";
}

/** BaseSpaceCamera.GetDynamicFovByDistance uses the full distance to
 * the focus, before the tracking, speed and transition offsets. Radians. */
export function dynamicFov(distance: number, range: number): number {
  const proportion = Math.min(1, Math.max(0, distance / range));
  return .55 + .55 * proportion ** .35;
}

/** Each registered Orbit camera has its own lower bound. FovZoom sets a
 * wider range on that instance, which persists after DisableManualFov.
 * The dynamic curve never reaches any of the upper bounds. */
export function orbitFov(distance: number, range: number, id: ReturnType<typeof cameraIDForSystem>, expanded: boolean): number {
  const min = expanded ? .3 : id === "shiporbitabyssalspace" ? 1 : id === "shiporbithazard" ? .9 : .8;
  return Math.max(min, dynamicFov(distance, range));
}

/** GetZoomProportion raised back to the ninth power. Both framing and
 * camera changes use this linear fraction, including the close limit. */
export function orbitZoomFraction(distance: number, near: number, far: number) {
  if (!(far > near) || !Number.isFinite(distance) || !Number.isFinite(far)) return 1;
  const floor = Math.min(.2 + near / far, 1) ** 9;
  return Math.min(1, Math.max(floor, (distance - near) / (far - near)));
}

/** cameraUtil.GetBallRadius prefers the loaded model over its Destiny
 * collision ball. Use the fallback until its bounding sphere is known. */
export function focusRadius(ball: number, model?: number | null): number {
  return model != null && Number.isFinite(model) && model > 0 ? model : ball * 1.1;
}

/** GetBallMaxZoom, GetARZoomMultiplier and BaseCamera.SetMaxZoom.
 * A model larger than the viewing range can't replace the current near
 * limit. A restricted system must also discard a stale larger limit. */
export function closestCameraDistance(radius: number, near: number, aspect: number, farthest: number, previous: number): number {
  const proposed = (radius + near) * 1.5 * Math.max(1, aspect / 1.6) + 2;
  if (Number.isFinite(proposed) && proposed > 0 && proposed < farthest) return proposed;
  return previous > 0 && previous < farthest ? previous : Math.min(30, farthest / 2);
}

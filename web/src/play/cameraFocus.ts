import type { CameraMode } from "./flightCamera.ts";
import type { Entity } from "./spaceView.ts";

export const LOOK_AT_RANGE = 10_000_000; // evecamera.LOOKATRANGE_MAX_NEW, metres

type Ship = Pick<Entity, "itemID" | "position" | "mode">;
type Target = Ship & Pick<Entity, "kind" | "groupID">;

/** BaseSpaceCamera.CheckObjectTooFar uses the ball's center in the pilot's
 * frame, including when the camera is already looking at another object. */
export function lookAtAction(
  mode: CameraMode, ship: Ship | null | undefined, target: Target | undefined, current: number | null,
): "ignore" | "ship" | "focus" | "track" {
  if (!ship || !target) return "ignore";
  if (target.itemID === ship.itemID) return mode === "pov" ? "ignore" : "ship";
  if (ship.mode === "WARP" || mode !== "tactical" && target.mode === "WARP") return "ignore";
  if (target.itemID === current) return "ship";

  const { x, y, z } = ship.position, p = target.position;
  const distance = Math.hypot(p.x - x, p.y - y, p.z - z);
  if (!Number.isFinite(distance)) return "ignore";
  const celestial = target.groupID === 7 || target.groupID === 8 ||
    (target.groupID == null && (target.kind === "planet" || target.kind === "moon"));
  if (celestial || distance > LOOK_AT_RANGE) return mode === "pov" ? "ignore" : "track";
  return "focus";
}

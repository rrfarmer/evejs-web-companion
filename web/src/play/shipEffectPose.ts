import type * as THREE from "three";
import { graphicInfoValue } from "../bridge/graphicInfo.ts";
import type { ShipFxBall } from "./shipFx.ts";

const POSITION_BALL = 1, POSITION_TARGET = 2, ROTATION_BALL = 3, SCALE_SYMMETRIC = 4,
  SCALE_BOUNDING = 5, SCALE_RADIUS = 6, POSITION_MODEL = 7, ELLIPSOID = 8;

/** Command bursts carry the actual fitted range in graphicInfo, independent of the hull and charge. */
export function effectRadius(info: unknown): number | null {
  const radius = graphicInfoValue(info, "graphicRadius");
  return typeof radius === "number" && Number.isFinite(radius) && radius > 0 ? radius : null;
}

/** GenericEffect.ShipEffect.Prepare applies the graphic's radius after positioning the
 * effect ball. Only effects without an explicit radius derive size from the model. */
export function placeShipEffect(holder: THREE.Object3D, offset: THREE.Object3D, flags: readonly number[],
  radius: number | null, ship: ShipFxBall | null, target: () => ShipFxBall | null): boolean {
  const ball = flags.includes(POSITION_TARGET) ? target() : ship;
  if (!ball || !ship) return false;
  if (flags.includes(POSITION_BALL)) holder.position.copy(ship.position);
  if (flags.includes(POSITION_MODEL)) holder.position.copy(ship.box?.centre ?? ship.position);
  if (flags.includes(POSITION_TARGET)) holder.position.copy(ball.position);

  const box = ball.box;
  // Models without an ellipsoid property fall back to box bounds. A hull with the
  // property unset uses the model's default center and radii.
  const ellipsoid = flags.includes(ELLIPSOID) && ball.ellipsoid !== undefined
    ? ball.ellipsoid ?? { center: [0, 0, 0], radius: [-1, -1, -1] } : null;
  const scale = holder.scale;
  if (radius !== null) scale.setScalar(radius);
  else if (ellipsoid) scale.set(ellipsoid.radius[0] ?? -1, ellipsoid.radius[1] ?? -1, ellipsoid.radius[2] ?? -1);
  else if (box && (flags.includes(ELLIPSOID) || flags.includes(SCALE_BOUNDING))) {
    scale.copy(box.min).negate().max(box.max).multiplyScalar(1.2);
  } else if (flags.includes(SCALE_SYMMETRIC) || flags.includes(SCALE_RADIUS)) scale.setScalar(ball.radius ?? 1);
  else scale.setScalar(1);

  if (ellipsoid) {
    const [x = 0, y = 0, z = 0] = ellipsoid.center;
    offset.position.set(x / (scale.x || 1), y / (scale.y || 1), -z / (scale.z || 1));
  } else offset.position.set(0, 0, 0);
  if (flags.includes(ROTATION_BALL) && ball.quaternion) holder.quaternion.copy(ball.quaternion);
  else holder.quaternion.identity();
  return true;
}

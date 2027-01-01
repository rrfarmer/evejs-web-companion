import { MathUtils, type Object3D } from "three";

type Transform = Pick<Object3D, "rotation">;

/** A station's exported mesh and EveSharper's undock locators share a
 * local frame. Only the parent receives the station's map rotation.
 * Ship holders still supply the matching half-turn in SpaceView.orient. */
export function orientSpaceModel(model: Transform, kind: string, useAuthoredBounds: boolean) {
  if (kind !== "station" && !useAuthoredBounds) model.rotation.y = Math.PI;
}

/** SpaceObject.SetStaticRotation after mirroring the simulation's Z axis. */
export function setStaticRotation(holder: Transform, angles?: readonly [number, number, number]) {
  if (!angles) return;
  const [yaw, pitch, roll] = angles;
  holder.rotation.set(MathUtils.degToRad(-pitch), MathUtils.degToRad(-yaw), MathUtils.degToRad(roll), "YXZ");
}

import { Matrix4, Vector3, type Ray } from "three";
import type { Offset, PointWeapon, Shot } from "../bridge/pointWeapons.ts";

export interface WeaponOrder {
  weapon: PointWeapon;
  valid(): boolean;
  send(shot: Shot): Promise<void>;
}

const tanHalfAngle = Math.tan(Math.PI / 12);

/** The final pick turns the 30 degree sweep about its axis in a plane through the middle destination. */
export function sweepOffsets(ray: Ray, center: Vector3, hull: number) {
  const length = center.length() - hull;
  if (length <= 0) return null;
  const axis = center.clone().normalize();
  const denom = axis.dot(ray.direction);
  if (Math.abs(denom) < 1e-9) return null;
  const t = axis.dot(center.clone().sub(ray.origin)) / denom;
  const width = ray.at(t, new Vector3()).sub(center).projectOnPlane(axis);
  if (width.lengthSq() < 1e-10) return null;
  width.setLength(tanHalfAngle * length);
  return { start: center.clone().add(width), end: center.clone().sub(width) };
}
export type Sweep = NonNullable<ReturnType<typeof sweepOffsets>>;

/** Ship modules use raw EVE offsets. Only movement and fighter orders add the system position. */
export function aimShot(center: Vector3, sweep: Sweep | null): Shot {
  const offset = (v: Vector3): Offset => [v.x, v.y, v.z ? -v.z : 0];
  return sweep ? { at: offset(sweep.start), end: offset(sweep.end) } : { at: offset(center) };
}

/** Unit volumes are aligned along local Y, with the slice's width along local X. */
export function aimVolume(spec: PointWeapon, dest: Vector3, hull: number, sweep: Sweep | null) {
  const length = dest.length() - hull;
  if (!spec.shape || !Number.isFinite(length)) return null;
  if (spec.shape === "sphere") {
    return { position: dest, scale: new Vector3().setScalar(spec.radius), basis: new Matrix4() };
  }
  if (length <= 0 || (spec.shape === "slice" && !sweep)) return null;
  const axis = dest.clone().normalize(), from = axis.clone().multiplyScalar(hull);
  const side = sweep ? sweep.start.clone().sub(dest).normalize() : axis.clone().cross(
    Math.abs(axis.y) < 0.999 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).normalize();
  const basis = new Matrix4().makeBasis(side, axis, side.clone().cross(axis));
  if (spec.shape === "slice")
    return { position: from, scale: new Vector3(length, length, spec.radius), basis };
  const width = spec.shape === "cone" ? length * tanHalfAngle : spec.radius;
  return { position: from.lerp(dest, 0.5), scale: new Vector3(width, length, width), basis };
}

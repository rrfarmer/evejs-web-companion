import { Vector3, type Ray } from "three";

type Ball = { readonly itemID: number; readonly position: { readonly x: number; readonly y: number; readonly z: number } };
export type PointSelection = { readonly ship: boolean; readonly ids: readonly number[] };
export type AimOrder = { readonly ids: readonly number[]; readonly send: (point: readonly [number, number, number]) => Promise<void> };
const MAX_PICK_DISTANCE = 4_000_000;
const up = new Vector3(0, 1, 0);

/** PositionalControl chooses the anchor balls once. Keep following their positions as the camera moves. */
export function pointAnchors(shipID: number, lookAt: number | null, entities: readonly Ball[],
  selected: PointSelection, aimed?: readonly number[]): number[] {
  if (lookAt === null || lookAt === shipID) return [shipID];
  const orders = aimed ?? (selected.ship ? [shipID, ...selected.ids] : selected.ids);
  const present = [...new Set(orders)].filter(id => id === shipID || entities.some(e => e.itemID === id));
  return present.length ? present : [shipID];
}

/** Average small ship-relative differences in rendering coordinates, even at very large system coordinates. */
export function pointOrigin(ship: Ball, entities: readonly Ball[], anchors: readonly number[]): Vector3 | null {
  const p = ship.position, origin = new Vector3();
  for (const id of anchors) {
    if (id === ship.itemID) continue;
    const ball = entities.find(e => e.itemID === id);
    if (!ball) return null;
    origin.x += ball.position.x - p.x;
    origin.y += ball.position.y - p.y;
    origin.z += p.z - ball.position.z;
  }
  return origin.divideScalar(anchors.length || 1);
}

/** Both picks stay relative to the moving anchor. The second changes elevation while retaining the chosen range. */
export function pickPoint(ray: Ray, origin: Vector3, planar: Vector3 | null,
  limit = MAX_PICK_DISTANCE, fixed = false): Vector3 | null {
  const start = ray.origin.clone().sub(origin), dir = ray.direction;
  if (!planar) {
    if (dir.y === 0) return null;
    const t = -start.y / dir.y;
    const pick = start.addScaledVector(dir, t);
    pick.y = 0;
    if (t < 0) return pick.negate().setLength(limit);
    return fixed ? pick.setLength(limit) : pick.clampLength(0, limit);
  }
  const range = planar.length();
  const normal = new Vector3().crossVectors(planar, up).normalize();
  const denom = normal.dot(dir);
  if (!range || Math.abs(denom) <= 1e-9) return null;
  const t = -normal.dot(start) / denom;
  const pick = start.addScaledVector(dir, t);
  return pick.lengthSq() > 0 ? pick.setLength(t < 0 ? -range : range) : null;
}

export function pointDestination(ship: Ball, origin: Vector3, offset: Vector3): [number, number, number] {
  const d = origin.clone().add(offset), p = ship.position;
  return [p.x + d.x, p.y + d.y, p.z - d.z];
}

/** The browser delivers dblclick after the second click has already finished
 * the order. Keep those clicks together even when picking the last point
 * synchronously removes the guide. A new click sequence starts at detail 1. */
export function bindPointInput(surface: HTMLElement, active: () => boolean,
  pick: (event: MouseEvent) => void, cancel: () => void,
  waitingForTarget: () => boolean = () => false): () => void {
  const handler = new AbortController();
  const options = { capture: true, signal: handler.signal };
  let used = false;
  const consume = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  surface.addEventListener("click", event => {
    if (event.detail < 2) used = false;
    if (active()) {
      used = true;
      consume(event);
      pick(event);
    } else if (used) consume(event);
  }, options);
  surface.addEventListener("dblclick", event => {
    if (used || active()) consume(event);
    used = false;
  }, options);
  surface.addEventListener("contextmenu", event => {
    // A module awaiting a target still needs ordinary left clicks. Its right
    // click must be handled before a context menu can select the model.
    if (!active() && !waitingForTarget()) return;
    consume(event);
    cancel();
  }, options);
  return () => handler.abort();
}

import type { FighterPanel } from "../bridge/fighterControls.ts";
import { slotKey } from "../bridge/fighterAbilities.ts";
import { squadronOnGrid } from "./legacyFighters.ts";

export type Position = { x: number; y: number; z: number };
type Source = {
  itemID: number;
  typeID: number | null;
  categoryID: number | null;
  position: Position;
  radius: number;
  isMoribund?: boolean;
  mode?: string | null;
  targetEntityID?: number | null;
  followRange?: number | null;
  gotoPoint?: Position | null;
};
export type Track = { actor: number; from: Position; to: Position } & (
  { kind: "move" | "attack" | "pending" } | { kind: "orbit"; radius: number }
);

export class PendingMoves {
  private readonly orders = new Map<number, { at: Position; until: number }>();

  indicate(ids: readonly number[], [x, y, z]: readonly [number, number, number], now: number) {
    const at = { x, y, z };
    for (const id of ids) this.orders.set(id, { at, until: now + 3000 });
  }

  clear() { this.orders.clear(); }

  /** The confirmed destination replaces the pending connector for this pilot or squadron alone. */
  update(now: number, active: ReadonlyMap<number, Source>, destinations: ReadonlyMap<number, Position>) {
    for (const [id, { at, until }] of this.orders) {
      const to = destinations.get(id);
      if (now >= until || !active.has(id) || (to && to.x === at.x && to.y === at.y && to.z === at.z))
        this.orders.delete(id);
    }
    return this.orders;
  }
}

/** Only the controlled hull and its deployed squadrons participate in ActionDisplay.
 * A shared destination gets a single marker even if some of its orders are still pending. */
export function tacticalOrders(ship: Source, entities: readonly Source[], structure: boolean,
  fighters: FighterPanel | undefined, pending: PendingMoves, now: number) {
  const actors = new Map<number, Source>();
  if (!structure) {
    // The ship summary carries its range and GOTO point. Its entity row identifies who it follows.
    const targetEntityID = ship.targetEntityID ?? entities.find(e => e.itemID === ship.itemID)?.targetEntityID ?? null;
    actors.set(ship.itemID, { ...ship, targetEntityID });
  }
  if (fighters?.inSpace && fighters.shipID === ship.itemID) {
    for (const tube of fighters.tubes) {
      if (!tube.squadron || !squadronOnGrid(fighters.shipID, tube, { ship, entities })) continue;
      const id = tube.squadron.itemID;
      actors.set(id, entities.find(e => e.itemID === id)!);
    }
  }

  const tracks: Track[] = [], points = new Map<string, Position>(), destinations = new Map<number, Position>();
  const point = (at: Position) => points.set([at.x, at.y, at.z].join(","), at);
  const target = (id: number) => id === ship.itemID ? ship : entities.find(e => e.itemID === id && !e.isMoribund);
  for (const [actor, unit] of actors) {
    const from = unit.position;
    const attacked = new Set<number>();
    if (actor !== ship.itemID && fighters) {
      for (let slot = 0; slot < 3; slot++) {
        const id = fighters.abilities.get(slotKey(actor, slot))?.cycle?.targetID;
        if (!id || attacked.has(id)) continue;
        const victim = target(id);
        if (victim) {
          tracks.push({ actor, kind: "attack", from, to: victim.position });
          attacked.add(id);
        }
      }
    }
    if (unit.mode === "GOTO") {
      const to = unit.gotoPoint;
      if (to && [to.x, to.y, to.z].every(Number.isFinite)) {
        point(to);
        destinations.set(actor, to);
        tracks.push({ actor, kind: "move", from, to });
      }
      continue;
    }
    const id = unit.targetEntityID ?? 0;
    const follow = id > 0 ? target(id) : undefined;
    if (!follow) continue;
    if (unit.mode === "ORBIT") {
      const radius = follow.radius + (unit.followRange ?? 0) + unit.radius;
      if (Number.isFinite(radius) && radius > 0) tracks.push({ actor, kind: "orbit", from, to: follow.position, radius });
    } else if (!attacked.has(id)) tracks.push({ actor, kind: "move", from, to: follow.position });
  }
  for (const [actor, order] of pending.update(now, actors, destinations)) {
    point(order.at);
    tracks.push({ actor, kind: "pending", from: actors.get(actor)!.position, to: order.at });
  }
  return { tracks, points: [...points.values()] };
}

import { surfaceDistanceMeters } from "../space/overview.ts";
import type { Entity } from "./spaceView.ts";
import type { CombatCommand } from "./shortcutKeys.ts";

type Body = Pick<Entity, "itemID" | "position" | "radius">;

/** BuffBtnController.OnButtonClick sorts by surface distance then source ID.
 * The menu sorts by display name, which mustn't break ties here. */
export function nearestEffectSource(
  command: CombatCommand,
  sources: readonly number[],
  ship: Body,
  entities: readonly Body[],
  locked: Pick<Set<number>, "has">,
  acquiring: Pick<Set<number>, "has">,
): number | null {
  let nearest: number | null = null;
  let distance = Infinity;
  const ids = new Set(sources);
  for (const entity of entities) {
    const id = entity.itemID;
    if (!ids.has(id)) continue;
    if (command === "CmdLockTargetItem" && (locked.has(id) || acquiring.has(id))) continue;
    const d = surfaceDistanceMeters(ship.position, ship.radius, entity.position, entity.radius);
    if (!Number.isFinite(d)) continue;
    if (d < distance || (d === distance && nearest !== null && id < nearest)) {
      nearest = id;
      distance = d;
    }
  }
  return nearest;
}

/** Animate the slot around a fixed-size icon. The bar's measured width also
 * positions the adjacent action panels and legacy HUD guide pointers. */
export function effectSlotMotion(animate: boolean) {
  return {
    duration: animate ? 250 : 0,
    css: (progress: number) => `width: ${48 * progress}px; opacity: ${progress}`,
  };
}

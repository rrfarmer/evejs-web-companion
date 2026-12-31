import { surfaceDistanceMeters } from "../space/overview.ts";
import type { Entity } from "./spaceView.ts";
import type { CombatCommand } from "./shortcutKeys.ts";
import type { BuffSlot } from "../bridge/dbuffs.ts";
import { hudColor, type HudRgb } from "./hudColors.ts";
import { loadImage, type RGBA } from "./hudSprite.ts";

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

const EFFECT_ART = "/client-res/ui/texture/classes/shipui/ewarbar/";
export const EFFECT_SHADOW = EFFECT_ART + "ewarbarshadow.png";
export const EFFECT_BASE = EFFECT_ART + "ewarbarunderlayclean.png";
export const EFFECT_GRADIENT = EFFECT_ART + "ewarbarunderlaygrad.png";

export function effectIconColor(kind: BuffSlot["kind"], mask: number): RGBA {
  const tint: HudRgb = kind === "offensive" ? [1, 0.7, 0.7] : kind === "defensive" ? [0.7, 1, 1] : [1, 1, 1];
  return [...hudColor(tint, mask), 1];
}

/** The two alpha masks share a centre. The timer's conic gradient sweeps
 * across them both. Keep the CSS ring if either local texture is absent. */
export async function effectCounterMask(
  read: (path: string) => Promise<Pick<HTMLImageElement, "naturalWidth" | "naturalHeight">> = loadImage,
): Promise<string | null> {
  const paths = ["ewarcounterright.png", "ewarcounterleft.png"].map(file => EFFECT_ART + file);
  try {
    const halves = await Promise.all(paths.map(path => read(path)));
    if (!halves.every(image => image.naturalWidth === 40 && image.naturalHeight === 40)) return null;
    return paths.map(path => `url("${path}")`).join(", ");
  } catch {
    return null;
  }
}

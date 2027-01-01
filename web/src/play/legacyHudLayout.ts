import { FIGHTER_TRAY_HEIGHT } from "./legacyFighters.ts";
import { DEFAULT_SLOT_ORDER } from "../store/hudSettings.ts";
import type { HudModule, ShipHudState } from "./shipHud.ts";
import { GROUPABLE_GROUP_IDS } from "../bridge/fitModule.ts";
import type { FittingSlot } from "../store/types.ts";

/** HudButtonsCont uses 28 px columns and 16 px half rows. LeftSideButton
 * aligns to TOPRIGHT, so growing the tray adds zoom controls at its left. */
const utilityCells = {
  tactical: [0, 1], orbit: [0, 3], pov: [0, 5],
  cargo: [1, 0], overlay: [1, 2], scanner: [1, 4], autopilot: [1, 6],
  zoomIn: [2, 1], zoomOut: [2, 3],
} as const;

export type UtilityButton = keyof typeof utilityCells;

export function utilityPosition(button: UtilityButton) {
  const [column, row] = utilityCells[button];
  return { right: column * 28 + "px", top: row * 16 + "px" };
}

type DragModule = Pick<HudModule, "itemID" | "typeID" | "groupID">;

/** StartDragMode compares the fitted weapons, even when their buttons show ammunition.
 * The drop handler checks whether both weapons are online. */
export function groupDragRole(source: DragModule, slot: DragModule): "source" | "target" | null {
  if (source.typeID !== slot.typeID || !GROUPABLE_GROUP_IDS.has(source.groupID ?? -1)
      || !GROUPABLE_GROUP_IDS.has(slot.groupID ?? -1)) return null;
  return source.itemID === slot.itemID ? "source" : "target";
}

/** slotsContainer.ChangeOpacityForRange includes the edge of the first falloff band. */
export function withinModuleRange(metres: number, [optimal, falloff]: readonly [number, number]): boolean {
  return Number.isFinite(metres) && metres >= 0 && Number.isFinite(optimal) && optimal > 0 &&
    Number.isFinite(falloff) && metres <= optimal + Math.max(0, falloff);
}

export const LEGACY_HUD_WITH_BUFFS_HEIGHT = 200 + 44;

/** Keep fullscreen view controls off the gauges, the buff bar and any attached fighter tubes. */
export function legacyHudInsets(raised: boolean, alignTop: boolean, fightersAttached: boolean) {
  const height = raised ? (fightersAttached ? FIGHTER_TRAY_HEIGHT + 10 : LEGACY_HUD_WITH_BUFFS_HEIGHT) : 0;
  return { top: alignTop ? height : 0, bottom: alignTop ? 0 : height };
}

/** The speed needle covers the bottom quarter of the dial. Snap the outer five percent at either end. */
export function gaugeSpeedFraction(x: number, y: number): number {
  if (!x || !y) return .5;
  const fraction = .5 + Math.atan(x / y) * 2 / Math.PI;
  return fraction < .05 ? 0 : fraction > .95 ? 1 : fraction;
}

export function healthReadout(s: ShipHudState, percent: boolean): string[] {
  const max = [s.shieldMax, s.armorMax, s.hullMax];
  return [s.shieldRatio, s.armorRatio, s.hullRatio].map((value, i) => {
    if (value == null || !Number.isFinite(value)) return "—";
    const ratio = Math.max(0, Math.min(1, value)), total = max[i];
    return !percent && total != null && total > 0
      ? `${Math.round(ratio * total).toLocaleString("en-US")} / ${Math.round(total).toLocaleString("en-US")}`
      : `${Math.round(ratio * 100)}%`;
  });
}

export type RackCounts = Readonly<Record<HudModule["family"], number>> & { readonly vacant?: readonly number[] };

/** The fitting includes every physical gun. Only a group's leader gets a button. */
export function rackCounts(slots: readonly FittingSlot[]): RackCounts {
  const counts = { high: 0, mid: 0, low: 0, vacant: [] as number[] };
  for (const { family, index, module, present } of slots) {
    if (present === false || (family !== "high" && family !== "mid" && family !== "low")) continue;
    counts[family]++;
    if (module === null) counts.vacant.push(moduleFlag({ family, index }));
  }
  return counts;
}

export function rackCommand(place: number): string {
  const rack = ["High", "Medium", "Low"][Math.floor(place / 8)];
  return rack ? `CmdActivate${rack}PowerSlot${place % 8 + 1}` : "";
}

export function moduleFlag(m: Pick<HudModule, "family" | "index">): number {
  return { high: 27, mid: 19, low: 11 }[m.family] + m.index;
}

/** A key and a position name a display slot. The module still belongs to its fitted flag. */
export function legacySlots(modules: readonly HudModule[], counts: RackCounts, order: readonly number[],
  passive: boolean, empty: boolean) {
  const fitted = new Map(modules.map(m => [moduleFlag(m), m]));
  return DEFAULT_SLOT_ORDER.map((fallback, place) => {
    const flag = order[place] ?? fallback;
    const family = flag >= 27 ? "high" : flag >= 19 ? "mid" : "low";
    const index = flag - moduleFlag({ family, index: 0 });
    const occupant = fitted.get(flag);
    const module = occupant && (passive || !occupant.passive) ? occupant : null;
    const vacant = !occupant && (counts.vacant?.includes(flag) ?? (index >= 0 && index < counts[family]));
    // All 24 places are shortcut destinations in StartDragMode, even for a
    // hull with very few slots. Only real vacancies can take new hardware.
    const visible = !!module || empty && vacant;
    return { flag, module, family, visible };
  });
}

/** ExpandedUtilMenu.UpdateMenuPosition with the ship menu's BOTTOMLEFT
 * alignment. Leave its button available to close it at either HUD edge. */
export function hudOptionsPosition(
  anchor: Pick<DOMRect, "left" | "top" | "width" | "height">,
  panel: Pick<DOMRect, "width" | "height">, width: number, height: number,
) {
  let left = anchor.left + 8;
  let top = anchor.top - panel.height - 8;
  if (top < 0) {
    top = 0;
    const right = left + anchor.width;
    if (right + panel.width <= width) left = right;
    else if (anchor.left >= panel.width) left = anchor.left - panel.width;
    // On a narrow viewport there may be room only below the button.
    else if (anchor.top + anchor.height + 8 + panel.height <= height) top = anchor.top + anchor.height + 8;
  }
  if (left + panel.width > width) left = anchor.left - panel.width;
  return {
    left: Math.max(0, Math.min(Math.round(left), width - panel.width)),
    top: Math.max(0, Math.min(Math.round(top), height - panel.height)),
  };
}

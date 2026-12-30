import { FIGHTER_TRAY_HEIGHT } from "./legacyFighters.ts";
import { DEFAULT_SLOT_ORDER } from "../store/hudSettings.ts";
import type { HudModule, ShipHudState } from "./shipHud.ts";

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

export type RackCounts = Readonly<Record<HudModule["family"], number>>;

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
    const module = fitted.get(flag) ?? null;
    const available = index >= 0 && index < counts[family];
    const visible = module ? passive || !module.passive : empty && available;
    return { flag, module, family, visible, available };
  });
}

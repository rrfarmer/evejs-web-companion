// The Overview Settings Misc panel's switches (MiscPanel), the client's defaults (overviewPresetSvc
// configNamesAndDefaults: all on), kept in this browser: Show Targeting Crosshair (the locked reticle's lines) and
// Display In-Range Brackets with its per-category boxes (showCategoryInTargetRange_<categoryID>: ships 6, NPCs 11,
// drones 18).

export interface OverviewMiscSettings {
  /** Move entries with broadcasts to top (SETTING_BROADCAST_TO_TOP, DEFAULT_BROADCAST_TO_TOP on). */
  broadcastsToTop: boolean;
  targetCrosshair: boolean;
  /** Display Active Module Links (SETTING_MODULE_HAIRLINES): the hairline from a hovered module to its target. */
  moduleLinks: boolean;
  /** Display Damage Indications (SETTING_BIGGEST_DMG_DEALER): the five biggest damage dealers' brackets marked. */
  damageIndications: boolean;
  inRange: boolean;
  inRangeShips: boolean;
  inRangeNPCs: boolean;
  inRangeDrones: boolean;
}
const DEFAULTS: OverviewMiscSettings = { broadcastsToTop: true, targetCrosshair: true, moduleLinks: true, damageIndications: true, inRange: true, inRangeShips: true, inRangeNPCs: true, inRangeDrones: true };
const KEY = "companion.ui.overview.misc";

export function overviewMisc(): OverviewMiscSettings {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<OverviewMiscSettings>) }; } catch { return { ...DEFAULTS }; }
}

export function setOverviewMisc(change: Partial<OverviewMiscSettings>): OverviewMiscSettings {
  const next = { ...overviewMisc(), ...change };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* the settings last the page */ }
  applyOverviewMisc(next);
  return next;
}

/** The switches that are drawn by CSS (the crosshair's lines), applied to the page. */
export function applyOverviewMisc(s: OverviewMiscSettings = overviewMisc()): void {
  if (typeof document !== "undefined") document.body.classList.toggle("no-target-crosshair", !s.targetCrosshair);
}

/** bracketMgr.ShowInTargetRange: whether a thing of this category shows its in-range marker at all. */
export function inRangeShown(categoryID: number | null, s: OverviewMiscSettings = overviewMisc()): boolean {
  if (!s.inRange) return false;
  if (categoryID === 6) return s.inRangeShips;
  if (categoryID === 11) return s.inRangeNPCs;
  if (categoryID === 18) return s.inRangeDrones;
  return categoryID === 87;
}

/** bracketMgr.ShowInTargetRange runs on a one-second wall clock. Hovering a
 * module or changing the pilot's filters should also update existing brackets
 * in the next frame, without moving the timer. */
export class BracketRanges {
  private due = 0;
  private settings = DEFAULTS;
  private lock: number | null = null;
  private module: number | null = null;

  update(now: number, settings: OverviewMiscSettings, lock: number | null, module: number | null): boolean {
    const last = this.settings;
    const tick = now >= this.due;
    if (!tick && lock === this.lock && module === this.module &&
        settings.inRange === last.inRange && settings.inRangeShips === last.inRangeShips &&
        settings.inRangeNPCs === last.inRangeNPCs && settings.inRangeDrones === last.inRangeDrones) return false;
    if (tick) this.due = now + 1000;
    this.settings = settings;
    this.lock = lock;
    this.module = module;
    return true;
  }

  marker(categoryID: number | null, metres: number): "target" | "module" | null {
    if (this.lock === null || !(metres <= this.lock) || !inRangeShown(categoryID, this.settings)) return null;
    return this.module !== null && metres <= this.module ? "module" : "target";
  }
}

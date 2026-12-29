// The fitting window's side panels and the width they give it (fittingWnd.FittingWindow: GetWindowWidth, LeftPanelToggles,
// ToggleRight). The middle is 712 wide; the left panel (the browser or the inventory) puts 400 to it and the statistics
// 280. The client keeps which panels are open with the account (settings.user.ui 'fitting_leftpanel' and
// 'fitting_rightpanel'); here this browser keeps them.

export const FITTING_HEIGHT = 676;
export const FITTING_MIDDLE_WIDTH = 712;
export const FITTING_LEFT_WIDTH = 400;
export const FITTING_RIGHT_WIDTH = 280;

/** The left panel shown: the hull, module and charge browser (the wrench), the inventory (the cube), or neither. */
export type FittingLeftPanel = "browser" | "inventory" | "";
/** The browser's three lists (hullAndHardwareTypeBrowser: BROWSE_FITTINGS, BROWSE_MODULES, BROWSE_CHARGES). */
export type FittingBrowserTab = "fittings" | "modules" | "charges";

export interface FittingPanels {
  readonly left: FittingLeftPanel;
  readonly right: boolean;
  readonly tab: FittingBrowserTab;
}

const KEPT = "companion.fitting.panels";
const DEFAULT: FittingPanels = { left: "browser", right: true, tab: "fittings" };

export function readFittingPanels(): FittingPanels {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(KEPT) ?? "null") as Record<string, unknown> | null;
    if (kept === null || typeof kept !== "object") return DEFAULT;
    return {
      left: kept.left === "browser" || kept.left === "inventory" || kept.left === "" ? kept.left : DEFAULT.left,
      right: typeof kept.right === "boolean" ? kept.right : DEFAULT.right,
      tab: kept.tab === "modules" || kept.tab === "charges" ? kept.tab : "fittings",
    };
  } catch {
    return DEFAULT;
  }
}

export function keepFittingPanels(panels: FittingPanels): void {
  try {
    globalThis.localStorage?.setItem(KEPT, JSON.stringify(panels));
  } catch {
    // Storage refused: the panels hold while the window is open.
  }
}

/** GetWindowWidth for the panels given; those kept where none are. */
export function fittingWindowWidth(panels: Pick<FittingPanels, "left" | "right"> = readFittingPanels()): number {
  return FITTING_MIDDLE_WIDTH + (panels.left === "" ? 0 : FITTING_LEFT_WIDTH) + (panels.right ? FITTING_RIGHT_WIDTH : 0);
}

/** The play page's window is told its new width; `dx` moves its left edge, so that the wheel stays where it is. */
export function sizeFittingWindow(w: number, dx: number): void {
  globalThis.window?.dispatchEvent(new CustomEvent("companion:fitting-size", { detail: { w, dx } }));
}

/** The browser's module filters (filterSettings.BrowserModuleSettings): each slot's, what the ship takes, what is left of
 * the ship's resources (a simulation only) and the skills; and the search. */
export interface ModuleFilters {
  low: boolean;
  mid: boolean;
  high: boolean;
  rig: boolean;
  drones: boolean;
  ship: boolean;
  resources: boolean;
  skills: boolean;
  text: string;
}

const FILTERS_KEPT = "companion.BrowserModuleSettings";
export const DEFAULT_MODULE_FILTERS: ModuleFilters = {
  low: false, mid: false, high: false, rig: false, drones: false, ship: true, resources: false, skills: false, text: "",
};

export function readModuleFilters(): ModuleFilters {
  const out = { ...DEFAULT_MODULE_FILTERS };
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(FILTERS_KEPT) ?? "null") as Record<string, unknown> | null;
    if (kept === null || typeof kept !== "object") return out;
    for (const key of ["low", "mid", "high", "rig", "drones", "ship", "resources", "skills"] as const) {
      if (typeof kept[key] === "boolean") out[key] = kept[key];
    }
  } catch {
    // The defaults stand.
  }
  return out;
}

export function keepModuleFilters(filters: ModuleFilters): void {
  try {
    const { text: _text, ...kept } = filters;
    globalThis.localStorage?.setItem(FILTERS_KEPT, JSON.stringify(kept));
  } catch {
    // Storage refused: the filters hold while the window is open.
  }
}

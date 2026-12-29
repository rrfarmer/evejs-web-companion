// The desktop windows' own window actions, as the client's Window keeps them (carbonui window/control/action.py):
// LockWindowAction (no moving or resizing), LightBackgroundWindowAction (the light background turned off) and
// CollapseWindowAction (folded to the header). Kept per window id; applied as classes on the window's element.

import type { ContextEntry } from "../play/contextMenu.ts";

export type WindowFlag = "locked" | "nolight" | "light" | "collapsed" | "compact";
export const WINDOW_ACTION_WORDS: readonly string[] = ["/Carbon/UI/Controls/Window/Lock", "/Carbon/UI/Controls/Window/Unlock",
  "/Carbon/UI/Controls/Window/EnableLightBackground", "/Carbon/UI/Controls/Window/DisableLightBackground",
  "/Carbon/UI/Controls/Window/Collapse", "/Carbon/UI/Controls/Window/Expand",
  "/Carbon/UI/Controls/Window/EnableCompactMode", "/Carbon/UI/Controls/Window/DisableCompactMode"];

const key = (id: string) => `companion-desktop-window-flags:${id}`;

export function windowFlags(id: string): Record<WindowFlag, boolean> {
  try {
    const f = JSON.parse(globalThis.localStorage?.getItem(key(id)) ?? "{}") as Partial<Record<WindowFlag, boolean>>;
    return { locked: !!f.locked, nolight: !!f.nolight, light: !!f.light, collapsed: !!f.collapsed, compact: !!f.compact };
  } catch {
    return { locked: false, nolight: false, light: false, collapsed: false, compact: false };
  }
}

/** The window's element (`.win[data-win=id]`) given its kept flags as classes (win-locked, win-nolight, win-light, win-collapsed). */
export function applyWindowFlags(id: string): void {
  const el = globalThis.document?.querySelector<HTMLElement>(`.win[data-win="${id}"]`);
  if (!el) return;
  const f = windowFlags(id);
  el.classList.toggle("win-locked", f.locked);
  el.classList.toggle("win-nolight", f.nolight);
  el.classList.toggle("win-light", f.light);
  el.classList.toggle("win-collapsed", f.collapsed);
  el.classList.toggle("win-compact", f.compact);
}

export function setWindowFlag(id: string, flag: WindowFlag, on: boolean): void {
  const f = { ...windowFlags(id), [flag]: on };
  try { globalThis.localStorage?.setItem(key(id), JSON.stringify(f)); } catch { /* this visit only */ }
  applyWindowFlags(id);
}

/**
 * The window actions as entries of the client's context menu (WindowControls._add_action_to_menu, in the actions' order: lock,
 * compact, light background, collapse), each with its eveicon. WindowActionItems.svelte is the same list for the menus drawn
 * as Svelte markup.
 */
export function windowActionEntries(id: string, word: (label: string, own: string) => string,
  offers: { lock?: boolean; light?: boolean; collapse?: boolean; lightByDefault?: boolean } = {}): ContextEntry[] {
  const W = "/Carbon/UI/Controls/Window/", f = windowFlags(id);
  const icon = (n: string) => `res:/UI/Texture/eveicon/system_icons/${n}_16px.png`;
  const light = offers.lightByDefault ? !f.nolight : f.light;
  const flip = (which: WindowFlag) => () => setWindowFlag(id, which, !f[which]);
  return [
    ...(offers.lock === false ? [] : [{ icon: icon(f.locked ? "locked" : "unlocked"), run: flip("locked"),
      label: f.locked ? word(`${W}Unlock`, "Unlock window size and position") : word(`${W}Lock`, "Lock window size and position") }]),
    ...(offers.light === false ? [] : [{ icon: icon(light ? "light_background_on" : "light_background_off"),
      run: flip(offers.lightByDefault ? "nolight" : "light"),
      label: light ? word(`${W}DisableLightBackground`, "Disable Light Background") : word(`${W}EnableLightBackground`, "Enable Light Background") }]),
    ...(offers.collapse === false ? [] : [{ icon: icon(f.collapsed ? "expand" : "collapse"), run: flip("collapsed"),
      label: f.collapsed ? word(`${W}Expand`, "Expand") : word(`${W}Collapse`, "Collapse") }]),
  ];
}

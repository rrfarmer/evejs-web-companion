import type { TabID } from "../ui/tabs.ts";
import type { WinState } from "../ui/desktop.ts";
import type { WindowRect } from "../ui/windowResize.ts";

/** Only ordinary resizable play windows participate. Dialogs, fixed frames, the
 * pinned HUD, chats and windows with their own collapse rules keep their layout. */
const eligible = new Set<TabID>([
  "inventory", "assets", "market", "marketOrders", "wallet", "corpWallet", "contracts",
  "fittingManagement", "compare", "miningLedger", "locations", "scanner", "miningScan",
  "structureBrowser", "accessGroups", "agents", "finder", "jobBoard", "journal",
  "skills", "achievements", "planets", "fleet", "fleetComposition", "watchlist",
  "mail", "contacts", "channels", "corporation", "routeWindow", "missionTracker",
  "log", "notepad", "calendar", "systemLocations", "searchResults", "locationSearch",
]);

export const STACK_BAR_HEIGHT = 28;
export type WindowStacks = readonly (readonly TabID[])[];
export function stackable(id: string | null | undefined): id is TabID {
  return typeof id === "string" && eligible.has(id as TabID);
}

export function parseStacks(raw: string | null): WindowStacks {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const used = new Set<TabID>();
    const result: TabID[][] = [];
    for (const group of parsed) {
      if (!Array.isArray(group)) continue;
      const ids = [...new Set(group.filter(stackable))].filter(id => !used.has(id));
      if (ids.length < 2) continue;
      for (const id of ids) used.add(id);
      result.push(ids);
    }
    return result;
  } catch { return []; }
}

export function members(stacks: WindowStacks, id: TabID): readonly TabID[] {
  return stacks.find(group => group.includes(id)) ?? [id];
}

/** carbonui WindowStack.CheckStackWith accepts a whole stack as the dropped window.
 * Keep membership when individual windows close, so reopening restores the stack. */
export function joinStacks(stacks: WindowStacks, source: TabID, target: TabID): WindowStacks {
  if (!stackable(source) || !stackable(target)) return stacks;
  const src = members(stacks, source);
  if (src.includes(target)) return stacks;
  const dst = members(stacks, target);
  return [...stacks.filter(group => group !== src && group !== dst), [...dst, ...src]];
}

export function splitStack(stacks: WindowStacks, id: TabID): WindowStacks {
  return stacks.map(group => group.filter(tab => tab !== id)).filter(group => group.length > 1);
}

export interface StackView {
  readonly tabs: readonly TabID[];
  readonly active: TabID;
}

/** A tab stays mounted while covered. Each visible stack shares one z-order winner. */
export function stackViews(stacks: WindowStacks, wins: readonly WinState[]): Map<TabID, StackView> {
  const byID = new Map(wins.map(w => [w.id, w]));
  const views = new Map<TabID, StackView>();
  for (const group of stacks) {
    const open = group.map(id => byID.get(id)).filter((w): w is WinState => !!w && !w.minimized);
    if (open.length < 2) continue;
    const active = open.reduce((a, b) => a.z >= b.z ? a : b).id;
    const view = { active, tabs: open.map(w => w.id) };
    for (const w of open) views.set(w.id, view);
  }
  return views;
}

export function stepStack(view: StackView | undefined, direction: 1 | -1): TabID | undefined {
  if (!view) return;
  const { tabs, active } = view;
  return tabs[(tabs.indexOf(active) + direction + tabs.length) % tabs.length];
}

export function stackMinimum(tabs: readonly TabID[], minimum: (id: TabID) => { w: number; h: number },
  desktop: { w: number; h: number }) {
  const sizes = tabs.map(minimum);
  return {
    w: Math.min(desktop.w, Math.max(...sizes.map(size => size.w))),
    h: Math.min(desktop.h, Math.max(...sizes.map(size => size.h)) + (tabs.length > 1 ? STACK_BAR_HEIGHT : 0)),
  };
}

/** Keep the target's geometry when joining. Only copy rectangle fields; a source
 * WinState also carries its own identity, layer and visibility. */
export function stackRect(anchor: WindowRect, minimum: { w: number; h: number }, desktop: { w: number; h: number }): WindowRect {
  const w = Math.min(desktop.w, Math.max(anchor.w, minimum.w));
  const h = Math.min(desktop.h, Math.max(anchor.h, minimum.h));
  const x = Math.max(0, Math.min(anchor.x, desktop.w - w));
  const y = Math.max(0, Math.min(anchor.y, desktop.h - h));
  return { x, y, w, h };
}

export function placeStack(wins: readonly WinState[], ids: readonly TabID[], rect: WindowRect): WinState[] {
  const { x, y, w, h } = rect;
  return wins.map(win => ids.includes(win.id) ? { ...win, x, y, w, h } : win);
}

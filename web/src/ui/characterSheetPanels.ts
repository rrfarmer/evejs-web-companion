// CharacterSheetWindow._OpenPanel selects a panel and preserves the sheet's expansion preference.
import { writable } from "svelte/store";

/** The sheet's panels the page has, by its names for them. */
export type SheetPanel = "home" | "memberships" | "implants" | "jumpClones" | "attributes" | "bio" | "decorations" | "expert" | "employment" | "skills" | "standings";

/** The panel last asked for, until the sheet has taken it. */
export const sheetPanelRequest = writable<SheetPanel | null>(null);

/** The panel the open sheet shows (GetActivePanelIDs), null where the sheet is not open. */
export const sheetActivePanel = writable<SheetPanel | null>(null);

/** Ask for a panel of the sheet (the window itself is opened by whoever asks). */
export function requestSheetPanel(panel: SheetPanel): void {
  sheetPanelRequest.set(panel);
}

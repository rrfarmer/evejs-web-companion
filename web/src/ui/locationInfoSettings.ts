/**
 * The location info panel's two character settings (locationInfoConst.py: SYSTEM_INFO_SHOW_NEAREST_SETTING =
 * CharSettingBool('SystemInfoShowNearest', True), SYSTEM_INFO_SHOW_SOVEREIGNTY = CharSettingBool('SystemInfoShowSovereignty',
 * True)): toggled from ListSurroundingsBtn's menu (the Map Browser's level buttons), read by the panel
 * (infoPanelLocationInfo.py UpdateNearestOrStationLocationInfo / UpdateSOVLocationInfo), which redraws on a change
 * (their on_change). Kept per character in localStorage; a change bumps `locationInfoSettingsChanged`.
 */
import { writable } from "svelte/store";

export type LocationInfoSetting = "SystemInfoShowNearest" | "SystemInfoShowSovereignty";

export const locationInfoSettingsChanged = writable(0);

function key(characterID: number | null | undefined, name: LocationInfoSetting): string {
  return `companion.char.${characterID ?? "local"}.${name}`;
}

/** The setting's value (on by default, and where it cannot be read). */
export function locationInfoSetting(characterID: number | null | undefined, name: LocationInfoSetting): boolean {
  try { return localStorage.getItem(key(characterID, name)) !== "0"; } catch { return true; }
}

export function setLocationInfoSetting(characterID: number | null | undefined, name: LocationInfoSetting, on: boolean): void {
  try { localStorage.setItem(key(characterID, name), on ? "1" : "0"); } catch { /* not kept past this page */ }
  locationInfoSettingsChanged.update((n) => n + 1);
}

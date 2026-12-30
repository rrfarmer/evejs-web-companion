// invWindow.Inventory's window-level settings as signals the window and its header menu share: the sidebar
// (_is_tree_expanded_setting, 'UI/Inventory/ShowSidebar', shown by default), the window's compact mode
// (CompactModeWindowAction: the search field in the header, the top action container gone, the view modes as the
// menu's radio buttons), and the quick filter and view mode the header's search and the menu's radios write.

import { createSignal } from "../store/signals.ts";

const read = (key: string, fallback: boolean): boolean => {
  try { const v = globalThis.localStorage?.getItem(key); return v === "1" ? true : v === "0" ? false : fallback; } catch { return fallback; }
};
const keep = (key: string, on: boolean): void => {
  try { globalThis.localStorage?.setItem(key, on ? "1" : "0"); } catch { /* lasts the page */ }
};

/** Each inventory header acts on its own window. The primary inventory keeps
 * the existing preferences. A separate ActiveShipCargo window owns a different
 * sidebar, compact setting, current search and view selector. */
export function inventoryControls(id: string) {
  const prefix = "companion.ui.inventory." + (id ? id + "." : "");
  const sidebar = createSignal(read(prefix + "sidebar", true));
  const compact = createSignal(read(prefix + "compact", false));
  const filter = createSignal("");
  const viewMode = createSignal<"icons" | "details" | "list" | null>(null);
  return {
    sidebar, compact, filter, viewMode,
    setSidebar(on: boolean) { keep(prefix + "sidebar", on); sidebar.set(on); },
    setCompact(on: boolean) { keep(prefix + "compact", on); compact.set(on); },
  };
}
export const primaryControls = inventoryControls("");
export const invSidebar = primaryControls.sidebar;

/** InventorySecondary.ActiveShipCargo has the ship as its root. Temporary
 * locations (opened wrecks and cans) also appear in the reduced tree. */
export function inventoryTree(bay: string | null, container: boolean, alwaysFull: boolean) {
  if (container || (bay && bay !== "cargo")) return null;
  return {
    window: bay === "cargo" ? "activeShip" as const : "primary" as const,
    full: !bay || alwaysFull,
  };
}

/** invSettings.keep_inv_quick_filter_setting (UserSettingBool keepInvQuickFilterInput, False): the quick filter kept when
 * another container is shown (else Container.SetInvCont clears it). */
export const invKeepFilter = createSignal<boolean>(read("companion.ui.inventory.keepQuickFilter", false));
export function setInvKeepFilter(on: boolean): void { keep("companion.ui.inventory.keepQuickFilter", on); invKeepFilter.set(on); }

/** invSettings.always_open_secondary_inventory_setting (UserSettingBool openSecondaryInv, False): a double-click on a
 * container's tree entry opens it in a window of its own (OnTreeViewDblClick: TreeDataInv.OpenNewWindow, else the
 * entry's children toggled). */
export const invAlwaysSeparate = createSignal<boolean>(read("companion.ui.inventory.openSecondary", false));
export function setInvAlwaysSeparate(on: boolean): void { keep("companion.ui.inventory.openSecondary", on); invAlwaysSeparate.set(on); }

/** When enabled, the active ship window includes station or grid roots and the PLEX Vault. */
export const invFullTree = createSignal<boolean>(read("companion.ui.inventory.alwaysShowFullTree", false));
export function setInvFullTree(on: boolean): void { keep("companion.ui.inventory.alwaysShowFullTree", on); invFullTree.set(on); }

/** invSettings.show_training_details (CharSettingBool show_training_details, True): offered to an omega clone only
 * (is_omega_with_grace_period); ShouldShowTrainingDetails gates an item tooltip's training time and skill action. */
export const invTrainingDetails = createSignal<boolean>(read("companion.ui.inventory.showTrainingDetails", true));
export function setInvTrainingDetails(on: boolean): void { keep("companion.ui.inventory.showTrainingDetails", on); invTrainingDetails.set(on); }

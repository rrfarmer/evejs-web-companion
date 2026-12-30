// One grid item can expose more than one temporary inventory. The window
// and tree must agree on both its item ID and the service the pilot opened.
import { get, writable } from "svelte/store";
import type { StorageOffer } from "../store/types.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";

export const BAY_LOCATION_LABEL = "UI/Inventory/BayAndLocationName";

export function sharedBayName(bay: StorageOffer, host: string, templates: Readonly<Record<string, string | null>>) {
  const fleet = bay.kind === "fleet";
  const key = fleet ? "UI/Ship/FleetHangar" : "UI/Ship/ShipMaintenanceBay";
  const service = plainText(templates[key] ?? "").trim() || (fleet ? "Fleet Hangar" : "Ship Maintenance Bay");
  const template = templates[BAY_LOCATION_LABEL];
  const title = template && host && plainText(formatTemplate(template,
    { bayName: host, locationName: service }, { nameOf: () => "" })).trim();
  return { host, service, title: title || (host ? `${host} – ${service}` : service) };
}

export interface TempInventory {
  readonly itemID: number;
  readonly key: string;
  readonly sharedBay?: StorageOffer;
}

export function tempKey(itemID: number, bay?: StorageOffer): string {
  return bay ? `temp:${itemID}:${bay.kind}` : `temp:${itemID}`;
}

export const tempInvLocations = writable<readonly TempInventory[]>([]);

/** The most recent grid read belongs to just one tree. Closing another window
 * or following its selection must never discard the grid read. */
export const treeShownContainer = writable<{ key: string; itemID: number; window: "primary" | "activeShip" } | null>(null);

// A closed read (including a revoked grant) must not leave a tree displaying
// a loading placeholder. Remember the grid entry so it can be opened again.
export function reconcileTreeRead(open: { itemID: number; sharedBay?: StorageOffer } | null): void {
  const shown = get(treeShownContainer);
  if (shown && (!open || shown.key !== tempKey(open.itemID, open.sharedBay))) treeShownContainer.set(null);
}

export function addTempInvLocation(itemID: number, sharedBay?: StorageOffer): void {
  const entry = { itemID, key: tempKey(itemID, sharedBay), ...(sharedBay ? { sharedBay } : {}) };
  tempInvLocations.update(items => items.some(item => item.key === entry.key)
    ? items.map(item => item.key === entry.key ? entry : item) : [...items, entry]);
}

export function removeTempInvLocation(key: string): void {
  tempInvLocations.update(items => items.filter(item => item.key !== key));
}

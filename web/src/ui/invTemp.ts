// inventorySvc's temporary inventory locations (AddTemporaryInvLocation): a can or a wreck opened in space
// (menusvc._OpenCargo, for a thing with no cargo bay component of its own) stays a root entry of the inventory windows'
// trees (invWindow.ProcessTempInvLocationAdded, after the ship's own) until its remove button takes it away
// (RemoveTemporaryInvLocation byUser) or it leaves the grid.
import { writable } from "svelte/store";

export const tempInvLocations = writable<readonly number[]>([]);

/** The most recent grid read belongs to just one tree. Closing another window
 * or following its selection must never discard the grid read. */
export const treeShownContainer = writable<{ itemID: number; window: "primary" | "activeShip" } | null>(null);

export function addTempInvLocation(itemID: number): void {
  tempInvLocations.update((ids) => (ids.includes(itemID) ? ids : [...ids, itemID]));
}

export function removeTempInvLocation(itemID: number): void {
  tempInvLocations.update((ids) => ids.filter((id) => id !== itemID));
}

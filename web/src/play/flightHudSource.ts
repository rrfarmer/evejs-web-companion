import type { FittingState, SpaceShipStatus, TargetingState } from "../store/types.ts";

/** A ship change can reach the grid, flight status, fit and periodic space
 * snapshot on four different frames. Never combine two hulls on one dial. */
export function flightHudSource<
  Fit extends { readonly activeShipID: number | null },
  Ship extends { readonly itemID: number },
>(gridID: number | null, flightID: number | null | undefined, fitting: Fit, snapshot: Ship | null | undefined) {
  if (!gridID || flightID !== gridID) return { fit: null, ship: null };
  // A previous snapshot can still have the old bank membership, charge and
  // heat. Wait for it to catch up before showing a partly grouped rack.
  if (snapshot && snapshot.itemID !== gridID) return { fit: null, ship: null };
  return { fit: fitting.activeShipID === gridID ? fitting : null, ship: snapshot ?? null };
}

/** The game port can announce the new ship before the rendered grid switches.
 * Draw the grid currently on screen, but stop control of a departed hull. */
export function commandFit<T extends { readonly activeShipID: number | null }>(
  fit: T | null, announcedID: number | null | undefined,
) {
  return announcedID && fit?.activeShipID === announcedID ? fit : null;
}

type RackSource = {
  fit: Pick<FittingState, "activeShipID" | "slots" | "reloads"> | null;
  ship: Pick<SpaceShipStatus, "itemID" | "activeModuleIDs" | "overloadedModuleIDs" | "weaponBanks"> | null;
};
type Effects = Pick<TargetingState, "moduleCycles" | "moduleStops">;

/** Confirmed changes should light or clear a legacy button on the first
 * frame. New positions or capacitor values alone need no rack rebuild.
 * Slot and timer maps are immutable. Space snapshots re-decode their ID lists. */
export function watchRack() {
  let last: RackSource | undefined;
  let effects: Effects | undefined;
  return (source: RackSource, next: Effects): boolean => {
    const { fit, ship } = source;
    const prev = last?.ship;
    const changed = !last || fit?.activeShipID !== last.fit?.activeShipID ||
      fit?.slots !== last.fit?.slots || fit?.reloads !== last.fit?.reloads ||
      next.moduleCycles !== effects?.moduleCycles || next.moduleStops !== effects?.moduleStops ||
      ship !== prev && (ship?.itemID !== prev?.itemID ||
        ship?.activeModuleIDs?.join() !== prev?.activeModuleIDs?.join() ||
        ship?.overloadedModuleIDs?.join() !== prev?.overloadedModuleIDs?.join() ||
        JSON.stringify(ship?.weaponBanks) !== JSON.stringify(prev?.weaponBanks));
    last = source;
    effects = next;
    return changed;
  };
}

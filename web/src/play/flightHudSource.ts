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

/** scannerUtil and MapViewSolarSystem.ConstructScanPanels. Each pilot
 * chooses where the scanner opens and can resize the map's right panel. */
export interface ScannerDock {
  embedded: boolean;
  width: number;
  fraction: number;
}

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const pilotKey = (pilot: number) => "companion.play.mapDirectionPanel." + pilot;
type Settings = Pick<Storage, "getItem" | "setItem">;

function normalize(data?: Partial<ScannerDock> | null): ScannerDock {
  const { embedded, width, fraction } = data ?? {};
  return {
    embedded: embedded !== false,
    width: typeof width === "number" && Number.isFinite(width) ? clamp(Math.round(width), 362, 600) : 362,
    fraction: typeof fraction === "number" && Number.isFinite(fraction) ? clamp(fraction, 0.32, 1) : 0.5,
  };
}

export function readScannerDock(pilot: number | null, storage?: Settings): ScannerDock {
  if (pilot) {
    try { return normalize(JSON.parse((storage ?? localStorage).getItem(pilotKey(pilot)) ?? "null")); }
    catch { /* use the original defaults */ }
  }
  return normalize();
}

export function saveScannerDock(pilot: number | null, state: ScannerDock, storage?: Settings): void {
  if (pilot) {
    try { (storage ?? localStorage).setItem(pilotKey(pilot), JSON.stringify(normalize(state))); }
    catch { /* the current view keeps its settings */ }
  }
}

export function scannerPanelSize(dock: ScannerDock, mapWidth: number, mapHeight: number) {
  // A map can be much smaller than the combined preferred sizes. Keep
  // the map reachable and the Scan button visible without saving the clamp.
  const preferred = normalize(dock);
  const available = Math.max(0, mapHeight - 34);
  return {
    width: Math.min(preferred.width, Math.max(0, mapWidth - 96)),
    height: Math.min(available, Math.max(192, Math.round(available * preferred.fraction))),
  };
}

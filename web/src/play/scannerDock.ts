/** scannerUtil and MapViewSolarSystem.ConstructScanPanels. Each pilot
 * chooses where the scanner opens and can resize the map's right panel. */
export interface ScannerDock {
  embedded: boolean;
  probeEmbedded: boolean;
  directionalOpen: boolean;
  probeOpen: boolean;
  width: number;
  fraction: number;
}

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const pilotKey = (pilot: number) => "companion.play.mapDirectionPanel." + pilot;
type Settings = Pick<Storage, "getItem" | "setItem">;

function normalize(data?: Partial<ScannerDock> | null): ScannerDock {
  const { embedded, width, fraction, probeEmbedded, directionalOpen, probeOpen } = data ?? {};
  return {
    embedded: embedded !== false,
    probeEmbedded: probeEmbedded !== false,
    directionalOpen: embedded !== false && directionalOpen === true,
    probeOpen: probeEmbedded !== false && probeOpen === true,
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

export type ScannerKind = "probe" | "directional";

/** The top panel is probes when both palettes are open. Keep both control
 * strips within reach, including on a short desktop. A short map never
 * overwrites the split ratio saved on a larger one. */
export function scannerSplitSize(dock: ScannerDock, mapWidth: number, mapHeight: number) {
  const { width } = scannerPanelSize(dock, mapWidth, mapHeight);
  const available = Math.max(0, mapHeight - 34);
  const gap = Math.min(4, available);
  const usable = available - gap;
  const lowerMin = Math.min(192, Math.round(usable * 0.5));
  const upperMin = Math.min(192, usable - lowerMin);
  const requested = Math.round(available * Math.min(0.8, normalize(dock).fraction));
  const height = clamp(requested, upperMin, usable - lowerMin);
  return { width, height, lower: usable - height, gap };
}

export function scannerShortcutTarget(probe: boolean, directional: boolean, insideDirectional: boolean): ScannerKind | null {
  if (probe && (!directional || !insideDirectional)) return "probe";
  return directional ? "directional" : null;
}

export type PanelAction = "open" | "close" | "float";

/** Closing the whole map leaves these bits intact for the next F9.
 * Closing one panel or opening it in a window changes only that panel. */
export function setScannerPanel(layout: ScannerDock, kind: ScannerKind, action: PanelAction): void {
  const embedded = kind === "probe" ? "probeEmbedded" : "embedded";
  const open = kind === "probe" ? "probeOpen" : "directionalOpen";
  layout[embedded] = action !== "float";
  layout[open] = action === "open";
}

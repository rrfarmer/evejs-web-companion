import type { ResultRow } from "../bridge/probeResults.ts";

// ScanResultNew.GetColumns / GetFixedColumns / GetColumnsMinSize / GetColumnsDefaultSize.
// Group fills the space between Name and the right-aligned signal or Warp To.
export const PROBE_COLUMNS = [
  { key: "icon", own: "Result icon", fixed: 16 },
  { key: "distance", own: "Distance", min: 50, def: 70 },
  { key: "id", own: "ID", min: 30, def: 60 },
  { key: "name", own: "Name", min: 70, def: 100 },
  { key: "group", own: "Group", min: 70 },
  { key: "signalStrength", own: "Signal Strength", fixed: 60 },
] as const;
type Column = typeof PROBE_COLUMNS[number];
export type Resizable = Extract<Column, { def: number }>;
type WidthKey = Resizable["key"];
type Widths = Partial<Record<WidthKey, number>>;
export interface ProbeSort {
  readonly column: Column["key"];
  readonly ascending: boolean;
}
export interface ProbeLayout {
  readonly sort: ProbeSort;
  readonly widths: Widths;
  readonly preferred?: { key: WidthKey; panel: number };
}
const DEFAULT_SORT: ProbeSort = { column: "id", ascending: true };
const adjustable = PROBE_COLUMNS.filter((c): c is Resizable => "def" in c);
const reserved = PROBE_COLUMNS[0].fixed + PROBE_COLUMNS[4].min + PROBE_COLUMNS[5].fixed;
export const MIN_RESULT_WIDTH = adjustable.reduce((sum, col) => sum + col.min, reserved);

export function nextProbeSort(current: ProbeSort, column: ProbeSort["column"]): ProbeSort {
  // ScrollColumnHeader.SetActiveColumn carries direction across columns.
  return { column, ascending: current.column === column ? !current.ascending : current.ascending };
}

// ScanResults.get_sorted_results uses raw metre distances and caps certainty at one,
// even on a resolved point where the Warp button replaces the percentage.
export function sortedProbeRows(rows: readonly ResultRow[], sort: ProbeSort): ResultRow[] {
  function value(row: ResultRow): number | string {
    switch (sort.column) {
      case "signalStrength": return Math.min(1, row.certainty);
      case "distance": return row.distance ?? -1;
      default: return row[sort.column];
    }
  }
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    return x === y ? 0 : (x < y) === sort.ascending ? -1 : 1;
  });
}

function bounded(col: Resizable, width: number): number {
  return Math.max(col.min, Math.min(1600, Math.round(width)));
}

// Give the last dragged edge priority at its original size. When docking
// into a smaller panel, reduce Name first to preserve readable IDs and ranges.
export function fitProbeColumns(layout: ProbeLayout, available: number): Record<WidthKey, number> {
  const widths = { distance: PROBE_COLUMNS[1].def, id: PROBE_COLUMNS[2].def, name: PROBE_COLUMNS[3].def, ...layout.widths };
  let excess = reserved + widths.distance + widths.id + widths.name - Math.max(MIN_RESULT_WIDTH, Math.floor(available));
  if (excess <= 0) return widths;
  const keep = layout.preferred && Math.floor(available) >= layout.preferred.panel ? layout.preferred.key : null;
  const order = [PROBE_COLUMNS[3], PROBE_COLUMNS[1], PROBE_COLUMNS[2]];
  if (keep) order.push(...order.splice(order.findIndex(c => c.key === keep), 1));
  for (const col of order) {
    const take = Math.min(excess, widths[col.key] - col.min);
    widths[col.key] -= take;
    excess -= take;
    if (!excess) break;
  }
  return widths;
}

export function resizeProbeColumn(layout: ProbeLayout, col: Resizable, requested: number | null, available: number): ProbeLayout {
  const widths = { ...layout.widths };
  if (requested !== null && !Number.isFinite(requested)) return layout;
  if (requested === null) {
    delete widths[col.key];
    return { sort: layout.sort, widths, preferred: layout.preferred?.key === col.key ? undefined : layout.preferred };
  }
  // A drag past the opposite edge should not create an offscreen width on undock.
  const limit = Math.max(0, Math.floor(available) - MIN_RESULT_WIDTH) + col.min;
  widths[col.key] = bounded(col, Math.min(requested, limit));
  return { sort: layout.sort, widths, preferred: { key: col.key, panel: Math.floor(available) } };
}

const scrollID = "probescannerwindow_resultScrollList";
const storageKey = (pilot: number) => `companion.play.${pilot}.${scrollID}`;

export function loadProbeLayout(pilot: number | null, storage?: Pick<Storage, "getItem">): ProbeLayout {
  const initial = { widths: {}, sort: DEFAULT_SORT };
  if (!pilot) return initial;
  try {
    storage ??= globalThis.localStorage;
    const raw = storage.getItem(storageKey(pilot));
    const saved = raw === null
      ? { widths: JSON.parse(storage.getItem(`companion.ui.columnWidths.${scrollID}`) ?? "null") }
      : JSON.parse(raw);
    const widths: Widths = {};
    for (const col of adjustable) {
      const width = saved?.widths?.[col.key];
      if (Number.isFinite(width)) widths[col.key] = bounded(col, width);
    }
    const sort = saved?.sort;
    const key = adjustable.find(c => c.key === saved?.preferred?.key)?.key;
    const panel = saved?.preferred?.panel;
    return { widths,
      preferred: key && widths[key] !== undefined && Number.isFinite(panel) && panel > 0 ? { key, panel } : undefined,
      sort: typeof sort?.ascending === "boolean" && PROBE_COLUMNS.some(c => c.key === sort.column)
        ? { column: sort.column, ascending: sort.ascending } : DEFAULT_SORT,
    };
  } catch { return initial; }
}

export function saveProbeLayout(pilot: number | null, layout: ProbeLayout, storage?: Pick<Storage, "setItem">): void {
  if (!pilot) return;
  try { (storage ?? globalThis.localStorage).setItem(storageKey(pilot), JSON.stringify(layout)); } catch { /* session only */ }
}

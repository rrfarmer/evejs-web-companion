import { isListValue, readDictEntry, readDictPairs, readKeyVal, unwrapLong, type JsonValue } from "./wire.ts";

export const MAP_COLOR_MODES = {
  empire: { label: "UI/Map/MapPallet/cbStarsByEmpireFactions", fallback: "Empire Factions", group: null },
  // MapFilterSecurityStatus (STARMODE_SECURITY): every known system by its security, from the static map
  security: { label: "UI/Map/MapPallet/cbStarsSecurity", fallback: "Security Status", group: null },
  // MapFilterRegion (STARMODE_REGION): every known system in its region's color
  region: { label: "UI/Map/MapPallet/cbStarsRegion", fallback: "Region", group: null },
  // MapFilterAvoidance (STARMODE_AVOIDANCE): the pilot's own avoidance list, its constellations and regions as systems
  avoidance: { label: "UI/Map/MapPallet/cbStarsAdvoidance", fallback: "Avoidance Systems", group: null },
  // MapFilterStationCount (STARMODE_STATIONCOUNT): map.GetStationCount as a heatmap
  stationcount: { label: "UI/Map/MapPallet/cbStarsStationCount", fallback: "Station Count", group: null },
  ore: { label: "UI/Map/MapPallet/cbOreAnomalies", fallback: "Ore Anomalies", group: "mining" },
  phased: { label: "UI/Map/MapPallet/PhasedFields", fallback: "Phased Fields", group: "mining" },
  convoys: { label: "UI/Map/StarModeHandler/VanguardNemesisConvoys", fallback: "Vanguard Nemesis Convoys", group: "npc" },
} as const;
export type StarMapColorMode = keyof typeof MAP_COLOR_MODES;
export type StarMapActivityMode = Exclude<StarMapColorMode, "empire" | "security" | "region">;
/** The color modes drawn from the static map alone: nothing is read for them. */
export const STATIC_MAP_COLOR_MODES: ReadonlySet<StarMapColorMode> = new Set(["empire", "security", "region"]);

/**
 * BaseMapFilterHeatmap._PrepareStandardColorData with its defaults (minAmount 1, maxAmount 100, the data set's own
 * range when use_data_set_min_max_values, linear scaling, COLOR_RANGE_SUNSET): each row's star size factor
 * (filter_utils.GetStarSizeByDataValue: 2 x (STAR_SIZE_FACTOR_BASE 0.2 + x x (STAR_SIZE_FACTOR_MAX 1 - 0.2)), the
 * amount clamped to [min, 1.5 max]) and color, the curve #FFB837 to #FF0000 at (amount - min) / max(1, max - min),
 * or the range's max color above a max below the data's own.
 */
export function heatmapRows(rows: readonly StarMapActivity[]): { min: number; max: number; entries: Map<number, { size: number; rgb: [number, number, number] }> } {
  const entries = new Map<number, { size: number; rgb: [number, number, number] }>();
  if (!rows.length) return { min: 0, max: 0, entries };
  const amounts = rows.map((row) => row.count);
  const absMin = Math.min(...amounts), absMax = Math.max(...amounts);
  const min = Math.max(1, absMin), max = Math.min(100, absMax);
  const low: [number, number, number] = [1, 0xb8 / 255, 0x37 / 255], high: [number, number, number] = [1, 0, 0];
  const maxColor: [number, number, number] = [0x5c / 255, 0x11 / 255, 0x12 / 255];
  for (const row of rows) {
    const clamped = Math.max(min, Math.min(max * 1.5, row.count));
    const range = max - min;
    const size = range ? 2 * (0.2 + ((clamped - min) / range) * 0.8) : 2 * 0.5;
    let rgb: [number, number, number];
    if (row.count > max && max !== absMax) rgb = maxColor;
    else {
      const t = Math.max(0, Math.min(1, max !== 0 ? (row.count - min) / Math.max(1, max - min) : 0));
      rgb = [low[0] + (high[0] - low[0]) * t, low[1] + (high[1] - low[1]) * t, low[2] + (high[2] - low[2]) * t];
    }
    entries.set(row.systemID, { size, rgb });
  }
  return { min, max, entries };
}

export interface StarMapActivity {
  readonly systemID: number;
  readonly count: number;
  /** Null for a projected count. Exact sites keep their dungeon-name message IDs. */
  readonly dungeonNameIDs?: readonly number[] | null;
}

const number = (value: unknown) => Number(unwrapLong(value as JsonValue) ?? 0n);
const system = (id: number) => Number.isSafeInteger(id) && id >= 30000000 && id < 40000000;
const list = (value: JsonValue): readonly JsonValue[] | null => isListValue(value) ? value.items : Array.isArray(value) ? value : null;

/** The installed client's precise lists replace projected counts, including an empty list. */
export function oreActivities(counts: JsonValue, known: JsonValue, here: number | null): StarMapActivity[] {
  const data = new Map<number, StarMapActivity>();
  for (const [id, value] of readDictPairs(counts)) {
    const systemID = number(id), count = number(value);
    if (system(systemID) && count > 0 && Number.isSafeInteger(count)) data.set(systemID, { systemID, count, dungeonNameIDs: null });
  }
  // BaseCosmicAnomalyTracker inserts an empty list for the pilot's system
  // when the precise reply omits it.
  if (here !== null) data.delete(here);
  for (const [id, value] of readDictPairs(known)) {
    const systemID = number(id);
    if (!system(systemID)) continue;
    const sites = list(value);
    const count = sites?.length ?? number(value);
    if (count <= 0 || !Number.isSafeInteger(count)) { data.delete(systemID); continue; }
    data.set(systemID, { systemID, count, dungeonNameIDs: sites ? sites.map(site => number(readKeyVal(site, "dungeonNameID"))).filter(id => id > 0) : null });
  }
  return [...data.values()];
}

/** TaleMgr already filters active tales by template. Count each active tale by its system. */
export function convoyActivities(replies: readonly JsonValue[]): StarMapActivity[] {
  const counts = new Map<number, number>();
  const seen = new Set<number>();
  for (const reply of replies) {
    for (const tale of list(reply) ?? []) {
      const id = number(readDictEntry(tale, "tale_id"));
      const systemID = number(readDictEntry(tale, "solar_system_id"));
      if (!system(systemID) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      counts.set(systemID, (counts.get(systemID) ?? 0) + 1);
    }
  }
  return [...counts].map(([systemID, count]) => ({ systemID, count }));
}

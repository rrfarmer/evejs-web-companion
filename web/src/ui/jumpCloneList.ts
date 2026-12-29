import type { JumpClone } from "../bridge/jumpClones.ts";

export type CloneLocation = "station" | "structure" | "ship" | "unknown";

export interface ClonePreferences {
  filter: "all" | "station" | "structure" | "ship";
  arrange: "location" | "name" | "implants";
  descending: boolean;
  expanded: number[];
}

export function clonePreferences(serialized: string | null): ClonePreferences {
  const defaults: ClonePreferences = { filter: "all", arrange: "location", descending: false, expanded: [] };
  if (!serialized) return defaults;
  try {
    const row = JSON.parse(serialized) as Partial<ClonePreferences>;
    return {
      filter: row.filter === "ship" || row.filter === "structure" || row.filter === "station" ? row.filter : "all",
      arrange: row.arrange === "name" || row.arrange === "implants" ? row.arrange : "location",
      descending: row.descending === true,
      expanded: Array.isArray(row.expanded) ? [...new Set(row.expanded.filter(id => Number.isSafeInteger(id) && id > 0))] : [],
    };
  } catch { return defaults; }
}

interface ListedClone {
  clone: JumpClone;
  kind: CloneLocation;
  location: string;
  name: string;
}

export function arrangeClones(rows: readonly ListedClone[], here: number | null, options: ClonePreferences): ListedClone[] {
  const byText = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase());
  return rows.filter(row => options.filter === "all" || options.filter === row.kind).sort((a, b) => {
    // The current location stays first in either direction.
    const nearby = Number(b.clone.locationID === here) - Number(a.clone.locationID === here);
    if (nearby) return nearby;
    const order = options.arrange === "name" ? byText(a.name, b.name) || byText(a.location, b.location)
      : options.arrange === "location" ? byText(a.location, b.location) || byText(a.name, b.name)
      : a.clone.implants.length - b.clone.implants.length || byText(a.location, b.location);
    return options.descending ? -order : order;
  });
}

export function cloneValue(types: readonly number[], prices: ReadonlyMap<number, number | null> | null): number | null {
  if (!types.length) return 0;
  const total = types.reduce((sum, id) => sum + Math.max(0, prices?.get(id) ?? 0), 0);
  return Number.isFinite(total) && total > 0 ? total : null;
}

export function jumpTimeLeft(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}h ${pad(Math.floor(seconds / 60) % 60)}m ${pad(seconds % 60)}s`;
}

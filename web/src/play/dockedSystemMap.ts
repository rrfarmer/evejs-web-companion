import type { SystemObjectRow } from "../app/api.ts";
import type { StructureMapEntry } from "../bridge/structures.ts";
import type { MapCelestial } from "./solarSystemMap.ts";

export interface DockedMarker extends MapCelestial {
  readonly orbitID: number | null;
  readonly source: SystemObjectRow | string;
}

/** GetSolarsystemItems merges local celestial rows with the structure directory.
 * ShowMyLocation uses the dock's actual position, even outside the marker filters. */
export function dockedSystemMap(
  systemID: number, dockID: number, objects: readonly SystemObjectRow[], structures: readonly StructureMapEntry[],
) {
  const byID = new Map<number, DockedMarker>();
  for (const row of objects) {
    if (!row.position || !row.position.every(Number.isFinite)) continue;
    const [x, y, z] = row.position;
    const station = row.itemID >= 60_000_000 && row.itemID < 64_000_000;
    byID.set(row.itemID, {
      itemID: row.itemID, typeID: row.typeID, groupID: row.groupID ?? (station ? 15 : null),
      categoryID: station ? 3 : 2, orbitID: row.orbitID, position: { x, y, z }, source: row,
    });
  }
  for (const row of structures) {
    if (row.solarSystemID !== systemID || ![row.x, row.y, row.z].every(Number.isFinite)) continue;
    byID.set(row.structureID, {
      itemID: row.structureID, typeID: row.typeID, groupID: row.groupID, categoryID: 65, orbitID: row.orbitID,
      position: { x: row.x, y: row.y, z: row.z }, source: row.itemName,
    });
  }
  const ego = byID.get(dockID)?.position ?? null;
  function distance(id: number): number | null {
    const point = byID.get(id)?.position;
    if (!ego || !point) return null;
    return Math.hypot(point.x - ego.x, point.y - ego.y, point.z - ego.z);
  }
  return { celestials: [...byID.values()], byID, ego, distance };
}

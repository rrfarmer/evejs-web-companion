import type { SystemObjectRow } from "../app/api.ts";
import { CUSTOMS_OFFICE_GROUP_ID } from "../bridge/customsWrites.ts";

export type OrbitRow = Pick<SystemObjectRow, "itemID" | "groupID" | "orbitID" | "orbitIndex" | "hasMiningBeacon">;

interface GridItem {
  readonly itemID: number;
  readonly groupID: number | null;
  readonly planetID?: number | null;
  readonly isMoribund?: boolean;
}

const MOON = 8;
const SKYHOOK = 4736;

/** The system map owns permanent orbits. The live grid owns the changing office and Skyhook at a planet. */
export function planetDestinations<T extends GridItem>(planetID: number, grid: readonly T[], map: readonly OrbitRow[] | null) {
  const orbital = (group: number) => grid.find(item =>
    item.groupID === group && item.planetID === planetID && !item.isMoribund);
  const moons = map?.flatMap(row => {
    if (row.groupID !== MOON || row.orbitID !== planetID || row.orbitIndex === null || row.orbitIndex <= 0) return [];
    const entity = grid.find(item => item.itemID === row.itemID && item.groupID === MOON);
    return [{ itemID: row.itemID, index: row.orbitIndex, entity }];
  }).sort((a, b) => a.index - b.index) ?? null;
  return { moons, office: orbital(CUSTOMS_OFFICE_GROUP_ID), skyhook: orbital(SKYHOOK) };
}

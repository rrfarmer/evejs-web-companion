import { isFlexStructure } from "./structureBrowserFilters.ts";
import { readKeyVal, unwrapBool, unwrapLong, unwrapText } from "./wire.ts";

export const BOARDING_DISTANCE = 6550;

export interface FlexSite {
  readonly id: number;
  readonly typeID: number;
  readonly name: string;
  readonly ownerID: number;
  readonly solarSystemID: number;
}

export interface FlexBoarding {
  readonly site: FlexSite;
  /** Null means the pilot boarded in a capsule. */
  readonly previousShipID: number | null;
}

// structures.const.OFFLINE_STATES and CelestialChecker.OfferBoardStructure.
// A missing state is STATE_UNKNOWN. This also excludes the anchoring timers.
const offline = new Set([0, 1, 2, 115, 116]);

export function canBoardFlex(typeID: number | null, state: unknown, distance: number): boolean {
  const value = Number(typeof state === "bigint" ? state : unwrapLong(state));
  return typeID !== null && isFlexStructure(typeID) && Number.isInteger(value) && value > 0 &&
    !offline.has(value) && distance >= 0 && distance <= BOARDING_DISTANCE;
}

export function decodeFlexSite(info: unknown, expectedID: number): FlexSite | null {
  const id = (key: string) => Number(unwrapLong(readKeyVal(info, key)));
  const structureID = id("structureID"), typeID = id("typeID"), ownerID = id("ownerID"), solarSystemID = id("solarSystemID");
  if (structureID !== expectedID || !isFlexStructure(typeID) || ![structureID, ownerID, solarSystemID].every(n => Number.isSafeInteger(n) && n > 0)
      || !unwrapBool(readKeyVal(info, "inSpace"))) return null;
  const name = unwrapText(readKeyVal(info, "itemName"));
  return { id: structureID, typeID, ownerID, solarSystemID, name: name || "FLEX structure" };
}

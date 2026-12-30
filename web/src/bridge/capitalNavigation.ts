import type { StarMapData } from "../app/api.ts";
import type { Ask } from "./ask.ts";
import type { FlightNow } from "./movementWrites.ts";
import { decodeCynoBeacons, type CynoBeaconStructure } from "./structures.ts";
import { isListValue } from "./wire.ts";

export const METRES_PER_LIGHT_YEAR = 9_460_000_000_000_000;
export const TITAN_GROUP = 30;
export interface JumpDrive {
  readonly range: number;
  readonly fuelID: number;
  readonly unitsPerLY: number;
}
export function jumpDrive(attributes?: Readonly<Record<number, number | null>> | null): JumpDrive | null {
  const range = attributes?.[867] ?? 0;
  const fuelID = attributes?.[866] ?? 0;
  const unitsPerLY = attributes?.[868] ?? 0;
  if (!Number.isSafeInteger(fuelID) || fuelID <= 0 || !Number.isFinite(range) || range <= 0 ||
      !Number.isFinite(unitsPerLY) || unitsPerLY <= 0) return null;
  return { range, fuelID, unitsPerLY };
}

const restrictedRegions = new Set([10000004, 10000017, 10000019, 10000070]);
export function eligibleJumpSystem(id: number, region: number, faction: number, security: number | null | undefined): boolean {
  return typeof security === "number" && Number.isFinite(security) && security < 0.45 &&
    faction !== 500026 && id !== 30100000 && !restrictedRegions.has(region) &&
    (region < 11000000 || region >= 12000000);
}

export interface JumpTarget {
  readonly id: number;
  readonly name: string;
  readonly security: number;
  readonly distance: number;
  readonly fuel: number;
  readonly withinRange: boolean;
  readonly beacon: CynoBeaconStructure | null;
}
type Star = StarMapData["systems"][number];

/** CapitalNav. The system tab is a range forecast. Only the directory can supply a jump destination. */
export function jumpTargets(universe: StarMapData, source: number, drive: JumpDrive,
  beacons: readonly CynoBeaconStructure[] | null): JumpTarget[] {
  const origin = universe.systems.find(star => star[0] === source);
  if (!origin) return [];
  const result: JumpTarget[] = [];
  function add(from: Star, to: Star, beacon: CynoBeaconStructure | null) {
    const [id, x, y, z, faction, region, , name, security] = to;
    if (id === source || security == null || !eligibleJumpSystem(id, region, faction, security)) return;
    // uix.GetLightYearDistance(..., False). Round only the displayed distance.
    const distance = Math.sqrt((x - from[1]) ** 2 + (y - from[2]) ** 2 + (z - from[3]) ** 2) / METRES_PER_LIGHT_YEAR;
    if (!Number.isFinite(distance) || distance <= 0 || (!beacon && distance > drive.range)) return;
    const fuel = Math.max(1, Math.floor(distance * drive.unitsPerLY));
    result.push({ id, name: name || String(id), security, distance, fuel, withinRange: distance <= drive.range, beacon });
  }
  if (beacons === null) {
    for (const star of universe.systems) add(origin, star, null);
  } else if (beacons.length) {
    const stars = new Map(universe.systems.map(star => [star[0], star]));
    for (const beacon of beacons) {
      const star = stars.get(beacon.solarSystemID);
      if (star) add(origin, star, beacon);
    }
  }
  return result;
}

export async function readCynoBeacons(ask: Ask): Promise<CynoBeaconStructure[]> {
  const result = await ask("structureDirectory", "GetMyAccessibleOnlineCynoBeaconStructures", []);
  if (!isListValue(result)) throw Error("The beacon directory did not return a list.");
  const rows = decodeCynoBeacons(result);
  if (rows.length !== result.items.length || rows.some(b => !validID(b.structureID) || !validID(b.typeID) || !validID(b.solarSystemID))) {
    throw Error("The beacon directory contains an incomplete entry.");
  }
  return rows;
}

/** The directory changes independently of the hull. Share reads for one minute per selected pilot. */
export function cynoDirectory(ask: Ask, now: () => number = Date.now) {
  let entry: { until: number; result: Promise<CynoBeaconStructure[]> } | null = null;
  return {
    clear() { entry = null; },
    read(force = false): Promise<readonly CynoBeaconStructure[]> {
      if (entry && (!force || entry.until === Infinity) && now() < entry.until) return entry.result;
      const result = readCynoBeacons(ask);
      entry = { until: Infinity, result };
      void result.then(() => {
        if (entry?.result === result) entry.until = now() + 60_000;
      }, () => {
        if (entry?.result === result) entry = null;
      });
      return result;
    },
  };
}

export type CynoMode = "jump" | "group" | "bridge";
const validID = (value: number) => Number.isSafeInteger(value) && value > 0;
export async function travelToBeacon(act: Ask, now: () => Promise<FlightNow>, shipID: number, source: number,
  beacon: CynoBeaconStructure, how: CynoMode): Promise<void> {
  if (!validID(beacon.structureID) || !validID(beacon.solarSystemID) || source === beacon.solarSystemID) {
    throw Error("Choose a beacon in another solar system.");
  }
  const flight = await now();
  if (!flight.inSpace || !flight.shipID || flight.structureID) throw Error("Undock to use a beacon.");
  if (flight.shipID !== shipID || flight.solarSystemID !== source) throw Error("Your ship or system changed. Choose a beacon again.");
  const method = how === "bridge" ? "CmdBridgeToStructureBeacon" : how === "group" ? "CmdGroupJumpToStructureBeacon" : "CmdJumpToStructureBeacon";
  await act("structureCynoBeaconMgr", method, [beacon.structureID, beacon.solarSystemID]);
}

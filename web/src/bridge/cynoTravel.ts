import type { FleetCenterState, FleetDeployableBeacon, FleetJumpBeacon } from "../store/types.ts";
import type { Ask } from "./ask.ts";
import type { CynoBeaconStructure } from "./structures.ts";
import { toMemberBeacon, type FlightNow } from "./movementWrites.ts";
import { travelToBeacon, type CynoMode } from "./capitalNavigation.ts";

export type CynoDestination =
  | { readonly kind: "member"; readonly fleetID: number; readonly characterID: number; readonly beacon: FleetJumpBeacon }
  | { readonly kind: "mobile"; readonly fleetID: number; readonly deployableID: number; readonly beacon: FleetDeployableBeacon }
  | { readonly kind: "structure"; readonly beacon: CynoBeaconStructure };

export interface CynoOrder {
  readonly source: number;
  readonly shipID: number;
  readonly how: CynoMode;
  readonly destination: CynoDestination;
}

const id = (value: number) => Number.isSafeInteger(value) && value > 0;

export function requireCynoSource(order: CynoOrder, flight: FlightNow | null): void {
  if (!flight?.inSpace || !flight.shipID || flight.structureID) throw Error("Undock in your ship to use a beacon.");
  if (flight.shipID !== order.shipID || flight.solarSystemID !== order.source || !id(order.shipID) || !id(order.source)) {
    throw Error("Your ship or system changed. Choose a beacon again.");
  }
  if (order.source === order.destination.beacon.solarSystemID || !id(order.destination.beacon.solarSystemID)) {
    throw Error("Choose a beacon in another solar system.");
  }
}

/** An open submenu and the transport queue can both outlive their original field. */
export function currentCynoDestination(fleet: FleetCenterState, destination: CynoDestination): boolean {
  if (destination.kind === "structure") return true;
  if (!id(destination.fleetID) || destination.fleetID !== fleet.authoritativeFleetID) return false;
  if (!id(destination.beacon.beaconID) || !id(destination.beacon.solarSystemID)) return false;
  if (destination.kind === "member" ? !id(destination.characterID) : !id(destination.deployableID) || !id(destination.beacon.ownerID)) return false;
  const active = destination.kind === "member" ? fleet.jumpBeacons?.[destination.characterID] : fleet.deployableBeacons?.[destination.deployableID];
  if (!active || active.solarSystemID !== destination.beacon.solarSystemID || active.beaconID !== destination.beacon.beaconID) return false;
  return destination.kind === "mobile" ? "ownerID" in active && destination.beacon.ownerID === active.ownerID
    : "typeID" in active && destination.beacon.typeID === active.typeID;
}

/** cynoTravelSvc. Only the module variant passes the field before the system. */
export async function sendCynoOrder(act: Ask, now: () => Promise<FlightNow>, order: CynoOrder): Promise<void> {
  const { shipID, source, how, destination } = order;
  if (destination.kind === "structure") return travelToBeacon(act, now, shipID, source, destination.beacon, how);
  const flight = await now();
  requireCynoSource(order, flight);
  if (destination.kind === "member") return toMemberBeacon(act, async () => flight, destination.characterID, destination.beacon, how);
  const { deployableID, beacon } = destination;
  if (!id(deployableID) || !id(beacon.beaconID) || !id(beacon.ownerID)) throw Error("The mobile beacon is unavailable.");
  const method = how === "jump" ? "CmdJumpToFleetDeployableBeacon" : how === "group" ? "CmdGroupJumpToFleetDeployableBeacon" : "CmdBridgeToFleetDeployableBeacon";
  await act("beyonce", method, [deployableID, beacon.solarSystemID, beacon.beaconID]);
}

import type { FleetCenterState, FleetPortal, FlightStatus } from "../store/types.ts";

export const THROUGH_PORTAL = "UI/Fleet/JumpThroughToSystem";

export interface PortalOrder {
  readonly characterID: number;
  readonly shipID: number;
  readonly portal: FleetPortal;
  readonly passengerShipID: number;
  readonly originID: number;
}

/** A portal belongs to the ship opening it. The field at the other end may
 * be on another pilot's ship. Keep these identities separate. */
export function fleetPortalOrder(fleet: FleetCenterState, flight: FlightStatus | null, shipID: number, characterID: number): PortalOrder | null {
  const portal = fleet.bridges?.[shipID];
  if (!portal || fleet.availability !== "ready" || !flight?.inSpace || !flight.shipID || !flight.solarSystemID ||
      flight.structureID || shipID === flight.shipID || flight.solarSystemID === portal.solarSystemID ||
      !fleet.fleet?.initState.value.members.some(m => Number(m.charID) === characterID)) return null;
  return { shipID, characterID, portal, passengerShipID: flight.shipID, originID: flight.solarSystemID };
}

/** celestialCheckers.OfferJumpFleetThroughToSystem uses surface distance,
 * with the same strict boundary as stargates. It doesn't approach for you. */
export function inPortalRange(warping: boolean, distance: number): boolean {
  return !warping && distance >= 0 && distance < 2500;
}

/** Even a new portal to the same beacon must be chosen again after a close. */
export function samePortalOrder(expected: PortalOrder, actual: PortalOrder | null): boolean {
  return !!actual && actual.portal === expected.portal && actual.characterID === expected.characterID &&
    actual.shipID === expected.shipID && actual.passengerShipID === expected.passengerShipID && actual.originID === expected.originID;
}

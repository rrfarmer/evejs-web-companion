import type { FlightStatus, SpaceSnapshot } from "../store/types.ts";
import type { BoundDogmaAllInfo } from "./boundDogma.ts";
import type { MemberBeacon } from "./movementWrites.ts";

const unavailable = { jump: false, bridge: false, group: false } as const;
type Offers = Readonly<Record<"jump" | "bridge" | "group", boolean>>;

/** sessionChecker.py. Check the active hull and modules still fitted to that hull. */
export function shipCynoOffers(flight: FlightStatus | null, dogma: BoundDogmaAllInfo | null,
  fittedAttributes?: Readonly<Record<number, number | null>> | null): Offers {
  if (!flight?.inSpace || !flight.solarSystemID || !flight.shipID || flight.structureID) return unavailable;
  if (flight.solarSystemID >= 31_000_000 && flight.solarSystemID < 32_000_000) return unavailable;
  const id = String(flight.shipID);
  const items = String(dogma?.activeShipID) === id ? dogma?.ships : undefined;
  const ship = items?.find(item => String(item.itemID) === id);
  const attribute = (key: number) => ship?.attributes.find(each => each.attributeID === key)?.value ?? fittedAttributes?.[key];
  if (!attribute(861)) return unavailable;
  const bridge = items?.some(item => item.categoryID === 7 && String(item.locationID) === id
    && item.attributes.some(each => each.attributeID === 3318 && Boolean(each.value)));
  return { jump: true, bridge: !!bridge, group: !!attribute(3321) };
}

export function fleetBeaconOffers(me: number | null, ownerID: number, flight: FlightStatus | null, snapshot: SpaceSnapshot | null,
  dogma: BoundDogmaAllInfo | null, beacon: MemberBeacon | null): Offers {
  // SlimItemFromCharID checks visibility even if the ball's geometry is unavailable.
  const visible = snapshot?.solarSystemID === flight?.solarSystemID && snapshot?.shipID === flight?.shipID
    && snapshot?.entities.some(entity => entity.characterID === ownerID);
  return ownerID === me || visible || !beacon ? unavailable : shipCynoOffers(flight, dogma);
}

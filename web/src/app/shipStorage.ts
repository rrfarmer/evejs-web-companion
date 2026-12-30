import type { ShipConfig } from "../bridge/shipConfig.ts";
import { isNpcCorporation } from "../bridge/standingsReads.ts";
import { distanceMeters, surfaceDistanceMeters } from "../space/overview.ts";
import type { FlightStatus, OnlineCharacterState, SpaceSnapshot } from "../store/types.ts";

export const STORE_VESSEL_LABEL = "UI/Inflight/POS/StoreVesselInSMA";
const CONFIGURE_DISTANCE = 5000;
const MAINTENANCE_ARRAY = 363;

export interface StorageOffer {
  readonly shipID: number;
  readonly pilotID: number;
  readonly systemID: number;
  readonly destinationID: number;
  readonly destinationTypeID: number;
  readonly ownerID: number;
  readonly kind: "ship" | "array";
}

export interface StorageScene {
  readonly pilot: OnlineCharacterState | null;
  readonly flight: FlightStatus | null;
  readonly snapshot: SpaceSnapshot | null;
  inFleetWith(ownerID: number): boolean;
}

export function sameStorageOffer(a: StorageOffer, b: StorageOffer | null): boolean {
  return !!b && a.pilotID === b.pilotID && a.shipID === b.shipID && a.systemID === b.systemID &&
    a.destinationID === b.destinationID && a.destinationTypeID === b.destinationTypeID &&
    a.kind === b.kind && a.ownerID === b.ownerID;
}

/** CelestialChecker.OfferStoreVessel and OfferStoreVesselInSMA. Only read
 * another hull's service settings for a possible fleet or corporate user. */
export function storageCandidate({ pilot, flight, snapshot, inFleetWith }: StorageScene, destinationID: number) {
  if (!pilot || !flight?.inSpace || flight.docked || flight.structureID === flight.shipID || !flight.shipID ||
      !flight.solarSystemID || !snapshot?.inSpace || snapshot.stateValid === false ||
      snapshot.shipID !== flight.shipID || snapshot.solarSystemID !== flight.solarSystemID ||
      flight.shipIsCapsule || flight.shipGroupID === 29 || destinationID === flight.shipID) return null;

  const active = snapshot.entities.find(e => e.isSelf && e.itemID === flight.shipID);
  const host = snapshot.entities.find(e => e.itemID === destinationID);
  if (!active || active.isMoribund || active.categoryID !== 6 || !active.groupID || active.groupID === 29 ||
      !host?.typeID || host.isSelf || host.isMoribund || !host.ownerID) return null;
  const base = {
    pilotID: pilot.characterID, shipID: flight.shipID, systemID: flight.solarSystemID,
    destinationID, destinationTypeID: host.typeID, ownerID: host.ownerID,
  };
  const own = host.ownerID === pilot.characterID;
  const nearby = active.geometryAvailable !== false && host.geometryAvailable !== false &&
    surfaceDistanceMeters(active.position, active.radius, host.position, host.radius) < CONFIGURE_DISTANCE;
  if (host.categoryID === 6) {
    const corp = !!pilot.corporationID && !isNpcCorporation(pilot.corporationID) && pilot.corporationID === host.corporationID;
    const fleet = inFleetWith(host.ownerID);
    if (!own && (!nearby || !(corp || fleet))) return null;
    return { offer: { ...base, kind: "ship" as const }, own, fleet, corp, tower: null };
  }

  if (host.groupID !== MAINTENANCE_ARRAY || host.isFree) return null;
  const alliance = pilot.allianceID;
  if (!own && host.ownerID !== pilot.corporationID &&
      !(alliance && (host.ownerID === alliance || host.allianceID === alliance))) return null;
  const offer = { ...base, kind: "array" as const };
  if (nearby) return { offer, tower: null };
  // Michelle checks center distance to the associated tower, not its surface.
  const tower = host.controlTowerID && snapshot.entities.find(e => e.itemID === host.controlTowerID);
  if (!tower || !tower.typeID || tower.isMoribund || tower.geometryAvailable === false || active.geometryAvailable === false) return null;
  return { offer, tower: { itemID: tower.itemID, typeID: tower.typeID, distance: distanceMeters(active.position, tower.position) } };
}

/** A menu or confirmation may outlive the originating ship, grid or grant. */
export async function storageOffer(read: () => StorageScene, destinationID: number,
  attribute: (typeID: number, attributeID: number) => Promise<number | undefined>,
  config: (shipID: number) => Promise<ShipConfig | null>): Promise<StorageOffer | null> {
  const current = () => storageCandidate(read(), destinationID);
  const first = current();
  if (!first) return null;
  const { offer } = first;
  if (offer.kind === "array") {
    if (!first.tower) return offer;
    const radius = await attribute(first.tower.typeID, 680);
    const now = current();
    if (!now || !sameStorageOffer(offer, now.offer)) return null;
    return !now.tower || (now.tower.itemID === first.tower.itemID && now.tower.typeID === first.tower.typeID &&
      radius != null && now.tower.distance < radius) ? offer : null;
  }
  if (!((await attribute(offer.destinationTypeID, 907) ?? 0) > 0)) return null;
  const candidate = current();
  if (!candidate || !sameStorageOffer(offer, candidate.offer)) return null;
  if (candidate.own) return offer;
  const access = await config(destinationID);
  const now = current();
  if (!access || !now || !sameStorageOffer(offer, now.offer)) return null;
  return (now.fleet && access.SMB_AllowFleetAccess) || (now.corp && access.SMB_AllowCorpAccess) ? offer : null;
}

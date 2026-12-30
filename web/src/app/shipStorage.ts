import type { Ask } from "../bridge/ask.ts";
import { decodeInventoryRowsChecked, type VolumeMap } from "../bridge/inventoryShip.ts";
import type { ShipConfig } from "../bridge/shipConfig.ts";
import { isNpcCorporation } from "../bridge/standingsReads.ts";
import { distanceMeters, surfaceDistanceMeters } from "../space/overview.ts";
import type { FlightStatus, OnlineCharacterState, OpenContainerState, SpaceEntity, SpaceSnapshot, StorageOffer } from "../store/types.ts";
export type { StorageOffer } from "../store/types.ts";

export const STORE_VESSEL_LABEL = "UI/Inflight/POS/StoreVesselInSMA";
export const SCOOP_VESSEL_LABEL = "UI/Inflight/POS/ScoopToShipMaintenanceBay";

/** OfferScoopToShipMaintenanceBay uses the active hull's service attribute.
 * Occupancy, ownership and space in the bay are decided by the ship service. */
export function canScoopVessel(
  target: Pick<SpaceEntity, "itemID" | "typeID" | "groupID" | "categoryID" | "isSelf" | "isMoribund"> | undefined,
  shipID: number, hasBay: number | null | undefined,
): boolean {
  return !!shipID && (hasBay ?? 0) > 0 && !!target?.itemID && !!target.typeID && target.itemID !== shipID &&
    !target.isSelf && !target.isMoribund && target.categoryID === 6 && !!target.groupID && target.groupID !== 29;
}

const CONFIGURE_DISTANCE = 5000;
const MAINTENANCE_ARRAY = 363;

export interface StorageMenu {
  readonly offer: StorageOffer;
  readonly open: boolean;
  readonly store: boolean;
}

/** ShipMaintenanceBay and POSShipMaintenanceArray list different flags.
 * Only actual assembled ships in this hold are eligible for handoff. */
export async function readMaintenanceBay(offer: StorageOffer, ask: Ask,
  volumes: (types: number[]) => Promise<VolumeMap>, size: (typeID: number) => Promise<number | undefined>): Promise<OpenContainerState> {
  const { destinationID: itemID, destinationTypeID: typeID } = offer;
  const flag = offer.kind === "ship" ? 90 : 0;
  const listed = decodeInventoryRowsChecked(await ask("invbroker", "List", [], { flag }, itemID));
  if (!listed) throw new Error("The ship maintenance bay could not be read.");
  const vessels = listed.filter(row => row.flagID === flag && row.locationID === itemID && row.categoryID === 6 && row.singleton);
  const [known, capacity] = await Promise.all([volumes(vessels.map(row => row.typeID)), offer.kind === "ship" ? size(typeID) : null]);
  const rows = vessels.map(row => ({ ...row, volume: known[row.typeID] ?? null }));
  const used = rows.reduce<number | null>((sum, row) => sum == null || row.volume == null ? null : sum + row.volume, 0);
  return {
    itemID, typeID, rows, maintenance: offer, error: null, hasCapacity: capacity != null,
    capacity: capacity != null && used != null ? { capacity, used } : null,
  };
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
export function storageCandidate({ pilot, flight, snapshot, inFleetWith }: StorageScene, destinationID: number, purpose: "open" | "store" = "store") {
  if (!pilot || !flight?.inSpace || flight.docked || flight.structureID === flight.shipID || !flight.shipID ||
      !flight.solarSystemID || !snapshot?.inSpace || snapshot.stateValid === false ||
      snapshot.shipID !== flight.shipID || snapshot.solarSystemID !== flight.solarSystemID ||
      destinationID === flight.shipID) return null;

  const active = snapshot.entities.find(e => e.isSelf && e.itemID === flight.shipID);
  const host = snapshot.entities.find(e => e.itemID === destinationID);
  if (!active || active.isMoribund || active.categoryID !== 6 || !active.groupID ||
      !host?.typeID || host.isSelf || host.isMoribund || !host.ownerID) return null;
  // A pod can open a bay and board its contents, but cannot be stored.
  if (purpose === "store" && (flight.shipIsCapsule || flight.shipGroupID === 29 || active.groupID === 29)) return null;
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
    if (!own && (!(corp || fleet) || (purpose === "store" && !nearby))) return null;
    return { offer: { ...base, kind: "ship" as const }, own, fleet, corp, tower: null };
  }

  if (host.groupID !== MAINTENANCE_ARRAY || host.isFree) return null;
  const alliance = pilot.allianceID;
  if (!own && host.ownerID !== pilot.corporationID &&
      !(alliance && (host.ownerID === alliance || host.allianceID === alliance))) return null;
  const offer = { ...base, kind: "array" as const };
  if (purpose === "store" && nearby) return { offer, tower: null };
  // Michelle checks center distance to the associated tower, not its surface.
  const tower = host.controlTowerID && snapshot.entities.find(e => e.itemID === host.controlTowerID);
  if (!tower || !tower.typeID || tower.isMoribund || tower.geometryAvailable === false || active.geometryAvailable === false) return null;
  return { offer, tower: { itemID: tower.itemID, typeID: tower.typeID, distance: distanceMeters(active.position, tower.position) } };
}

/** A menu or confirmation may outlive the originating ship, grid or grant. */
export async function storageOffer(read: () => StorageScene, destinationID: number,
  attribute: (typeID: number, attributeID: number) => Promise<number | undefined>,
  config: (shipID: number) => Promise<ShipConfig | null>, purpose: "open" | "store" = "store"): Promise<StorageOffer | null> {
  const current = () => storageCandidate(read(), destinationID, purpose);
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

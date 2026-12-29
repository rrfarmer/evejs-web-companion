import type { FleetCenterState, FlightStatus, SpaceSnapshot } from "../store/types.ts";

export type FleetWarpTarget =
  | { readonly kind: "item" | "char" | "bookmark" | "moonMiningPoint"; readonly id: number }
  | { readonly kind: "scan"; readonly id: string };

function groupForRole(role: number | null) {
  return role === 1 ? "fleet" : role === 2 ? "wing" : role === 3 ? "squad" : null;
}

export function fleetCommand(fleet: FleetCenterState, me: number | null) {
  if (!me || fleet.availability !== "ready" || fleet.authoritativeFleetID === null) return null;
  const mine = fleet.fleet?.initState.value.members.find(m => Number(m.charID) === me);
  const group = groupForRole(mine?.role ?? null);
  return group ? { group, fleetID: fleet.authoritativeFleetID } : null;
}

/** menusvc uses a character destination only for another member's piloted ship. */
export function spaceWarpMember(fleet: FleetCenterState, snapshot: SpaceSnapshot | null, itemID: number): number | null {
  if (fleet.availability !== "ready" || !snapshot?.inSpace) return null;
  const ship = snapshot.entities.find(e => e.itemID === itemID && !e.isSelf && e.categoryID === 6);
  const pilot = ship?.characterID;
  return pilot && fleet.fleet?.initState.value.members.some(m => Number(m.charID) === pilot) ? pilot : null;
}

/** FleetMemberChecker.GetDistanceToActiveShip585-598; destiny ClientBall::GetSurfaceDistance2102. */
export function fleetMemberSurfaceDistance(snapshot: SpaceSnapshot | null, characterID: number): number | null {
  const ship = snapshot?.ship;
  if (!snapshot?.inSpace || !ship || ship.itemID === null || ship.geometryAvailable === false) return null;
  const target = snapshot.entities.find(entity => entity.characterID === characterID && !entity.isSelf);
  if (!target || target.geometryAvailable === false) return null;
  const values = [ship.position.x, ship.position.y, ship.position.z, ship.radius, target.position.x, target.position.y, target.position.z, target.radius];
  if (!values.every(Number.isFinite)) return null;
  return Math.max(0, Math.hypot(target.position.x - ship.position.x, target.position.y - ship.position.y, target.position.z - ship.position.z) - ship.radius - target.radius);
}

/** Original .pyc oracle cdx974: zero, like None, uses sys.maxint; boss job does not grant a group warp. */
export function fleetWarpOffers(me: number | null, target: number, role: number | null, flight: FlightStatus | null, snapshot: SpaceSnapshot | null): {
  readonly warp: boolean; readonly group: "fleet" | "wing" | "squad" | null;
} {
  const inShip = Boolean(flight?.inSpace && flight.solarSystemID && flight.shipID && !flight.structureID);
  const samePark = snapshot?.solarSystemID === flight?.solarSystemID && snapshot?.shipID === flight?.shipID;
  const distance = samePark ? fleetMemberSurfaceDistance(snapshot, target) : null;
  const warp = target !== me && inShip && (!distance || distance > 150_000);
  return { warp, group: warp ? groupForRole(role) : null };
}

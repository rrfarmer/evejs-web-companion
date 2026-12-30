import type { ContextEntry } from "./contextMenu.ts";
import type { FlightStatus, SpaceSnapshot } from "../store/types.ts";

type Entries = readonly (ContextEntry | null)[];

// fleetUtil.GetFleetMemberMenuOptions takes only these actions from the
// visible ship. The fleet commands also work when the member is elsewhere.
const shipActions = new Set([
  "UI/Inflight/LockTarget", "UI/Inflight/ApproachObject", "UI/Inflight/OrbitObject",
  "UI/Inflight/Submenus/KeepAtRange", "UI/Fleet/JumpThroughToSystem",
]);

export function rosterShip(characterID: number, flight: FlightStatus | null, snapshot: SpaceSnapshot | null): number | null {
  if (!flight?.inSpace || !snapshot || snapshot.stateValid === false || snapshot.shipID !== flight.shipID ||
    snapshot.solarSystemID !== flight.solarSystemID) return null;
  return snapshot.entities.find(e => !e.isSelf && e.characterID === characterID)?.itemID ?? null;
}

export function fleetRosterMenu(pilot: ContextEntry, ship: Entries | null): Entries {
  const fleet = pilot.sub?.find(entry => entry?.path === "UI/Fleet/Fleet");
  if (!fleet?.sub) return [];
  const entries: (ContextEntry | null)[] = [];
  for (const entry of ship ?? []) if (entry?.path && shipActions.has(entry.path)) entries.push(entry);
  if (entries.length) entries.push(null);
  for (const entry of fleet.sub) {
    if (!entry && !entries.at(-1)) continue;
    if (!entry?.info && entry?.path !== "UI/Commands/ShowInfo") entries.push(entry);
  }
  if (entries.at(-1)) entries.push(null);
  entries.push({ ...pilot, sub: pilot.sub?.filter(entry => entry !== fleet) });
  return entries;
}

// Docked station-panel reads on the persistent browser-backed session
// (goal R2). Retail fires these when the docked UI loads
// (docs/retail-call-inventory.md Step 1):
//
//  - stationSvc.GetStationItemBits() -> (ownerID, itemID, operationID,
//    stationTypeID), the Row the docked station-services panel builds
//    (eve/client/script/ui/station/base.py:575).
//  - station.GetGuests() -> [[charID, corp, alliance, warFaction], ...] (a list
//    of lists on Tranquility; a tuple in the list is read the same)
//    for the guest panel (station/base.py:103).
//
// (The map's stations, map.GetStationInfo, are not asked by the page since 2026-10-14: the client asks them once in a
// session as its station service sets up (station/base.py 185, uisvc.py 244 to 248), and the game port's transport
// asks them so. Station identity/naming comes from client-local static data (exactly as retail resolves names from
// its static DB) via the BFF select response.)

// IN A STRUCTURE the lobby asks for none of the three. Its guests panel asks the client's structure guests
// service (dockedUI/guests.py 98 to 101), which asks once and keeps:
//
//  - structureGuests.GetGuests(session.structureid) -> {charID: (corp, alliance, faction), ...}
//    (services/structure/structureGuests.py 25).
//
// The web gateway's list has a station's guests and nothing of a structure's: through it the call is refused,
// and there are no guests to be had.

import { failureCode } from "./ask.ts";
import { callMethod, type CallMethodOptions } from "./callMethod.ts";
import { isListValue, type JsonValue } from "./wire.ts";
import type { StationGuest, StationServiceBits } from "../store/types.ts";

function readPositiveNumber(value: JsonValue | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** Decode the GetStationItemBits 4-tuple; malformed values become nulls. */
export function decodeStationItemBits(result: JsonValue): StationServiceBits {
  const tuple = Array.isArray(result) ? result : [];
  return {
    ownerID: readPositiveNumber(tuple[0]),
    stationID: readPositiveNumber(tuple[1]),
    operationID: readPositiveNumber(tuple[2]),
    stationTypeID: readPositiveNumber(tuple[3]),
  };
}

/** Station lists and individual arrival/departure notifications share the same guest row. */
export function decodeStationGuest(row: unknown): StationGuest | null {
  const fields = isListValue(row) ? row.items : row;
  if (!Array.isArray(fields)) return null;
  const characterID = readPositiveNumber(fields[0]);
  if (characterID === null) return null;
  return {
    characterID,
    corporationID: readPositiveNumber(fields[1]),
    allianceID: readPositiveNumber(fields[2]),
    warFactionID: readPositiveNumber(fields[3]),
  };
}

export function decodeStationGuests(result: JsonValue): StationGuest[] {
  if (!isListValue(result)) return [];
  const guests: StationGuest[] = [];
  for (const row of result.items) {
    const guest = decodeStationGuest(row);
    if (guest) guests.push(guest);
  }
  return guests;
}

export interface StationGuestChange {
  readonly guest: StationGuest;
  readonly joined: boolean;
}

/** station/base.py 86-97 leaves existing guests alone on a duplicate arrival. */
export function changeStationGuests(
  guests: readonly StationGuest[], { guest, joined }: StationGuestChange,
): readonly StationGuest[] {
  const present = guests.some(row => row.characterID === guest.characterID);
  if (present === joined) return guests;
  return joined ? [...guests, guest] : guests.filter(row => row.characterID !== guest.characterID);
}

/**
 * Decode structureGuests.GetGuests: a dict of each guest's (corporationID, allianceID, factionID) by its
 * character. Entries without a positive charID are dropped; a guest whose three are not there is a guest still.
 */
export function decodeStructureGuests(result: JsonValue): StationGuest[] {
  const dict = result as { readonly type?: unknown; readonly entries?: unknown } | null;
  if (typeof dict !== "object" || dict === null || dict.type !== "dict" || !Array.isArray(dict.entries)) {
    return [];
  }
  const guests: StationGuest[] = [];
  for (const entry of dict.entries as readonly JsonValue[]) {
    if (!Array.isArray(entry)) {
      continue;
    }
    const characterID = readPositiveNumber(entry[0]);
    if (characterID === null) {
      continue;
    }
    const three: readonly JsonValue[] = Array.isArray(entry[1]) ? entry[1] : [];
    guests.push({
      characterID,
      corporationID: readPositiveNumber(three[0]),
      allianceID: readPositiveNumber(three[1]),
      warFactionID: readPositiveNumber(three[2]),
    });
  }
  return guests;
}

export async function getStationItemBits(
  options: CallMethodOptions = {},
): Promise<StationServiceBits> {
  const outcome = await callMethod("stationSvc", "GetStationItemBits", [], null, options);
  return decodeStationItemBits(outcome.result);
}

export async function getStationGuests(
  options: CallMethodOptions = {},
): Promise<StationGuest[]> {
  const outcome = await callMethod("station", "GetGuests", [], null, options);
  return decodeStationGuests(outcome.result);
}

/**
 * The guests of the structure the pilot is docked in, asked as the client's structure guests service asks: by the
 * structure. Null where the pilot's connection does not carry the call. Fails as the call fails otherwise.
 */
export async function getStructureGuests(
  structureID: number,
  options: CallMethodOptions = {},
): Promise<StationGuest[] | null> {
  try {
    const outcome = await callMethod("structureGuests", "GetGuests", [structureID], null, options);
    return decodeStructureGuests(outcome.result);
  } catch (error) {
    if (failureCode(error) === "CALL_NOT_ALLOWED") {
      return null;
    }
    throw error;
  }
}


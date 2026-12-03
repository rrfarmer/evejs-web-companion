import { isListValue, readKeyVal, unwrapLong } from "../shared/wire.ts";

export const relocationRun = "fleet-relocation";
export const positiveID = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export type RelocationDestination = {
  id: number;
  kind: "station" | "structure" | "system";
  systemID: number;
};

export function relocationDestination(input: unknown): RelocationDestination | null {
  if (!input || typeof input !== "object") return null;
  const { id, kind, systemID } = input as Partial<RelocationDestination>;
  if (!positiveID(id) || !positiveID(systemID)) return null;
  if (kind === "station" || kind === "structure" || (kind === "system" && id === systemID))
    return { id, kind, systemID };
  return null;
}

type PilotLocation = { dockID: number | null; solarSystemID: number | null };

export function atRelocationDestination(
  location: PilotLocation,
  destination: RelocationDestination,
) {
  return location.solarSystemID === destination.systemID &&
    (destination.kind === "system" || location.dockID === destination.id);
}

export type RelocationPilot = PilotLocation & {
  characterID: number;
  name: string;
  accountName: string;
};

export function readRelocationRoster(accountName: string, result: unknown): RelocationPilot[] {
  const characters = Array.isArray(result) && result.length === 4 ? result[2] : null;
  if (!isListValue(characters)) throw Error("The character selection roster is unreadable.");
  const nativeID = (value: unknown) => {
    const n = Number(unwrapLong(value));
    return positiveID(n) ? n : null;
  };
  const seen = new Set<number>();
  return characters.items.map((row) => {
    const characterID = nativeID(readKeyVal(row, "characterID"));
    const name = readKeyVal(row, "characterName");
    if (characterID === null || seen.has(characterID) || typeof name !== "string" || !name.trim())
      throw Error("The character selection roster contains an unreadable pilot.");
    seen.add(characterID);
    return {
      accountName,
      characterID,
      name,
      // Character selection can carry an Upwell dock in stationID, unlike held flight status.
      dockID: nativeID(readKeyVal(row, "structureID")) ?? nativeID(readKeyVal(row, "stationID")),
      solarSystemID: nativeID(readKeyVal(row, "solarSystemID")),
    };
  });
}

export function groupRelocationPilots(pilots: readonly RelocationPilot[], search = "") {
  const filter = search.trim().toLowerCase();
  const groups = new Map<string, RelocationPilot[]>();
  for (const pilot of pilots) {
    if (!pilot.name.toLowerCase().includes(filter) && !pilot.accountName.toLowerCase().includes(filter))
      continue;
    const group = groups.get(pilot.accountName) ?? [];
    group.push(pilot);
    groups.set(pilot.accountName, group);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([name, members]) => ({
    name,
    members: members.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
  }));
}

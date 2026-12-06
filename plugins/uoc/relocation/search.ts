import type { ApiOptions } from "../../../web/src/plugin-api/index.ts";
import { findAccessibleStructures, findMapLocations } from "../restored/app/api.ts";
import { relocationDestination, type RelocationDestination } from "./model.ts";

type StructureAccess = {
  characterID: number;
  options(): Promise<ApiOptions>;
};
export type RelocationMatch = RelocationDestination & {
  name: string;
  systemName: string | null;
};

export async function searchRelocationDestinations(
  query: string,
  options: ApiOptions,
  pilot?: StructureAccess,
) {
  const q = query.trim();
  if (q.length < 2) return { matches: [], issue: "" };
  // Travel shares these two searches. Fleet Relocation supplies an explicit pilot
  // to the Upwell search because this page may only have account authentication.
  const [map, upwell] = await Promise.allSettled([
    findMapLocations(q, null, options),
    pilot
      ? pilot.options().then((access) =>
          findAccessibleStructures(q, { ...access, signal: options.signal }, pilot.characterID),
        )
      : Promise.resolve([]),
  ]);
  options.signal?.throwIfAborted();
  const matches = [
    ...(map.status === "fulfilled" ? map.value.matches : []),
    ...(upwell.status === "fulfilled" ? upwell.value : []),
  ].flatMap((entry): RelocationMatch[] => {
    const destination = relocationDestination({
      id: entry.id, kind: entry.kind, systemID: entry.solarSystemID,
    });
    return destination ? [{ ...destination, name: entry.name, systemName: entry.solarSystemName }] : [];
  });
  const issue = [
    map.status === "rejected" ? "Station and solar system search is unavailable." : "",
    upwell.status === "rejected" ? "Could not read Upwell access for the selected pilot." : "",
  ].filter(Boolean).join(" ");
  return { matches, issue };
}

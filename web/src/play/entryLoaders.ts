// How the loading screen reads what a pilot needs first (flightEntry.ts).

import { loadDds } from "../three/ddsTexture.ts";
import { requestAsset } from "../three/assetRequests.ts";
import { typeModel } from "../three/hullModel.ts";
import type { EntryLoaders } from "./flightEntry.ts";

async function readSky(solarSystemID: number, first: boolean): Promise<void> {
  const response = await requestAsset(`/client-assets/scene/${solarSystemID}`, first);
  if (!response.ok) return;
  const { maps } = await response.json() as { maps?: Record<string, string> | null };
  // (the browser keeps the files, so the space view gets them without a wait)
  await Promise.all([maps?.nebula, maps?.reflection].map((url) => url ? loadDds(url) : null));
}

export const entryLoaders: EntryLoaders = {
  ship: (typeID) => typeModel(typeID, null, true),
  sky: (solarSystemID) => readSky(solarSystemID, true),
};

/** Reads a sky the pilot comes to next: the one outside the station, or the one behind the next gate. */
const skiesAhead = new Set<number>();
export function readSkyAhead(solarSystemID: number | null | undefined): void {
  if (!solarSystemID || skiesAhead.has(solarSystemID)) return;
  skiesAhead.add(solarSystemID);
  void readSky(solarSystemID, false).catch(() => { skiesAhead.delete(solarSystemID); });
}

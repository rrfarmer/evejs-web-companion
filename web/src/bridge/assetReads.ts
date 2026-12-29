// invCache.inv5MinCacheContainer binds charMgr to the pilot's global
// container. The game port holds that binding. EveSharper sends CRowsets
// with separate descriptors for stations, inventory and search results.
import type { AssetStationRow } from "../store/types.ts";
import type { Ask } from "./ask.ts";
import { decodeAssetStations } from "./personalAssets.ts";
import { THE_HANGAR } from "./fitModule.ts";
import { isStation } from "./placeChanges.ts";
import { readCRowset, readRowField, readRowSequence, unwrapLong, type JsonValue } from "./wire.ts";

export interface AssetStationsRead {
  readonly stations: readonly AssetStationRow[];
  /** True only for an empty response with the expected rowset class. */
  readonly ownsNothing: boolean;
}

export async function readAssetStations(ask: Ask): Promise<AssetStationsRead> {
  const answered = await ask("charMgr", "ListStations", []);
  const rows = readCRowset(answered);
  if (rows === null) {
    throw new Error("Your assets could not be read (the server did not answer with its rowset).");
  }
  return { stations: decodeAssetStations(answered), ownsNothing: rows.length === 0 };
}

export interface AssetStationItemsRead {
  /** Keep the original rows so that item actions can verify quantities and ownership. */
  readonly listed: JsonValue;
  readonly hasNoItems: boolean;
}

export async function readAssetStationItems(ask: Ask, stationID: number, dockedStationID?: number | null): Promise<AssetStationItemsRead> {
  if (!Number.isSafeInteger(stationID) || stationID <= 0) {
    throw new Error("No location was named.");
  }
  // assetsWindow.py uses the live hangar at the current NPC station. Even
  // when docked in a structure, use the global container for that location.
  const local = stationID === dockedStationID && isStation(stationID);
  const listed = local ? await ask("invbroker", "List", [], { flag: null }, THE_HANGAR)
    : await ask("charMgr", "ListStationItems", [stationID]);
  const rows = readRowSequence(listed);
  if (rows === null || listed === undefined) {
    throw new Error("What is stored there could not be read (the server did not answer with a list).");
  }
  if (!local) return { listed, hasNoItems: rows.length === 0 };
  // flagHangar, flagWallet and flagAssetSafety are visible in Personal Assets.
  const items = rows.filter((row): row is JsonValue =>
    [4, 1, 36].includes(Number(unwrapLong(readRowField(row, "flagID")) ?? NaN)));
  return { listed: { type: "list", items }, hasNoItems: items.length === 0 };
}

/** The search memo in the flow retains this read for five minutes. */
export async function readAllAssets(ask: Ask): Promise<JsonValue> {
  const answered = await ask("charMgr", "ListIncludingContainers", []);
  if (answered === undefined || readRowSequence(answered) === null) {
    throw new Error("Your things could not be read (the server did not answer with a list).");
  }
  return answered;
}

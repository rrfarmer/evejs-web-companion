// charMgr asset reads on EveSharper use named DBRow columns. The search
// descriptor omits group and category, which assetSearching.GetFakeRowset
// obtains from the local type catalog. Inventory quantities are signed.

import type { AssetItemRow, AssetStationRow } from "../store/types.ts";
import type { AssetSearchItem } from "./assetSearch.ts";
import { volumeFor } from "./inventoryShip.ts";
import { readCRowset, readRowField, readRowSequence, unwrapLong, type JsonValue } from "./wire.ts";

/** An absent field or an ID that cannot be represented safely yields zero. */
function toNumber(value: JsonValue | undefined): number {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    return Number.isSafeInteger(Number(value)) ? Number(value) : 0;
  }
  const long = unwrapLong(value);
  return long !== null && Number.isSafeInteger(Number(long)) ? Number(long) : 0;
}


/**
 * Decode charMgr.ListStations — every station holding this character's items.
 *
 * Sorted by system then station so the list is stable across reloads; the
 * server already sorts the same way, and re-sorting here keeps the panel
 * independent of that.
 */
export function decodeAssetStations(
  result: JsonValue | null | undefined,
): readonly AssetStationRow[] {
  const rows: AssetStationRow[] = [];
  for (const row of readCRowset(result) ?? []) {
    const stationID = toNumber(readRowField(row, "stationID"));
    if (stationID <= 0) {
      continue;
    }
    // A station's own typeID may legitimately be null (an unknown structure);
    // 0 is not a type, so it is carried as null rather than as a fake id.
    const typeID = toNumber(readRowField(row, "typeID"));
    rows.push({
      stationID,
      solarSystemID: toNumber(readRowField(row, "solarSystemID")),
      typeID: typeID > 0 ? typeID : null,
      itemCount: toNumber(readRowField(row, "itemCount")),
    });
  }
  return rows.sort(
    (left, right) =>
      left.solarSystemID - right.solarSystemID || left.stationID - right.stationID,
  );
}

/**
 * Decode charMgr.ListStationItems — what is at one station.
 *
 * `volumes` is the static per-type m³ map the BFF attaches; a type it does not
 * know is carried as `volume: null`, never as 0.
 */
export function decodeAssetItems(
  result: JsonValue | null | undefined,
  volumes: Readonly<Record<string, number>> = {},
): readonly AssetItemRow[] {
  const rows: AssetItemRow[] = [];
  for (const row of readRowSequence(result) ?? []) {
    const itemID = toNumber(readRowField(row, "itemID"));
    const typeID = toNumber(readRowField(row, "typeID"));
    if (itemID <= 0 || typeID <= 0) {
      continue;
    }
    const quantity = toNumber(readRowField(row, "quantity"));
    const marker = readRowField(row, "singleton");
    const singletonCode = quantity < 0 ? -quantity : marker === true ? 1 : toNumber(marker);
    const plasticWrap = typeID === 3468;
    const blueprintCopy = singletonCode === 2 && !plasticWrap;
    const singleton = singletonCode !== 0;
    const stacksize = toNumber(readRowField(row, "stacksize"));
    const locationID = toNumber(readRowField(row, "locationID"));
    const flagID = toNumber(readRowField(row, "flagID"));
    rows.push({
      itemID,
      typeID,
      ...(locationID > 0 ? { locationID } : {}),
      ...(flagID > 0 ? { flagID } : {}),
      // ⚠ NOT the raw `quantity` field. See the header note: an assembled item
      // reports -1 there. This is the server's own rule.
      units: singleton ? 1 : Math.max(0, stacksize || quantity || 0),
      singleton,
      ...(blueprintCopy ? { blueprintCopy: true as const } : {}),
      categoryID: toNumber(readRowField(row, "categoryID")),
      groupID: toNumber(readRowField(row, "groupID")),
      volume: plasticWrap && quantity < 0 ? -quantity / 100 : volumeFor(typeID, volumes, !singleton),
    });
  }
  // Biggest stacks first, then by type, so the same station reads the same way
  // twice running.
  return rows.sort((left, right) => right.units - left.units || left.typeID - right.typeID);
}

/** The total m³ of a station's contents; null when no row had a known volume. */
/**
 * charMgr.ListIncludingContainers' packed rows as the assets search reads them (assetSearching.GetFakeRowset): each
 * thing's number, type, group, category, where it lies (location and flag) and its quantity (-1 for a thing assembled).
 */
export function decodeAssetSearchItems(result: JsonValue | null | undefined): AssetSearchItem[] {
  const rows: AssetSearchItem[] = [];
  for (const row of readRowSequence(result) ?? []) {
    const itemID = toNumber(readRowField(row, "itemID"));
    const typeID = toNumber(readRowField(row, "typeID"));
    if (itemID <= 0 || typeID <= 0) continue;
    rows.push({
      itemID,
      typeID,
      groupID: toNumber(readRowField(row, "groupID")),
      categoryID: toNumber(readRowField(row, "categoryID")),
      locationID: toNumber(readRowField(row, "locationID")),
      flagID: toNumber(readRowField(row, "flagID")),
      quantity: toNumber(readRowField(row, "quantity")),
    });
  }
  return rows;
}

export function totalVolume(items: readonly AssetItemRow[]): number | null {
  let total = 0;
  let known = false;
  for (const item of items) {
    if (item.volume !== null) {
      total += item.volume * item.units;
      known = true;
    }
  }
  return known ? total : null;
}

/** A volume in cubic metres, or an em dash when it is genuinely not known. */
export function formatAssetVolume(volume: number | null): string {
  if (volume === null || !Number.isFinite(volume) || volume <= 0) {
    return "—";
  }
  return `${volume.toLocaleString(undefined, { maximumFractionDigits: 2 })} m³`;
}

/** A stack size in plain digits. */
export function formatUnits(units: number): string {
  return Number.isFinite(units) ? units.toLocaleString() : "—";
}

/**
 * Turn a failed asset read into a sentence a player can act on. An UNMAPPED
 * code passes through verbatim rather than being reworded — inventing a cause
 * the server never gave is the failure mode this avoids.
 */
const REFUSAL_SENTENCES: Readonly<Record<string, string>> = {
  ASSET_LOCATION_INVALID: "No location was named.",
  NO_LIVE_SESSION: "No character is online; pick your character again.",
  READ_FAILED: "Your assets could not be read just now.",
};

export function assetRefusalMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  if (code && code in REFUSAL_SENTENCES) {
    return REFUSAL_SENTENCES[code] as string;
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (message && message in REFUSAL_SENTENCES) {
    return REFUSAL_SENTENCES[message] as string;
  }
  return message || "Your assets could not be read.";
}

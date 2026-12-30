import { decodeBoosters } from "./boundSkills.ts";
import { unwrapLong, type JsonValue } from "./wire.ts";
import { filetimeToMs } from "../space/crimewatch.ts";

export const BOOSTER_GROUP = 303;
export const BOOSTER_SLOT = 1087;
export const CONSUME_BOOSTER_LABEL = "UI/Inventory/ItemActions/ConsumeBooster";

export interface ActiveBooster {
  readonly typeID: number;
  readonly itemID?: number;
  readonly slot: number;
  readonly expiryMs: number | null;
  readonly durationMs: number;
  readonly sideEffectIDs: readonly number[];
}

export interface BoosterItem {
  readonly itemID: number;
  readonly typeID: number;
  readonly groupID?: number | null;
  readonly quantity: number;
  readonly ownerID?: number;
  readonly locationID?: number;
}
export type BoosterBay = "cargo" | "itemHangar";
export interface BoosterOrder {
  readonly pilotID: number;
  readonly bay: BoosterBay;
  readonly locationID: number;
  readonly itemID: number;
  readonly typeID: number;
  readonly slot: number;
}
const positive = (id: number) => Number.isSafeInteger(id) && id > 0;

/** A failed read must never make a slot appear available. A booster with no
 * duration still occupies its slot but does not appear on the timer dial. */
export function readBoosters(answer: JsonValue, nowMs: number): ActiveBooster[] {
  const failed = () => new Error("Could not read active boosters.");
  if (answer === null || typeof answer !== "object" || !("type" in answer) || answer.type !== "dict" ||
      !("entries" in answer) || !Array.isArray(answer.entries)) throw failed();
  const rows = decodeBoosters(answer);
  if (rows.length !== answer.entries.length) throw failed();
  const active: ActiveBooster[] = [];
  for (const { typeID, slot, expiryTime, fields } of rows) {
    if (!positive(typeID) || !positive(slot) ||
        (fields.boosterTypeID != null && Number(unwrapLong(fields.boosterTypeID)) !== typeID)) throw failed();
    const durationMs = fields.boosterDuration == null ? 0 : Number(unwrapLong(fields.boosterDuration) ?? -1n);
    const expiryMs = filetimeToMs(expiryTime);
    if (!Number.isSafeInteger(durationMs) || durationMs < 0 ||
        (expiryMs === null ? durationMs > 0 || fields.expiryTime != null : !Number.isSafeInteger(expiryMs))) throw failed();
    if (expiryMs !== null && expiryMs <= nowMs) continue;
    if (active.some(row => row.slot === slot || row.typeID === typeID)) throw failed();
    const side = fields.sideEffectIDs;
    const effects = Array.isArray(side) ? side :
      side && typeof side === "object" && "items" in side && Array.isArray(side.items) ? side.items : [];
    const itemID = Number(unwrapLong(fields.boosterID));
    active.push({ typeID, ...(positive(itemID) ? { itemID } : {}), slot, expiryMs, durationMs,
      sideEffectIDs: [...new Set(effects.map(id => Number(unwrapLong(id))).filter(positive))] });
  }
  return active;
}

/** Offer only a complete selection. Each stack spends one dose in its own free slot. */
export function boosterOrders(
  items: readonly BoosterItem[],
  source: { pilotID: number; bay: BoosterBay; locationID: number; rows: readonly BoosterItem[] },
  active: readonly ActiveBooster[],
  attributes: Readonly<Record<number, Readonly<Record<number, number>>>>,
): BoosterOrder[] {
  const { pilotID, bay, locationID, rows } = source;
  if (!positive(pilotID) || !positive(locationID)) return [];
  const occupied = new Set(active.map(row => row.slot));
  const orders: BoosterOrder[] = [];
  for (const { itemID, typeID, groupID } of items) {
    const row = rows.find(item => item.itemID === itemID);
    const slot = attributes[typeID]?.[BOOSTER_SLOT] ?? 0;
    if (!positive(itemID) || !positive(typeID) || !positive(slot) || occupied.has(slot) ||
        !row || row.typeID !== typeID || row.groupID !== BOOSTER_GROUP || groupID !== BOOSTER_GROUP ||
        !positive(row.quantity) || (row.ownerID != null && row.ownerID !== pilotID) ||
        (row.locationID != null && row.locationID !== locationID)) return [];
    occupied.add(slot);
    orders.push({ pilotID, bay, locationID, itemID, typeID, slot });
  }
  return orders;
}

export function boosterTimer(active: readonly ActiveBooster[] | null, nowMs: number) {
  if (!active?.length) return null;
  const rows = active.flatMap(row => row.durationMs && row.expiryMs !== null && row.expiryMs > nowMs
    ? [{ ...row, remainingMs: row.expiryMs - nowMs }] : []);
  if (!rows.length) return null;
  rows.sort((a, b) => b.remainingMs - a.remainingMs || a.slot - b.slot);
  const longest = rows[0]!;
  return { kind: "booster" as const, word: "Active boosters", maxMs: longest.durationMs,
    remainingMs: longest.remainingMs, count: rows.length, rows };
}

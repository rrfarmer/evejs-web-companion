import type { Ask } from "./ask.ts";
import { readDictPairs, unwrapLong, type JsonValue } from "./wire.ts";

export const CONTRACT_SHIP_LIMIT = "bulkContract_maxShips";

/** The global config omits this value at its default. Zero disables the option. */
export function maxContractShips(value: JsonValue | undefined): number {
  const limit = typeof value === "string" && value.trim() ? unwrapLong(value.trim()) : unwrapLong(value);
  return limit === null ? 30 : Number(limit < 0n ? 0n : limit > 2147483647n ? 2147483647n : limit);
}

export function availableShipContracts(cap: number, limits: { n: number; max: number } | null): number {
  return Math.max(0, Math.min(cap, limits ? limits.max - limits.n : cap));
}

export function shipContractRefusal(items: readonly { itemID: number; categoryID: number; groupID: number; singleton: number }[],
  maximum: number, activeShip: number | null): string | null {
  if (items.length > maximum) return "ConMultiContractExceedAvailable";
  if (items.length === 0) return "ConMultiContractSelectShip";
  for (const ship of items) {
    if (ship.categoryID !== 6 || !ship.singleton) return "ConMultiContractNotShip";
    if (ship.groupID === 29) return "ConIllegalType";
    if (ship.itemID === activeShip) return "ConCannotTradeCurrentShip";
  }
  return null;
}

/** One count per selected hull. An omitted hull can mean that the caller
 * can no longer take it. Never label a missing preview as an empty ship. */
export async function readContractShipCounts(ask: Ask, stationID: number, ids: readonly number[], corporateDivision?: number):
  Promise<ReadonlyMap<number, number>> {
  const selected = new Set(ids);
  if (selected.size === 0) return new Map();
  const response = await ask("contractProxy", "GetNumItemsInContainers",
    [stationID, { type: "list", items: [...selected] }, corporateDivision !== undefined, corporateDivision ?? 4]);
  const counts = new Map<number, number>();
  for (const [key, value] of readDictPairs(response)) {
    const id = Number(unwrapLong(key)), count = unwrapLong(value);
    if (!selected.has(id) || count === null || count < 0n || !Number.isSafeInteger(Number(count))) continue;
    counts.set(id, Number(count));
  }
  if (counts.size !== selected.size) throw new Error("Some ships are no longer available. Check the selected ships.");
  return counts;
}

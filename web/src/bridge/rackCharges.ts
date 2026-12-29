import type { InventoryItemRow } from "../store/types.ts";
import { BAY_FLAGS } from "./inventoryWrites.ts";

type Identity = Pick<InventoryItemRow, "itemID" | "typeID">;
export interface RackInventoryDrop {
  readonly source: { kind: "cargo" } | { kind: "shipBay"; bay: string } |
    { kind: "structureBay"; structureID: number; flag: 5 } | { kind: "hangar" };
  readonly items: readonly Identity[];
}
const itemNumber = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

/** The drag names inventory rows. Only the hold read supplies category, quantity and custody. */
export function rackInventoryDrop(rawItems: string, rawSource: string): RackInventoryDrop | null {
  try {
    const source = JSON.parse(rawSource), items = JSON.parse(rawItems);
    if (!Array.isArray(items) || !items.length || !items.every(i => itemNumber(i?.itemID) && itemNumber(i?.typeID)) ||
        new Set(items.map(i => i.itemID)).size !== items.length) return null;
    if (source?.kind === "cargo" || source?.kind === "hangar" ||
        source?.kind === "shipBay" && typeof source.bay === "string" && Object.hasOwn(BAY_FLAGS, source.bay) ||
        source?.kind === "structureBay" && source.flag === 5 && itemNumber(source.structureID)) {
      return { source, items };
    }
  } catch { /* ignore unrelated or incomplete browser drops */ }
  return null;
}

/** Resolve only the active ship's inventory, or the current gunner's structure and personal hangar. */
export function rackOrigin(source: RackInventoryDrop["source"], shipID: number, controlling: boolean) {
  if (controlling) {
    if (source.kind === "structureBay" && source.structureID === shipID) return { key: "structure", flag: 5 };
    if (source.kind === "hangar") return { key: "hangar", flag: 4 };
    return null;
  }
  const key = source.kind === "cargo" ? "cargo" : source.kind === "shipBay" ? source.bay : null;
  return key && Object.hasOwn(BAY_FLAGS, key) ? { key, flag: BAY_FLAGS[key]! } : null;
}

/** ShipSlot.OnDropData fits only hardware from cargo. */
export function cargoModule(items: readonly Identity[], rows: readonly InventoryItemRow[], shipID: number) {
  for (const item of items) {
    const row = rows.find(r => r.itemID === item.itemID);
    if (!row || row.typeID !== item.typeID || row.locationID != null && row.locationID !== shipID ||
        row.flagID != null && row.flagID !== 5) return null;
    if (row.categoryID === 7 || row.categoryID === 66) return row.itemID;
  }
  return null;
}

/** ShipModuleButton.OnDropData picks the first charge type among the selected rows.
 * Preserve drag order and never use another stack of the same type as a substitute. */
export function rackChargeStacks(items: readonly Identity[], rows: readonly InventoryItemRow[], location: number, flag: number) {
  const byID = new Map(rows.map(row => [row.itemID, row]));
  const result: InventoryItemRow[] = [];
  for (const item of items) {
    const row = byID.get(item.itemID);
    if (!row || row.typeID !== item.typeID || row.locationID != null && row.locationID !== location ||
        row.flagID != null && row.flagID !== flag) return [];
    if (row.categoryID !== 8 || result.length && result[0]!.typeID !== row.typeID) continue;
    const quantity = row.singleton ? 1 : row.quantity;
    if (!itemNumber(quantity)) return [];
    result.push({ ...row, quantity });
  }
  return result;
}

/** Shift selects the smallest stacks first. At most one new stack has to be split. */
export function rackChargePortion(rows: readonly Pick<InventoryItemRow, "itemID" | "quantity">[], quantity: number) {
  if (!itemNumber(quantity)) return null;
  const ids: number[] = [];
  let remaining = quantity;
  for (const row of [...rows].sort((a, b) => a.quantity - b.quantity)) {
    if (row.quantity > remaining) return { ids, split: { itemID: row.itemID, quantity: remaining } };
    ids.push(row.itemID);
    remaining -= row.quantity;
    if (!remaining) return { ids, split: null };
  }
  return null;
}

/** The Ammo Hold label is shared by two distinct destinations. A gunner names
 * corporate cargo. On a flag cruiser the pilot owns a dedicated ammunition hold. */
export function rackDestination(shipID: number, characterID: number, groupID: number | null, structureOwnerID: number | null) {
  const cruiser = structureOwnerID == null && groupID === 1972;
  return {
    ammoHold: cruiser || structureOwnerID != null,
    destination: [shipID, structureOwnerID ?? characterID, cruiser ? BAY_FLAGS.ammo! : BAY_FLAGS.cargo!] as const,
  };
}

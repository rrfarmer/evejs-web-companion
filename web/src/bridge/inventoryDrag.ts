import type { InventoryItemRow } from "../store/types.ts";
import { BAY_FLAGS } from "./inventoryWrites.ts";

export type DragItem = Pick<InventoryItemRow, "itemID" | "typeID">;
const itemNumber = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

/** Only the item's identity comes from the drag. Quantity and ownership come from inventory. */
export function inventoryDrag(rawItems: string, rawSource: string) {
  try {
    const source: Record<string, unknown> | null = JSON.parse(rawSource);
    const items: unknown = JSON.parse(rawItems);
    if (!Array.isArray(items) || !items.length || !items.every(i => itemNumber(i?.itemID) && itemNumber(i?.typeID)) ||
        new Set(items.map(i => i.itemID)).size !== items.length) return null;
    const rows: readonly DragItem[] = items.map(({ itemID, typeID }) => ({ itemID, typeID }));
    if (source?.kind === "shipBay" && typeof source.bay === "string" && Object.hasOwn(BAY_FLAGS, source.bay))
      return { items: rows, source: { kind: "shipBay", bay: source.bay } } as const;
    if (source?.kind === "cargo") return { items: rows, source: { kind: "cargo" } } as const;
    if (source?.kind === "hangar") return { items: rows, source: { kind: "hangar" } } as const;
    if (source?.kind === "container" && itemNumber(source.itemID))
      return { items: rows, source: { kind: "container", itemID: source.itemID } } as const;
    if (source?.kind === "structureBay" && source.flag === 5 && itemNumber(source.structureID))
      return { items: rows, source: { kind: "structureBay", structureID: source.structureID, flag: 5 } } as const;
  } catch { /* unrelated browser drag */ }
  return null;
}

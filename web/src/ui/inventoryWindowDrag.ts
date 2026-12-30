import type { InventoryPlace } from "../store/types.ts";
import type { VolumeStack } from "../bridge/inventoryShip.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "./droneGroups.ts";

interface Row extends VolumeStack { itemID: number }
interface Drag {
  from: string;
  source: InventoryPlace;
  ids: number[];
  stacks: VolumeStack[];
  itemsText: string;
  sourceText: string;
}

/** Keep the scroll's order. A fitted, moved or filtered row no longer belongs
 * to the current selection, even if the same item later returns to the bay. */
export function visibleSelection<T extends { itemID: number }>(rows: readonly T[], ids: readonly number[]): T[] {
  if (!ids.length) return [];
  const picked = new Set(ids);
  return rows.filter(row => picked.has(row.itemID));
}

/** Inventory windows share one drag. Only another inventory window may use
 * these rows. A HUD drop and Escape both finish without calling dropOn. */
export function inventoryWindowDrag() {
  let current: Drag | null = null;

  function listen(root: EventTarget, clearPreview: () => void) {
    const reset = () => { current = null; clearPreview(); };
    // Clear the previous drag before the source prepares the new one. A
    // removed source may never receive dragend.
    const options = { capture: true };
    root.addEventListener("dragstart", reset, options);
    root.addEventListener("dragend", reset, options);
    return () => {
      root.removeEventListener("dragstart", reset, options);
      root.removeEventListener("dragend", reset, options);
    };
  }

  function start(data: Pick<DataTransfer, "setData">, from: string, source: InventoryPlace, rows: readonly Row[]) {
    const itemsText = JSON.stringify(rows.map(({ itemID, typeID }) => ({ itemID, typeID })));
    const sourceText = JSON.stringify(source);
    data.setData(INV_ITEMS_DRAG_TYPE, itemsText);
    data.setData(INV_FROM_DRAG_TYPE, sourceText);
    current = { from, source, itemsText, sourceText, ids: rows.map(row => row.itemID),
      stacks: rows.map(({ typeID, quantity, singleton, volume }) => ({ typeID, quantity, singleton, volume })) };
    return current;
  }

  // During dragover the browser exposes only the formats. On drop, compare
  // both the items and their origin before consuming the selection once.
  function preview(data: Pick<DataTransfer, "types"> | null) {
    return data?.types.includes(INV_ITEMS_DRAG_TYPE) && data.types.includes(INV_FROM_DRAG_TYPE) ? current : null;
  }

  function take(data: Pick<DataTransfer, "types" | "getData"> | null) {
    const drag = preview(data);
    current = null;
    return drag && data?.getData(INV_ITEMS_DRAG_TYPE) === drag.itemsText &&
      data.getData(INV_FROM_DRAG_TYPE) === drag.sourceText ? drag : null;
  }

  return { listen, start, preview, take };
}

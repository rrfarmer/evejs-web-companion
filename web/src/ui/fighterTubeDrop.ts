import type { FighterControls, FighterPanel, FighterTube } from "../bridge/fighterControls.ts";
import { FLAG_FIGHTER_BAY } from "../bridge/dogma/fighters.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "./droneGroups.ts";

/** OnDropToTube uses the first inventory row, even when dragging a selection.
 * It must still be in this carrier's bay. The server decides whether it fits. */
export function fighterDropItem(
  panel: Pick<FighterPanel, "shipID" | "structure" | "stock">, data: Pick<DataTransfer, "getData">,
): number | null {
  if (!panel.shipID || !panel.stock) return null;
  try {
    const from = JSON.parse(data.getData(INV_FROM_DRAG_TYPE));
    const ownBay = panel.structure
      ? from?.kind === "structureBay" && from.structureID === panel.shipID && from.flag === FLAG_FIGHTER_BAY
      : from?.kind === "shipBay" && from.bay === "fighter";
    if (!ownBay) return null;
    const rows = JSON.parse(data.getData(INV_ITEMS_DRAG_TYPE));
    if (!Array.isArray(rows) || !rows.length) return null;
    const first = rows[0];
    return panel.stock.find(s => s.itemID === first?.itemID && s.typeID === first?.typeID)?.itemID ?? null;
  } catch {
    return null;
  }
}

export function allowFighterDrop(event: DragEvent, tube: FighterTube, locked: boolean) {
  const data = event.dataTransfer;
  if (locked || tube.task !== "EMPTY" && tube.task !== "READY" ||
      !data?.types.includes(INV_ITEMS_DRAG_TYPE) || !data.types.includes(INV_FROM_DRAG_TYPE)) return;
  event.preventDefault();
  data.dropEffect = "move";
}

export function dropOnTube(event: DragEvent, tube: FighterTube, controls: FighterControls) {
  event.preventDefault();
  event.stopPropagation();
  if (!event.dataTransfer) return;
  const itemID = fighterDropItem(controls.state.get(), event.dataTransfer);
  if (itemID !== null) void controls.load(tube.flag, itemID);
}

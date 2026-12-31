import { labelEscaped } from "../bridge/labelMarkup.ts";
import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
import { parseShowInfoUrl } from "../bridge/showInfoLink.ts";
import { DEFAULT_SLOT_ORDER } from "../store/hudSettings.ts";
import type { HudModule } from "./shipHud.ts";

export const HUD_SLOT_DRAG_TYPE = "application/x-companion-hud-slot";

/** ShipModuleButton.GetDragData carries a fitted flag for the rack and a
 * reference to the displayed charge or module for other windows. It has
 * no inventory source, stack or transfer instructions. */
export function startRackDrag(data: Pick<DataTransfer, "setData" | "effectAllowed">, flag: number,
  module: Pick<HudModule, "itemID" | "typeID" | "name" | "charge">): void {
  const shown = module.charge && module.charge.quantity > 0 ? module.charge : module;
  const { typeID, itemID } = shown;
  // A loaded stack may have a (ship, flag, type) key. Text links omit that key.
  const item = typeof itemID === "number" && Number.isSafeInteger(itemID) && itemID > 0 ? "//" + itemID : "";
  data.setData(HUD_SLOT_DRAG_TYPE, String(flag));
  data.setData(LINK_DRAG_TYPE, JSON.stringify({
    url: "showinfo:" + typeID + item, text: labelEscaped(shown.name || String(typeID)),
  }));
  data.effectAllowed = "copyMove";
}

export function carriesRackLink(types?: readonly string[]): boolean {
  return !!types?.includes(HUD_SLOT_DRAG_TYPE) && types.includes(LINK_DRAG_TYPE);
}

export function rackLink(data?: Pick<DataTransfer, "types" | "getData"> | null) {
  if (!data || !carriesRackLink(data.types)) return null;
  const flag = data.getData(HUD_SLOT_DRAG_TYPE);
  if (!DEFAULT_SLOT_ORDER.some(value => String(value) === flag)) return null;
  try {
    const url: unknown = JSON.parse(data.getData(LINK_DRAG_TYPE))?.url;
    if (typeof url !== "string" || !/^showinfo:[1-9]\d*(?:\/\/[1-9]\d*)?$/.test(url)) return null;
    const info = parseShowInfoUrl(url);
    if (!info || !Number.isSafeInteger(info.typeID) || (url.includes("//") && !Number.isSafeInteger(info.itemID))) return null;
    return info;
  } catch {
    return null;
  }
}

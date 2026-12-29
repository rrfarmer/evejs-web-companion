import type { CharacterImplant } from "../store/types.ts";
import { decodeImplants } from "./boundSkills.ts";
import { unwrapLong, type JsonValue } from "./wire.ts";

export const PLUG_IN_LABEL = "UI/Inventory/ItemActions/PlugInImplant";
export const UNPLUG_LABEL = "UI/Control/Entries/ImplantUnplug";
export const IMPLANT_CATEGORY = 20;
export const IMPLANT_SLOT = 331;
export interface ImplantItem {
  readonly itemID: number;
  readonly typeID: number;
  readonly categoryID?: number | null;
}

// Keep item IDs distinct from type IDs and from the slot keys in GetImplants.
// Changing clones can replace an item with another of the very same type.
export function wornImplants(answer: JsonValue): readonly CharacterImplant[] {
  if (answer === null || typeof answer !== "object" || !("type" in answer) || answer.type !== "dict" ||
      !("entries" in answer) || !Array.isArray(answer.entries)) throw new Error("Could not read the active clone.");
  const worn = decodeImplants(answer).map(({ slot, fields }) => {
    const itemID = Number(unwrapLong(fields.itemID));
    const typeID = Number(unwrapLong(fields.typeID));
    if (!Number.isSafeInteger(slot) || slot <= 0 || !Number.isSafeInteger(typeID) || typeID <= 0)
      throw new Error("Could not read an implant slot.");
    return { slot, typeID, ...(Number.isSafeInteger(itemID) && itemID > 0 ? { itemID } : {}) };
  });
  if (worn.length !== answer.entries.length || new Set(worn.map(row => row.slot)).size !== worn.length)
    throw new Error("Could not read the active clone.");
  return worn;
}

export function implantsForEmptySlots(
  items: readonly ImplantItem[],
  worn: readonly CharacterImplant[],
  attributes: Readonly<Record<number, Readonly<Record<number, number>>>>,
): readonly ImplantItem[] {
  const occupied = new Set(worn.map(row => row.slot));
  return items.filter(item => {
    if (item.categoryID !== IMPLANT_CATEGORY || !Number.isSafeInteger(item.itemID) || item.itemID <= 0) return false;
    const slot = attributes[item.typeID]?.[IMPLANT_SLOT] ?? 0;
    if (!Number.isSafeInteger(slot) || slot <= 0 || occupied.has(slot)) return false;
    occupied.add(slot);
    return true;
  });
}

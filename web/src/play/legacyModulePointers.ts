import { plainText } from "../bridge/clientWords.ts";
import { DEFAULT_SLOT_ORDER } from "../store/hudSettings.ts";
import { nameKey, type NamesState, type WordsState } from "../store/names.ts";
import type { FittingState } from "../store/types.ts";
import { moduleFlag } from "./legacyHudLayout.ts";
import type { UiPointerTarget } from "./uiPointer.ts";

const racks = ["High", "Medium", "Low"] as const;
export const MODULE_SLOT_LABELS = racks.map(rack => `UI/Ship/${rack}Slot`);

interface SlotPointer extends UiPointerTarget {
  readonly flag: number;
  readonly rack: number;
  readonly number: number;
}

/** pointerObject.IterModuleSlots. Identity is the fitted slot, even after a
 * drag puts that button on a different shortcut or in another rack. */
export const MODULE_SLOT_TARGETS: readonly SlotPointer[] = DEFAULT_SLOT_ORDER.map((flag, place) => {
  const rack = Math.floor(place / 8), number = 1 + place % 8;
  return { flag, rack, number, name: `unique_UI_inFlight${racks[rack]}Slot${number}`, label: `${racks[rack]} Slot ${number}` };
});
const byFlag = new Map(MODULE_SLOT_TARGETS.map(slot => [slot.flag, slot]));
export function modulePointerName(flag: number): string | undefined {
  return byFlag.get(flag)?.name;
}

/** Hidden, grouped and offline modules still occupy their own fitted slots.
 * Empty slots stay addressable by favorites and links, outside the Modules list. */
export function moduleSlotPointers(fit: Pick<FittingState, "activeShipID" | "slots">,
  shipID: number | null | undefined, names: NamesState["resolved"], words: WordsState["templates"]) {
  const fitted = new Map<number, number>();
  if (shipID && shipID === fit.activeShipID) {
    for (const { family, index, module } of fit.slots) {
      if (!module || !Number.isInteger(index) || index < 0 || index >= 8) continue;
      if (family === "high" || family === "mid" || family === "low") {
        fitted.set(moduleFlag({ family, index }), module.typeID);
      }
    }
  }
  const labels = MODULE_SLOT_LABELS.map(path => plainText(words[path] ?? ""));
  return new Map(MODULE_SLOT_TARGETS.map(slot => {
    const typeID = fitted.get(slot.flag);
    const typeName = typeID && names[nameKey("type", typeID)];
    const rack = labels[slot.rack];
    const label = typeName || (rack ? `${rack} ${slot.number}` : slot.label);
    return [slot.name, { ...slot, label, fitted: typeID !== undefined }];
  }));
}

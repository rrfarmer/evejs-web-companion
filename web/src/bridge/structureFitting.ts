import type { FittingSlot, FittedModule } from "../store/types.ts";
import type { DogmaItem, SimulatedCharge, SimulatedModule } from "./dogma/location.ts";
import { slotFlagOf } from "./fitting.ts";
import { isOnlineModule } from "./dogma/capacitor.ts";

/** fittingDogmaLocationUtil.GetFuelUsagePerHour uses the adjusted value for each online item. */
export function structureFuelPerDay(
  ship: Pick<DogmaItem, "fitted">, accurate: (item: DogmaItem, attributeID: number) => number,
  effective?: ReadonlyMap<string, ReadonlyMap<number, number>>,
): number {
  let perHour = 0;
  for (const item of ship.fitted.values()) {
    if (!isOnlineModule(item)) continue;
    const amount = effective?.get(item.key)?.get(2109) ?? accurate(item, 2109);
    if (Number.isFinite(amount) && amount > 0) perHour += amount;
  }
  return perHour * 24;
}

/** A Standup reload may report only the ammunition stack in ListByFlags. Use it when the
 * fitted launcher still matches and its charge isn't already in the dogma snapshot. */
export function missingStructureCharges(
  slots: readonly FittingSlot[], modules: readonly SimulatedModule[], charges: readonly SimulatedCharge[],
): SimulatedCharge[] {
  const seen = new Set(charges.map(charge => charge.flagID));
  const extra: SimulatedCharge[] = [];
  for (const slot of slots) {
    const fitted = slot.module;
    if (!fitted?.charge || fitted.charge.quantity <= 0 || slot.present === false) continue;
    const flagID = slotFlagOf(slot.family, slot.index);
    if (flagID === null || seen.has(flagID)) continue;
    if (!modules.some(item => item.flagID === flagID && item.key === String(fitted.itemID) && item.typeID === fitted.typeID)) continue;
    extra.push({ flagID, typeID: fitted.charge.typeID });
    seen.add(flagID);
  }
  return extra;
}

export type ServiceChange = "Remove" | "Offline";

const INDUSTRY = new Set([35878, 35881, 35877, 35891, 45550, 35886]);

/** eveMisc.GetRemoveServiceConfirmationQuestion / GetOfflineServiceConfirmationQuestion. */
export function serviceQuestion(typeID: number, action: ServiceChange): string {
  const service = typeID === 35892 ? "Market" : typeID === 35894 ? "Clone" : INDUSTRY.has(typeID) ? "Industry" : "";
  return `Ask${action}${service}StructureService`;
}

export function structureService(slots: readonly FittingSlot[], itemID: number): FittedModule | null {
  return slots.find(slot => slot.family === "service" && slot.module?.itemID === itemID)?.module ?? null;
}

/** A confirmation is for one service, its online state and its impact on the other services.
 * Reject a replacement or a change to the set of active services while the box was open. */
export function serviceSelection(slots: readonly FittingSlot[], itemID: number): string | null {
  const found = structureService(slots, itemID);
  if (!found) return null;
  return JSON.stringify(slots.filter(s => s.family === "service" && s.module)
    .map(s => [s.index, s.module!.itemID, s.module!.typeID, s.module!.ownerID, s.module!.online]));
}

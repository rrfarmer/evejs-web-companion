import type { ActiveBooster } from "./boosters.ts";
import { passiveEffectsFor, type DogmaStatic } from "./dogma/location.ts";

export const CONTROL_SKILL = 25538;
export const CONTROL_IMPLANTS = [25545, 25546];
export const TOXIN_MODIFIER = 1126;
export const FULL_INJECTIONS = 2806;

export interface BoosterEffect {
  readonly effectID: number;
  readonly penalty: boolean;
  readonly attributeID?: number;
  readonly amount?: number;
}
export interface BoosterDescription {
  readonly lines: readonly BoosterEffect[];
  readonly injections: number | null;
  readonly effectNames: Readonly<Record<number, number | null>>;
}

/** Neurotoxin Control affects only rolled penalties. One implant, if worn,
 * modifies the remaining penalty after the effective skill level is applied. */
export function penaltyScale(level: number, perLevel: number, implant: number): number | null {
  if (!Number.isInteger(level) || level < 0 || level > 5) return null;
  const skill = (100 + perLevel * level) / 100;
  const part = (100 + implant) / 100;
  return skill >= 0 && skill <= 1 && part >= 0 && part <= 1 ? skill * part : null;
}

export function boosterEffects(data: DogmaStatic, dose: ActiveBooster, scale: number | null): BoosterEffect[] {
  const attributes = new Map(data.types[dose.typeID]?.attributes ?? []);
  const lines: BoosterEffect[] = [];
  for (const effectID of passiveEffectsFor(data, dose.typeID)) {
    const effect = data.effects[effectID]!;
    const penalty = !!effect.chanceAttributeID;
    if (penalty && !dose.sideEffectIDs.includes(effectID)) continue;
    const ids = new Set(effect.modifiers?.flatMap(row => row.modifyingAttributeID ? [row.modifyingAttributeID] : []));
    if (!ids.size) lines.push({ effectID, penalty });
    for (const attributeID of ids) {
      const value = attributes.get(attributeID);
      const factor = penalty ? scale : 1;
      lines.push({ effectID, penalty, attributeID,
        ...(value != null && factor !== null && Number.isFinite(value) ? { amount: Math.abs(value * factor) } : {}) });
    }
  }
  return lines.sort((a, b) => Number(a.penalty) - Number(b.penalty));
}

// Invention terms (goal R109 slice 6): what the server's formula reads that is
// not on the blueprint, as `GET /api/industry/invention-terms` answers it - the
// skills counted at the lower rate, and what each decryptor does. Pure.
//
// The odds themselves, and a plan's inventions, are the Industry Manager's
// (plugins/industry-manager/lib/industryInvention.ts). Core keeps what the
// game's own Industry window and its install read: a decryptor's terms and
// their words.

import type { JsonValue } from "./wire.ts";

export interface DecryptorTerms {
  readonly typeID: number;
  readonly name: string | null;
  readonly probabilityMultiplier: number;
  readonly materialEfficiency: number;
  readonly timeEfficiency: number;
  readonly maxRuns: number;
}

export interface InventionTerms {
  /** Skills counted at the lower rate (client type list 799). */
  readonly lowerRateSkills: ReadonlySet<number>;
  readonly decryptors: ReadonlyMap<number, DecryptorTerms>;
  readonly readable: boolean;
}

export const NO_INVENTION_TERMS: InventionTerms = Object.freeze({
  lowerRateSkills: new Set<number>(),
  decryptors: new Map<number, DecryptorTerms>(),
  readable: false,
});

function finite(value: JsonValue | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** The answer of `GET /api/industry/invention-terms`. */
export function decodeInventionTerms(value: JsonValue): InventionTerms {
  const body = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, JsonValue>) : {};
  if (!Array.isArray(body.decryptors) || !Array.isArray(body.lowerRateSkillTypeIDs)) {
    return NO_INVENTION_TERMS;
  }
  const lowerRateSkills = new Set<number>();
  for (const raw of body.lowerRateSkillTypeIDs) {
    if (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0) lowerRateSkills.add(raw);
  }
  const decryptors = new Map<number, DecryptorTerms>();
  for (const raw of body.decryptors) {
    const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, JsonValue>) : {};
    const typeID = finite(row.typeID, 0);
    const probabilityMultiplier = finite(row.probabilityMultiplier, 0);
    if (!Number.isSafeInteger(typeID) || typeID <= 0 || probabilityMultiplier <= 0) continue;
    decryptors.set(typeID, {
      typeID,
      name: typeof row.name === "string" && row.name.length > 0 ? row.name : null,
      probabilityMultiplier,
      materialEfficiency: Math.trunc(finite(row.materialEfficiency, 0)),
      timeEfficiency: Math.trunc(finite(row.timeEfficiency, 0)),
      maxRuns: Math.trunc(finite(row.maxRuns, 0)),
    });
  }
  return { lowerRateSkills, decryptors, readable: true };
}

/** "Parity Decryptor (chance x1.5, runs +3, material +1%, time -2%)": what a decryptor does. */
export function decryptorEffectWords(decryptor: DecryptorTerms): string {
  const signed = (value: number): string => (value >= 0 ? `+${value}` : String(value));
  return `${decryptor.name ?? "A decryptor"} (chance x${decryptor.probabilityMultiplier}, runs ${signed(decryptor.maxRuns)}, material ${signed(decryptor.materialEfficiency)}%, time ${signed(decryptor.timeEfficiency)}%)`;
}

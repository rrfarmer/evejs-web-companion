import type { Ask } from "./ask.ts";
import { isNpcCorporation } from "./ownerInfo.ts";
import { readRowField, readRowSequence, unwrapLong } from "./wire.ts";

const CONTRACT_MANAGER = 72057594037927936n;
const DELIVERY_ROLES = 256n | 4503599627370496n | 18014398509481984n;
export const CONTRACT_DELIVERIES = 62;

function hasRole(role: string | null | undefined, mask: bigint): boolean {
  try {
    const bits = BigInt(role ?? "0");
    return bits > 0n && (bits & mask) !== 0n;
  } catch { return false; }
}

export function managesContracts(corporationID: number | null | undefined, role: string | null | undefined): boolean {
  return !!corporationID && corporationID > 0 && !isNpcCorporation(corporationID) && hasRole(role, CONTRACT_MANAGER);
}

/** WriteSelectItems also lists deliveries for an accountant, junior accountant or trader.
 * EveSharper determines which of the selected station's items the member can take. */
export function canListContractDeliveries(role: string | null | undefined): boolean {
  return hasRole(role, DELIVERY_ROLES);
}

export function inContractDivision(flag: number, division: number): boolean {
  return flag === division || (division === 115 && flag === 4) || (division === 4 && flag === 115);
}

/** corpmgr reports offices and deliveries independently. One station can hold both. */
export async function readContractOfficeStations(ask: Ask, corporationID: number, deliveries: boolean): Promise<readonly number[]> {
  const places = new Set<number>();
  for (const which of deliveries ? ["offices", "deliveries"] : ["offices"]) {
    const rows = readRowSequence(await ask("corpmgr", "GetAssetInventory", [corporationID, which]));
    if (!rows) throw new Error("The corporation's inventory locations could not be read.");
    for (const row of rows) {
      const id = Number(unwrapLong(readRowField(row, "locationID")));
      if (Number.isSafeInteger(id) && id > 0) places.add(id);
    }
  }
  return [...places];
}

/** GetNumContractsAndLimits uses the issuer's counters. An internal assignment uses
 * the total including those already assigned to the corporation or its members. */
export function contractLimit(counts: {
  readonly myCharTotal: number; readonly nonCorpForMyChar: number;
  readonly myCorpTotal: number; readonly nonCorpForMyCorp: number;
}, forCorp: boolean, internal: boolean, level: (typeID: number) => number): { n: number; max: number } {
  if (internal) return { n: forCorp ? counts.myCorpTotal : counts.myCharTotal, max: 500 };
  const skill = (typeID: number) => Math.max(0, Math.min(5, Math.trunc(level(typeID))));
  if (forCorp) return { n: counts.nonCorpForMyCorp, max: 10 * (1 + skill(25233)) };
  return { n: counts.nonCorpForMyChar, max: 1 + 4 * (skill(25235) + skill(73912)) };
}

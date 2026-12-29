import { filetimeToUnixMs } from "./activity.ts";
import { isListValue, readDictPairs, readRowField, unwrapLong, unwrapReal, type JsonValue } from "./wire.ts";

export interface StationInsuranceContract {
  readonly ownerID: number;
  readonly fraction: number;
  readonly startDate: bigint;
  readonly endDate: bigint;
  readonly startsAt: number;
  readonly expiresAt: number;
}

export interface StationInsuranceShip {
  readonly itemID: number;
  readonly typeID: number;
  readonly ownerID: number;
  readonly corporate: boolean;
  readonly insuredValue: number;
  readonly contract: StationInsuranceContract | null;
}

export const INSURANCE_PACKAGES = ["Basic", "Standard", "Bronze", "Silver", "Gold", "Platinum"] as const;
export type InsurancePackage = typeof INSURANCE_PACKAGES[number];

export function canViewCorporationInsurance(role: string | null | undefined): boolean {
  try { return (BigInt(role ?? "0") & 256n) !== 0n; }
  catch { return false; }
}

export function insuranceTerms(value: number, tier: InsurancePackage) {
  const index = INSURANCE_PACKAGES.indexOf(tier);
  if (index === -1 || !Number.isFinite(value) || value <= 0) return null;
  const fraction = (index + 5) / 10;
  // insuranceConst._get_insurance_price_by_fraction sends the full floating
  // point quote. Rounding a formatted price before sending can change the tier.
  return { fraction, premium: value * ((fraction - 0.4) * 0.5), payout: value * fraction };
}

export function insurancePrices(answer: JsonValue): ReadonlyMap<number, number> {
  if (typeof answer !== "object" || answer === null || !("type" in answer) ||
      answer.type !== "dict" || !("entries" in answer) || !Array.isArray(answer.entries)) {
    throw new Error("Insurance prices could not be read.");
  }
  const prices = new Map<number, number>();
  for (const [key, raw] of readDictPairs(answer)) {
    const typeID = Number(unwrapLong(key));
    const price = unwrapReal(raw);
    if (Number.isSafeInteger(typeID) && typeID > 0 && price !== null && price > 0) prices.set(typeID, price);
  }
  return prices;
}

// base_insurance.GetContracts indexes policies by ship. The service supplies
// the holder and exact FILETIMEs, without a separate contract ID.
export function stationInsuranceContracts(answer: JsonValue): ReadonlyMap<number, StationInsuranceContract> {
  if (!isListValue(answer)) throw new Error("Insurance contracts could not be read.");
  const contracts = new Map<number, StationInsuranceContract>();
  for (const row of answer.items) {
    const shipID = Number(unwrapLong(readRowField(row, "shipID")));
    const ownerID = Number(unwrapLong(readRowField(row, "ownerID")));
    const fraction = unwrapReal(readRowField(row, "fraction"));
    const startDate = unwrapLong(readRowField(row, "startDate"));
    const endDate = unwrapLong(readRowField(row, "endDate"));
    const startsAt = filetimeToUnixMs(startDate);
    const expiresAt = filetimeToUnixMs(endDate);
    if (!Number.isSafeInteger(shipID) || shipID <= 0 || !Number.isSafeInteger(ownerID) || ownerID <= 0 ||
        fraction === null || !INSURANCE_PACKAGES.some((_, i) => (i + 5) / 10 === fraction) ||
        startDate === null || endDate === null || endDate <= startDate || startsAt === null || expiresAt === null ||
        contracts.has(shipID)) throw new Error("An insurance contract could not be read.");
    contracts.set(shipID, { ownerID, fraction, startDate, endDate, startsAt, expiresAt });
  }
  return contracts;
}

/** The quote or cancellation must still be for the same hull, holder and policy. */
export function sameInsuranceShip(a: StationInsuranceShip, b: StationInsuranceShip): boolean {
  return a.itemID === b.itemID && a.ownerID === b.ownerID && a.corporate === b.corporate && a.typeID === b.typeID &&
    a.contract?.ownerID === b.contract?.ownerID && a.contract?.fraction === b.contract?.fraction &&
    a.contract?.startDate === b.contract?.startDate && a.contract?.endDate === b.contract?.endDate;
}

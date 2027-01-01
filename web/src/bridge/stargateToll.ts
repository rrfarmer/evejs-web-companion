export interface GateTariff {
  readonly alignmentRestrictionList: readonly number[];
  readonly pricePerKilo: number;
  readonly exponent: number;
  readonly minCost: number;
  readonly fixedAddition: number;
  readonly alignedDiscountMultiplier: number;
}

export type GateTariffs = ReadonlyMap<number, GateTariff>;

export function readGateTariffs(raw: unknown): GateTariffs | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const tariffs = new Map<number, GateTariff>();
  for (const [key, row] of Object.entries(raw)) {
    const typeID = Number(key);
    if (!Number.isSafeInteger(typeID) || typeID <= 0 || !row || typeof row !== "object") return null;
    const { alignmentRestrictionList, pricePerKilo, exponent, minCost, fixedAddition, alignedDiscountMultiplier } = row;
    if (!Array.isArray(alignmentRestrictionList) || !alignmentRestrictionList.every(id => Number.isSafeInteger(id) && id > 0) ||
        ![pricePerKilo, exponent, minCost, fixedAddition, alignedDiscountMultiplier].every(Number.isFinite) ||
        pricePerKilo < 0 || exponent <= 0 || minCost < 0 || alignedDiscountMultiplier < 0) return null;
    tariffs.set(typeID, { alignmentRestrictionList, pricePerKilo, exponent, minCost, fixedAddition, alignedDiscountMultiplier });
  }
  return tariffs;
}

/** alignmentBasedToll.GetToll and CheckWithPlayer. Use the mass of the
 * live ship ball, including fittings. Keep the installed tariff's precision
 * through the discount and round only when displaying whole ISK. */
export function gateToll(tariff: GateTariff, mass: number, warFactionID: number | null) {
  if (!(mass > 0) || !Number.isFinite(mass)) return null;
  const aligned = warFactionID !== null && tariff.alignmentRestrictionList.includes(warFactionID);
  const cost = Math.max(tariff.minCost, Math.pow(mass * tariff.pricePerKilo, tariff.exponent) + tariff.fixedAddition);
  const amount = Math.round(aligned ? cost * tariff.alignedDiscountMultiplier : cost);
  return Number.isSafeInteger(amount) && amount >= 0 ? { amount, aligned } : null;
}

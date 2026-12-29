export const CONCORD_LP_ISSUER = 1000125;

export function decodeConcordLpRates(reply: unknown): ReadonlyMap<number, number> {
  if (!Array.isArray(reply)) throw new Error("The CONCORD exchange rates could not be read.");
  const rates = new Map<number, number>();
  for (const pair of reply) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [issuer, rate] = pair;
    if (Number.isSafeInteger(issuer) && issuer > 0 && Number.isFinite(rate) && rate > 0) rates.set(issuer, rate);
  }
  return rates;
}

export function maximumConcordExchange(source: number, target: number, rate: number): number {
  return Math.max(0, Math.min(Math.floor(source * rate), 0x7fffffff - target));
}

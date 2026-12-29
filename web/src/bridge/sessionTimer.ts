/** A sample of this pilot's session change clock, in simulation milliseconds. */
export interface SessionChangeSample {
  readonly durationMs: number;
  readonly remainingMs: number;
  readonly sampledAtMs: number;
  readonly rate: number;
}

export function decodeSessionChange(value: unknown): SessionChangeSample | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { durationMs, remainingMs, sampledAtMs, rate } = value as Partial<SessionChangeSample>;
  if (typeof durationMs !== "number" || !Number.isSafeInteger(durationMs) || durationMs <= 0 ||
      typeof remainingMs !== "number" || !Number.isSafeInteger(remainingMs) || remainingMs <= 0 || remainingMs > durationMs ||
      typeof sampledAtMs !== "number" || !Number.isSafeInteger(sampledAtMs) || sampledAtMs < 0 ||
      typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) return undefined;
  return { durationMs, remainingMs, sampledAtMs, rate };
}

/** Estimate between status samples. Hiding the indicator cannot authorize an action. */
export function sessionTimeLeft(sample: SessionChangeSample, now: number): number {
  return Math.max(0, sample.remainingMs - Math.max(0, now - sample.sampledAtMs) * sample.rate);
}

export interface ReactivationDial {
  remainingMs: number;
  /** Advance clockwise from six o'clock as the remaining arc gets shorter. */
  angle: string;
}

/** ShipModuleReactivationTimer uses simulation time. An uninitialised clock has no reading. */
export function reactivationDial(period: readonly [number, number] | null | undefined, simNow: number): ReactivationDial | null {
  if (!period || !Number.isFinite(simNow) || simNow <= 0) return null;
  const [start, end] = period;
  const duration = end - start;
  if (!Number.isFinite(duration) || start <= 0 || duration <= 0 || simNow >= end) return null;
  const remainingMs = Math.min(duration, end - simNow);
  return { remainingMs, angle: (360 * remainingMs / duration).toFixed(1) + "deg" };
}

/** ShowReloadLeft drains its ramp. A reactivation that ends later already covers the wait. */
export function reloadRamp(reload: { startedAtMs: number; durationMs: number } | null | undefined,
  now: number, reactivation?: ReactivationDial | null): number | null {
  if (!reload || !Number.isFinite(reload.durationMs) || reload.durationMs <= 0) return null;
  const left = reload.startedAtMs + reload.durationMs - now;
  return left > 0 && left <= reload.durationMs && left >= (reactivation?.remainingMs ?? 0)
    ? left / reload.durationMs : null;
}

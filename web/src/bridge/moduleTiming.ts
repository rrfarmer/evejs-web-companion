/** Absolute millisecond readings from separate clocks. A missing simulation
 * sample leaves station fits and sessions without a park on their receipt clock. */
export interface ModuleWindow {
  readonly startedAtMs: number;
  readonly startedAtSimMs?: number;
  readonly durationMs: number;
}

export function moduleElapsed(timer: ModuleWindow, now: number, sim?: number): number {
  const start = timer.startedAtSimMs;
  if (sim !== undefined && start !== undefined && Number.isFinite(sim) && Number.isFinite(start) && sim > 0 && start > 0) {
    return Math.max(0, sim - start);
  }
  return now - timer.startedAtMs;
}

export function moduleWindow<T extends ModuleWindow>(
  timer: T | null | undefined,
  now: number,
  sim?: number,
): T | null {
  if (!timer || !Number.isFinite(timer.durationMs) || timer.durationMs <= 0) return null;
  const elapsed = moduleElapsed(timer, now, sim);
  if (!(elapsed >= 0 && elapsed < timer.durationMs)) return null;
  const startedAtMs = now - elapsed;
  return timer.startedAtMs === startedAtMs ? timer : { ...timer, startedAtMs };
}

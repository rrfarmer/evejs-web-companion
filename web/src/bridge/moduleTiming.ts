/** Absolute millisecond readings from separate clocks. A missing simulation
 * sample leaves station fits and sessions without a park on their receipt clock. */
interface ModuleWindow {
  readonly startedAtMs: number;
  readonly startedAtSimMs?: number;
  readonly durationMs: number;
}

export function moduleWindow<T extends ModuleWindow>(
  timer: T | null | undefined,
  now: number,
  sim?: number,
): T | null {
  if (!timer || !Number.isFinite(timer.durationMs) || timer.durationMs <= 0) return null;
  const start = timer.startedAtSimMs;
  if (sim !== undefined && start !== undefined && Number.isFinite(sim) && Number.isFinite(start) && sim > 0 && start > 0) {
    const elapsed = Math.max(0, sim - start);
    return elapsed < timer.durationMs ? { ...timer, startedAtMs: now - elapsed } : null;
  }
  return now >= timer.startedAtMs && now < timer.startedAtMs + timer.durationMs ? timer : null;
}

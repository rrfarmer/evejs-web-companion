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

export interface ModuleRepairProgress {
  readonly remainingMs: number;
  /** Fraction of module HP left to repair, on the same scale as the ship snapshot. */
  readonly damage: number;
}

/** GetTotalDamageWhileRepairing. Each linked gun has its own start. Project
 * only the accepted repairs, leaving the last ship reading intact for cancellation.
 * A finished timer stays at zero while StopModuleRepair is pending. */
export function moduleRepairProgress(
  members: readonly number[],
  repairOf: (id: number) => ModuleWindow | null,
  shares: Readonly<Record<number, number>> | null | undefined,
  now: number,
  sim?: number,
): ModuleRepairProgress | null {
  let active = false;
  let remainingMs = 0;
  let damage = 0;
  for (const id of members) {
    const timer = repairOf(id);
    if (!timer) continue;
    active = true;
    if (!(timer.durationMs > 0) || !Number.isFinite(timer.durationMs)) continue;
    const elapsed = Math.max(0, moduleElapsed(timer, now, sim));
    const left = Math.max(0, timer.durationMs - elapsed);
    remainingMs = Math.max(remainingMs, left);
    const share = shares?.[id] ?? 0;
    if (share > 0) damage = Math.max(damage, Math.min(1, share) * (left / timer.durationMs));
  }
  return active ? { remainingMs, damage } : null;
}

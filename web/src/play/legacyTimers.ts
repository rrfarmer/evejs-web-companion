import type { ModuleCycle } from "../store/types.ts";
import { moduleWindow, type ModuleWindow } from "../bridge/moduleTiming.ts";

export interface RackClock {
  wall: number;
  sim: number | undefined;
}

function hasClock(sim: number | undefined): sim is number {
  return sim !== undefined && Number.isFinite(sim) && sim > 0;
}

/** PulseGroupHighlight samples every 200 wall ms but advances with the simulation. */
export function groupPulse(start: RackClock, now: RackClock): number {
  const elapsed = hasClock(start.sim) && hasClock(now.sim) ? now.sim - start.sim : now.wall - start.wall;
  return Math.min(1, 0.8 + 0.4 * Math.cos(Math.max(0, elapsed) / 500));
}

/** ShipModuleButton.DoActivateRampsThread. Let the first half of the first cycle absorb
 * a short delivery offset. A late attachment to a repeating module joins it in progress. */
function cycleElapsed(cycle: ModuleCycle, now: RackClock): number {
  const stamp = cycle.simulation;
  if (!stamp || !hasClock(now.sim)) return now.wall - cycle.startedAtMs!;
  const offset = stamp.observed === null ? 0 : stamp.observed - stamp.start;
  const decay = stamp.observed === null ? 0 : Math.max(0, 1 - 2 * Math.max(0, now.sim - stamp.observed) / cycle.durationMs);
  return Math.max(0, now.sim - stamp.start - (Math.abs(offset) <= 1000 ? offset * decay : 0));
}

export function cycleRamp(cycle: ModuleCycle | null | undefined, now: RackClock, asked?: RackClock) {
  if (!cycle || cycle.startedAtMs === null || !Number.isFinite(cycle.durationMs) || cycle.durationMs <= 0) return null;
  const elapsed = cycleElapsed(cycle, now);
  if (!Number.isFinite(elapsed) || elapsed < 0) return null;
  const durationMs = cycle.durationMs;
  const within = cycle.repeating ? elapsed % durationMs : Math.min(elapsed, durationMs);
  // The rack shares a wall-clock window with its click handler. Project only the
  // current frame, so the sweep and the last paid cycle both follow time dilation.
  let windingDown = null;
  if (asked && asked.wall >= cycle.startedAtMs) {
    const request = cycleElapsed(cycle, asked);
    const base = cycle.repeating ? Math.floor(request / durationMs) * durationMs : 0;
    // In limbo the legacy rack hides the ramp at the boundary, even if the
    // stopped-effect notification is a frame late. Never show another shot.
    if (elapsed >= base + durationMs) return { fraction: null, windingDown: null };
    if (elapsed >= base) windingDown = { startedAtMs: now.wall - (elapsed - base), durationMs };
  }
  return { fraction: within / durationMs, windingDown };
}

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

export interface RackTimers {
  /** Current cycle and its simulation source for intervening frames. */
  cycle?: number | null;
  cycleTimer?: { source: ModuleCycle; asked?: RackClock };
  /** Last confirmed stop and the end of its reactivation delay, in simulation ms. */
  reactivationPeriod?: readonly [number, number] | null;
  reactivation?: ReactivationDial | null;
  reload?: ModuleWindow | null;
  windingDown?: ModuleWindow | null;
}

/** SetDeactivating disables the button body, including Shift-click. The
 * separate overload strip and keyboard command still have their own path. */
export function rackStopping(module: RackTimers, clock: RackClock): boolean {
  const cycle = module.cycleTimer;
  if (cycle?.asked) return !!cycleRamp(cycle.source, clock, cycle.asked)?.windingDown;
  return !!moduleWindow(module.windingDown, clock.wall, clock.sim);
}

export function rackSlotBusy(module: RackTimers, clock: RackClock): boolean {
  return !!moduleWindow(module.reload, clock.wall, clock.sim) || rackStopping(module, clock);
}

/** Advance the same snapshot used by the button, tooltip and stop glow.
 * Keep the server deadline fixed across pauses and changes in dilation. */
export function advanceRackTimers(module: RackTimers, clock: RackClock): boolean {
  const { cycleTimer, reactivationPeriod } = module;
  if (!cycleTimer && !module.windingDown && !module.reload && !reactivationPeriod) return false;
  if (cycleTimer) {
    const ramp = cycleRamp(cycleTimer.source, clock, cycleTimer.asked);
    module.cycle = ramp?.fraction ?? null;
    module.windingDown = ramp?.windingDown ?? null;
  } else if (module.windingDown) {
    module.windingDown = moduleWindow(module.windingDown, clock.wall, clock.sim);
  }
  if (module.reload) module.reload = moduleWindow(module.reload, clock.wall, clock.sim);
  if (reactivationPeriod && hasClock(clock.sim)) module.reactivation = reactivationDial(reactivationPeriod, clock.sim);
  return true;
}

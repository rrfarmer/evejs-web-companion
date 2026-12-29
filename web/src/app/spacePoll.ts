// The local game port projects positions from the pilot's running ballpark. Three.js
// also receives Destiny events between reads. Poll the overview once a second while
// a visible client has a space grid, including a docked structure's control seat.
// Skip overlapping reads. Navigation and autopilot manage their own commands.
export const SPACE_POLL_INTERVAL_MS = 1_000;

/**
 * How often the LOCKED-TARGET list is re-read, in milliseconds.
 *
 * ⚠ DELIBERATELY NOT THE SNAPSHOT'S RATE. The targets read rode the snapshot
 * beat, so raising the overview's refresh from 1 Hz to 3 Hz silently tripled a
 * second, unrelated owner call as well — six gateway calls a second per pilot
 * where there had been two, against an owner that serialises them. The comment
 * on that read already recorded gateway contention timing it out once before.
 *
 * Locking happens on human timescales: the server acquires a lock over a second
 * or more, and the list changes when a player clicks something. A second is
 * plenty, and it stays a second however smooth the grid is made.
 */
export const TARGETS_POLL_INTERVAL_MS = 1_000;

/**
 * Is a targets read due? `lastReadAtMs` is null before the first one.
 *
 * Kept here, next to the cadence it enforces, so the rule is one testable
 * decision rather than a comparison buried in the poll's callback.
 */
export function targetsReadIsDue(lastReadAtMs: number | null, nowMs: number): boolean {
  if (lastReadAtMs === null || !Number.isFinite(lastReadAtMs)) {
    return true;
  }
  // A clock that has jumped backwards must not freeze the read for ever.
  if (nowMs < lastReadAtMs) {
    return true;
  }
  return nowMs - lastReadAtMs >= TARGETS_POLL_INTERVAL_MS;
}

export interface SpacePollerDeps {
  /** Perform one snapshot read. Rejections are swallowed by the poller. */
  readonly refresh: () => Promise<void> | void;
  /** Whether polling should currently run (in space AND the panel is open). */
  readonly shouldPoll: () => boolean;
  readonly intervalMs?: number;
  readonly setInterval?: (handler: () => void, ms: number) => unknown;
  readonly clearInterval?: (handle: unknown) => void;
}

export interface SpacePoller {
  /** Start polling (no-op when already running). */
  start(): void;
  stop(): void;
  /** True while the timer is armed (for tests/diagnostics). */
  running(): boolean;
  /** Run one cycle now, honouring the in-flight guard. Used by tests. */
  tick(): Promise<void>;
}

export function createSpacePoller(deps: SpacePollerDeps): SpacePoller {
  const intervalMs = deps.intervalMs ?? SPACE_POLL_INTERVAL_MS;
  const setTimer = deps.setInterval ?? ((handler, ms) => setInterval(handler, ms));
  const clearTimer =
    deps.clearInterval ?? ((handle) => clearInterval(handle as ReturnType<typeof setInterval>));

  let handle: unknown = null;
  let inFlight = false;

  async function cycle(): Promise<void> {
    // Stop as soon as the ship is out of space (docked) or the panel closed —
    // the poll must not keep a docked player's session busy.
    if (!deps.shouldPoll()) {
      stop();
      return;
    }
    // A slow read must never queue behind itself; skipping a beat is correct.
    if (inFlight) {
      return;
    }
    inFlight = true;
    try {
      await deps.refresh();
    } catch {
      // A failed read is surfaced through the store by the flow; the poller
      // simply tries again next beat rather than tearing itself down.
    } finally {
      inFlight = false;
    }
  }

  function stop(): void {
    if (handle !== null) {
      clearTimer(handle);
      handle = null;
    }
  }

  return {
    start() {
      if (handle !== null) {
        return;
      }
      handle = setTimer(() => void cycle(), intervalMs);
    },
    stop,
    running() {
      return handle !== null;
    },
    tick: cycle,
  };
}

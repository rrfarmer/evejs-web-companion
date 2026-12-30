import { filetimeToUnixMs } from "../bridge/activity.ts";
import { isListValue, unwrapLong } from "../bridge/wire.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";

export interface SafeLogoffState {
  readonly deadlineMs: number;
  readonly quitting: boolean;
  readonly aborting: boolean;
  readonly completed: boolean;
}

/** SafeLogoffTimer2 shows the extra second and waits at 0.1 for the ship service.
 * A local clock reaching the deadline cannot log a pilot off. */
export function logoffSeconds(timer: SafeLogoffState, simMs: number): string {
  return timer.completed ? "0.0" : Math.max(0.1, 1 + (timer.deadlineMs - simMs) / 1000).toFixed(1);
}

function conditions(value: unknown): string[] {
  const rows: readonly unknown[] = Array.isArray(value) ? value : isListValue(value) ? value.items : [];
  return rows.filter((row): row is string => typeof row === "string" && row !== "");
}

/** SafeLogoff replies with failed requirements. The countdown, interruption
 * and completion arrive separately on the pilot's notification stream. */
export function createSafeLogoff(
  call: (method: "SafeLogoff" | "AbortSafeLogoff") => Promise<unknown>,
  notify: (labels: readonly string[], failed: boolean) => Promise<void>,
) {
  const state = createSignal<SafeLogoffState | null>(null);
  let pending: object | null = null;

  function reset() {
    pending = null;
    state.set(null);
  }

  async function start() {
    if (pending || state.get()) return;
    const request = pending = {};
    try {
      const failed = conditions(await call("SafeLogoff"));
      if (pending === request && failed.length) await notify(failed, true);
    } finally {
      if (pending === request) pending = null;
    }
  }

  function choose(quitting: boolean) {
    const running = state.get();
    if (running && !running.completed && !running.aborting) state.set({ ...running, quitting });
  }

  async function abort() {
    const running = state.get();
    if (!running || running.completed || running.aborting) return;
    const aborting = { ...running, aborting: true };
    state.set(aborting);
    try {
      await call("AbortSafeLogoff");
      if (state.get() === aborting) reset();
    } catch (error) {
      if (state.get() !== aborting) return;
      state.set(running);
      throw error;
    }
  }

  function notice(method: string, args: readonly unknown[]) {
    const running = state.get();
    if (running?.completed) return;
    if (method === "OnSafeLogoffTimerStarted") {
      const deadlineMs = filetimeToUnixMs(unwrapLong(args[0]));
      if (deadlineMs === null || deadlineMs === running?.deadlineMs) return;
      pending = null;
      state.set({ deadlineMs, quitting: false, aborting: false, completed: false });
    } else if (method === "OnSafeLogoffActivated" && running) {
      state.set({ ...running, aborting: false, completed: true });
    } else if (method === "OnSafeLogoffAborted" || method === "OnSafeLogoffFailed") {
      const failed = method === "OnSafeLogoffFailed";
      if (!running && !pending && !failed) return;
      reset();
      void notify(conditions(failed ? args[0] : args), failed);
    }
  }

  return { state: readonlySignal(state), start, choose, abort, notice, reset };
}

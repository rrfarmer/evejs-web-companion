import { sessionTimeLeft, type SessionChangeSample } from "../bridge/sessionTimer.ts";

export const UNDOCK_STEPS = 3;
export const UNDOCK_DELAY_MS = 5000;

/** undockingSvc.GetUndockDelay uses the next whole second of simulation time. */
export function undockDelayMs(session: SessionChangeSample | undefined, now = Date.now()): number {
  const left = session ? sessionTimeLeft(session, now) : 0;
  return Math.max(UNDOCK_DELAY_MS, (Math.floor(left / 1000) + 1) * 1000);
}

// The native countdown chooses its duration once, then sleeps in three
// simulation-time steps. Cancelling any step leaves the ship docked.
export function waitForDeparture(signal: AbortSignal, progress: (step: number) => void,
  dilation: () => number | null | undefined, session?: SessionChangeSample): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  const delay = undockDelayMs(session);
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let step = 0;
    const finish = (go: boolean) => {
      signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      resolve(go);
    };
    const abort = () => finish(false);
    function advance() {
      if (step === UNDOCK_STEPS) return finish(true);
      const rate = dilation() ?? session?.rate;
      const pace = rate && rate > 0 && rate <= 1 ? rate : 1;
      const start = Math.round(delay * step / UNDOCK_STEPS);
      const end = Math.round(delay * (step + 1) / UNDOCK_STEPS);
      timer = setTimeout(advance, Math.ceil((end - start) / pace));
      progress(step++);
    }
    signal.addEventListener("abort", abort, { once: true });
    advance();
  });
}

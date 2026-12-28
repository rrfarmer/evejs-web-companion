// undockingSvc._Undock_Thread waits in simulation time before issuing the
// one-way request. A canceled countdown must never issue a belated undock.
export const UNDOCK_STEPS = 3;
export const UNDOCK_DELAY_MS = 5000;

export function waitForDeparture(signal: AbortSignal, progress: (step: number) => void,
  dilation: () => number | null | undefined): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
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
      const rate = dilation();
      const pace = rate && rate > 0 && rate <= 1 ? rate : 1;
      const start = Math.round(UNDOCK_DELAY_MS * step / UNDOCK_STEPS);
      const end = Math.round(UNDOCK_DELAY_MS * (step + 1) / UNDOCK_STEPS);
      timer = setTimeout(advance, Math.ceil((end - start) / pace));
      progress(step++);
    }
    signal.addEventListener("abort", abort, { once: true });
    advance();
  });
}

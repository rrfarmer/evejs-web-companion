// What a pilot needs before the game is shown: their own ship, and in space the sky of their system. It is read before
// the character is selected, because selecting puts the ship in space, where others can act on it. Everything else (the
// stations, gates, planets and other ships) is read when it is seen, as before.

/** A wait for something that may never come ends after this long. Docked, nothing can happen to the ship meanwhile. */
export const BEFORE_ENTRY_LIMIT_MS = 120_000;
export const DOCKED_LIMIT_MS = 120_000;
export const IN_SPACE_LIMIT_MS = 20_000;

export interface EntryStep { readonly label: string; run(): Promise<unknown> }

export interface EnteringPilot {
  readonly shipTypeID: number | null;
  readonly solarSystemID: number | null;
  readonly stationID: number | null;
}

/** entryLoaders.ts; apart, so that the rules here need no 3D code. */
export interface EntryLoaders {
  ship(typeID: number): Promise<unknown>;
  sky(solarSystemID: number): Promise<unknown>;
}

export function entrySteps(pilot: EnteringPilot, load: EntryLoaders): EntryStep[] {
  const { shipTypeID, solarSystemID, stationID } = pilot;
  const steps: EntryStep[] = [];
  if (shipTypeID) steps.push({ label: "Loading your ship", run: () => load.ship(shipTypeID) });
  if (solarSystemID && !stationID) steps.push({ label: "Loading the system", run: () => load.sky(solarSystemID) });
  return steps;
}

/** Runs the steps in order. One that fails does not stop the pilot: the game shows a stand-in for what is missing. */
export async function runEntrySteps(steps: readonly EntryStep[], report: (label: string) => void, stopped: () => boolean): Promise<void> {
  for (const step of steps) {
    if (stopped()) return;
    report(step.label);
    try { await step.run(); } catch (error) { console.warn(`${step.label}:`, error); }
  }
}

/** Resolves when `work` is done, when `skip` is aborted, or after `limitMs`, whichever is first. Never rejects. */
export function waitAtMost(work: Promise<unknown>, limitMs: number, skip: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (skip.aborted) { resolve(); return; }
    const done = (): void => {
      clearTimeout(timer);
      skip.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, limitMs);
    skip.addEventListener("abort", done, { once: true });
    work.then(done, done);
  });
}

/** Resolves once `ready` says so. It ends by itself when `skip` is aborted, so nothing keeps asking. */
export async function untilReady(ready: () => boolean, skip: AbortSignal, everyMs = 200): Promise<void> {
  while (!skip.aborted && !ready()) await new Promise((resolve) => setTimeout(resolve, everyMs));
}

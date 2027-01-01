import type { Ask } from "../bridge/ask.ts";
import type { ScanFullState } from "../bridge/boundSmallServices.ts";
import { decodeIDList } from "../bridge/structures.ts";

/** One sensorSuite.OnEnterSpace subscription. Structure access belongs to the pilot and system. */
export function createFlightSensors(
  ask: Ask, act: Ask, whenFree: (job: () => Promise<unknown>) => Promise<unknown> = job => job(),
) {
  let visit = 0;
  let system: number | null = null;
  let generation = 0;
  let requested = "";
  let retryAccess = false;
  let dockable: ReadonlySet<number> | null = null;
  const refreshAccess = () => {
    if (system === null || !requested) return;
    const token = ++generation;
    retryAccess = false;
    void ask("structureDirectory", "GetMyDockableStructures", [system]).then(value => {
      if (generation === token) dockable = new Set(decodeIDList(value));
    }, () => {
      // Keep previously known access until a later refresh can answer.
      if (generation === token) retryAccess = true;
    });
  };
  const sites = (at: number, scan: ScanFullState) => {
    if (system !== at) return;
    const key = scan.structures.map(site => site.siteID).join(",");
    if (key === requested && !retryAccess) return;
    requested = key;
    if (key) refreshAccess();
    else { ++generation; dockable = null; retryAccess = false; }
  };
  // A gate's destination notification can arrive before the flight order
  // has finished changing the session. Only the newest visit needs a tracker.
  let orders = 0;
  let pending = false;
  function register(entered: number) {
    void whenFree(() => {
      if (visit !== entered || system === null) return Promise.resolve(null);
      if (orders) {
        pending = true;
        return Promise.resolve(null);
      }
      return act("scanMgr", "SignalTrackerRegister", []);
    }).catch(() => { /* GetFullState still supplies the local sites. */ });
  }

  return {
    async duringOrder<T>(run: () => Promise<T>): Promise<T> {
      ++orders;
      try {
        return await run();
      } finally {
        if (--orders === 0 && pending) {
          pending = false;
          register(visit);
        }
      }
    },
    enter(next: number | null, cached?: ScanFullState) {
      if (system === next) return;
      system = next;
      ++generation;
      const entered = ++visit;
      pending = false;
      dockable = null;
      requested = "";
      retryAccess = false;
      if (next !== null) {
        register(entered);
        if (cached) sites(next, cached);
      }
    },
    sites,
    refreshAccess,
    dockable(at: number) { return system === at ? dockable : null; },
  };
}

import { EXORDIUM_REGION } from "../bridge/academyShips.ts";
import { starterSystem } from "../bridge/systemSecurity.ts";
import type { CrimewatchClientStates } from "../bridge/boundCrimewatch.ts";
import type { SystemGraph } from "../nav/routeSolver.ts";

export const EXIT_SEEN = "has_seen_exit_dialog";
export const FLAGGED_LABEL = "UI/Safespace/CantEnterExordiumWhileFlagged";

export function entryFlag(pilot: number | null, states: Pick<CrimewatchClientStates, "suspects" | "criminals"> | undefined): boolean {
  return !!pilot && !!states && [states.criminals, states.suspects].some(set => set.members.some(id => Number(id) === pilot));
}

type MapParents = Pick<SystemGraph, "parentOf">;

function exordium(graph: MapParents, systemID: number) {
  const constellation = graph.parentOf?.(systemID);
  const region = constellation ? graph.parentOf?.(constellation) : null;
  return region ? region === EXORDIUM_REGION : starterSystem(systemID);
}

interface StarterOptions {
  readonly flagged: () => boolean;
  readonly notify: () => void;
  readonly academyShip: () => Promise<boolean>;
  readonly starterSchool: () => Promise<boolean>;
  readonly atWarOrInMilitia: () => Promise<boolean>;
  readonly seen: () => boolean;
  readonly markSeen: () => void;
  readonly confirm: (first: { atWar: boolean } | null) => Promise<boolean>;
}

/** stargate.client.jump_checks runs the entry veto before any warnings,
 * and the Exordium exit choice last. Recheck after each asynchronous read. */
export function createStarterTravel(options: StarterOptions) {
  function canEnter(destination: number) {
    if (!starterSystem(destination) || !options.flagged()) return true;
    options.notify();
    return false;
  }

  async function leave(graph: MapParents, origin: number, destination: number, current: () => boolean) {
    if (!current()) return false;
    if (!exordium(graph, origin) || exordium(graph, destination)) return true;
    const academy = await options.academyShip();
    if (!current()) return false;
    // The Academy loan restriction has its own server refusal and travel conversation.
    if (academy) return true;

    const first = !options.seen() && await options.starterSchool();
    if (!current()) return false;
    const panel = first ? { atWar: await options.atWarOrInMilitia() } : null;
    if (!current() || !await options.confirm(panel) || !current()) return false;
    options.markSeen();
    return true;
  }
  return { canEnter, leave };
}

import type { MoonResource } from "../bridge/moonMining.ts";
import { MOON_GROUP, surveyDestination, type SurveyLaunch, type SurveyNotice } from "../bridge/moonSurvey.ts";
import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";
import type { SpaceSnapshot } from "../store/types.ts";

export interface MoonProbe extends SurveyLaunch {
  readonly number: number;
  /** Undefined until the physical probe arrives. Null means that ray found no moon. */
  readonly destination?: number | null;
}

export interface MoonScan {
  readonly moonID: number;
  readonly solarSystemID: number;
  readonly name: string | null;
  readonly products: readonly MoonResource[];
}

export interface MoonSurvey {
  readonly probes: ReadableSignal<readonly MoonProbe[]>;
  readonly scans: ReadableSignal<readonly MoonScan[]>;
  readonly openRequests: ReadableSignal<number>;
  clear(moonID?: number): void;
}

/** Personal results last for the pilot session, including across jumps. Active probes belong to one grid session. */
export function createMoonSurvey(nonMoon: (name: string | null) => void) {
  const probes = createSignal<readonly MoonProbe[]>([]);
  const scans = createSignal<readonly MoonScan[]>([]);
  const openRequests = createSignal(0);
  let number = 0;
  function observe(space: SpaceSnapshot | null) {
    const current = probes.get();
    if (!space?.inSpace || space.stateValid === false || !current.some(p => p.destination === undefined)) return;
    let changed = false;
    const updated = current.map(p => {
      if (p.destination !== undefined) return p;
      const ball = space.entities.find(row => row.itemID === p.probeID);
      if (!ball || ball.motionAvailable === false || !Math.hypot(ball.velocity.x, ball.velocity.y, ball.velocity.z)) return p;
      changed = true;
      return { ...p, destination: surveyDestination(p, ball.velocity, space.entities) };
    });
    if (changed) probes.set(updated);
  }
  function receive(notice: SurveyNotice, space: SpaceSnapshot | null, systemID: number | null) {
    if (notice.kind === "remove") {
      probes.update(rows => rows.filter(row => row.probeID !== notice.probeID));
      return;
    }
    if (notice.kind === "launch") {
      if (probes.get().some(p => p.probeID === notice.launch.probeID)) return;
      probes.update(rows => [...rows, { ...notice.launch, number: ++number }]);
      observe(space);
    } else {
      const moonID = notice.kind === "result" ? notice.moonID : notice.celestialID;
      const target = space?.entities.find(row => row.itemID === moonID);
      if (notice.kind === "empty") {
        if (!target) return;
        if (target.groupID !== MOON_GROUP) return nonMoon(target.name);
      }
      const solarSystemID = space?.solarSystemID ?? systemID;
      if (!solarSystemID) return;
      const result: MoonScan = {
        moonID, solarSystemID, name: target?.name ?? null,
        products: notice.kind === "result" ? notice.products : [],
      };
      scans.update(rows => [...rows.filter(row => row.moonID !== moonID), result].sort((a, b) => a.moonID - b.moonID));
    }
    openRequests.update(n => n + 1);
  }
  function leaveSystem() {
    if (probes.get().length) probes.set([]);
  }
  const view: MoonSurvey = {
    probes: readonlySignal(probes), scans: readonlySignal(scans), openRequests: readonlySignal(openRequests),
    clear(moonID) {
      scans.update(rows => moonID === undefined ? [] : rows.filter(row => row.moonID !== moonID));
    },
  };
  return {
    view, receive, observe, leaveSystem,
    reset() {
      leaveSystem();
      view.clear();
      number = 0;
    },
  };
}

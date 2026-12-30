import { KEEP_AT_RANGE_DEFAULT_M, ORBIT_DEFAULT_M, WARP_LIMITS_M } from "../bridge/movementWrites.ts";
import type { ClientStore } from "../store/clientStore.ts";
import { createSignal, type ReadableSignal } from "../store/signals.ts";

export type DistanceAction = "Orbit" | "KeepAtRange" | "WarpTo";

const initial = { Orbit: ORBIT_DEFAULT_M, KeepAtRange: KEEP_AT_RANGE_DEFAULT_M, WarpTo: 0 };
const limits = { Orbit: [500, 1_000_000], KeepAtRange: [50, 1_000_000], WarpTo: WARP_LIMITS_M } as const;

const choices = {
  Orbit: { action: "OrbitObject", label: "Orbit", setting: "SetDefaultOrbitDistance" },
  KeepAtRange: { action: "Submenus/KeepAtRange", label: "Keep at Range", setting: "SetDefaultKeepAtRangeDistance" },
  WarpTo: { action: "Submenus/WarpToWithin", label: "Warp to Within", setting: "SetDefaultWarpWithinDistance" },
} as const;

export const DISTANCE_MENU_WORDS = Object.values(choices).map(({ setting }) => "UI/Inflight/" + setting);

export function distanceAction(key: string): DistanceAction | null {
  return key === "orbit" ? "Orbit" : key === "keep" ? "KeepAtRange" : key === "warp" ? "WarpTo" : null;
}

export function distanceMenu(kind: DistanceAction) {
  const { label, setting } = choices[kind];
  return { path: "UI/Inflight/" + setting, label: "Set Default " + label + " Distance" };
}

/** movementFunctions.SetDefaultDist uses a whole number of metres. */
export function distancePrompt(kind: DistanceAction, current: number) {
  const [min, max] = limits[kind];
  const { action, label, setting } = choices[kind];
  const fromDist = min.toLocaleString("en-US"), toDist = max.toLocaleString("en-US");
  return {
    min, max, value: current, startEmpty: current === 0,
    captionLabel: "UI/Inflight/" + action, caption: label,
    hintLabel: "UI/Inflight/" + setting + "Hint", hintArgs: { fromDist, toDist },
    hint: `Enter a distance between ${fromDist} and ${toDist} metres.`,
  };
}

export function validDefaultDistance(kind: DistanceAction, metres: unknown): metres is number {
  const [min, max] = limits[kind];
  return typeof metres === "number" && Number.isSafeInteger(metres) && metres >= min && metres <= max;
}

type Ranges = Record<string, unknown>;

function readRanges(value: string | null): Ranges {
  try {
    const saved: unknown = JSON.parse(value ?? "{}");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) return saved as Ranges;
  } catch { /* Ignore a corrupt local preference. */ }
  return {};
}

/** defaultRangeUtils. The current pilot's generic entry is the last distance chosen.
 * Orbit and keep also retain the distance for each ship type flown in space. */
export function movementDefaults(store: ClientStore, read: (key: string) => string | null, write: (key: string, value: string) => void) {
  const warp = createSignal(0);
  let pilot: number | null | undefined;
  const cache = new Map<DistanceAction, Ranges>();
  const name = (kind: DistanceAction) => `defaultType${kind}Dist`;

  function ranges(kind: DistanceAction): Ranges {
    const id = store.station.get().online?.characterID ?? null;
    if (id !== pilot) {
      pilot = id;
      cache.clear();
    }
    let values = cache.get(kind);
    if (!values) {
      values = id === null ? {} : readRanges(read(name(kind)));
      cache.set(kind, values);
    }
    return values;
  }

  function shipType(kind: DistanceAction): number {
    const ship = store.flight.get().status;
    if (kind === "WarpTo" || !ship?.inSpace || !ship.shipID || ship.structureID) return 0;
    const type = ship.shipTypeID;
    return type && type > 0 && Number.isSafeInteger(type) ? type : 0;
  }

  function distance(kind: DistanceAction): number {
    const values = ranges(kind), specific = values[shipType(kind)];
    if (validDefaultDistance(kind, specific)) return specific;
    return validDefaultDistance(kind, values[0]) ? values[0] : initial[kind];
  }

  function setDistance(kind: DistanceAction, metres: number): void {
    if (!validDefaultDistance(kind, metres)) throw Error("Choose a distance within the allowed range.");
    const saved = ranges(kind);
    if (pilot === null) return;
    const next: Ranges = { ...saved, 0: metres };
    const type = shipType(kind);
    if (type) next[type] = metres;
    cache.set(kind, next);
    write(name(kind), JSON.stringify(next));
    if (kind === "WarpTo") warp.set(metres);
  }

  function refreshWarp(): number {
    const metres = distance("WarpTo");
    warp.set(metres);
    return metres;
  }
  const warpDistance: ReadableSignal<number> = {
    get: refreshWarp,
    subscribe(listener) {
      const stopPilot = store.station.subscribe(refreshWarp);
      const stopValue = warp.subscribe(listener);
      return () => { stopPilot(); stopValue(); };
    },
  };
  return { warpDistance, keepWarpDistance: (metres: number) => setDistance("WarpTo", metres), distance, setDistance };
}

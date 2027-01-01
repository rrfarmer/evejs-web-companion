import { routeJumps, routeMarkers, type RouteMarker } from "../nav/routeMarkers.ts";
import { createSignal, type ReadableSignal } from "../store/signals.ts";
import type { RouteWindowWaypoints } from "./flow.ts";

export interface HudRouteMarker extends RouteMarker {
  readonly typeID: number | null;
  readonly name: string | null;
}

export interface HudRoute {
  readonly markers: readonly HudRouteMarker[];
  /** Only a plotted route can light a gate or draw a line on the map. */
  readonly systems: readonly number[];
  readonly firstWaypoint: number | null;
  readonly jumps: number | null;
  readonly count: "exact" | "unknown" | "minimum" | null;
}

const isSystem = (id: number) => id >= 30_000_000 && id < 40_000_000;
function unknownOrigin(id: number) {
  // Wormhole, Abyssal, Void and hidden systems (InfoPanelRoute.UpdateHeaderText).
  return [31, 32, 34, 36].includes(Math.floor(id / 1_000_000));
}

/** Combine the star map's path with the original destinations. A missing leg
 * has no jump estimate. The pilot can still inspect or remove the waypoints. */
export function hudRoute(origin: number, ids: readonly number[], plan: RouteWindowWaypoints | null): HudRoute {
  const places = plan?.currentSystemID === origin ? plan.waypoints : [];
  const byID = new Map(places.map(place => [place.id, place]));
  const systemOf = (id: number) => isSystem(id) ? id : byID.get(id)?.solarSystemID ?? null;
  const outside = unknownOrigin(origin);
  const complete = ids.length === places.length && places.every((w, i) =>
    ids[i] === w.id && systemOf(w.id) !== null && (!w.unreachable || (outside && i === 0)));
  const path: number[] = [];
  const systems: number[] = [];
  if (complete) {
    if (!outside && ids.length) systems.push(origin);
    for (const w of places) {
      const systemID = systemOf(w.id)!;
      path.push(...w.between);
      systems.push(...w.between);
      if (systems.at(-1) !== systemID) {
        path.push(systemID);
        systems.push(systemID);
      }
      if (!isSystem(w.id)) path.push(w.id);
    }
  }
  const jumps = complete ? routeJumps(path, origin, systemOf) : null;
  const markers = routeMarkers(complete ? path : ids, ids, origin, systemOf).map(marker => {
    const place = byID.get(marker.destinationID);
    return {
      ...marker,
      typeID: isSystem(marker.destinationID) ? 5 : place?.typeID ?? null,
      name: place?.placeName ?? null,
      numJumps: complete ? marker.numJumps : 0,
    };
  });
  return {
    markers, systems: outside ? [] : systems,
    firstWaypoint: complete ? ids[0] ?? null : null, jumps,
    count: !ids.length ? null : outside ? (jumps ?? 0) > 1 ? "minimum" : "unknown" : complete ? "exact" : null,
  };
}

/** One read for the route panel, sky, overview and F9 map. A slow reply for
 * an old destination or gate lock must never paint over the current one. */
export function createHudRoute(input: {
  flight: ReadableSignal<unknown>;
  station: ReadableSignal<unknown>;
  settings: ReadableSignal<unknown>;
  waypoints: ReadableSignal<readonly number[]>;
  origin(): number | null;
  pilot(): number | null;
  read(): Promise<RouteWindowWaypoints | null>;
}): ReadableSignal<HudRoute | null> {
  const current = createSignal<HudRoute | null>(null);
  let watchers = 0, revision = 0, queued = false;
  let stop: (() => void)[] = [];

  function refresh() {
    revision++;
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!watchers) return;
      const ids = input.waypoints.get(), origin = input.origin(), version = revision;
      if (!ids.length || origin === null) { current.set(null); return; }
      void input.read().catch(() => null).then(plan => {
        if (version === revision) current.set(hudRoute(origin, ids, plan));
      });
    });
  }
  function start() {
    let pilot = input.pilot(), system = input.origin();
    const moved = () => {
      if (pilot === input.pilot() && system === input.origin()) return;
      pilot = input.pilot();
      system = input.origin();
      current.set(null);
      refresh();
    };
    stop = [input.waypoints.subscribe(refresh), input.settings.subscribe(refresh),
      input.flight.subscribe(moved), input.station.subscribe(moved)];
  }
  return {
    get: current.get,
    subscribe(listener) {
      if (++watchers === 1) start();
      const unsubscribe = current.subscribe(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        unsubscribe();
        if (--watchers) return;
        revision++;
        for (const off of stop) off();
        stop = [];
        current.set(null);
      };
    },
  };
}

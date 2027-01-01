import assert from "node:assert/strict";
import test from "node:test";
import { createSignal } from "../store/signals.ts";
import type { RouteWindowWaypoint, RouteWindowWaypoints } from "./flow.ts";
import { createHudRoute, hudRoute } from "./hudRoute.ts";

const home = 30002187, near = 30002086, far = 30100000, station = 60008494, keep = 1030000022211;
function place(id: number, extra: Partial<RouteWindowWaypoint> = {}): RouteWindowWaypoint {
  return { id, what: null, within: [], solarSystemID: id, typeID: 5, placeName: null,
    unreachable: false, between: [], ...extra };
}
function draw(waypoints: RouteWindowWaypoint[], currentSystemID = home) {
  return hudRoute(currentSystemID, waypoints.map(w => w.id), { currentSystemID, waypoints });
}

test("the origin is on the map but has no marker, and a waypoint is marked in visit order", () => {
  const route = draw([place(far, { between: [near] }), place(near)]);
  assert.deepEqual(route.systems, [home, near, far, near]);
  assert.deepEqual(route.markers.map(m => [m.destinationID, m.kind, m.numJumps]), [
    [near, "normal", 1], [far, "waypoint", 2], [near, "waypoint", 3],
  ]);
  assert.equal(route.jumps, 3);
  assert.equal(route.count, "exact");
  assert.equal(route.firstWaypoint, far);
});

test("stations and structures replace their own system marker and retain the destination link", () => {
  const dock = place(station, { solarSystemID: home, typeID: 1932, placeName: "Amarr VIII" });
  const structure = place(keep, { solarSystemID: far, within: [20000123, 10000001], typeID: 35834, placeName: "Keep" });
  const route = draw([dock, structure]);
  assert.equal(route.jumps, 1);
  assert.deepEqual(route.systems, [home, far]);
  assert.deepEqual(route.markers.map(m => [m.kind, m.solarSystemID, m.typeID, m.name, m.numJumps]), [
    ["station", home, 1932, "Amarr VIII", 0], ["station", far, 35834, "Keep", 1],
  ]);
  assert.equal(draw([dock]).jumps, 0);
});

test("an unreachable leg keeps unplotted waypoints available without creating a one-jump route", () => {
  const route = draw([place(near), place(far, { unreachable: true })]);
  assert.deepEqual(route.markers.map(m => m.destinationID), [near, far]);
  assert.deepEqual(route.systems, []);
  assert.equal(route.jumps, null);
  assert.equal(route.count, null);
  assert.equal(route.firstWaypoint, null);
  assert.equal(hudRoute(home, [far], null).count, null);
  assert.equal(hudRoute(home, [near], { currentSystemID: far, waypoints: [place(near)] }).count, null);
  assert.equal(hudRoute(home, [near, keep], { currentSystemID: home, waypoints: [place(near)] }).jumps, null);
});

test("unknown origins use unknown or minimum distance and never light a gate into known space", () => {
  for (const origin of [31000001, 32000002, 34000001, 36000001]) {
    const first = place(home, { unreachable: true });
    assert.equal(draw([first], origin).count, "unknown");
    const route = draw([first, place(far, { between: [near] })], origin);
    assert.equal(route.count, "minimum");
    assert.equal(route.jumps, 3);
    assert.deepEqual(route.systems, []);
  }
});

test("the panel and overview share a read and ignore old replies on edits, moves, lock refresh and close", async () => {
  const waypoints = createSignal<readonly number[]>([near]);
  const settings = createSignal(0), flight = createSignal(home), station = createSignal(1);
  const reads: ((value: RouteWindowWaypoints) => void)[] = [];
  const view = createHudRoute({
    flight, station, settings, waypoints, origin: flight.get, pilot: station.get,
    read: () => new Promise(resolve => reads.push(resolve)),
  });
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  const one = view.subscribe(() => {}), two = view.subscribe(() => {});
  await settle();
  assert.equal(reads.length, 1);
  waypoints.set([far]);
  settings.set(1);
  await settle();
  reads[1]!({ currentSystemID: home, waypoints: [place(far, { between: [near] })] });
  await settle();
  reads[0]!({ currentSystemID: home, waypoints: [place(near)] });
  await settle();
  assert.deepEqual(view.get()?.systems, [home, near, far]);
  one();
  waypoints.set([far]); // same destination, gate access changed
  await settle();
  flight.set(near);
  assert.equal(view.get(), null);
  await settle();
  reads[2]!({ currentSystemID: home, waypoints: [place(far)] });
  await settle();
  assert.equal(view.get(), null);
  reads[3]!({ currentSystemID: near, waypoints: [place(far)] });
  await settle();
  assert.deepEqual(view.get()?.systems, [near, far]);
  station.set(2);
  assert.equal(view.get(), null);
  await settle();
  two();
  reads[4]!({ currentSystemID: near, waypoints: [place(far)] });
  settings.set(2);
  await settle();
  assert.equal(reads.length, 5);
  assert.equal(view.get(), null);
});

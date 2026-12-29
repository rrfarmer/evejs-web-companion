import assert from "node:assert/strict";
import test from "node:test";
import { decodeSpaceSnapshot } from "../bridge/space.ts";
import { unixMsToFiletime } from "../bridge/activity.ts";
import { createClientStore } from "../store/clientStore.ts";
import { createAppFlow } from "./flow.ts";
import { createMoonSurvey } from "./moonSurvey.ts";

const solarSystemID = 30002813, moonID = 40178435;
const launch = {
  typeID: 18637, probeID: 4200000000000001, range: 1e8, origin: { x: 1e11, y: 0, z: 0 },
  delayMs: 135000, expiryMs: 1799999999321,
};
function scene(speed?: number) {
  return decodeSpaceSnapshot({ inSpace: true, solarSystemID, entities: [
    { itemID: moonID, name: "Test III - Moon 1", isGlobal: true, position: { ...launch.origin, x: 1e11 + 700000 }, radius: 400000, groupID: 8 },
    { itemID: 40178434, name: "Test III", isGlobal: true, position: { ...launch.origin, y: 1e7 }, radius: 2000000, groupID: 7 },
    ...(speed === undefined ? [] : [{ itemID: launch.probeID, velocity: { x: speed, y: 0, z: 0 }, groupID: 492 }]),
  ] });
}

test("trackers wait for the physical probe, take its first velocity and never steer with the pilot", () => {
  const tracker = createMoonSurvey(() => assert.fail());
  const { probes, openRequests } = tracker.view;
  tracker.receive({ kind: "launch", launch }, scene(), solarSystemID);
  tracker.receive({ kind: "launch", launch }, scene(), solarSystemID);
  assert.equal(probes.get().length, 1);
  assert.equal(openRequests.get(), 1);
  tracker.observe(scene(0));
  assert.equal(probes.get()[0]?.destination, undefined);
  tracker.observe(scene(30_000));
  tracker.observe(scene(-30_000));
  assert.equal(probes.get()[0]?.destination, moonID);
  assert.equal(probes.get()[0]?.number, 1);
  tracker.receive({ kind: "remove", probeID: launch.probeID }, null, null);
  assert.deepEqual(probes.get(), []);
  assert.equal(openRequests.get(), 1);
  tracker.receive({ kind: "launch", launch }, scene(-30_000), solarSystemID);
  assert.equal(probes.get()[0]?.destination, null);
  assert.equal(probes.get()[0]?.number, 2);
});

test("empty moons are recorded, missing celestials ignored and non-moons reported without a false result", () => {
  const messages: (string | null)[] = [];
  const tracker = createMoonSurvey(name => messages.push(name));
  const { scans, openRequests } = tracker.view;
  tracker.receive({ kind: "empty", celestialID: 40178434 }, scene(), solarSystemID);
  tracker.receive({ kind: "empty", celestialID: 40178436 }, scene(), solarSystemID);
  assert.deepEqual(messages, ["Test III"]);
  assert.equal(openRequests.get(), 0);
  tracker.receive({ kind: "empty", celestialID: moonID }, scene(), solarSystemID);
  assert.deepEqual(scans.get(), [{ moonID, name: "Test III - Moon 1", solarSystemID, products: [] }]);
  assert.equal(openRequests.get(), 1);
});

test("results replace by moon, persist across jumps, clear individually and never reach a different pilot", () => {
  const tracker = createMoonSurvey(() => assert.fail());
  const products = [{ typeID: 45490, fraction: 1 }];
  const { scans, probes, openRequests } = tracker.view;
  tracker.receive({ kind: "launch", launch }, scene(30_000), solarSystemID);
  tracker.receive({ kind: "empty", celestialID: moonID }, scene(), solarSystemID);
  tracker.receive({ kind: "result", moonID, products }, scene(), solarSystemID);
  tracker.leaveSystem();
  assert.equal(probes.get().length, 0);
  assert.deepEqual(scans.get(), [{ moonID, name: "Test III - Moon 1", solarSystemID, products }]);
  tracker.receive({ kind: "result", moonID: 40139393, products }, null, 30002187);
  assert.deepEqual(scans.get().map(row => row.solarSystemID), [30002187, solarSystemID]);
  tracker.view.clear(moonID);
  assert.equal(scans.get().length, 1);
  assert.equal(openRequests.get(), 4);
  tracker.reset();
  assert.equal(scans.get().length, 0);
  tracker.receive({ kind: "launch", launch }, scene(), solarSystemID);
  assert.equal(probes.get()[0]?.number, 1);
});

test("the game-port response can announce a launch before its own ballpark and replay results without duplicate opens", async () => {
  const store = createClientStore();
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000001, characterName: "Survey pilot", corporationID: 1000009, corpRole: "0",
    stationID: null, structureID: null, solarSystemID,
  } });
  const packet = (sequence: number, method: string, ...args: unknown[]) => ({
    cursor: { epoch: "survey", sequence }, method, args, kind: "client", service: null,
  });
  const first = packet(1, "OnNewMoonProbe", { type: "object", name: "util.KeyVal", args: {
    type: "dict", entries: [
      ["probeID", launch.probeID], ["typeID", launch.typeID], ["pos", [launch.origin.x, 0, 0]],
      ["maxScanRange", launch.range], ["delay", launch.delayMs],
      ["expiry", { type: "long", value: String(unixMsToFiletime(launch.expiryMs)) }],
    ],
  } });
  const result = packet(2, "OnMoonScanComplete", moonID, { type: "dict", entries: [[45512, 0.3778], [45496, 0.6222]] });
  const end = packet(3, "OnRemoveMoonProbe", launch.probeID);
  const reads = [[first], [first, result, end], [result, end]];
  const requests: string[] = [];
  const flow = createAppFlow(store, { gamePortStreamOnly: true, fetch: async input => {
    const path = String(input);
    if (path === "/api/words") return Response.json({ ok: true, available: false });
    if (path === "/api/map/graph") return Response.json({ ok: true, systems: [] });
    requests.push(path);
    return Response.json({ ok: true, space: scene(reads.length === 3 ? 30000 : undefined), notifications: reads.shift() });
  } });
  await flow.loadSpaceSnapshot();
  assert.equal(flow.moonSurvey.probes.get()[0]?.destination, moonID);
  await flow.loadSpaceSnapshot();
  await flow.loadSpaceSnapshot();
  assert.equal(flow.moonSurvey.openRequests.get(), 2);
  assert.equal(flow.moonSurvey.probes.get().length, 0);
  assert.deepEqual(flow.moonSurvey.scans.get()[0]?.products.map(p => p.fraction), [0.6222, 0.3778]);
  assert.deepEqual(requests, Array(3).fill("/api/bridge/space/snapshot"));
});

test("an empty launcher gets only one stop per effect, after the final charge count in a multi-event", async () => {
  const store = createClientStore();
  const characterID = 140000001, shipID = 1990013210, moduleID = 1990013211;
  store.apply({ type: "character/online", station: null, character: {
    characterID, characterName: "Survey pilot", corporationID: 1000009, corpRole: "0",
    stationID: null, structureID: null, solarSystemID,
  } });
  const changes: string[] = [];
  const shot = ["OnModuleAttributeChange", characterID, [shipID, 27, 18637], 805, 1, 0, 1, 1];
  const effect = (time: number, on: number) => ["OnGodmaShipEffect", moduleID, 101, time, on, on, null, 1, 2000, false, null];
  const events = [[effect(3, 0), 20], [effect(2, 1), 20], [shot, 20]];
  const flow = createAppFlow(store, { gamePortStreamOnly: true, fetch: async input => {
    if (String(input) === "/api/map/graph") return Response.json({ ok: true, systems: [] });
    return Response.json({ ok: true, space: scene(), notifications: [
      { method: "OnMultiEvent", kind: "client", args: [{ type: "list", items: events }] },
    ] });
  } });
  const apply = store.apply.bind(store);
  store.apply = event => {
    if (event.type === "targeting/cycle") changes.push(event.running ? "start" : "stop");
    if (event.type === "fitting/charge-quantity") changes.push("quantity " + event.changes[0]?.quantity);
    return apply(event);
  };
  await flow.loadSpaceSnapshot();
  assert.deepEqual(changes, ["quantity 0", "stop"]);
});

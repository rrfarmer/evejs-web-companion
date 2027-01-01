// The travel autopilot's warp, made as the client's autopilot makes it (the plan's Phase 6b), through the real
// flow over a faked BFF.
//
// Until 2026-10-11 the page's autopilot warped by the menu's call at nought (beyonce.CmdWarpToStuff('item', id,
// minRange=0)). A client's autopilot warps by a call of its own, CmdWarpToStuffAutopilot(destinationID)
// (autopilot.py, AP_WarpToDestID, 462 on), and nearer than a warp's least distance it opens the throttle and
// follows its destination at nought (AP_ApproachDestID, 448 on). Tranquility has the run recorded: the
// autopilot's warp, the throttle, the follow and the jump, gate after gate.
//
// This server stops that warp ten kilometres short and refuses it from nearer than about 160 km (measured on
// 2026-10-11 from a capsule: refused 160.0 km off a gate and taken at 160.5; refused 159.9 km off a station and
// taken at 160.1). So the page approaches from under its floor for that call, which is 162.5 km for a small hull.

import test from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";

const ALPHA = 30000001;
const BRAVO = 30000002;
const ORIGIN = 60000004;
const DROPOFF = 60000019;
const GATE = 50000112;
const FAR_GATE = 50000211;
const SHIP = 9001;
const SHIP_RADIUS_M = 50;
const GATE_RADIUS_M = 3000;
const GRAPH = {
  ok: true,
  systems: { [ALPHA]: "Alpha", [BRAVO]: "Bravo" },
  security: { [ALPHA]: 1, [BRAVO]: 0.9 },
  edges: [[ALPHA, BRAVO, GATE, FAR_GATE], [BRAVO, ALPHA, FAR_GATE, GATE]],
};
const IN_SPACE = { inSpace: true, docked: false, solarSystemID: ALPHA, stationID: null, structureID: null, shipID: SHIP, shipMode: "STOP", shipSpeedFraction: 0 };

/** A pilot in space in Alpha with Bravo's gate `metres` from its hull, and a BFF that says what it was asked. */
function harness(metres: number, onPlan?: () => Promise<void>, docked = false, local = false) {
  const store = createClientStore();
  const asked: Record<string, unknown>[] = [];
  const paths: string[] = [];
  const flow = createAppFlow(store, { livePush: false, fetch: (async (input: unknown, init?: { body?: unknown }) => {
    const path = String(input);
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    paths.push(path);
    let answer: unknown = { ok: true, result: null, notifications: [] };
    if (path === "/api/map/graph") answer = GRAPH;
    if (path.startsWith("/api/map/resolve/")) answer = { ok: true, id: BRAVO, kind: "system", solarSystemID: BRAVO, systemName: "Bravo" };
    if (path === "/api/map/resolve/" + DROPOFF) {
      // SetWaypoint reads the station type first. The planner then resolves the route.
      if (paths.filter((entry) => entry === path).length > 1) await onPlan?.();
      answer = { ok: true, id: DROPOFF, stationID: DROPOFF, stationTypeID: 1531, stationName: "Pier", kind: "station", solarSystemID: local ? ALPHA : BRAVO, systemName: "Bravo" };
    }
    if (path === "/api/bridge/flight/status") answer = {
      ok: true, flight: docked ? { ...IN_SPACE, inSpace: false, docked, stationID: ORIGIN } : IN_SPACE, notifications: [],
    };
    if (path === "/api/bridge/space/snapshot") answer = { ok: true, notifications: [], space: {
      inSpace: true, solarSystemID: ALPHA, shipID: SHIP, sampledAtMs: Date.now(),
      ship: { itemID: SHIP, typeID: 670, radius: SHIP_RADIUS_M, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, mode: "STOP" },
      entities: [{ itemID: local ? DROPOFF : GATE, kind: local ? "station" : "stargate", typeID: local ? 1531 : 16, name: local ? "Pier" : "Stargate (Bravo)", radius: GATE_RADIUS_M, position: { x: metres + SHIP_RADIUS_M + GATE_RADIUS_M, y: 0, z: 0 } }],
    } };
    if (path === "/api/bridge/call") {
      asked.push(body);
      answer = { ok: true, service: body.service, method: body.method, result: null, notifications: [] };
    }
    return { ok: true, status: 200, async json() { return answer; } };
  }) as unknown as typeof fetch });
  /** The route to Bravo begun, and the autopilot's first order to the ship waited for. */
  const firstOrder = async () => {
    const outcome = await flow.startRoute(BRAVO);
    for (let waited = 0; waited < 1500 && !asked.some((each) => each.method === "CmdWarpToStuffAutopilot" || each.method === "CmdWarpToStuff" || each.method === "CmdFollowBall"); waited += 10) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    flow.abortRoute();
    return outcome;
  };
  return { asked, paths, firstOrder, flow, store };
}

const order = (method: string, args: readonly unknown[]) => ({ service: "beyonce", method, args, kwargs: null, pilot: true, confirm: true });
const dungeonCheck = { service: "keeper", method: "GetCurrentDungeonForCharacter", args: [], kwargs: null, pilot: true };

test("the autopilot warps to a far gate by the client's autopilot's own call, and by no other", async () => {
  for (const metres of [5_000_000_000, 163_000, 162_500]) {
    const pilot = harness(metres);
    const outcome = await pilot.firstOrder();
    assert.equal(outcome.started, true, JSON.stringify(outcome));
    assert.deepEqual(pilot.asked, [dungeonCheck, order("CmdWarpToStuffAutopilot", [GATE])], `${metres} m off the gate`);
    // The pilot's flight was read before the order, and no route of a warp's was asked.
    assert.ok(pilot.paths.indexOf("/api/bridge/flight/status") < pilot.paths.indexOf("/api/bridge/call"));
    assert.deepEqual(pilot.paths.filter((path) => path.startsWith("/api/bridge/flight/warp")), []);
  }
});

function onboard(docked = false, onPlan?: () => Promise<void>, target = { local: false, metres: 5_000_000_000 }) {
  const h = harness(target.metres, onPlan, docked, target.local);
  h.store.apply({
    type: "character/online",
    character: {
      characterID: 140000051, characterName: "Courier", stationID: docked ? ORIGIN : null,
      structureID: null, solarSystemID: ALPHA, corporationID: 1000002,
    },
    station: null,
  });
  return h;
}

test("a delayed game-port lock changes the Route panel and jump counts without removing overview gates", async t => {
  const store = createClientStore();
  const via = 30000003, exit = 50000113;
  let here = ALPHA, locked = true;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const flow = createAppFlow(store, { livePush: false, gamePortStreamOnly: true, fetch: async (input, init) => {
    const path = String(input);
    let answer: unknown = { ok: true, result: null, notifications: [] };
    if (path === "/api/map/graph") answer = {
      ...GRAPH, systems: { ...GRAPH.systems, [via]: "Charlie" }, security: { ...GRAPH.security, [via]: 1 },
      edges: [...GRAPH.edges, [ALPHA, via, exit, 50000301], [via, BRAVO, 50000302, 50000212]],
    };
    if (path === "/api/bridge/flight/status") answer = { ok: true, flight: { ...IN_SPACE, solarSystemID: here }, notifications: [] };
    if (path === "/api/public-gateway/request") {
      const request = JSON.parse(String(init?.body)).request;
      if (request.endsWith(".lock.api.GetRestrictedSystemsRequest")) {
        answer = { ok: true, statusCode: 200, payload: { solarsystems: [{ sequential: ALPHA }] } };
      } else if (request.endsWith(".lock.api.GetRequest")) {
        await held;
        answer = { ok: true, statusCode: locked ? 200 : 404, payload: locked ? {
          gate: { sequential: exit }, expiry: { seconds: String(Math.floor(Date.now() / 1000) + 300) },
        } : null };
      }
    }
    return { ok: true, status: 200, json: async () => answer } as Response;
  } });
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000051, characterName: "Courier", stationID: null, structureID: null,
    solarSystemID: ALPHA, corporationID: 1000002,
  } });
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  t.after(async () => { release(); here = via; await flow.loadFlightStatus(); });
  await flow.loadFlightStatus();
  flow.setDestination(BRAVO);
  await settle();
  let refreshed = 0;
  t.after(flow.waypoints.subscribe(() => refreshed++));
  const first = flow.routeWindowWaypoints();
  flow.requestAutopilotJumps(ALPHA, [BRAVO]);
  await settle();
  const count = () => store.names.get().autopilotJumps[ALPHA + ":" + BRAVO];
  assert.equal(count(), undefined);
  release();
  assert.deepEqual((await first)?.waypoints[0]?.between, [via]);
  await settle();
  assert.equal(count(), 2);
  assert.equal(refreshed, 2);
  assert.equal((await flow.nearbyGates(ALPHA)).length, 2);
  assert.equal((await flow.routeOfWaypoints())?.jumps, 2);
  here = via;
  await flow.loadFlightStatus();
  assert.equal(count(), undefined);
  locked = false;
  here = ALPHA;
  await flow.loadFlightStatus();
  assert.equal((await flow.routeOfWaypoints())?.jumps, 1);
  assert.deepEqual(flow.waypoints.get(), [BRAVO]);
});

test("spoken autopilot orders distinguish gates from the last station and hand off the close approach", async () => {
  for (const [local, metres, command, voice, text] of [
    [false, 1_000_000, "CmdWarpToStuffAutopilot", "WarpingTo", "AutoPilotWarpingTo"],
    [false, 8_000, "CmdFollowBall", "Approaching", "AutoPilotApproaching"],
    [true, 1_000_000, "CmdWarpToStuffAutopilot", "WarpingToStation", "AutoPilotWarpingTo"],
    [true, 65_000, "CmdFollowBall", null, "AutoPilotApproaching"],
    [true, 8_000, "CmdFollowBall", "ApproachingStation", null],
  ] as const) {
    const { flow, asked } = onboard(false, undefined, { local, metres });
    const heard: string[] = [];
    const stop = flow.notificationCue.subscribe(cue => { if (cue) heard.push(cue); });
    try {
      await flow.setAutopilotToDropoff(DROPOFF);
      for (let i = 0; i < 100 && !asked.some(call => call.method === command); i++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(asked.filter(call => call.method === command).length, 1, `order at ${metres} m`);
      assert.deepEqual(heard, voice ? [`msg_AutoPilot${voice}_play`] : []);
      const messages = flow.dialogsSaid.get().map(line => line.dialog)
        .filter(key => key === "AutoPilotWarpingTo" || key === "AutoPilotApproaching");
      assert.deepEqual(messages, text ? [text] : []);
    } finally {
      stop();
      flow.deactivateAutopilot();
    }
  }
});

test("neither courier departure nor a shortcut starts autopilot in a structure seat", async () => {
  for (const inSpace of [true, false]) {
    const { flow, store, asked } = onboard();
    const status = decodeFlightStatus({ ...IN_SPACE, docked: !inSpace, inSpace, structureID: SHIP });
    store.apply({ type: "flight/status", status });
    try {
      await flow.setAutopilotToDropoff(DROPOFF);
      await flow.activateAutopilot();
      assert.deepEqual(flow.waypoints.get(), [DROPOFF]);
      assert.equal(flow.autopilotOn.get(), false);
      assert.equal(store.travel.get().status, "idle");
      assert.deepEqual(asked.filter((call) => call.service === "beyonce" || call.confirm === true), []);
    } finally {
      flow.deactivateAutopilot();
    }
  }
});

test("a courier uses the HUD autopilot, keeps the waypoint on stop, and can resume", async () => {
  const { flow, store, paths } = onboard();
  try {
    await flow.setAutopilotToDropoff(DROPOFF);
    assert.equal(flow.autopilotOn.get(), true);
    assert.equal(store.travel.get().status, "running");
    assert.equal(store.travel.get().destinationStationID, DROPOFF);
    assert.deepEqual(flow.waypoints.get(), [DROPOFF]);
    const plans = () => paths.filter((path) => path.endsWith("resolve/" + DROPOFF)).length;
    const before = plans();
    await flow.setAutopilotToDropoff(DROPOFF);
    assert.equal(plans(), before, "no second run to the same place");
    flow.deactivateAutopilot();
    assert.equal(flow.autopilotOn.get(), false);
    assert.equal(store.travel.get().status, "aborted");
    assert.deepEqual(flow.waypoints.get(), [DROPOFF]);
    await flow.activateAutopilot();
    assert.equal(store.travel.get().status, "running");
    assert.equal(flow.autopilotOn.get(), true);
    flow.abortRoute();
    assert.equal(flow.autopilotOn.get(), false);
  } finally {
    flow.abortRoute();
  }
});

function heldPlan() {
  let release!: () => void;
  let arrived!: () => void;
  const ready = new Promise<void>((resolve) => { arrived = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  return { ready, release, async wait() { arrived(); await held; } };
}

test("only an explicit courier departure can start in station, and cancelling while planning prevents departure", async () => {
  const gate = heldPlan();
  const { flow, store, asked } = onboard(true, gate.wait);
  await flow.activateAutopilot();
  assert.equal(flow.autopilotOn.get(), false);
  const pending = flow.setAutopilotToDropoff(DROPOFF);
  try {
    await gate.ready;
    assert.equal(flow.autopilotOn.get(), true);
    flow.deactivateAutopilot();
    gate.release();
    await pending;
    assert.equal(store.travel.get().status, "idle");
    assert.equal(store.travel.get().failureReason, null);
    assert.deepEqual(asked.filter((request) => request.confirm === true), []);
  } finally {
    gate.release();
    flow.abortRoute();
  }
});

test("a cancelled planner cannot start or turn off a replacement route to the very same station", async () => {
  const first = heldPlan();
  const second = heldPlan();
  let n = 0;
  const { flow, store } = onboard(false, () => (++n === 1 ? first : second).wait());
  const pending = flow.setAutopilotToDropoff(DROPOFF);
  try {
    await first.ready;
    flow.deactivateAutopilot();
    const newer = flow.activateAutopilot();
    await second.ready;
    first.release();
    await pending;
    assert.equal(store.travel.get().status, "idle");
    assert.equal(flow.autopilotOn.get(), true);
    second.release();
    await newer;
    assert.equal(store.travel.get().status, "running");
    assert.equal(flow.autopilotOn.get(), true);
  } finally {
    first.release();
    second.release();
    flow.abortRoute();
  }
});

test("nearer than this server takes that warp from, the autopilot opens the throttle and follows the gate at nought, as the client's does under a warp's least distance", async () => {
  // 155 km and 160 km are where a warp at nought would be taken, and the autopilot's is refused.
  for (const metres of [30_000, 149_000, 155_000, 160_000, 162_499]) {
    const pilot = harness(metres);
    await pilot.firstOrder();
    assert.deepEqual(pilot.asked, [dungeonCheck, order("CmdSetSpeedFraction", [1]), order("CmdFollowBall", [GATE, 0])], `${metres} m off the gate`);
  }
});

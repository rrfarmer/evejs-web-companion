// An approach and a keep at range from the page, through the real flow over a faked BFF.
//
// Each is the client's own call (bridge/movementWrites.ts): beyonce's CmdFollowBall with the thing and a range, as
// a pilot's write the page means, and never the routes they went by until 2026-10-11. The routes read the pilot's
// flight before the order, to refuse a pilot that is docked, and after it, for the panel to show. The page reads
// both itself. On the game port the first read can also identify a confirmed repeat before the HUD lights up.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { flightBody, SHIP_ID, SOLAR_SYSTEM_ID } from "./botFixtures.ts";

const THING = 40009089;
const STATUS = "/api/bridge/flight/status";
const follow = (range: number) => ({ service: "beyonce", method: "CmdFollowBall", args: [THING, range], kwargs: null, pilot: true, confirm: true });

type Answer = { readonly status: number; readonly body: unknown };
/** The pilot's flight in space, its ship flying as said. */
const flying = (shipMode: string, shipFollow?: { targetID: number; range: number }): Answer => {
  const body = flightBody(false) as { flight: Record<string, unknown> };
  return { status: 200, body: { ...body, flight: { ...body.flight, shipMode, shipFollow } } };
};

/**
 * A flow for a pilot online, over a BFF that answers each reading of the pilot's flight with the next of
 * `flights` (and every one after them with the last), and a call of beyonce's as taken unless `refusal` says not.
 */
function harness(flights: readonly Answer[], refusal: string | null = null) {
  const store = createClientStore();
  store.apply({ type: "character/online", character: {
    characterID: 140000005, characterName: "Test", stationID: null,
    structureID: null, solarSystemID: SOLAR_SYSTEM_ID, corporationID: 98000000,
  }, station: null });
  const asked: { readonly path: string; readonly body: unknown }[] = [];
  let read = 0;
  const flow = createAppFlow(store, { livePush: false, perSessionToken: true, initialSessionToken: "pilot", fetch: async (input, init) => {
    const path = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    asked.push({ path, body });
    if (path === STATUS) {
      const answer = flights[Math.min(read, flights.length - 1)];
      if (answer === undefined) throw new Error("the stand-in has no flight to answer with");
      read += 1;
      return Response.json(answer.body, { status: answer.status });
    }
    if (path === "/api/bridge/call" && body.service === "beyonce" && refusal !== null) return Response.json({ ok: false, error: "CALL_REFUSED", message: refusal }, { status: 409 });
    if (path === "/api/bridge/call") return Response.json({ ok: true, service: body.service, method: body.method, result: null, notifications: [] });
    return Response.json({ ok: true });
  } });
  /** The readings of the flight and the orders to the ship, in the order they were asked. */
  const steps = () => asked.filter((each) => each.path.startsWith("/api/bridge/flight/") ||
    (each.path === "/api/bridge/call" && (each.body as { service?: string }).service === "beyonce"));
  const panel = () => {
    const flight = store.flight.get();
    return [flight.lastAction, flight.actionError, flight.status?.shipMode ?? null];
  };
  return { flow, store, asked, steps, panel };
}

test("the HUD sees the validated order before its call and gets a withdrawal on refusal", async () => {
  const { flow, steps } = harness([flying("STOP")], "Too far");
  const seen: unknown[] = [];
  const off = flow.onShipManeuver((order, now) => {
    seen.push([steps().length, now.shipID, now.solarSystemID, order]);
    return () => { seen.push("withdrawn"); };
  });
  await flow.keepAtRange(THING, 10);
  assert.deepEqual(seen, [
    [1, SHIP_ID, SOLAR_SYSTEM_ID, { mode: "FOLLOW", targetID: THING, range: 50 }],
    "withdrawn",
  ]);
  await flow.approach(SHIP_ID);
  off();
  await flow.orbit(THING, 600);
  assert.equal(seen.length, 2);
  assert.equal(steps().filter(step => step.path === "/api/bridge/call").length, 2);
});
test("an exact repeat stays quiet, but a pending stop leaves a fresh Approach available", async () => {
  const following = flying("FOLLOW", { targetID: THING, range: 50 });
  const { flow, steps } = harness([following, following, flying("FOLLOW"), following]);
  let pulses = 0;
  const unsubscribe = flow.onShipManeuver(() => { pulses += 1; });
  await flow.keepAtRange(THING, 5);
  assert.deepEqual(steps().map(step => step.path), [STATUS, STATUS]);
  assert.equal(pulses, 0);
  await flow.approach(THING);
  assert.deepEqual(steps().filter(step => step.path === "/api/bridge/call").map(step => step.body), [follow(50)]);
  assert.equal(pulses, 1);
  unsubscribe();
});

test("the panel's Approach is the page's own follow at the client's fifty metres, between two readings of the pilot's flight", async () => {
  const { flow, steps, panel } = harness([flying("STOP"), flying("FOLLOW")]);

  await flow.approach(THING);

  assert.deepEqual(steps(), [{ path: STATUS, body: null }, { path: "/api/bridge/call", body: follow(50) }, { path: STATUS, body: null }]);
  assert.deepEqual(panel(), ["Approach", null, "FOLLOW"]);
});

test("an approach told where to stop follows at that range", async () => {
  const { flow, steps } = harness([flying("STOP")]);

  await flow.approach(THING, 2500);

  assert.deepEqual(steps().filter((each) => each.path === "/api/bridge/call").map((each) => each.body), [follow(2500)]);
});

test("the panel's Keep at range is the page's own follow: at the range said, at a thousand metres where none is, and never nearer than fifty", async () => {
  for (const [range, sent] of [[5000, 5000], [undefined, 1000], [null, 1000], [10, 50]] as const) {
    const { flow, steps, panel } = harness([flying("STOP"), flying("FOLLOW")]);

    await (range === undefined ? flow.keepAtRange(THING) : flow.keepAtRange(THING, range));

    assert.deepEqual(steps(), [{ path: STATUS, body: null }, { path: "/api/bridge/call", body: follow(sent) }, { path: STATUS, body: null }], String(range));
    assert.deepEqual(panel(), ["Keep at range", null, "FOLLOW"], String(range));
  }
});

test("neither route is asked", async () => {
  const { flow, asked } = harness([flying("STOP")]);

  await flow.approach(THING);
  await flow.keepAtRange(THING, 5000);

  assert.deepEqual(asked.filter((each) => each.path === "/api/bridge/flight/approach" || each.path === "/api/bridge/flight/keep-at-range"), []);
});

test("docked, nothing is sent, and the panel says why", async () => {
  for (const [order, label] of [[(flow: ReturnType<typeof harness>["flow"]) => flow.approach(THING), "Approach"], [(flow: ReturnType<typeof harness>["flow"]) => flow.keepAtRange(THING, 5000), "Keep at range"]] as const) {
    const { flow, steps, panel } = harness([{ status: 200, body: flightBody(true) }]);

    await order(flow);

    assert.deepEqual(steps().map((each) => each.path), [STATUS, STATUS], label);
    assert.deepEqual(panel(), [null, `${label} refused: The ship is not in space; undock first.`, null], label);
  }
});

test("the pilot's own ship, what is no thing and what is no distance are ordered by no call, and the panel says which", async () => {
  const cases: readonly [(flow: ReturnType<typeof harness>["flow"]) => Promise<void>, string][] = [
    [(flow) => flow.approach(SHIP_ID), "Approach refused: A ship cannot approach itself."],
    [(flow) => flow.keepAtRange(SHIP_ID, 5000), "Keep at range refused: A ship cannot keep at range of itself."],
    [(flow) => flow.approach(0), "Approach refused: That target could not be identified."],
    [(flow) => flow.keepAtRange(0, 5000), "Keep at range refused: That target could not be identified."],
    [(flow) => flow.approach(THING, -5), "Approach refused: The approach range must be a distance in metres."],
    [(flow) => flow.keepAtRange(THING, Number.NaN), "Keep at range refused: The range to hold must be a distance in metres."],
  ];
  for (const [order, words] of cases) {
    const { flow, steps, panel } = harness([flying("STOP")]);

    await order(flow);

    assert.equal(steps().some((each) => each.path === "/api/bridge/call"), false, words);
    assert.deepEqual(panel(), [null, words, "STOP"], words);
  }
});

test("a follow the call refuses is shown as refused, in the refusal's own words, and the flight is read again", async () => {
  const { flow, steps, panel } = harness([flying("STOP"), flying("WARP")], "The pilot has no ballpark to ask: it is not in space.");

  await flow.keepAtRange(THING, 5000);

  assert.deepEqual(steps().map((each) => each.path), [STATUS, "/api/bridge/call", STATUS]);
  assert.deepEqual(panel(), [null, "Keep at range refused: The pilot has no ballpark to ask: it is not in space.", "WARP"]);
});

// ── the panel's Orbit ────────────────────────────────────────────────────────
//
// beyonce's CmdOrbit with the thing and a range, by the page's own call, and never the route it went by until
// 2026-10-11.

const orbitOf = (range: number) => ({ service: "beyonce", method: "CmdOrbit", args: [THING, range], kwargs: null, pilot: true, confirm: true });

test("Selected Item changes a default without giving an order and applies popup limits and Cancel", async () => {
  const { flow, steps } = harness([flying("STOP")]);
  await flow.approach(THING);
  const before = steps();
  for (const [kind, answer, expected] of [
    ["WarpTo", 110000, 100000], ["Orbit", 0, 500], ["KeepAtRange", 12400.4, 12400], ["Orbit", null, 500],
  ] as const) {
    const pending = flow.askDefaultDistance(kind);
    const ask = flow.quantityAsked.get()!;
    assert.equal(ask.startEmpty, kind === "WarpTo");
    assert.equal(ask.value, flow.defaultDistance(kind));
    assert.match(ask.hintLabel!, /DistanceHint$/);
    flow.answerQuantity(ask.n, answer);
    await pending;
    assert.equal(flow.defaultDistance(kind), expected);
    assert.equal(flow.quantityAsked.get(), null);
  }
  assert.deepEqual(steps(), before);
});

test("a movement prompt cannot change a different hull, system or pilot", async () => {
  for (const change of ["ship", "system", "pilot"] as const) {
    const { flow, store } = harness([flying("STOP")]);
    await flow.approach(THING);
    const status = store.flight.get().status!;
    const pending = flow.askDefaultDistance("KeepAtRange");
    const ask = flow.quantityAsked.get()!;
    if (change === "pilot") {
      store.apply({ type: "character/online", character: { ...store.station.get().online!, characterID: 719 }, station: null });
    } else {
      store.apply({ type: "flight/status", status: { ...status,
        ...(change === "ship" ? { shipID: SHIP_ID + 1 } : { solarSystemID: SOLAR_SYSTEM_ID + 1 }) } });
    }
    assert.equal(flow.quantityAsked.get(), null, change);
    flow.answerQuantity(ask.n, 4200);
    await pending;
    assert.equal(flow.defaultDistance("KeepAtRange"), 1000, change);
  }
});

test("a second quantity window retires the first distance prompt", async () => {
  const { flow } = harness([flying("STOP")]);
  await flow.approach(THING);
  const first = flow.askDefaultDistance("KeepAtRange");
  const older = flow.quantityAsked.get()!;
  const second = flow.askDefaultDistance("Orbit");
  const active = flow.quantityAsked.get()!;
  flow.answerQuantity(older.n, 17000);
  await first;
  assert.equal(flow.quantityAsked.get(), active);
  flow.answerQuantity(active.n, 20500);
  await second;
  assert.equal(flow.defaultDistance("Orbit"), 20500);
  assert.equal(flow.defaultDistance("KeepAtRange"), 1000);
});

test("default movement orders agree for the ship and selected fighters, and a one-off distance leaves the default intact", async () => {
  const { flow, steps } = harness([flying("STOP")]);
  await flow.approach(THING);
  flow.setDefaultDistance("Orbit", 7500);
  flow.setDefaultDistance("KeepAtRange", 12000);
  const orders: unknown[] = [];
  const move = flow.fighters.move.bind(flow.fighters);
  flow.fighters.move = async (order, ship) => { orders.push(order); return move(order, ship); };
  await flow.orbit(THING);
  await flow.keepAtRange(THING);
  await flow.orbit(THING, 500);
  await flow.keepAtRange(THING, 75);
  assert.deepEqual(orders, [
    ["ORBIT", THING, 7500], ["FOLLOW", THING, 12000], ["ORBIT", THING, 500], ["FOLLOW", THING, 75],
  ]);
  assert.deepEqual(steps().filter(step => step.path === "/api/bridge/call").map(step => step.body),
    [follow(50), orbitOf(7500), follow(12000), orbitOf(500), follow(75)]);
  assert.equal(flow.defaultDistance("Orbit"), 7500);
  assert.equal(flow.defaultDistance("KeepAtRange"), 12000);
});

test("the panel's Orbit is the page's own call, between two readings of the pilot's flight: at the range said, cut to a whole number, and at a thousand metres where none is", async () => {
  for (const [range, sent] of [[2500, 2500], [undefined, 1000], [null, 1000], [2500.7, 2500], [5, 5]] as const) {
    const { flow, steps, panel, asked } = harness([flying("STOP"), flying("ORBIT")]);

    await (range === undefined ? flow.orbit(THING) : flow.orbit(THING, range));

    assert.deepEqual(steps(), [{ path: STATUS, body: null }, { path: "/api/bridge/call", body: orbitOf(sent) }, { path: STATUS, body: null }], String(range));
    assert.deepEqual(panel(), ["Orbit", null, "ORBIT"], String(range));
    assert.equal(asked.some((each) => each.path === "/api/bridge/flight/orbit"), false, "the route is not asked");
  }
});

test("an orbit that cannot be ordered is ordered by no call, and the panel says why", async () => {
  const cases: readonly [(flow: ReturnType<typeof harness>["flow"]) => Promise<void>, string, boolean][] = [
    [(flow) => flow.orbit(THING, 2500), "Orbit refused: The ship is not in space; undock first.", true],
    [(flow) => flow.orbit(SHIP_ID, 2500), "Orbit refused: A ship cannot orbit itself.", false],
    [(flow) => flow.orbit(0, 2500), "Orbit refused: That target could not be identified.", false],
    [(flow) => flow.orbit(THING, -5), "Orbit refused: The orbit range must be a distance in metres.", false],
  ];
  for (const [order, words, docked] of cases) {
    const { flow, steps, panel } = harness([docked ? { status: 200, body: flightBody(true) } : flying("STOP")]);

    await order(flow);

    assert.equal(steps().some((each) => each.path === "/api/bridge/call"), false, words);
    assert.deepEqual(panel(), [null, words, docked ? null : "STOP"], words);
  }
});

test("an orbit the server will not take twice in a second is shown as refused, in the page's own words for it", async () => {
  const { flow, steps, panel } = harness([flying("ORBIT")], "ThrottleGeneric");

  await flow.orbit(THING, 2500);

  assert.deepEqual(steps().map((each) => each.path), [STATUS, "/api/bridge/call", STATUS]);
  assert.deepEqual(panel(), [null, "Orbit refused: That command came too soon after the last one. Wait a moment and try again.", "ORBIT"]);
});

// ── the panel's Stop ─────────────────────────────────────────────────────────
//
// beyonce's CmdStop with nothing, by the page's own call, and never the route it went by until 2026-10-11.

const THE_STOP = { service: "beyonce", method: "CmdStop", args: [], kwargs: null, pilot: true, confirm: true };

test("the panel's Stop is the page's own call, between two readings of the pilot's flight, and the route is not asked", async () => {
  const { flow, steps, panel, asked } = harness([flying("FOLLOW"), flying("STOP")]);

  await flow.stopShip();

  assert.deepEqual(steps(), [{ path: STATUS, body: null }, { path: "/api/bridge/call", body: THE_STOP }, { path: STATUS, body: null }]);
  assert.deepEqual(panel(), ["Stop", null, "STOP"]);
  assert.equal(asked.some((each) => each.path === "/api/bridge/flight/stop"), false);
});

test("docked, no stop is sent, and the panel says why; one the server will not take twice in a second is worded by the page", async () => {
  const docked = harness([{ status: 200, body: flightBody(true) }]);
  await docked.flow.stopShip();
  assert.equal(docked.steps().some((each) => each.path === "/api/bridge/call"), false);
  assert.deepEqual(docked.panel(), [null, "Stop refused: The ship is not in space; undock first.", null]);

  const twice = harness([flying("FOLLOW")], "ThrottleGeneric");
  await twice.flow.stopShip();
  assert.deepEqual(twice.steps().map((each) => each.path), [STATUS, "/api/bridge/call", STATUS]);
  assert.deepEqual(twice.panel(), [null, "Stop refused: That command came too soon after the last one. Wait a moment and try again.", "FOLLOW"]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { decodeFleetCenter } from "../bridge/fleetCenter.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";
import type { JsonValue } from "../bridge/wire.ts";
import { createClientStore } from "../store/clientStore.ts";
import { nameKey } from "../store/names.ts";
import { flightBody, SHIP_ID, SOLAR_SYSTEM_ID } from "./botFixtures.ts";
import { createAppFlow } from "./flow.ts";

const characterID = 140000005;
const beacon = { ownerID: 140000002, solarSystemID: 30002249, beaconID: 507 };
const device = { kind: "mobile", deployableID: 808, fleetID: 70, beacon } as const;
const order = { source: SOLAR_SYSTEM_ID, shipID: SHIP_ID, destination: device, how: "bridge" } as const;

function testPilot(applied = true) {
  const store = createClientStore();
  const state = flightBody(false) as { flight: JsonValue };
  store.apply({ type: "character/online", character: { characterID, characterName: "Test", stationID: null, structureID: null,
    solarSystemID: SOLAR_SYSTEM_ID, corporationID: 98000000 }, station: null });
  store.apply({ type: "flight/status", status: decodeFlightStatus(state.flight) });
  const calls: unknown[] = [];
  const trace: string[] = [], hulls: (number | null)[] = [];
  store.apply({ type: "names/resolved", entries: { [nameKey("system", beacon.solarSystemID)]: "Ruchy" } });
  const members = { type: "dict", entries: [[beacon.ownerID, { type: "dict", entries: [["charID", beacon.ownerID]] }]] };
  const changeFleet = (fleetID: number) => store.apply({ type: "fleet/loaded", ...decodeFleetCenter({
    ok: true, characterID, fleetID, reads: {
      GetInitState: { result: { type: "dict", entries: [["fleetID", fleetID], ["members", members]] } },
      GetWings: { result: { type: "dict", entries: [] } }, GetMotd: { result: "" },
      GetJoinRequests: { result: { type: "dict", entries: [] } }, GetFleetComposition: { result: { type: "list", items: [] } },
    },
  }), readError: null, refreshedAtMs: 1 });
  let pending: (() => void) | undefined;
  let dispatch: (() => void) | undefined;
  const flow = createAppFlow(store, { livePush: false, gamePortStreamOnly: true, fetch: async (input, init) => {
    if (String(input) === "/api/bridge/flight/status") {
      pending?.();
      pending = undefined;
      return Response.json(state);
    }
    if (String(input) === "/api/bridge/flight/jump-through-fleet") {
      trace.push("dispatch");
      calls.push(JSON.parse(String(init?.body)));
      return Response.json({ ...state, applied, result: null });
    }
    if (String(input) === "/api/bridge/call") {
      const body = JSON.parse(String(init?.body));
      if (body.method.startsWith("Cmd")) {
        calls.push(body);
        trace.push("dispatch");
        dispatch?.();
        if (!applied) return Response.json({ ok: false, code: "InsufficientFuel", message: "More fuel required." }, { status: 400 });
      }
      return Response.json({ ok: true, service: body.service, method: body.method, result: null, notifications: [] });
    }
    return Response.json({ ok: false }, { status: 404 });
  } });
  flow.onShipManeuver((order, now) => {
    if (order.mode !== "CYNO") return;
    trace.push([order.preparing ? "prepare" : "confirm", order.bridge ? "bridge" : "jump", order.systemName].join(" "));
    hulls.push(now.shipID);
    return () => trace.push("cancel");
  });
  function light() {
    changeFleet(device.fleetID);
    store.apply({ type: "fleet/deployable-beacon", deployableID: device.deployableID, beacon, active: true });
  }
  return {
    flow, store, light, changeFleet, calls, trace, hulls,
    duringStatus(run: () => void) { pending = run; },
    duringCommand(run: () => void) { dispatch = run; },
  };
}

test("the bridge provider sends one confirmed pilot order and remains in the original system", async () => {
  const pilot = testPilot();
  pilot.light();
  await pilot.flow.travelToCyno(order);
  assert.deepEqual(pilot.calls, [{ service: "beyonce", method: "CmdBridgeToFleetDeployableBeacon", args: [808, 30002249, 507], kwargs: null, pilot: true, confirm: true }]);
  assert.equal(pilot.store.flight.get().status?.solarSystemID, SOLAR_SYSTEM_ID);
});

test("a field that expires or changes fleet during the status read cannot reach the transport", async () => {
  for (const switchFleet of [false, true]) {
    const pilot = testPilot();
    pilot.light();
    pilot.duringStatus(() => {
      if (switchFleet) pilot.changeFleet(71);
      else pilot.store.apply({ type: "fleet/deployable-beacon", deployableID: 808, beacon, active: false });
    });
    await pilot.flow.travelToCyno(order);
    assert.deepEqual(pilot.calls, []);
    assert.deepEqual(pilot.trace, []);
    assert.match(pilot.store.flight.get().actionError ?? "", /field changed/);
  }
});

test("a structure bridge or conduit prompts for a fleet before making any flight request", async () => {
  const pilot = testPilot();
  const destination = { kind: "structure", beacon: { solarSystemID: 30002249, structureID: 90002,
    typeID: 35840, ownerID: 98000001, state: 1, itemName: "Beacon" } } as const;
  let attempted = false;
  pilot.duringStatus(() => { attempted = true; });
  for (const how of ["bridge", "group"] as const) await pilot.flow.travelToCyno({ ...order, how, destination });
  assert.equal(attempted, false);
  assert.deepEqual(pilot.calls, []);
  assert.deepEqual(pilot.trace, []);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(pilot.flow.dialogsSaid.get().at(-1)?.dialog, "FleetNotInFleet");
});

test("fleet members, mobile beacons and structures prepare before dispatch and confirm the correct verb", async () => {
  for (const how of ["jump", "group", "bridge"] as const) {
    for (const via of ["mobile", "structure", "member"] as const) {
      const pilot = testPilot();
      pilot.light();
      if (via === "member") {
        pilot.store.apply({ type: "fleet/jump-beacon", characterID: beacon.ownerID, beacon: { ...beacon, typeID: 21094 } });
        await pilot.flow.toFleetMemberBeacon(beacon.ownerID, how);
      } else {
        const destination = via === "mobile" ? device : { kind: "structure", beacon: {
          solarSystemID: beacon.solarSystemID, structureID: 90002, typeID: 35840, ownerID: 98000001, state: 1, itemName: "Beacon",
        } } as const;
        await pilot.flow.travelToCyno({ ...order, destination, how });
      }
      const verb = how === "bridge" ? "bridge" : "jump";
      assert.deepEqual(pilot.trace, [`prepare ${verb} Ruchy`, "dispatch", `confirm ${verb} Ruchy`], how + " " + via);
      assert.deepEqual(pilot.hulls, [SHIP_ID, SHIP_ID]);
    }
  }
});

test("a refused bridge clears the pending caption and still reaches the flight error handler", async () => {
  const pilot = testPilot(false);
  pilot.light();
  await pilot.flow.travelToCyno(order);
  assert.deepEqual(pilot.trace, ["prepare bridge Ruchy", "dispatch", "cancel"]);
  assert.match(pilot.store.flight.get().actionError ?? "", /refused/);
});

test("jump through uses the passenger hull, sends the provider's ship and needs a confirmed flight", async () => {
  for (const applied of [true, false]) {
    const pilot = testPilot(applied);
    pilot.light();
    const portal = { solarSystemID: beacon.solarSystemID, beaconID: beacon.beaconID };
    const ride = { shipID: 51, characterID: beacon.ownerID, portal, passengerShipID: SHIP_ID, originID: SOLAR_SYSTEM_ID };
    await pilot.flow.jumpThroughFleet(ride);
    assert.deepEqual(pilot.trace, []);
    pilot.store.apply({ type: "fleet/bridge", shipID: ride.shipID, portal });
    await pilot.flow.jumpThroughFleet(ride);
    assert.deepEqual(pilot.trace, ["prepare jump Ruchy", "dispatch", applied ? "confirm jump Ruchy" : "cancel"]);
    assert.deepEqual(pilot.hulls, applied ? [SHIP_ID, SHIP_ID] : [SHIP_ID]);
    assert.deepEqual(pilot.calls, [{ otherShipID: 51, otherCharID: beacon.ownerID, ...portal, confirm: true }]);
  }
});

test("a session update before the jump reply can confirm the same ship at the destination only", async () => {
  for (const [shipID, solarSystemID, expected] of [
    [SHIP_ID, beacon.solarSystemID, true],
    [SHIP_ID + 1, beacon.solarSystemID, false],
    [SHIP_ID, beacon.solarSystemID + 1, false],
  ] as const) {
    const pilot = testPilot();
    pilot.light();
    pilot.duringCommand(() => {
      pilot.store.apply({ type: "flight/status", status: { ...pilot.store.flight.get().status!, shipID, solarSystemID } });
    });
    await pilot.flow.travelToCyno({ ...order, how: "jump" });
    assert.deepEqual(pilot.trace, ["prepare jump Ruchy", "dispatch", ...(expected ? ["confirm jump Ruchy"] : [])]);
  }
});

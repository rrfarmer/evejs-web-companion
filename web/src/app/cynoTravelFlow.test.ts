import assert from "node:assert/strict";
import test from "node:test";
import { decodeFleetCenter } from "../bridge/fleetCenter.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";
import type { JsonValue } from "../bridge/wire.ts";
import { createClientStore } from "../store/clientStore.ts";
import { flightBody, SHIP_ID, SOLAR_SYSTEM_ID } from "./botFixtures.ts";
import { createAppFlow } from "./flow.ts";

const characterID = 140000005;
const beacon = { ownerID: 140000002, solarSystemID: 30002249, beaconID: 507 };
const device = { kind: "mobile", deployableID: 808, fleetID: 70, beacon } as const;
const order = { source: SOLAR_SYSTEM_ID, shipID: SHIP_ID, destination: device, how: "bridge" } as const;

function testPilot() {
  const store = createClientStore();
  const state = flightBody(false) as { flight: JsonValue };
  store.apply({ type: "character/online", character: { characterID, characterName: "Test", stationID: null, structureID: null,
    solarSystemID: SOLAR_SYSTEM_ID, corporationID: 98000000 }, station: null });
  store.apply({ type: "flight/status", status: decodeFlightStatus(state.flight) });
  const calls: unknown[] = [];
  const changeFleet = (fleetID: number) => store.apply({ type: "fleet/loaded", ...decodeFleetCenter({
    ok: true, characterID, fleetID, reads: {
      GetInitState: { result: { type: "dict", entries: [["fleetID", fleetID]] } },
      GetWings: { result: { type: "dict", entries: [] } }, GetMotd: { result: "" },
      GetJoinRequests: { result: { type: "dict", entries: [] } }, GetFleetComposition: { result: { type: "list", items: [] } },
    },
  }), readError: null, refreshedAtMs: 1 });
  let pending: (() => void) | undefined;
  const flow = createAppFlow(store, { livePush: false, gamePortStreamOnly: true, fetch: async (input, init) => {
    if (String(input) === "/api/bridge/flight/status") {
      pending?.();
      pending = undefined;
      return Response.json(state);
    }
    if (String(input) === "/api/bridge/call") {
      const body = JSON.parse(String(init?.body));
      if (body.method.startsWith("Cmd")) calls.push(body);
      return Response.json({ ok: true, service: body.service, method: body.method, result: null, notifications: [] });
    }
    return Response.json({ ok: false }, { status: 404 });
  } });
  function light() {
    changeFleet(device.fleetID);
    store.apply({ type: "fleet/deployable-beacon", deployableID: device.deployableID, beacon, active: true });
  }
  return { flow, store, light, changeFleet, calls, duringStatus(run: () => void) { pending = run; } };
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
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(pilot.flow.dialogsSaid.get().at(-1)?.dialog, "FleetNotInFleet");
});

import assert from "node:assert/strict";
import test, { before } from "node:test";
import { decodeFleetCenter } from "../bridge/fleetCenter.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";
import type { JsonValue } from "../bridge/wire.ts";
import { spaceComponents } from "../space/deployables.ts";
import { createClientStore } from "../store/clientStore.ts";
import { flightBody, SHIP_ID, SOLAR_SYSTEM_ID } from "./botFixtures.ts";
import { createAppFlow } from "./flow.ts";

const characterID = 140000005;
const device = { itemID: 313, typeID: 59630 };
const depot = { itemID: 404, typeID: 33474 };
const source = { shipID: SHIP_ID, systemID: SOLAR_SYSTEM_ID, hold: "cargo" };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

before(async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async input => {
    assert.equal(String(input), "/client-assets/deployableTypes.json");
    return Response.json({ types: [[59630, true], [33474, false]] });
  };
  try { assert.equal((await spaceComponents()).deploy.size, 2); } finally { globalThis.fetch = old; }
});

function testPilot(answer: () => Promise<JsonValue> = async () => ({ type: "dict", entries: [] })) {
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
  const stock = (rows = [device, depot]) => store.apply({ type: "mining/holds", holds: [{ key: "cargo", label: "Cargo",
    items: rows.map(row => ({ ...row, groupID: null, categoryID: null, quantity: 4 })), present: true, error: null, capacity: null }] });
  stock();
  let reads = 0;
  const flow = createAppFlow(store, { livePush: false, gamePortStreamOnly: true, fetch: async (input, init) => {
    if (String(input) === "/api/bridge/ship/ore-hold") {
      reads++;
      return Response.json({ ok: true, activeShipID: SHIP_ID, holds: [] });
    }
    if (String(input) === "/api/bridge/call") {
      const body = JSON.parse(String(init?.body));
      let result: JsonValue = null;
      if (body.method === "Drop") { calls.push(body); result = await answer(); }
      return Response.json({ ok: true, service: body.service, method: body.method, result, notifications: [] });
    }
    return Response.json({ ok: false }, { status: 404 });
  } });
  return { calls, changeFleet, flow, reads: () => reads, stock };
}

test("a fleet requirement on one item prevents the entire batch and identifies that type", async () => {
  const pilot = testPilot();
  await pilot.flow.deployItems([depot, device], source);
  await settle();
  assert.deepEqual(pilot.calls, []);
  assert.equal(pilot.reads(), 0);
  assert.equal(pilot.flow.dialogsSaid.get().at(-1)?.dialog, "CannotDeployRequireFleet");
});

test("a changed hold, hull, system or fleet cancels the launch", async () => {
  const pilot = testPilot();
  pilot.changeFleet(10);
  const deploy = pilot.flow.deployItems([device], source);
  pilot.changeFleet(11);
  await deploy;
  await pilot.flow.deployItems([device], { ...source, shipID: 50 });
  await pilot.flow.deployItems([device], { ...source, systemID: 30000088 });
  pilot.stock([]);
  await pilot.flow.deployItems([device], source);
  assert.deepEqual(pilot.calls, []);
});

test("a pending request is sent once and a partial refusal refreshes cargo and tells the pilot", async () => {
  let finish!: (result: JsonValue) => void;
  const pilot = testPilot(() => new Promise<JsonValue>(resolve => { finish = resolve; }));
  pilot.changeFleet(10);
  const events: ReadonlyMap<number, readonly number[]>[] = [];
  pilot.flow.onItemLaunch(ids => events.push(ids));
  const launch = pilot.flow.deployItems([depot, device, device], source);
  await settle();
  await pilot.flow.deployItems([depot, device], source);
  assert.deepEqual(pilot.calls, [{ service: "ship", method: "Drop", pilot: true, confirm: true, kwargs: null,
    args: [{ type: "list", items: [[404, 1], [313, 1]] }, characterID, false] }]);
  finish({ type: "dict", entries: [
    [404, { type: "list", items: [1001] }],
    [313, { type: "list", items: [["CantInHighSecSpace", { type: "dict", entries: [] }]] }],
  ] });
  await launch;
  await settle();
  assert.equal(pilot.reads(), 1);
  assert.deepEqual(events, [new Map([[404, [1001]], [313, []]])]);
  assert.equal(pilot.flow.dialogsSaid.get().at(-1)?.dialog, "CantInHighSecSpace");
});

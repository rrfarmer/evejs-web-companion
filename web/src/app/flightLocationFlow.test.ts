import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";
import { DEFAULT_SITE_FILTERS } from "../bridge/agencySites.ts";

const original = 60008494, next = 60008374, originSystem = 30002187, newSystem = 30002282;
const item = { itemID: 456, typeID: 3812, groupID: 1, categoryID: 1, flagID: 4, locationID: original,
  ownerID: 140000001, quantity: 1, singleton: false };

function travel() {
  const store = createClientStore();
  store.apply({ type: "character/online", character: { characterID: 140000001, characterName: "Local",
    corporationID: 1000009, stationID: original, structureID: null, solarSystemID: originSystem }, station: null } as never);
  const calls: string[] = [];
  const flow = createAppFlow(store, { livePush: false, fetch: async (input, init) => {
    const path = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push(body.method ? body.service + "." + body.method : path);
    const other = path === "/api/client-data/agent-places"
      ? { stations: { [next]: [newSystem, 1000084] }, factions: {} } : {};
    return { ok: true, status: 200, async json() {
      return { ok: true, result: null, notifications: [], method: body.method, service: body.service, ...other };
    } } as Response;
  } });
  const move = (stationID: number | null) => store.apply({ type: "flight/status",
    status: decodeFlightStatus({ stationID, solarSystemID: newSystem, shipID: 987, docked: stationID !== null, inSpace: stationID === null }) });
  return { flow, store, move, calls };
}

test("after undock a cached station cannot authorize a delivery or a lobby read", async () => {
  const { flow, store, move, calls } = travel();
  move(null);
  assert.equal(store.station.get().online?.stationID, original);
  assert.equal(await flow.freelanceDeliverables(), null);
  assert.equal(await flow.deliverToFreelanceJob("test", item), null);
  await flow.refreshStationPanel();
  await flow.loadStationOffices();
  assert.deepEqual(calls, []);
});

test("undocking discards both late results and errors from the old lobby", async () => {
  const { flow, store, move, calls } = travel();
  const pending = flow.refreshStationPanel();
  assert.equal(calls.length, 2);
  move(null);
  const left = store.station.get();
  await pending;
  assert.equal(store.station.get(), left);
});

test("items left in the original station are ineligible for a delivery after redocking elsewhere", async () => {
  const { flow, move, calls } = travel();
  move(next);
  assert.equal(await flow.deliverToFreelanceJob("test", item), null);
  assert.deepEqual(calls, []);
});

test("signature scans follow flight status even if the character was selected in station", async () => {
  const { flow, move, calls } = travel();
  await flow.agencySignatures(DEFAULT_SITE_FILTERS);
  assert.equal(calls.includes("scanMgr.GetFullState"), false);
  move(null);
  await flow.agencySignatures(DEFAULT_SITE_FILTERS);
  assert.equal(calls.filter(key => key === "scanMgr.GetFullState").length, 1);
  move(next);
  await flow.agencySignatures(DEFAULT_SITE_FILTERS);
  assert.equal(calls.filter(key => key === "scanMgr.GetFullState").length, 1);
});

test("NPC station distances use the new solar system while the previous station is cached", async () => {
  const { flow, move } = travel();
  move(null);
  const rows = await flow.npcCorporationStations(1000084);
  assert.deepEqual(rows, [{ stationID: next, systemID: newSystem, jumps: 0 }]);
});

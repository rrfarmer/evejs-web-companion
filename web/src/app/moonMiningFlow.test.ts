import test from "node:test";
import assert from "node:assert/strict";
import { unixMsToFiletime } from "../bridge/activity.ts";
import { decodeFlightStatus } from "../bridge/flight.ts";
import type { BridgeCallRequestBody } from "../bridge/wire.ts";
import { createClientStore } from "../store/clientStore.ts";
import { createAppFlow } from "./flow.ts";

test("moon ore pricing uses Config averages, client base prices and unpackaged volumes", async () => {
  // ConfigService.PriceDict returns util.KeyVal objects keyed by type ID.
  const average = (value: number) => ({
    type: "object", name: "util.KeyVal",
    args: { type: "dict", entries: [["averagePrice", value], ["adjustedPrice", 99]] },
  });
  const fetcher: typeof fetch = async (input, init) => {
    const path = String(input);
    if (path.startsWith("/api/types/volumes?")) {
      return Response.json({ ok: true, volumes: { 45490: 10, 45491: 5, 45492: 20 }, packaged: { 45490: 2, 45491: 2 } });
    }
    if (path.startsWith("/api/client-data/type-prices?")) {
      return Response.json({ ok: true, available: true, basePrice: { 45490: 1500, 45491: 2000, 45492: null, 45493: 50 } });
    }
    assert.equal(path, "/api/bridge/call");
    const request = JSON.parse(String(init?.body)) as BridgeCallRequestBody;
    assert.equal(request.service, "config");
    assert.equal(request.method, "GetAverageMarketPrices");
    return Response.json({ ok: true, service: request.service, method: request.method, notifications: [],
      result: { type: "dict", entries: [[45490, average(3400.5)], [45491, average(0)]] } });
  };
  const flow = createAppFlow(createClientStore(), { fetch: fetcher });
  assert.deepEqual(await flow.loadMoonOrePricing([45490, 45491, 45492, 45493]), new Map([
    [45490, { unitVolume: 10, unitPrice: 3400.5 }],
    [45491, { unitVolume: 5, unitPrice: 2000 }],
    [45492, { unitVolume: 20, unitPrice: 0 }],
  ]));
});

test("starting a pull checks live fuel and sends nothing when the pilot declines", async () => {
  const structureID = 1030000000000;
  const corporationID = 98000003;
  const systemID = 30002647;
  const now = Date.now();
  const day = 86400000;
  const ready = now + 7 * day;
  let fuel = now + 20 * day;
  const calls: BridgeCallRequestBody[] = [];
  const store = createClientStore();
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000001, characterName: "Test Pilot", corporationID, corpRole: "2048",
    stationID: null, structureID, solarSystemID: systemID,
  } });
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input) === `/api/dockable-structures/${structureID}/services`) {
      return Response.json({ ok: true, structureID, serviceIDs: [1, 2, 3] });
    }
    if (String(input) === "/api/bridge/flight/status") {
      return Response.json({ ok: true, flight: { docked: true, inSpace: false, stationID: null,
        structureID, solarSystemID: systemID, shipID: structureID }, notifications: [] });
    }
    assert.equal(String(input), "/api/bridge/call");
    assert.equal(typeof init?.body, "string");
    const call: BridgeCallRequestBody = JSON.parse(init!.body as string);
    calls.push(call);
    const result = call.method === "GetStructureInfo" ? {
      type: "object", name: "util.KeyVal", args: { type: "dict", entries: [
        ["typeID", 35835], ["ownerID", corporationID], ["itemName", "Test Athanor"],
        ["fuelExpires", { type: "long", value: unixMsToFiletime(fuel).toString() }],
      ] },
    } : call.method === "CharacterHasSetting" ? true : null;
    return Response.json({ ok: true, service: call.service, method: call.method, result, notifications: [] });
  };
  const flow = createAppFlow(store, { fetch: fetcher });
  await flow.loadFlightStatus();
  const refinery = await flow.loadMoonRefinery(structureID);
  assert.equal(refinery?.id, structureID);
  fuel = now + 4 * day;

  const pending = flow.startMoonPull(structureID, ready, false);
  for (let attempts = 0; attempts < 30 && flow.dialogsSaid.get().length === 0; attempts++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  const question = flow.dialogsSaid.get()[0];
  assert.equal(question?.dialog, "NotEnoughFuelForExtractionDuration");
  flow.answerDialog(question!.n, false);
  await pending;
  assert.deepEqual(calls.filter(call => call.method !== "GetGuests").map(call => call.method),
    ["GetStructureInfo", "CharacterHasSetting", "GetStructureInfo"]);

  fuel = now + 20 * day;
  await flow.startMoonPull(structureID, ready, false);
  assert.deepEqual(calls.slice(-2).map(call => call.method), ["GetStructureInfo", "StartNewExtraction"]);
  assert.equal(calls.at(-1)?.args?.[0], structureID);
  assert.equal(calls.at(-1)?.args?.[2], false);
  assert.equal(calls.at(-1)?.confirm, true);
  assert.equal(flow.dialogsSaid.get().length, 0);
});

const refineryID = 1990026318;
const scheduleRead = "GetExtractionAndEventIDFromStructureID";

test("an unbonused refinery uses the installed dogma value, a fitted multiplier wins, and a stale hull supplies no yield", async () => {
  const { store } = drillFixture();
  let itemID = refineryID;
  let live: number | null = null;
  let base: number | null = null;
  let defaults = 0;
  const entry = (values: Record<string, unknown>) => ({ type: "object", name: "util.KeyVal",
    args: { type: "dict", entries: Object.entries(values) } });
  const fetcher: typeof fetch = async input => {
    const url = new URL(String(input), "http://127.0.0.1");
    if (url.pathname === "/api/bridge/bound-dogma") {
      const hull = entry({ itemID, invItem: { type: "packedrow", fields: { itemID, typeID: 35835, categoryID: 65 } },
        attributes: { type: "dict", entries: live === null ? [] : [[2704, live]] } });
      return Response.json({ ok: true, reads: { GetAllInfo: { result: entry({ activeShipID: itemID,
        shipInfo: { type: "dict", entries: [[itemID, hull]] } }) } } });
    }
    assert.equal(url.pathname, "/api/client-data/dogma-types");
    assert.equal(url.searchParams.get("typeIDs"), "35835");
    assert.equal(url.searchParams.get("attributeIDs"), "2704");
    defaults++;
    return Response.json({ ok: true, available: true, types: { 35835: { attributes: base === null ? [] : [[2704, base]] } },
      effects: {}, attributes: { 2704: { defaultValue: 1 } } });
  };
  const read = () => createAppFlow(store, { fetch: fetcher }).loadMoonYieldMultiplier(refineryID);
  assert.equal(await read(), 1);
  base = 1.01;
  assert.equal(await read(), 1.01);
  live = 1.02;
  assert.equal(await read(), 1.02);
  live = 0;
  assert.equal(await read(), null);
  itemID++;
  live = null;
  assert.equal(await read(), null);
  assert.equal(defaults, 2);
});

function drillFixture() {
  const store = createClientStore();
  const dock = { structureID: refineryID, stationID: null, solarSystemID: 30002249 };
  const seat = decodeFlightStatus({ ...dock, docked: true, inSpace: false, shipID: refineryID });
  store.apply({ type: "character/online", station: null, character: {
    ...dock, characterID: 140000002, characterName: "Gunner", corporationID: 98000001, corpRole: "2048",
  } });
  store.apply({ type: "flight/status", status: seat });
  const wall = Date.now();
  const state = {
    start: wall - 630_000_000, ready: wall - 60_000, automatic: wall + 600_000, idle: false, fail: false,
    beforeAnswer: (_: string) => {},
  };
  const calls: BridgeCallRequestBody[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(String(input), "/api/bridge/call");
    const call: BridgeCallRequestBody = JSON.parse(init!.body as string);
    calls.push(call);
    const clock = (ms: number) => ({ type: "long", value: unixMsToFiletime(ms).toString() });
    const row = { type: "object", name: "util.KeyVal", args: { type: "dict", entries: [
      ["startMoveTime", clock(state.start)], ["chunkAvailableTime", clock(state.ready)],
      ["naturalDecayTime", clock(state.automatic)], ["yieldMultiplier", 1],
    ] } };
    const result = call.method === scheduleRead ? [state.idle ? null : row, null] : null;
    state.beforeAnswer(call.method);
    if (state.fail) return Response.json({ ok: false, error: "CALL_REFUSED", message: "ExtractionNotAvailableForFracture" }, { status: 409 });
    return Response.json({ ok: true, service: call.service, method: call.method, result, notifications: [] });
  };
  const flow = createAppFlow(store, { fetch: fetcher });
  flow.observeMoonDrillEffect({
    structureID: refineryID, moduleID: 41, chunkID: 123, moonID: 40143237,
    phase: "stasis_phase", startedAtSimMs: state.ready,
  }, wall);
  const release = () => store.apply({ type: "flight/status", status: { ...seat, shipID: 300 } });
  const read = () => flow.loadMoonSchedule(refineryID);
  return { flow, store, release, read, state, calls };
}
test("the planner rechecks fuel at Start, debounces duplicate clicks and rejects reads from a released seat", async () => {
  const { store, release } = drillFixture();
  const { resources, stats } = store.fitting.get();
  store.apply({ type: "fitting/loaded", activeShipID: refineryID, resources, stats, slots: [], slotsError: null, resourcesError: null });
  store.apply({ type: "fitting/reckoned", shipID: refineryID, resources, stats,
    structureFigures: { fuelPerDay: 120, fighterSquadrons: { full: 0, partial: 0 }, fighterDps: 0 },
    bayReadout: null, warnings: [], skillWarning: null });
  let units = 4640;
  let leave = false;
  let malformed = false;
  const calls: BridgeCallRequestBody[] = [];
  const flow = createAppFlow(store, { fetch: async (input, init) => {
    assert.equal(String(input), "/api/bridge/call");
    const call = JSON.parse(init!.body as string) as BridgeCallRequestBody;
    calls.push(call);
    const info = { type: "object", name: "util.KeyVal", args: { type: "dict", entries: [
      ["ownerID", 98000001], ["typeID", 35835], ["fuelExpires", null],
    ] } };
    const list = { type: "list", items: [{ itemID: 123, locationID: refineryID, ownerID: 98000001,
      typeID: 4051, groupID: 1136, flagID: 172, quantity: units }] };
    if (call.method === "List" && leave) release();
    const result = call.method === "GetStructureInfo" ? info : call.method === "List" && !malformed ? list : null;
    return Response.json({ ok: true, service: call.service, method: call.method, result, notifications: [] });
  } });
  const hour = 3600000;
  assert.equal(await flow.loadMoonFuelExpiry(refineryID), (Math.floor(Date.now() / hour) + 928) * hour);
  assert.deepEqual(calls.map(c => c.method), ["GetStructureInfo", "List"]);
  assert.equal(calls[1]!.service, "invbroker");
  assert.equal(calls[1]!.of, refineryID);
  assert.deepEqual(calls[1]!.kwargs, { flag: 172 });
  units = 10;
  const start = () => flow.startMoonPull(refineryID, Date.now() + 7 * 24 * hour, false);
  const pending = Promise.all([start(), start()]);
  for (let i = 0; !flow.dialogsSaid.get().length && i < 30; i++) await new Promise(resolve => setTimeout(resolve, 0));
  const [question] = flow.dialogsSaid.get();
  assert.equal(question?.dialog, "NotEnoughFuelForExtractionDuration");
  assert.equal(calls.length, 4);
  flow.answerDialog(question!.n, false);
  await pending;
  units = 4640;
  await Promise.all([start(), start()]);
  assert.equal(calls.filter(c => c.method === "StartNewExtraction").length, 1);
  malformed = true;
  await assert.rejects(start(), /current fuel supply/);
  malformed = false;
  leave = true;
  await assert.rejects(start(), /control|seat/);
  assert.equal(calls.filter(c => c.method === "StartNewExtraction").length, 1);
});


test("the dial and scheduler fire once using no synthetic extraction or structure argument", async () => {
  const { flow, read, state, calls } = drillFixture();
  const { pull } = await read();
  assert.ok(pull);
  let fired = false;
  state.beforeAnswer = method => {
    if (method === "FractureChunkWithStructure") fired = flow.moonFracturing.get()?.structureID === refineryID;
  };
  const fire = () => flow.controlMoonPull(refineryID, pull, "fracture");
  await Promise.all([fire(), fire()]);
  await fire();
  assert.equal(fired, true, "start the local laser cycle while the call is outstanding");
  assert.deepEqual(calls.map(row => [row.service, row.method, row.args]), [
    ["moonExtractions", scheduleRead, []], ["moonExtractions", scheduleRead, []],
    ["moonExtractions", "FractureChunkWithStructure", []],
  ]);
  assert.equal(calls.at(-1)?.confirm, true);
  assert.deepEqual(flow.moonFracturing.get()?.pull, pull);
  state.idle = true;
  await read();
  assert.equal(flow.moonFracturing.get(), null);
});

test("release stops new reads at the RPC boundary and a refused release keeps the controls usable", async () => {
  const { flow, read, state, calls } = drillFixture();
  state.fail = true;
  let during: Promise<void> | undefined;
  state.beforeAnswer = method => {
    if (method === "ReleaseControl") during = assert.rejects(read(), /Take control/);
  };
  await assert.rejects(flow.changeStructureControl(refineryID, false));
  assert.ok(during);
  await during;
  assert.deepEqual(calls.map(c => c.method), ["ReleaseControl"]);
  state.fail = false;
  assert.ok((await read()).pull);
});

test("a chunk removed during preflight leaves both the schedule and the server untouched", async () => {
  const { flow, read, state, calls } = drillFixture();
  const { pull } = await read();
  assert.ok(pull);
  assert.equal(flow.moonDrillInStasis.get(), refineryID);
  state.beforeAnswer = () => flow.observeMoonDrillEffect(null, Date.now());
  await assert.rejects(flow.controlMoonPull(refineryID, pull, "fracture"), /no moon chunk in stasis/);
  assert.equal(flow.moonDrillInStasis.get(), null);
  assert.equal(flow.moonFracturing.get(), null);
  assert.deepEqual(calls.map(c => c.method), [scheduleRead, scheduleRead]);
});

test("a fracture that reaches the seat during the last schedule check suppresses a second fire", async () => {
  const { flow, read, state, calls, store } = drillFixture();
  const { pull } = await read();
  assert.ok(pull);
  const sim = Date.now();
  const replay = (structureID: number) => flow.observeMoonDrillEffect({
    structureID, moduleID: 41, chunkID: 123, moonID: 40143237,
    phase: "fracture_phase", startedAtSimMs: sim - 5000,
  }, sim);
  replay(refineryID + 1);
  assert.equal(flow.moonFracturing.get(), null);
  state.beforeAnswer = method => {
    if (method === scheduleRead) replay(refineryID);
  };
  await flow.controlMoonPull(refineryID, pull, "fracture");
  assert.deepEqual(calls.map(c => c.method), [scheduleRead, scheduleRead]);
  assert.equal(flow.moonFracturing.get()?.recovered, true);
  await flow.flying.observeFlightStatus({ ...store.flight.get().status!, shipID: 300 });
  assert.equal(flow.moonFracturing.get(), null);
});

test("a different ready pull, a pre-arrival chunk and an elapsed decay time cannot be fired", async () => {
  for (const change of ["start", "ready", "automatic"] as const) {
    const { flow, read, state, calls } = drillFixture();
    const first = (await read()).pull!;
    if (change === "start") state.start++;
    if (change === "ready") state.ready = Date.now() + 60_000;
    if (change === "automatic") state.automatic = Date.now() - 1000;
    const expected = change === "start" ? first : (await read()).pull!;
    await assert.rejects(flow.controlMoonPull(refineryID, expected, "fracture"), /pull has changed/);
    assert.ok(calls.every(call => call.method === scheduleRead));
    assert.equal(flow.moonFracturing.get(), null);
  }
});

test("leaving control during the final schedule read prevents fire", async () => {
  const { flow, read, state, calls, release } = drillFixture();
  const expected = (await read()).pull!;
  state.beforeAnswer = () => release();
  await assert.rejects(flow.controlMoonPull(refineryID, expected, "fracture"), /control|session/i);
  assert.ok(calls.every(call => call.method === scheduleRead));
  assert.equal(flow.moonFracturing.get(), null);
});

test("a rejected laser clears the indicator and permits a later attempt", async () => {
  const { flow, read, state, calls } = drillFixture();
  const expected = (await read()).pull!;
  state.beforeAnswer = method => { state.fail = method === "FractureChunkWithStructure"; };
  await assert.rejects(flow.controlMoonPull(refineryID, expected, "fracture"));
  assert.equal(flow.moonFracturing.get(), null);
  state.beforeAnswer = () => { state.fail = false; };
  await flow.controlMoonPull(refineryID, expected, "fracture");
  assert.equal(calls.filter(call => call.method === "FractureChunkWithStructure").length, 2);
  assert.ok(flow.moonFracturing.get());
});

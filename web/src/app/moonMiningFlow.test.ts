import test from "node:test";
import assert from "node:assert/strict";
import { unixMsToFiletime } from "../bridge/activity.ts";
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

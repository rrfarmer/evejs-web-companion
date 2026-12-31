// The R5a Flight controller against a faked BFF: undock/warp/jump/dock issue
// their BFF step and refresh the flight snapshot in the store; a movement
// refusal is surfaced as a visible reason (never a silent no-op) with the true
// state re-read; a lost session unwinds to offline.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import * as api from "./api.ts";
import { undock as undockCall } from "../bridge/placeChanges.ts";
import { decodeSpaceSnapshot } from "../bridge/space.ts";
import { createClientStore } from "../store/clientStore.ts";

interface Recorded {
  readonly path: string;
  readonly method: string;
  readonly body: Record<string, unknown>;
}

function makeFakeFetch(
  responder: (path: string, method: string, body: Record<string, unknown>) => { status: number; body: unknown },
): { fetch: typeof fetch; requests: Recorded[] } {
  const requests: Recorded[] = [];
  const fakeFetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
    const path = String(input);
    const method = (init && init.method) || "GET";
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    requests.push({ path, method, body });
    const outcome = responder(path, method, body);
    return {
      ok: outcome.status >= 200 && outcome.status < 300,
      status: outcome.status,
      async json() {
        return outcome.body;
      },
    };
  }) as unknown as typeof fetch;
  return { fetch: fakeFetch, requests };
}

async function waitFor(cond: () => boolean, tries = 50): Promise<void> {
  for (let i = 0; i < tries && !cond(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const DOCKED = { inSpace: false, docked: true, solarSystemID: 30000142, stationID: 60003760, structureID: null, shipID: 9001, shipMode: null, shipSpeedFraction: null };
const IN_SPACE = { inSpace: true, docked: false, solarSystemID: 30000142, stationID: null, structureID: null, shipID: 9001, shipMode: "WARP", shipSpeedFraction: 1 };
const JUMPED = { ...IN_SPACE, solarSystemID: 30000140, shipMode: "STOP", shipSpeedFraction: 0 };

test("loadFlightStatus reads the current status into the store", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch((path) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: DOCKED, notifications: [] } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadFlightStatus();

  const flight = store.flight.get();
  assert.equal(flight.loaded, true);
  assert.equal(flight.status?.docked, true);
  assert.equal(flight.status?.stationID, 60003760);
});

test("taking and releasing docked control retires ship state, refreshes the new fitting and switches space polling", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const place = 1990011110;
  const berthed = { ...DOCKED, stationID: null, structureID: place };
  const gunner = { ...berthed, shipID: place };
  let current = berthed;
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    const ok = (row: Record<string, unknown>) => ({ status: 200, body: { ok: true, ...row, notifications: [] } });
    if (path === "/api/bridge/flight/status") return ok({ flight: current });
    if (path === "/api/bridge/space/snapshot") return ok({ space: { inSpace: true, solarSystemID: DOCKED.solarSystemID, shipID: place, entities: [] } });
    if (path === "/api/bridge/fitting") return ok({ activeShipID: current.shipID, slots: [], errors: {} });
    if (path === "/api/bridge/inventory") return ok({ activeShipID: current.shipID, structureID: place, hangar: { list: [] }, cargo: { list: [] } });
    return ok({});
  });
  const flow = createAppFlow(store, { fetch });
  await flow.loadFlightStatus();
  await flow.loadFitting();
  assert.equal(store.fitting.get().activeShipID, berthed.shipID);
  current = gunner;
  await flow.loadFlightStatus();
  flow.startSpacePolling();
  try {
    t.mock.timers.tick(1000);
    await waitFor(() => store.space.get().snapshot?.inSpace === true && store.fitting.get().activeShipID === place);
    assert.equal(store.flight.get().status?.docked, true);
    assert.equal(store.flight.get().status?.inSpace, false);
    assert.equal(store.space.get().snapshot?.shipID, place);
    assert.equal(store.fitting.get().activeShipID, place);
    assert.equal(store.inventory.get().activeShipID, place);
    store.apply({ type: "targeting/targets", targetIDs: [100201] });
    store.apply({ type: "targeting/acquiring", targetID: 100202 });
    await flow.loadFlightStatus();
    assert.deepEqual(store.targeting.get().acquiringTargetIDs, [100202], "a docked gunner still has a space view");
    current = berthed;
    await flow.loadFlightStatus();
    await waitFor(() => store.fitting.get().activeShipID === berthed.shipID);
    assert.equal(store.fitting.get().activeShipID, berthed.shipID);
    assert.equal(store.inventory.get().activeShipID, berthed.shipID);
    assert.equal(store.space.get().snapshot, null);
    assert.deepEqual(store.targeting.get().lockedTargetIDs, []);
    assert.deepEqual(store.targeting.get().acquiringTargetIDs, [], "leaving the seat retires its pending locks");
    const snapshots = () => requests.filter(r => r.path === "/api/bridge/space/snapshot").length;
    assert.equal(snapshots(), 1);
    t.mock.timers.tick(2000);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(snapshots(), 1);
  } finally {
    flow.stopSpacePolling();
  }
});

/** What the page asked by the generic call, in order. */
const calls = (requests: Recorded[]) => requests.filter((request) => request.path === "/api/bridge/call").map((request) => request.body);

function countdownFixture(types: readonly number[], capsule = true, refuse?: "GetAverageMarketPrices" | "Eject" | "StoreVessel") {
  const store = createClientStore();
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000001, characterName: "Pilot", stationID: null, structureID: null,
    solarSystemID: IN_SPACE.solarSystemID, corporationID: 98000000,
  } });
  const kv = (key: string, value: number) => ({
    type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: [[key, value]] },
  });
  const status = { ...IN_SPACE, shipMode: "STOP", shipIsCapsule: capsule, shipGroupID: capsule ? 29 : 25, shipTypeID: capsule ? 670 : 603 };
  store.apply({ type: "flight/status", status });
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/types/dogma") return { status: 200, body: { ok: true, attributes: { 28606: { 907: 1 }, 103: { 1890: 1 }, 102: { 1890: 0 } } } };
    if (path === "/api/words") return { status: 200, body: { ok: true, available: true, words: {
      "UI/Inflight/ImplantsLostOnSelfDestruct": "Value <b>{[numeric]iskValue.isk, useGrouping}</b>",
      "UI/Util/FmtIsk": "{[numeric]amount, useGrouping, decimalPlaces=2} ISK",
    } } };
    if (path === "/api/bridge/call") {
      if (refuse && body.method === refuse) return { status: 502, body: { ok: false, error: "NO_DATA" } };
      const result = body.method === "GetImplants" ?
        { type: "dict", entries: types.map((id, index) => [index + 1, kv("typeID", id)]) } :
        body.method === "GetAverageMarketPrices" ? { type: "dict", entries: [
          [101, kv("averagePrice", 1200.5)], [102, kv("averagePrice", 30.75)], [103, kv("averagePrice", 90000)],
        ] } : null;
      return { status: 200, body: { ok: true, service: body.service, method: body.method, result, notifications: [] } };
    }
    return { status: 200, body: { ok: true } };
  });
  const flow = createAppFlow(store, { fetch });
  async function answer(yes: boolean) {
    await waitFor(() => flow.dialogsSaid.get().length > 0);
    const prompt = flow.dialogsSaid.get()[0];
    assert.ok(prompt);
    flow.answerDialog(prompt.n, yes);
    return prompt;
  }
  return { store, flow, status, answer, requests, steps: () => calls(requests).map(call => call.method) };
}

test("a capsule confirmation prices only destructible worn implants with a known average", async () => {
  const { flow, answer, steps, requests } = countdownFixture([101, 102, 103, 104]);
  const action = flow.selfDestructShip(9001, false); // even when the menu lacks the slim item's group
  const prompt = await answer(false);
  await action;
  assert.equal(prompt.dialog, "ConfirmSelfDestructCapsule");
  assert.deepEqual(prompt.values, { type: "dict", entries: [["implantsText", "Value 1,231.25 ISK"]] });
  assert.deepEqual(requests.find(r => r.path === "/api/types/dogma")?.body, { typeIDs: [101, 102, 103, 104], attributeIDs: [1890] });
  assert.deepEqual(steps(), ["GetImplants", "GetAverageMarketPrices"]);
});

test("an empty or indestructible implant set still asks about the capsule and skips the market", async () => {
  for (const worn of [[], [103]]) {
    const { flow, answer, steps } = countdownFixture(worn);
    const action = flow.selfDestructShip(9001, true);
    const prompt = await answer(false);
    await action;
    assert.deepEqual(prompt.values, { type: "dict", entries: [["implantsText", ""]] });
    assert.deepEqual(steps(), ["GetImplants"]);
  }
});

test("a missing price service never bypasses confirmation", async () => {
  const { flow, answer, steps } = countdownFixture([101], true, "GetAverageMarketPrices");
  const action = flow.selfDestructShip(9001, true);
  const prompt = await answer(false);
  await action;
  assert.equal(prompt.dialog, "ConfirmSelfDestructCapsule");
  assert.deepEqual(prompt.values, { type: "dict", entries: [["implantsText", ""]] });
  assert.deepEqual(steps(), ["GetImplants", "GetAverageMarketPrices"]);
});

test("a ship countdown and abort each require approval and send just the current hull", async () => {
  const { flow, answer, requests } = countdownFixture([], false);
  const start = flow.selfDestructShip(9001, false);
  assert.equal((await answer(true)).dialog, "ConfirmSelfDestruct");
  await start;
  const abort = flow.abortSelfDestructShip(9001);
  assert.equal((await answer(true)).dialog, "ConfirmAbortSelfDestruct");
  await abort;
  assert.deepEqual(calls(requests).map(c => [c.service, c.method, c.args]), [
    ["ship", "SelfDestruct", [9001]], ["ship", "AbortSelfDestruct", [9001]],
  ]);
});

test("Eject marks the manual session change only for a confirmed, still active ship", { timeout: 5000 }, async () => {
  const { flow, answer, requests, steps, store, status } = countdownFixture([], false);
  const events: string[] = [];
  const begin = () => {
    events.push("sent");
    return () => { events.push("refused"); };
  };
  await flow.ejectFromShip(9002, begin);
  assert.equal(flow.dialogsSaid.get().length, 0);
  const cancel = flow.ejectFromShip(9001, begin);
  assert.equal((await answer(false)).dialog, "ConfirmEject");
  await cancel;
  const stale = flow.ejectFromShip(9001, begin);
  store.apply({ type: "flight/status", status: { ...status, shipID: 9002 } });
  await answer(true);
  await stale;
  store.apply({ type: "flight/status", status: { ...status, shipGroupID: 29 } });
  await flow.ejectFromShip(9001, begin);
  assert.equal(flow.dialogsSaid.get().length, 0);
  assert.deepEqual(steps(), []);
  store.apply({ type: "flight/status", status });
  const confirmed = flow.ejectFromShip(9001, begin);
  assert.deepEqual(events, []);
  await answer(true);
  await confirmed;
  assert.deepEqual(events, ["sent"]);
  assert.deepEqual(calls(requests).filter(c => c.method === "Eject").map(c => [c.service, c.args]), [["ship", []]]);
});

test("a refused ship.Eject immediately restores the capsule warning", { timeout: 5000 }, async () => {
  const { flow, answer, steps } = countdownFixture([], false, "Eject");
  const events: string[] = [];
  const action = flow.ejectFromShip(9001, () => {
    events.push("sent");
    return () => { events.push("refused"); };
  });
  await answer(true);
  await action;
  assert.deepEqual(steps().filter(step => step === "Eject"), ["Eject"]);
  assert.deepEqual(events, ["sent", "refused"]);
});

test("Store Vessel prompts for the destination type and only sends an approved, current transfer", { timeout: 5000 }, async () => {
  for (const outcome of ["ship", "array", "changed", "cancel", "refusal"]) {
    const { flow, store, status, answer, requests } = countdownFixture([], false, outcome === "refusal" ? "StoreVessel" : undefined);
    const isShip = outcome !== "array";
    const position = { x: 0, y: 0, z: 0 };
    const typeID = isShip ? 28606 : 12235;
    const snapshot = decodeSpaceSnapshot({ ...status, entities: [
      { itemID: status.shipID, typeID: 603, isSelf: true, groupID: 25, categoryID: 6, position, radius: 10 },
      { itemID: 9003, typeID, groupID: isShip ? 941 : 363, categoryID: isShip ? 6 : 23, ownerID: 140000001, position, radius: 500 },
    ] });
    store.apply({ type: "space/snapshot", snapshot, gateLinks: [] });
    const offer = (await flow.storageMenu(9003))?.offer;
    assert.ok(offer);
    const warnings: string[] = [];
    const action = flow.storeVessel(offer, () => {
      warnings.push("sending");
      return () => { warnings.push("restore"); };
    });
    if (outcome === "changed") store.apply({ type: "flight/status", status: { ...status, shipID: 9002 } });
    assert.deepEqual(warnings, []);
    const prompt = await answer(outcome !== "cancel");
    assert.equal(prompt.dialog, isShip ? "ConfirmStoreVesselInShip" : "ConfirmStoreVesselInStructure");
    assert.deepEqual(prompt.values, { type: "dict", entries: [["dest", typeID]] });
    assert.equal(prompt.suppressAnswer, "yes");
    await action;
    const sent = outcome !== "changed" && outcome !== "cancel";
    assert.deepEqual(warnings, outcome === "refusal" ? ["sending", "restore"] : sent ? ["sending"] : []);
    assert.deepEqual(calls(requests).filter(c => c.method === "StoreVessel").map(c => [c.service, c.args]), sent ? [["ship", [9003]]] : []);
  }
});

function bayFixture(aboard = false) {
  const store = createClientStore();
  const pilot = { characterID: 140000001, characterName: "Pilot", stationID: null, structureID: null,
    solarSystemID: IN_SPACE.solarSystemID, corporationID: 98000000 };
  const status = { ...IN_SPACE, shipMode: "STOP", shipTypeID: aboard ? 601 : 670, shipGroupID: aboard ? 237 : 29, shipIsCapsule: !aboard };
  const position = { x: 0, y: 0, z: 0 };
  const snapshot = decodeSpaceSnapshot({ ...status, entities: [
    { itemID: 9001, typeID: status.shipTypeID, groupID: status.shipGroupID, categoryID: 6, isSelf: true, position, radius: 1 },
    { itemID: 9002, typeID: 28606, groupID: 941, categoryID: 6, position, radius: 500, ownerID: 140000002, corporationID: 98000000 },
  ] });
  store.apply({ type: "character/online", station: null, character: pilot });
  store.apply({ type: "flight/status", status });
  store.apply({ type: "space/snapshot", snapshot, gateLinks: [] });
  const vessel = { itemID: 9003, locationID: 9002, ownerID: pilot.characterID, typeID: 601, flagID: 90, categoryID: 6, groupID: 237, quantity: -1 };
  const access = { allowed: true, fleet: false, far: false, onList: () => {} };
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    let result: unknown = null;
    if (path === "/api/types/dogma") return { status: 200, body: { ok: true, attributes: {
      28606: { 907: 1, 908: 400000, 911: 1, 912: 40000 } } } };
    if (path.startsWith("/api/types/volumes?")) return { status: 200, body: { ok: true,
      volumes: { 601: 15000, 34: 0.25 }, packaged: { 601: 2500 } } };
    if (path === "/api/bridge/inventory") return { status: 200, body: { ok: true, activeShipID: 9001, stationID: null,
      hangar: { list: { type: "list", items: [] } },
      cargo: { shipID: 9001, list: { type: "list", items: [{ itemID: 9020, typeID: 34, quantity: 30, locationID: 9001, flagID: 5 }] } } } };
    if (body.service === "itemLocking") result = { type: "dict", entries: [] };
    if (body.method === "GetSelfInvItem") result = { type: "packedrow", fields: { itemID: body.of, typeID: body.of === 9002 ? 28606 : 601 } };
    if (body.method === "GetShipConfiguration") result = { type: "dict", entries: [
      ["SMB_AllowCorpAccess", access.allowed], ["FleetHangar_AllowCorpAccess", access.fleet]] };
    if (body.method === "List") {
      access.onList();
      if (access.far) return { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "NotCloseEnoughToOpen",
        refusal: { key: "NotCloseEnoughToOpen", values: { type: "dict", entries: [["maxdist", 2500]] } } } };
      result = { type: "list", items: [vessel, { ...vessel, itemID: 9004, flagID: 87 }, { ...vessel, itemID: 9005, locationID: 9009 },
        { ...vessel, itemID: 9010, typeID: 34, categoryID: 4, flagID: 155, quantity: 12 },
        { ...vessel, itemID: 9011, flagID: 155, quantity: 2 },
        { ...vessel, itemID: 9006, quantity: 1 }, { ...vessel, itemID: 9007, categoryID: 8 }] };
    }
    return { status: 200, body: { ok: true, service: body.service, method: body.method, result, notifications: [] } };
  });
  const flow = createAppFlow(store, { fetch });
  const sent = () => calls(requests).filter(c => c.method === "BoardStoredShip" || c.method === "LaunchFromContainer");
  return { store, flow, status, access, sent, requests };
}

test("an explicit grant read on a different hull leaves the active ship's four switches alone", async () => {
  const { flow, store, status, access, requests } = bayFixture(true);
  const key = "FleetHangar_AllowCorpAccess";
  await Promise.all([flow.shipSharing.load(9001), flow.shipSharing.load(9001)]);
  assert.equal(flow.shipSharing.state.get()?.config?.[key], false);
  access.fleet = true;
  assert.ok((await flow.storageMenu(9002))?.fleetHangar);
  assert.equal(flow.shipSharing.state.get()?.config?.[key], false);
  assert.ok(await flow.shipSharing.set(9001, key, true));
  assert.equal(flow.shipSharing.state.get()?.config?.[key], true);
  store.apply({ type: "flight/status", status: { ...status, solarSystemID: 30002187, shipID: 9010 } });
  assert.equal(await flow.shipSharing.set(9001, key, false), false);
  assert.equal(flow.shipSharing.state.get(), null);
  assert.deepEqual(calls(requests).filter(c => c.service === "ship").map(c => [c.method, c.args]), [
    ["GetShipConfiguration", [9001]], ["GetShipConfiguration", [9002]],
    ["ConfigureShip", [{ type: "dict", entries: [[key, true]] }]],
  ]);
  assert.ok(calls(requests).find(c => c.method === "ConfigureShip")?.confirm);
});

test("maintenance and fleet sharing on one ship are independent, with one configuration read per menu", async () => {
  const { flow, access, store, requests, sent } = bayFixture(true);
  access.allowed = false;
  access.fleet = true;
  const menu = await flow.storageMenu(9002);
  assert.ok(menu?.fleetHangar);
  assert.equal(menu.open || menu.store, false);
  assert.equal(calls(requests).filter(row => row.method === "GetShipConfiguration").length, 1);
  await flow.openSharedBay(menu.fleetHangar, "activeShip");
  const container = store.inventory.get().container;
  assert.equal(container?.sharedBay?.kind, "fleet");
  assert.deepEqual(container?.rows.map(row => [row.itemID, row.quantity]), [[9010, 12], [9011, 2]]);
  assert.deepEqual(container?.capacity, { capacity: 40000, used: 5003 });
  const list = calls(requests).find(row => row.method === "List");
  assert.deepEqual([list?.of, list?.kwargs], [9002, { flag: 155 }]);
  assert.equal(flow.cargoShown.get()?.window, "activeShip");
  await flow.storeVessel(menu.fleetHangar);
  await flow.takeStoredShip("LaunchFromContainer", 9002, 9011, 9001);
  assert.equal(sent().length, 0);
  access.allowed = true;
  const both = await flow.storageMenu(9002);
  assert.ok(both?.open && both.store && both.fleetHangar);
  await flow.openSharedBay(both.offer);
  assert.deepEqual(store.inventory.get().container?.rows.map(r => r.itemID), [9003]);
  access.fleet = false;
  await assert.rejects(flow.openSharedBay(both.fleetHangar), /no longer available/);
  assert.equal(store.inventory.get().container?.sharedBay?.kind, "ship");
  assert.deepEqual(calls(requests).filter(row => row.method === "List").map(row => row.kwargs), [{ flag: 155 }, { flag: 90 }]);
});

test("moving to a shared fleet hangar binds the host and flag, while a HUD cargo drop binds our ship", async () => {
  const { flow, access, store, requests } = bayFixture(true);
  access.fleet = true;
  await flow.loadInventory();
  const menu = await flow.storageMenu(9002);
  assert.ok(menu?.fleetHangar);
  const cargo = { kind: "cargo" } as const;
  const fleet = { kind: "container", itemID: 9002, sharedBay: menu.fleetHangar } as const;
  const hud = { kind: "container", itemID: 9002 } as const;
  const moves = () => calls(requests).filter(c => c.method === "Add" || c.method === "MultiAdd")
    .map(c => [c.of, c.method, c.args, c.kwargs]);
  await flow.openSharedBay(menu.offer);
  await flow.transferItems([9003], hud, cargo);
  assert.match(store.inventory.get().actionError ?? "", /vessel actions/);
  assert.deepEqual(moves(), []);
  // A drop on the fleet hangar tree node must not target the maintenance bay that's on screen.
  await flow.transferItems([9020], cargo, fleet, 4);
  assert.deepEqual(moves(), [[9002, "Add", [9020, 9001], { qty: 4, flag: 155 }]], store.inventory.get().actionError ?? "");
  await flow.openSharedBay(menu.fleetHangar);
  await flow.transferItems([9010], hud, cargo, 3);
  assert.deepEqual(moves()[1], [9001, "Add", [9010, 9002], { qty: 3, flag: 5 }], store.inventory.get().actionError ?? "");
  await flow.transferItems([9010, 9011], fleet, cargo);
  assert.deepEqual(moves()[2], [9001, "MultiAdd", [[9010, 9011], 9002], { flag: 5 }], store.inventory.get().actionError ?? "");
});

test("cancel, changed stacks and loss of access during a fleet hangar quantity request prevent writes", async () => {
  const { flow, access, store, requests } = bayFixture(true);
  access.fleet = true;
  await flow.loadInventory();
  const menu = await flow.storageMenu(9002);
  assert.ok(menu?.fleetHangar);
  await flow.openSharedBay(menu.fleetHangar);
  const cargo = { kind: "cargo" } as const;
  const remote = { kind: "container", itemID: 9002 } as const;
  const first = flow.askMoveQuantity(9010, remote, cargo);
  const ask = flow.quantityAsked.get();
  assert.equal(ask?.max, 12);
  flow.answerQuantity(ask!.n, null);
  assert.equal(await first, null);
  await flow.transferItems([9010, 9012], remote, cargo);
  assert.match(store.inventory.get().actionError ?? "", /items changed/);
  const second = flow.askMoveQuantity(9010, remote, cargo);
  access.fleet = false;
  flow.answerQuantity(flow.quantityAsked.get()!.n, 7);
  await flow.transferItems([9010], remote, cargo, await second);
  assert.match(store.inventory.get().actionError ?? "", /no longer available/);
  assert.equal(store.inventory.get().container, null);
  await flow.transferItems([9020], cargo, { ...remote, sharedBay: menu.fleetHangar });
  assert.match(store.inventory.get().actionError ?? "", /no longer available/);
  assert.deepEqual(calls(requests).filter(c => c.method === "Add" || c.method === "MultiAdd"), []);
});

test("a capsule can open another maintenance bay and board an assembled ship, without ever storing the capsule", async () => {
  const { store, flow, requests, sent } = bayFixture();
  const menu = await flow.storageMenu(9002);
  assert.ok(menu?.open);
  assert.equal(menu.store, false);
  await flow.openSharedBay(menu.offer);
  const container = store.inventory.get().container;
  assert.deepEqual(container?.rows.map(row => row.itemID), [9003]);
  assert.deepEqual(container?.capacity, { capacity: 400000, used: 15000 });
  assert.equal(flow.cargoShown.get()?.itemID, 9002);
  const list = calls(requests).find(call => call.method === "List")!;
  assert.deepEqual([list.service, list.of, list.args, list.kwargs], ["invbroker", 9002, [], { flag: 90 }]);
  await flow.takeStoredShip("BoardStoredShip", 9002, 9004, 9001);
  await flow.takeStoredShip("BoardStoredShip", 9001, 9003, 9001);
  await flow.takeStoredShip("BoardStoredShip", 9002, 9003, 9008);
  assert.equal(sent().length, 0);
  await flow.takeStoredShip("BoardStoredShip", 9002, 9003, 9001);
  assert.deepEqual(sent().map(c => [c.service, c.method, c.args]), [["ship", "BoardStoredShip", [9002, 9003]]]);
  assert.equal(store.inventory.get().container, null);
});

test("changing ship, closing the window or losing the grant retires maintenance inventory work", async () => {
  for (const action of ["switch", "close", "revoke"]) {
    const { store, flow, access, status, sent } = bayFixture();
    const menu = await flow.storageMenu(9002);
    assert.ok(menu?.open);
    access.onList = () => {
      if (action === "switch") store.apply({ type: "flight/status", status: { ...status, shipID: 9012 } });
      if (action === "close") void flow.openContainer(null);
    };
    await flow.openSharedBay(menu.offer);
    if (action === "revoke") {
      assert.ok(store.inventory.get().container);
      access.allowed = false;
      await flow.takeStoredShip("BoardStoredShip", 9002, 9003, 9001);
      assert.match(store.inventory.get().actionError ?? "", /no longer available/);
    } else assert.equal(flow.cargoShown.get(), null);
    assert.equal(store.inventory.get().container, null);
    assert.equal(sent().length, 0);
  }
});

test("a bay refused at range shows the server's distance without publishing an empty inventory", async () => {
  const { store, flow, access } = bayFixture();
  const menu = await flow.storageMenu(9002);
  assert.ok(menu?.open);
  access.far = true;
  await flow.openSharedBay(menu.offer);
  const [notice] = flow.dialogsSaid.get();
  assert.equal(notice?.dialog, "NotCloseEnoughToOpen");
  assert.deepEqual(notice?.values, { type: "dict", entries: [["maxdist", 2500]] });
  assert.equal(store.inventory.get().container, null);
  assert.equal(flow.cargoShown.get(), null);
});

test("launching from another bay checks warp, then addresses the bay and vessel separately", async () => {
  const { store, flow, status, sent } = bayFixture();
  const menu = await flow.storageMenu(9002);
  assert.ok(menu?.open);
  await flow.openSharedBay(menu.offer);
  store.apply({ type: "flight/status", status: { ...status, shipMode: "WARP" } });
  await flow.takeStoredShip("LaunchFromContainer", 9002, 9003, 9001);
  assert.equal(flow.dialogsSaid.get()[0]?.dialog, "ShipInWarp");
  assert.equal(sent().length, 0);
  store.apply({ type: "flight/status", status });
  await flow.takeStoredShip("LaunchFromContainer", 9002, 9003, 9001);
  assert.deepEqual(sent().map(c => [c.service, c.method, c.args]), [["ship", "LaunchFromContainer", [9002, 9003]]]);
});

test("launch uses the active ship's current grid mode, including either side of a return warp", async () => {
  for (const moving of [true, false]) {
    const { store, flow, status, sent } = bayFixture();
    const menu = await flow.storageMenu(9002);
    assert.ok(menu?.open);
    await flow.openSharedBay(menu.offer);
    const before = store.space.get().snapshot!;
    const ship = decodeSpaceSnapshot({ ship: { itemID: 9001, mode: moving ? "WARP" : "STOP" } }).ship;
    store.apply({ type: "flight/status", status: { ...status, shipMode: moving ? "STOP" : "WARP" } });
    store.apply({ type: "space/snapshot", snapshot: { ...before, ship }, gateLinks: [] });
    await flow.takeStoredShip("LaunchFromContainer", 9002, 9003, 9001);
    assert.equal(sent().length, moving ? 0 : 1);
    assert.equal(flow.dialogsSaid.get().some(d => d.dialog === "ShipInWarp"), moving);
  }
});

async function cargoAssemblyFixture(cold = false) {
  const store = createClientStore();
  const pilot = { characterID: 140000001, characterName: "Pilot", stationID: null, structureID: null,
    solarSystemID: IN_SPACE.solarSystemID, corporationID: 98000000 };
  const status = { ...IN_SPACE, shipMode: "STOP", shipTypeID: 28352, shipGroupID: 883, shipIsCapsule: false };
  store.apply({ type: "character/online", station: null, character: pilot });
  store.apply({ type: "flight/status", status });
  const packageRow = { itemID: 9011, typeID: 672, categoryID: 6, groupID: 31, ownerID: pilot.characterID,
    locationID: 9001, flagID: 5, quantity: 2 };
  const state = { refused: false, items: [packageRow, { ...packageRow, itemID: 9012, typeID: 601, groupID: 237 },
    { ...packageRow, itemID: 9013, typeID: 29984, groupID: 963 }, { ...packageRow, itemID: 9014, ownerID: 140000002 },
    { ...packageRow, itemID: 9015, flagID: 155 }, { ...packageRow, itemID: 9016, quantity: -1 },
    { ...packageRow, itemID: 9017, locationID: 9003 }, { ...packageRow, itemID: 9018, typeID: 34, categoryID: 4 }] };
  const { fetch, requests } = makeFakeFetch((path, _, body) => {
    const ok = (data: object) => ({ status: 200, body: { ok: true, ...data, notifications: [] } });
    if (path === "/api/bridge/inventory") return ok({ activeShipID: 9001, stationID: null,
      hangar: { list: { type: "list", items: [] } }, cargo: { shipID: 9001, list: { type: "list", items: state.items } } });
    if (body.method === "AssembleShip") {
      if (state.refused) return { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "NotEnoughCargoSpace",
        refusal: { key: "NotEnoughCargoSpace", values: { type: "dict", entries: [["available", 1000], ["volume", 4500]] } } } };
      const ids = (body.args as number[][])[0]!;
      const made = ids.map(id => ({ ...state.items.find(r => r.itemID === id)!, itemID: id + 100, quantity: -1 }));
      state.items = state.items.map(row => ids.includes(row.itemID) ? { ...row, quantity: row.quantity - 1 } : row).concat(made);
      return ok({ service: body.service, method: body.method, result: { type: "list", items: made.map(r => r.itemID) } });
    }
    return ok({ service: body.service, method: body.method, result: null });
  });
  const flow = createAppFlow(store, { fetch });
  if (!cold) await flow.loadInventory();
  const orders = () => calls(requests).filter(r => r.method === "AssembleShip" || r.method === "Board");
  return { flow, orders, state, status, store, requests };
}

test("opening a packaged-ship menu after a reconnect reads missing custody once and rechecks the current hull", async () => {
  const { flow, requests } = await cargoAssemblyFixture(true);
  assert.ok(await flow.cargoAssemblyAction([9011]));
  assert.ok(await flow.cargoAssemblyAction([9012]));
  assert.equal(requests.filter(r => r.path === "/api/bridge/inventory").length, 1);
  const changed = await cargoAssemblyFixture(true);
  const menu = changed.flow.cargoAssemblyAction([9011]);
  changed.store.apply({ type: "flight/status", status: { ...changed.status, shipID: 9999 } });
  assert.equal(await menu, null);
  assert.equal(changed.orders().length, 0);
});

test("cargo assembly asks once for a single name, consumes one package and keeps the pilot aboard", async () => {
  const { flow, orders, store } = await cargoAssemblyFixture();
  for (const ids of [[], [9011, 9011], [9014], [9015], [9016], [9017], [9018], [9011, 9018], [9099]]) {
    assert.equal(await flow.cargoAssemblyAction(ids), null);
  }
  const assemble = await flow.cargoAssemblyAction([9011]);
  assert.ok(assemble);
  const action = assemble();
  await assemble();
  const ask = flow.shipNameAsked.get();
  assert.ok(ask && ask.typeID === 672);
  assert.equal(orders().length, 0);
  flow.answerShipName(ask.n, "Launch Check", false);
  await action;
  await assemble();
  assert.deepEqual(orders(), [{ service: "ship", method: "AssembleShip", args: [[9011]],
    kwargs: { name: "Launch Check", subSystems: null }, confirm: true, pilot: true }]);
  assert.equal(store.inventory.get().cargo.rows.find(r => r.itemID === 9011)?.quantity, 1);
  assert.equal(store.inventory.get().cargo.rows.find(r => r.itemID === 9111)?.singleton, true);
  assert.equal(store.flight.get().status?.shipID, 9001);
});

test("a cargo selection containing a modular ship stops locally, ordinary batches need no name", async () => {
  const { flow, orders } = await cargoAssemblyFixture();
  const modular = await flow.cargoAssemblyAction([9011, 9013]);
  assert.ok(modular);
  await modular();
  assert.equal(flow.dialogsSaid.get()[0]?.dialog, "CantAssembleModularShipInSpace");
  assert.equal(orders().length, 0);
  const batch = await flow.cargoAssemblyAction([9011, 9012]);
  assert.ok(batch);
  await batch();
  assert.equal(flow.shipNameAsked.get(), null);
  assert.deepEqual(orders().map(r => [r.args, r.kwargs]), [[[[9011, 9012]], { name: null, subSystems: null }]]);
});

test("a naming dialog cannot assemble from a changed hold, pilot or ship, and insufficient room leaves the package intact", async () => {
  for (const change of ["pilot", "ship", "system", "cargo", "refuse"]) {
    const { flow, store, orders, state, status } = await cargoAssemblyFixture();
    const action = (await flow.cargoAssemblyAction([9011]))!();
    const ask = flow.shipNameAsked.get()!;
    if (change === "pilot") store.apply({ type: "character/offline" });
    if (change === "ship") store.apply({ type: "flight/status", status: { ...status, shipID: 9099 } });
    if (change === "system") store.apply({ type: "flight/status", status: { ...status, solarSystemID: 30002187 } });
    if (change === "cargo") { state.items.shift(); await flow.loadInventory(); }
    state.refused = change === "refuse";
    flow.answerShipName(ask.n, null, false);
    await action;
    assert.equal(orders().length, state.refused ? 1 : 0, change);
    if (state.refused) {
      assert.equal(store.inventory.get().cargo.rows[0]?.quantity, 2);
      assert.equal(flow.dialogsSaid.get()[0]?.dialog, "NotEnoughCargoSpace");
    }
  }
});

async function recoveredShipFixture(change: "stack" | "retire" | "refuse" | "close" = "stack") {
  const store = createClientStore();
  const pilot = { characterID: 140000001, characterName: "Pilot", stationID: null, structureID: null,
    solarSystemID: IN_SPACE.solarSystemID, corporationID: 98000000 };
  const status = { ...IN_SPACE, shipMode: "STOP", shipTypeID: 601, shipGroupID: 237, shipIsCapsule: false };
  const position = { x: 0, y: 0, z: 0 };
  const active = { itemID: 9001, typeID: 601, groupID: 237, categoryID: 6, isSelf: true, position, radius: 10 };
  const can = change === "retire";
  const parent = { itemID: 9002, typeID: can ? 23 : 33489, groupID: can ? 12 : 186, categoryID: 2,
    position, radius: 200, ownerID: 140000002 };
  const item = { itemID: 9003, locationID: 9002, ownerID: 140000002, typeID: 601, groupID: 237, categoryID: 6, flagID: can ? 5 : 4 };
  const released = { ...active, isSelf: false, itemID: can ? 9003 : 9004 };
  const grid = { ...status, ship: { itemID: 9001, mode: "STOP" }, entities: [active, parent] };
  store.apply({ type: "character/online", station: null, character: pilot });
  store.apply({ type: "flight/status", status });
  store.apply({ type: "space/snapshot", snapshot: decodeSpaceSnapshot(grid), gateLinks: [] });
  let sent = false;
  const { fetch, requests } = makeFakeFetch((path, _, body) => {
    const ok = (data: object) => ({ status: 200, body: { ok: true, ...data, notifications: [] } });
    if (path.startsWith("/api/bridge/inventory/container/9002?")) return ok({
      containerID: 9002, hasCapacity: can, list: { type: "list", items: [{ ...item, quantity: can ? -1 : sent ? 1 : 2 }] },
    });
    if (path === "/api/bridge/inventory") return ok({ activeShipID: 9001, stationID: null,
      hangar: { list: { type: "list", items: [] } }, cargo: { shipID: 9001, list: { type: "list", items: [] } } });
    if (path === "/api/bridge/space/snapshot") return ok({ space: { ...grid, entities: [active, ...(can ? [] : [parent]), released] } });
    if (body.service === "eject") {
      if (change === "refuse") return { status: 409, body: { ok: false, error: "CALL_REFUSED",
        message: "NotCloseEnoughToLoot", refusal: { key: "NotCloseEnoughToLoot", values: { type: "dict", entries: [["maxdist", 2500]] } } } };
      if (change === "close") store.apply({ type: "inventory/container", container: null });
      sent = true;
    }
    return ok({ result: null, service: body.service, method: body.method });
  });
  const flow = createAppFlow(store, { fetch });
  await flow.openContainer(9002);
  const launch = flow.lootShipAction(9002, 9003);
  assert.ok(launch);
  return { flow, store, requests, launch, grid, status };
}

test("a single named eject call releases one hull, keeps the current ship and retires an emptied jetcan", async () => {
  for (const change of ["stack", "retire", "close"] as const) {
    const { store, flow, requests, launch } = await recoveredShipFixture(change);
    assert.equal(flow.lootShipAction(9001, 9003), null);
    assert.equal(flow.lootShipAction(9002, 9004), null);
    await Promise.all([launch(), launch()]);
    await launch();
    assert.deepEqual(calls(requests).filter(c => c.service === "eject"), [{
      service: "eject", method: "LaunchShipOrContainerFromWreckOrContainer", args: [9002, 9003], kwargs: null, confirm: true, pilot: true,
    }]);
    assert.equal(store.flight.get().status?.shipID, 9001);
    assert.deepEqual(store.space.get().snapshot?.entities.map(e => e.itemID), change === "retire" ? [9001, 9003] : [9001, 9002, 9004]);
    const container = store.inventory.get().container;
    if (change === "stack") assert.equal(container?.rows[0]?.quantity, 1);
    else assert.equal(container, null);
    assert.equal(requests.filter(r => r.path.includes("/inventory/container/")).length, change === "stack" ? 2 : 1);
  }
});

test("a stale launch menu cannot release its ship after warp starts or the pilot, ship, grid or container changes", async () => {
  for (const change of ["warp", "pilot", "ship", "missing", "closed", "refresh", "moribund"]) {
    const { store, flow, launch, requests, grid, status } = await recoveredShipFixture();
    if (change === "pilot") store.apply({ type: "character/offline" });
    else if (change === "ship") store.apply({ type: "flight/status", status: { ...status, shipID: 9008 } });
    else if (change === "closed") await flow.openContainer(null);
    else if (change === "refresh") await flow.openContainer(9002);
    else store.apply({ type: "space/snapshot", gateLinks: [], snapshot: decodeSpaceSnapshot({ ...grid,
      ship: { ...grid.ship, mode: change === "warp" ? "WARP" : "STOP" },
      entities: change === "missing" ? grid.entities.slice(0, 1) : grid.entities.map(e => ({ ...e, isMoribund: change === "moribund" && e.itemID === 9002 })),
    }) });
    await launch();
    assert.equal(calls(requests).filter(c => c.service === "eject").length, 0, change);
    assert.equal(flow.dialogsSaid.get().some(d => d.dialog === "ShipInWarp"), change === "warp", change);
  }
});

test("a server refusal preserves the hull and shows the loot range supplied by eject", async () => {
  const { store, flow, launch } = await recoveredShipFixture("refuse");
  await launch();
  assert.equal(store.inventory.get().container?.rows[0]?.quantity, 2);
  const [notice] = flow.dialogsSaid.get();
  assert.equal(notice?.dialog, "NotCloseEnoughToLoot");
  assert.deepEqual(notice?.values, { type: "dict", entries: [["maxdist", 2500]] });
});

function recoveryFlight(change: "none" | "no-bay" | "session" | "gone" | "pod" | "failed-grid" | "station" | "system" | "fit" | "approach" | "switch") {
  const store = createClientStore();
  const pilot = { characterID: 140000001, characterName: "Pilot", stationID: null, structureID: null,
    solarSystemID: IN_SPACE.solarSystemID, corporationID: 98000000 };
  const status = { ...IN_SPACE, shipMode: "STOP", shipTypeID: 28352, shipGroupID: 883, shipIsCapsule: false };
  const host = { itemID: 9001, typeID: status.shipTypeID, groupID: 883, categoryID: 6, isSelf: true,
    position: { x: 0, y: 0, z: 0 }, radius: 1000 };
  const hull = { itemID: 9002, typeID: 601, groupID: 237, categoryID: 6, ownerID: pilot.characterID,
    position: { x: 3509, y: 0, z: 0 }, radius: 10 };
  const snapshot = decodeSpaceSnapshot({ ...status, entities: [host, hull] });
  store.apply({ type: "character/online", station: null, character: pilot });
  store.apply({ type: "flight/status", status });
  store.apply({ type: "space/snapshot", snapshot, gateLinks: [] });
  store.apply({ ...store.fitting.get(), type: "fitting/loaded", activeShipID: 9001, shipAttributes: { 907: change === "no-bay" ? 0 : 1 } });
  let sent = false, following = false;
  const approach = change === "approach" || change === "switch";
  const { fetch, requests } = makeFakeFetch((path, _, body) => {
    const ok = (data: object) => ({ status: 200, body: { ok: true, ...data, notifications: [] } });
    if (path === "/api/bridge/flight/status") return ok({ flight: change === "session" || (change === "switch" && following) ? { ...status, shipID: 9101 } :
      change === "station" ? DOCKED : change === "system" ? JUMPED : status });
    if (path === "/api/bridge/space/snapshot") {
      if (change === "failed-grid") return { status: 502, body: { ok: false, error: "SNAPSHOT_FAILED" } };
      if (change === "fit") store.apply({ type: "fitting/cleared" });
      const target = change === "pod" ? { ...hull, typeID: 670, groupID: 29 } :
        approach && !following ? { ...hull, position: { ...hull.position, x: 5100 } } : hull;
      return ok({ space: { ...status, entities: sent || change === "gone" ? [host] : [host, target] } });
    }
    if (body.method === "CmdFollowBall") following = true;
    if (body.method === "ScoopToSMA") sent = true;
    return ok({ service: body.service, method: body.method, result: null });
  });
  return { store, flow: createAppFlow(store, { fetch }), requests };
}

test("Scoop to Ship Maintenance Bay uses surface range, one ship ID and no session swap", { timeout: 5000 }, async () => {
  const { store, flow, requests } = recoveryFlight("none");
  await flow.scoopToMaintenance(9002, 9999);
  await flow.scoopToMaintenance(9001, 9001);
  assert.equal(requests.length, 0);
  await flow.scoopToMaintenance(9002, 9001);
  assert.deepEqual(calls(requests).filter(c => c.service === "ship").map(c => [c.method, c.args]), [["ScoopToSMA", [9002]]]);
  assert.equal(store.flight.get().status?.shipID, 9001);
  assert.equal(store.space.get().snapshot?.entities.some(row => row.itemID === 9002), false);
});

test("recovery rechecks the active ship and target after navigation reads", { timeout: 5000 }, async () => {
  for (const change of ["no-bay", "session", "gone", "pod", "failed-grid", "station", "system", "fit"] as const) {
    const { flow, requests } = recoveryFlight(change);
    await flow.scoopToMaintenance(9002, 9001);
    assert.deepEqual(calls(requests), [], change);
  }
});

test("recovery approaches once, and Stop or a ship switch cancels the pending scoop", { timeout: 10000 }, async () => {
  await Promise.all((["arrive", "stop", "switch"] as const).map(async outcome => {
    const { flow, requests } = recoveryFlight(outcome === "switch" ? "switch" : "approach");
    const commands = () => calls(requests).filter(c => ["CmdFollowBall", "CmdStop", "ScoopToSMA"].includes(String(c.method)));
    const recovering = flow.scoopToMaintenance(9002, 9001);
    if (outcome === "stop") {
      await waitFor(() => commands().length === 1);
      await flow.stopShip();
    }
    await recovering;
    const expected = outcome === "arrive" ? ["ScoopToSMA"] : outcome === "stop" ? ["CmdStop"] : [];
    assert.deepEqual(commands().map(c => c.method), ["CmdFollowBall", ...expected], outcome);
    assert.deepEqual(commands()[0]?.args, [9002, 50]); // ShipApproach uses const.approachRange.
  }));
});

test("launch from the pilot's active bay requires a fresh assembled ship and the same host", async () => {
  for (const scenario of ["launch", "missing", "packaged", "wrong bay", "no bay", "switched"] as const) {
    const store = createClientStore();
    const status = { ...IN_SPACE, shipMode: "STOP", shipTypeID: 28352, shipGroupID: 883, shipIsCapsule: false };
    store.apply({ type: "character/online", station: null, character: { characterID: 140000001, characterName: "Pilot",
      corporationID: 98000000, solarSystemID: status.solarSystemID, stationID: null, structureID: null } });
    store.apply({ type: "flight/status", status });
    const { requests, fetch } = makeFakeFetch((path, _, body) => {
      if (path === "/api/bridge/ship/9001/bays?keys=shipMaintenance") {
        if (scenario === "switched") store.apply({ type: "flight/status", status: { ...status, shipID: 9999 } });
        const item = { itemID: 9002, typeID: 601, categoryID: 6, singleton: scenario !== "packaged", quantity: 1 };
        return { status: 200, body: { ok: true, bays: [{ key: scenario === "wrong bay" ? "fleet" : "shipMaintenance",
          present: scenario !== "no bay", items: scenario === "missing" ? [] : [item] }] } };
      }
      return { status: 200, body: { ok: true, service: body.service, method: body.method, result: null, notifications: [] } };
    });
    const flow = createAppFlow(store, { fetch });
    await flow.takeStoredShip("BoardStoredShip", 9001, 9002, 9001);
    assert.equal(requests.length, 0);
    await flow.takeStoredShip("LaunchFromContainer", 9001, 9002, 9001);
    const issued = calls(requests).filter(c => c.service === "ship").map(c => [c.method, c.args]);
    assert.deepEqual(issued, scenario === "launch" ? [["LaunchFromContainer", [9001, 9002]]] : [], scenario);
  }
});

test("docking, switching ships or losing the session invalidates a pending countdown action", async () => {
  const { flow, answer, steps, store, status } = countdownFixture([], false);
  await flow.selfDestructShip(9002, false);
  assert.equal(flow.dialogsSaid.get().length, 0);
  const start = flow.selfDestructShip(9001, false);
  store.apply({ type: "flight/status", status: { ...status, shipID: 9002 } });
  await answer(true);
  await start;
  const stop = flow.abortSelfDestructShip(9002);
  store.apply({ type: "flight/status", status: { ...status, ...DOCKED, shipID: 9002 } });
  await answer(true);
  await stop;
  await flow.selfDestructShip(9002, false);
  assert.equal(flow.dialogsSaid.get().length, 0);
  store.apply({ type: "flight/status", status });
  const pod = flow.selfDestructShip(9001, true);
  store.apply({ type: "character/offline" });
  await pod;
  assert.equal(flow.dialogsSaid.get().length, 0);
  assert.ok(steps().every(step => step === "GetImplants"));
});

test("a live capsule handoff retires a late cargo read and refreshes only once", async () => {
  const store = createClientStore();
  const ship = { ...IN_SPACE, shipMode: "STOP", shipIsCapsule: false, shipTypeID: 603, shipGroupID: 25 };
  const pod = { ...ship, shipID: 9002, shipTypeID: 670, shipIsCapsule: true, shipGroupID: 29 };
  store.apply({ type: "flight/status", status: ship });
  let releaseOld!: () => void;
  const delayed = new Promise<void>(resolve => { releaseOld = resolve; });
  let reads = 0;
  const flow = createAppFlow(store, { fetch: async input => {
    if (String(input) === "/api/bridge/flight/status") return Response.json({ ok: true, flight: pod, notifications: [] });
    if (String(input) !== "/api/bridge/inventory") return Response.json({ ok: true });
    const request = ++reads;
    if (request === 2) await delayed;
    const activeShipID = request > 2 ? pod.shipID : ship.shipID;
    const empty = { list: { type: "list", items: [] }, capacity: null, error: null };
    return Response.json({ ok: true, stationID: null, activeShipID, hangar: empty,
      cargo: { ...empty, shipID: activeShipID, list: { type: "list", items: activeShipID === ship.shipID ? [
        { type: "packedrow", fields: { itemID: 1234, typeID: 34, flagID: 5, quantity: 4, singleton: 0 } },
      ] : [] } } });
  } });
  await flow.loadInventory();
  assert.equal(store.inventory.get().cargo.rows.length, 1);
  const late = flow.loadInventory();
  await waitFor(() => reads === 2);
  store.apply({ type: "targeting/targets", targetIDs: [500], targeterIDs: [] });
  await flow.loadFlightStatus();
  assert.equal(store.inventory.get().activeShipID, 9002);
  assert.equal(store.inventory.get().cargo.rows.length, 0);
  assert.deepEqual(store.targeting.get().lockedTargetIDs, []);
  await waitFor(() => store.inventory.get().loaded);
  await flow.loadFlightStatus();
  releaseOld();
  await late;
  assert.equal(reads, 3);
  assert.equal(store.inventory.get().loaded, true);
  assert.equal(store.inventory.get().activeShipID, 9002);
  assert.equal(store.inventory.get().cargo.rows.length, 0);
});

test("an NPC-station supercapital needs a fresh departure decision for that hull", async () => {
  for (const answer of ["cancel", "changed", "accept"] as const) {
    const store = createClientStore();
    let status = { ...DOCKED, shipTypeID: 23917, shipGroupID: 659 };
    const { fetch, requests } = makeFakeFetch((path, _method, body) => {
      if (path === "/api/bridge/flight/status") return { status: 200, body: { ok: true, flight: status, notifications: [] } };
      if (path === "/api/bridge/call") return { status: 200, body: { ok: true, service: body.service, method: body.method, result: null, notifications: [] } };
      throw new Error(`unexpected ${path}`);
    });
    const flow = createAppFlow(store, { fetch });
    await flow.loadFlightStatus();
    const action = flow.undock();
    await waitFor(() => !!flow.dialogsSaid.get().length);
    const prompt = flow.dialogsSaid.get()[0];
    assert.ok(prompt);
    assert.match(prompt.fallback, /supercarrier/i);
    assert.match(prompt.fallback, /Keepstar/);
    assert.equal(prompt.defaultAnswer, "no");
    assert.equal(calls(requests).filter(c => c.method === "Undock").length, 0);
    if (answer === "changed") {
      status = { ...status, shipID: 9012, shipTypeID: 11567, shipGroupID: 30 };
      await flow.loadFlightStatus();
    }
    flow.answerDialog(prompt.n, answer !== "cancel");
    await action;
    assert.deepEqual(calls(requests).filter(c => c.method === "Undock").map(c => c.args),
      answer === "accept" ? [[DOCKED.shipID, false]] : []);
  }
});

test("a definite Academy undock refusal shows the notice even without a live stream", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: DOCKED, notifications: [] } };
    }
    if (path === "/api/bridge/call") {
      return { status: 409, body: { ok: false, error: "ACADEMY_SHIP_UNDOCK_DECLINED", message: "The Academy ship undock was declined." } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });
  await flow.loadFlightStatus();
  await flow.undock();
  assert.equal(calls(requests).length, 1);
  assert.equal(store.flight.get().status?.docked, true);
  assert.equal(store.flight.get().actionError, null);
  assert.deepEqual(flow.dialogsSaid.get().map((dialog) => dialog.dialog), ["AcademyShipCannotUndockOutsideExordium"]);
});

test("a warp with no range said is the autopilot's own call and one with a range the menu's, each made by the page; the step is recorded", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: IN_SPACE, notifications: [] } };
    }
    if (path === "/api/bridge/call") {
      return { status: 200, body: { ok: true, service: body.service, method: body.method, result: null, notifications: [] } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.warpTo(50001248);

  // autopilot.py 465: GetRemotePark().CmdWarpToStuffAutopilot(destinationID), as a pilot's write the page means.
  assert.deepEqual(calls(requests), [
    { service: "beyonce", method: "CmdWarpToStuffAutopilot", args: [50001248], kwargs: null, pilot: true, confirm: true },
    { service: "keeper", method: "GetCurrentDungeonForCharacter", args: [], kwargs: null, pilot: true },
  ]);
  assert.equal(store.flight.get().lastAction, "Warp");
  assert.equal(store.flight.get().actionError, null);
  // The pilot's flight was read before the order and after it: the step's answer is the flight read after.
  assert.deepEqual(requests.map((request) => request.path).filter((path) => path.startsWith("/api/bridge/")), ["/api/bridge/flight/status", "/api/bridge/call", "/api/bridge/flight/status", "/api/bridge/tale-data", "/api/bridge/call"]);

  // movementFunctions.py 452: CmdWarpToStuff('item', itemID, minRange=warpRange), with the range that was said.
  await flow.warpTo(50001248, 10000);
  assert.deepEqual(calls(requests).at(-1), { service: "beyonce", method: "CmdWarpToStuff", args: ["item", 50001248], kwargs: { minRange: 10000 }, pilot: true, confirm: true });
  // Neither went by the route they went by until 2026-10-11.
  assert.equal(requests.some((request) => request.path === "/api/bridge/flight/warp"), false);
});

test("jump is the client's CmdStargateJump with both gates and the pilot's ship; a follow-up status shows the new system", async () => {
  const store = createClientStore();
  let jumped = false;
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: jumped ? JUMPED : { ...IN_SPACE, shipMode: "STOP", shipSpeedFraction: 0 }, notifications: [] } };
    }
    if (path === "/api/bridge/call" && body.method === "CmdStargateJump") {
      jumped = true;
      return { status: 200, body: { ok: true, service: "beyonce", method: "CmdStargateJump", result: null, notifications: [] } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.jump(50001248, 50000802);

  // gateJumpSvc.py 124: CmdStargateJump(stargateID, beaconID, session.shipid).
  const jump = requests.find((request) => request.path === "/api/bridge/call")?.body;
  assert.deepEqual(jump, { service: "beyonce", method: "CmdStargateJump", args: [50001248, 50000802, 9001], kwargs: null, pilot: true, confirm: true });
  const flight = store.flight.get();
  assert.equal(flight.status?.solarSystemID, 30000140);
  assert.equal(flight.lastAction, "Jump");
});

test("an Ansiblex approach keeps the original ship and destination until the final in-range read", async () => {
  const source = 1_990_000_006;
  const initial = { ...IN_SPACE, shipMode: "STOP", shipSpeedFraction: 0 };
  const gate = { targetSystemID: JUMPED.solarSystemID, activationState: 1, chargeTag: 0 };
  const simulate = async (link: typeof gate | null, hull = initial.shipID, approach = false) => {
    const store = createClientStore();
    let jumped = false, following = false;
    const { fetch, requests } = makeFakeFetch((path, _method, body) => {
      const ok = (payload: object) => ({ status: 200, body: { ok: true, notifications: [], ...payload } });
      if (path === "/api/bridge/flight/status") return ok({ flight: jumped ? JUMPED : initial });
      if (path === "/api/bridge/space/snapshot") {
        const far = approach && !following;
        return ok({ space: { ...initial,
          ship: { itemID: far ? initial.shipID : hull, radius: 100, position: { x: 0, y: 0, z: 0 } },
          entities: [{ itemID: source, groupID: 1408, categoryID: 65, kind: "structure", typeID: 35841,
            jumpBridge: far ? gate : link, radius: 1200, position: { x: far ? 6100 : 2700, y: 0, z: 0 } }],
        } });
      }
      if (path === "/api/bridge/call") {
        if (body.method === "CmdFollowBall") following = true;
        if (body.method === "CmdJumpThroughStructureStargate") jumped = true;
        return ok({ service: body.service, method: body.method, result: true });
      }
      throw new Error(`unexpected ${path}`);
    });
    const flow = createAppFlow(store, { fetch });
    await flow.loadFlightStatus();
    const send = () => flow.jumpThroughAnsiblex(source, gate.targetSystemID);
    const orders = () => requests.filter(r => r.path === "/api/bridge/call" && String(r.body.method).startsWith("Cmd")).map(r => r.body);
    return { send, orders, store };
  };

  const arrived = await simulate({ ...gate, chargeTag: 1 }, initial.shipID, true);
  await arrived.send();
  assert.deepEqual(arrived.orders().map(order => order.method), ["CmdFollowBall", "CmdJumpThroughStructureStargate"]);
  assert.deepEqual(arrived.orders()[1], { service: "structureJumpBridgeMgr", method: "CmdJumpThroughStructureStargate",
    args: [source], kwargs: null, pilot: true, confirm: true });
  assert.equal(arrived.store.flight.get().status?.solarSystemID, JUMPED.solarSystemID);

  const changed = await simulate({ ...gate, targetSystemID: 30000211 }, initial.shipID, true);
  await assert.rejects(changed.send(), /link changed/);
  assert.deepEqual(changed.orders().map(order => order.method), ["CmdFollowBall"]);
  for (const blocked of [await simulate(null), await simulate({ ...gate, activationState: 0 }), await simulate(gate, 9002)]) {
    await assert.rejects(blocked.send(), /link changed/);
    assert.deepEqual(blocked.orders(), []);
  }
});

test("dock returns the character to a station, by the client's CmdDock with the pilot's ship", async () => {
  const store = createClientStore();
  let docked = false;
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: docked ? DOCKED : { ...IN_SPACE, shipMode: "STOP", shipSpeedFraction: 0 }, notifications: [] } };
    }
    if (path === "/api/bridge/call" && body.method === "CmdDock") {
      docked = true;
      return { status: 200, body: { ok: true, service: "beyonce", method: "CmdDock", result: null, notifications: [] } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.dock(60003760);

  // movementFunctions.RealDock (517): PerformSessionChange('dock', bp.CmdDock, itemID, session.shipid).
  const dock = requests.find((request) => request.path === "/api/bridge/call")?.body;
  assert.deepEqual(dock, { service: "beyonce", method: "CmdDock", args: [60003760, 9001], kwargs: null, pilot: true, confirm: true });
  assert.equal(store.flight.get().status?.docked, true);
  assert.equal(store.flight.get().lastAction, "Dock");
});

test("a movement refusal is surfaced as a visible reason and the true state re-read", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/call") {
      // The handler's own refusal (e.g. warp scrambled) passes through as a
      // CALL_REFUSED with the handler text.
      return { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "You are warp scrambled." } };
    }
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: IN_SPACE, notifications: [] } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.warpTo(50001248);

  const flight = store.flight.get();
  assert.match(flight.actionError ?? "", /Warp refused/);
  assert.match(flight.actionError ?? "", /warp scrambled/i);
  // The true state was re-read after the refusal (never a fake success).
  assert.equal(flight.status?.inSpace, true);
  assert.ok(requests.some((r) => r.path === "/api/bridge/flight/status"));
});

test("R31 — the out-of-range jump reads as a sentence, all the way to the store", async () => {
  // ⚠ THIS IS THE EXACT PAYLOAD THE RUNNING EMULATOR RETURNS. Captured live:
  // POST /api/bridge/flight/jump (the route, gone since 2026-10-14; the page's own call by the generic call is
  // answered with the same refusal) with the ship sitting at the station answers
  // 409 with this body, and before R31 the player was shown
  // "Jump refused: CALL_REFUSED: 101,UI/Menusvc/MenuHints/NotWithingMaxJumpDist"
  // — a client resource key, a numeric localization marker, and CCP's own
  // "Withing" typo, in the one place a player is most likely to look.
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/call" && body.method === "CmdStargateJump") {
      return {
        status: 409,
        body: {
          ok: false,
          error: "CALL_REFUSED",
          message: "101,UI/Menusvc/MenuHints/NotWithingMaxJumpDist",
        },
      };
    }
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: IN_SPACE, notifications: [] } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.jump(50002185, 50001249);

  const message = store.flight.get().actionError ?? "";
  assert.equal(
    message,
    "Jump refused: That gate is too far away to jump through. Get closer to it first.",
  );
  // R9a, at the only place it actually matters — what reached the store.
  assert.ok(!message.includes("UI/"), "a resource path reached the player");
  assert.ok(!message.includes("101,"), "a localization marker reached the player");
  assert.ok(!message.includes("CALL_REFUSED"), "a wire code reached the player");
  assert.ok(!/[a-z][A-Z]/.test(message), "an identifier reached the player");
  // ⚠ THE REFUSAL IS NOT SWALLOWED. R31 changes the wording, never the fact:
  // the player is still told the jump did not happen, and the true state is
  // still re-read rather than optimistically assumed.
  assert.match(message, /refused/);
  assert.ok(requests.some((r) => r.path === "/api/bridge/flight/status"));
});

test("the flight status resolves system + station NAMES, cached across polls (R7a)", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: DOCKED, notifications: [] } };
    }
    if (path === "/api/map/resolve/30000142") {
      return { status: 200, body: { ok: true, id: 30000142, kind: "system", solarSystemID: 30000142, systemName: "Jita" } };
    }
    if (path === "/api/map/resolve/60003760") {
      return { status: 200, body: { ok: true, id: 60003760, kind: "station", stationID: 60003760, stationName: "Jita IV - Moon 4 - Caldari Navy Assembly Plant", solarSystemID: 30000142, systemName: "Jita" } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadFlightStatus();
  await waitFor(() => store.flight.get().solarSystemName !== null && store.flight.get().stationName !== null);

  const flight = store.flight.get();
  assert.equal(flight.solarSystemName, "Jita");
  assert.equal(flight.stationName, "Jita IV - Moon 4 - Caldari Navy Assembly Plant");

  // A second poll of the same location does NOT refetch the names (cached).
  const resolveBefore = requests.filter((r) => r.path.startsWith("/api/map/resolve/")).length;
  assert.equal(resolveBefore, 2);
  await flow.loadFlightStatus();
  await waitFor(() => true);
  const resolveAfter = requests.filter((r) => r.path.startsWith("/api/map/resolve/")).length;
  assert.equal(resolveAfter, resolveBefore, "names are cached; the second poll issues no resolve calls");
});

test("changing pilots during departure retires the command before Undock can be sent", async () => {
  const store = createClientStore();
  const { fetch, requests } = undockingFetch(() => UNDOCKED);
  const flow = createAppFlow(store, { fetch });
  const change = async () => {
    store.apply({ type: "character/online", station: null,
      character: { characterID: 140000004, characterName: "Replacement", corporationID: 98000000,
        stationID: 60003760, structureID: null, solarSystemID: 30000142 } });
    return true;
  };
  await assert.rejects(flow.undock(change), { code: "SESSION_REQUEST_RETIRED" });
  assert.equal(store.station.get().online?.characterID, 140000004);
  assert.equal(calls(requests).some(call => call.method === "Undock"), false);
});

test("a lost session during a movement step unwinds to offline", async () => {
  const store = createClientStore();
  store.apply({
    type: "character/online",
    character: { characterID: 140000003, characterName: "Test", stationID: 60003760, structureID: null, solarSystemID: 30000142, corporationID: 98000000 },
    station: null,
  });
  const { fetch } = makeFakeFetch(() => ({
    status: 404,
    body: { ok: false, error: "SESSION_NOT_FOUND", message: "Bridge session gone." },
  }));
  const flow = createAppFlow(store, { fetch });

  await assert.rejects(
    () => flow.undock(),
    (error: unknown) => (error as { code?: string }).code === "SESSION_NOT_FOUND",
  );
  // The station slice was cleared (character/offline), unwinding to select.
  assert.equal(store.station.get().online, null);
});

test("an undock check returning session loss after a pilot change cannot take the new pilot offline", async () => {
  const store = createClientStore();
  const select = (characterID: number) => store.apply({
    type: "character/online",
    character: { characterID, characterName: "Test", stationID: 60003760, structureID: null, solarSystemID: 30000142, corporationID: 98000000 },
    station: null,
  });
  select(140000003);
  const { fetch, requests } = makeFakeFetch(() => {
    select(140000004);
    return { status: 404, body: { ok: false, error: "SESSION_NOT_FOUND", message: "Previous session gone." } };
  });
  const flow = createAppFlow(store, { fetch });
  await assert.rejects(flow.undock(), { code: "SESSION_REQUEST_RETIRED" });
  assert.equal(store.station.get().online?.characterID, 140000004);
  assert.equal(calls(requests).some(call => call.method === "Undock"), false);
});

// ── undocking with contraband aboard ─────────────────────────────────────────
//
// The retail client's _DoUndockAttempt (ui/station/base.py 488): refused with
// ShipContrabandWarningUndock, it asks OK / Cancel and undocks again with
// ignoreContraband set. The BFF answers that refusal as CONTRABAND_WARNING.

const WARNING = { ok: false, error: "CONTRABAND_WARNING", message: "A made-up warning about Slaves. Undock anyway?" };
/** The generic call's answer to an undock, which the BFF gives once the ship is in space. */
const UNDOCKED = { status: 200, body: { ok: true, service: "ship", method: "Undock", result: null, notifications: [] } };

/**
 * The pilot docked until an undock is answered, and in space after: the flight read before and after the page's
 * call, and the undock answered as `answer` has it for the flag the call names.
 */
function undockingFetch(answer: (ignoringContraband: boolean) => { status: number; body: unknown }) {
  let undocked = false;
  return makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: undocked ? IN_SPACE : DOCKED, notifications: [] } };
    }
    if (path === "/api/bridge/call" && body.method === "Undock") {
      const answered = answer((body.args as unknown[])[1] === true);
      if (answered.status === 200) undocked = true;
      return answered;
    }
    // Arriving in space, the page looks up where it is; that is not what is being tested.
    return { status: 200, body: { ok: true } };
  });
}
function contrabandFetch() {
  return undockingFetch((ignoring) => (ignoring ? UNDOCKED : { status: 409, body: WARNING }));
}
/** The flag each of the page's undocks named, in order. */
const undocks = (requests: Recorded[]) => calls(requests).filter((body) => body.method === "Undock").map((body) => (body.args as unknown[])[1]);

test("undock is the client's ship.Undock, the pilot's ship named, and the in-space flight read after", async () => {
  const store = createClientStore();
  const { fetch, requests } = undockingFetch(() => UNDOCKED);
  const flow = createAppFlow(store, { fetch });

  await flow.undock();

  // ui/station/base.py 498: PerformSessionChange('undock', shipsvc.Undock, shipID, ignoreContraband, onlineModules=...)
  // (the online modules the game port names; the page sends none: bridge/placeChanges.ts).
  const undock = calls(requests).find((body) => body.method === "Undock");
  assert.deepEqual(undock, { service: "ship", method: "Undock", args: [9001, false], kwargs: { onlineModules: [] }, pilot: true, confirm: true });
  const flight = store.flight.get();
  assert.equal(flight.status?.inSpace, true);
  assert.equal(flight.lastAction, "Undock");
  assert.equal(flight.actionError, null);
});

test("an undock sends the warning armed, and one that is not warned about asks nothing", async () => {
  const store = createClientStore();
  const asked: string[] = [];
  const { fetch, requests } = undockingFetch(() => UNDOCKED);
  const flow = createAppFlow(store, { fetch, confirm: (message) => { asked.push(message); return true; } });
  await flow.undock();
  assert.deepEqual(undocks(requests), [false]);
  assert.deepEqual(asked, []);
  assert.equal(store.flight.get().lastAction, "Undock");
});

test("warned about contraband, the user is asked, and OK undocks again ignoring it", async () => {
  const store = createClientStore();
  const asked: string[] = [];
  const { fetch, requests } = contrabandFetch();
  const flow = createAppFlow(store, { fetch, confirm: async (message) => { asked.push(message); return true; } });
  await flow.undock();
  // Asked in the dialog's own words, which end in the question.
  assert.deepEqual(asked, [WARNING.message]);
  assert.deepEqual(undocks(requests), [false, true]);
  const flight = store.flight.get();
  assert.equal(flight.status?.inSpace, true);
  assert.equal(flight.lastAction, "Undock");
  assert.equal(flight.actionError, null);
});

test("Cancel leaves the ship docked, sends nothing more, and reports no failure", async () => {
  for (const confirm of [() => false, async () => false, undefined]) {
    const store = createClientStore();
    const { fetch, requests } = contrabandFetch();
    // With no way to ask (no browser), nobody is asked and the answer is Cancel.
    const flow = createAppFlow(store, confirm ? { fetch, confirm } : { fetch });
    await flow.undock();
    // The flight read and the one undock: nothing is re-read and nothing else is sent.
    assert.deepEqual(requests.map((request) => request.path), ["/api/bridge/flight/status", "/api/bridge/call"]);
    assert.deepEqual(undocks(requests), [false]);
    const flight = store.flight.get();
    assert.equal(flight.actionError, null);
    assert.notEqual(flight.lastAction, "Undock");
    assert.notEqual(flight.status?.inSpace, true);
  }
});

test("any other refusal of an undock is reported as before, and nobody is asked", async () => {
  const store = createClientStore();
  const asked: string[] = [];
  const { fetch, requests } = undockingFetch(() => ({ status: 409, body: { ok: false, error: "CALL_REFUSED", message: "ShipNotInHangar" } }));
  const flow = createAppFlow(store, { fetch, confirm: (message) => { asked.push(message); return true; } });
  await flow.undock();
  assert.deepEqual(asked, []);
  assert.equal(undocks(requests).length, 1);
  assert.match(store.flight.get().actionError ?? "", /^Undock refused: /);
});

test("the page's own automation undocks ignoring the warning, as the client does once it is suppressed", async () => {
  const { fetch, requests } = contrabandFetch();
  const act = api.bridgeDo({ fetch });
  const docked = async () => ({ inSpace: false, shipID: 9001, solarSystemID: 30000142 });
  await undockCall(act, docked, true);
  assert.deepEqual(undocks(requests), [true]);
  // And the warning is told from any other refusal by its code.
  await assert.rejects(undockCall(act, docked, false), (error) => api.isContrabandWarning(error));
  assert.equal(api.isContrabandWarning(new Error("CONTRABAND_WARNING")), false);
});

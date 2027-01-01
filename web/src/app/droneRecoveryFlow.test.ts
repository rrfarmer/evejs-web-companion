// Drone recovery uses pilot commands. Verify arrivals and refusals against the refreshed grid and bay.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { decodeSpaceSnapshot } from "../bridge/space.ts";

const DRONE_ID = 9500001;
const OTHER_DRONE_ID = 9500002;

const flight = { inSpace: true, docked: false, solarSystemID: 30000142, stationID: null, structureID: null,
  shipID: 9001, shipTypeID: 28352, shipMode: "STOP", shipSpeedFraction: 0, shipIsCapsule: false };
const carrier = { itemID: flight.shipID, typeID: flight.shipTypeID, groupID: 883, categoryID: 6, isSelf: true,
  position: { x: 0, y: 0, z: 0 }, radius: 1000 };
const lost = { itemID: DRONE_ID, typeID: 2488, groupID: 100, categoryID: 18, kind: "drone",
  position: { x: 3509, y: 0, z: 0 }, radius: 10 };
const second = { ...lost, itemID: OTHER_DRONE_ID };
const scene = { ...flight, entities: [carrier, lost, second] };

function flying() {
  const store = createClientStore();
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000001, characterName: "Pilot", stationID: null, structureID: null,
    solarSystemID: flight.solarSystemID, corporationID: 98000000,
  } });
  store.apply({ type: "flight/status", status: flight });
  store.apply({ type: "space/snapshot", snapshot: decodeSpaceSnapshot(scene), gateLinks: [] });
  return store;
}

function droneRow(itemID: number, controlled: boolean) {
  return {
    itemID,
    typeID: 2488,
    name: "Warrior II",
    controlled,
    activity: "idle",
    targetID: null,
    shieldRatio: 1,
    armorRatio: 1,
    hullRatio: 1,
  };
}

interface Recorded {
  readonly path: string;
  readonly body: Record<string, unknown>;
}

/**
 * A BFF whose drone list is whatever the case says it becomes AFTER the write —
 * the re-read is the only authority either verb trusts.
 */
function makeFakeBff(options: {
  inSpaceAfter: unknown[];
  change?: "approach" | "switch" | "invalid" | "gone" | "controlled" | "replaced";
  firstRead?: unknown[];
  bayAfter?: unknown[];
  failedReads?: number;
  expired?: boolean;
  /** The retail per-drone refusal dict, when the case is testing one. */
  result?: unknown;
}) {
  const requests: Recorded[] = [];
  const fakeFetch = (async (input: unknown, init?: { body?: unknown }) => {
    const path = String(input);
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    requests.push({ path, body });
    const respond = (payload: unknown) => ({
      ok: true,
      status: 200,
      async json() {
        return payload;
      },
    });
    if (path === "/api/bridge/flight/status") {
      const swapped = options.change === "switch" && requests.some(r => r.body.method === "CmdFollowBall");
      return respond({ ok: true, flight: swapped ? { ...flight, shipID: 9999 } : flight });
    }
    if (path === "/api/bridge/space/snapshot") {
      const approaching = options.change === "approach" || options.change === "switch";
      const far = approaching && !requests.some(r => r.body.method === "CmdFollowBall");
      const target = far ? { ...lost, position: { ...lost.position, x: 5100 } } :
        options.change === "controlled" ? { ...lost, controllerID: flight.shipID, droneActivity: "idle" } :
        options.change === "replaced" ? { ...lost, typeID: 2454 } : lost;
      const entities = options.change === "gone" ? [carrier] : [carrier, target, second];
      return respond({ ok: true, space: { ...flight, entities, stateValid: options.change !== "invalid" } });
    }
    if (path === "/api/bridge/call" && ["CmdFollowBall", "CmdStop", "Scoop", "ScoopToFleetHangar"].includes(String(body.method))) {
      return respond({ ok: true, service: body.service, method: body.method, result: null, notifications: [] });
    }
    if (path === "/api/bridge/inventory" || path === "/api/bridge/ship/ore-hold") {
      return respond({ ok: true, activeShipID: flight.shipID, holds: [] });
    }
    if (path === "/api/login") {
      return respond({ ok: true, account: { accountID: 2, username: "test2" } });
    }
    // The reconnection is the page's own call too, since 2026-10-13: what the server says of each drone is its
    // answer, and the drones are read after by the read below.
    if (path === "/api/bridge/call" && body.method === "LaunchDrones") {
      return respond({ ok: true, service: "ship", method: "LaunchDrones", result: options.result ?? null, notifications: [] });
    }
    if (path === "/api/bridge/call" && body.method === "ChangeDroneSettings") {
      return respond({ ok: true, service: "dogmaIM", method: "ChangeDroneSettings", result: null, notifications: [] });
    }
    if (path === "/api/bridge/call" && body.method === "CmdReconnectToDrones") {
      return respond({ ok: true, service: "entity", method: "CmdReconnectToDrones", result: options.result ?? null, notifications: [] });
    }
    // The scoop is the page's own call (bridge/boundEntityWrites.ts): what the server says of each drone is its answer.
    if (path === "/api/bridge/call" && body.method === "ScoopDrone") {
      return respond({ ok: true, service: "ship", method: "ScoopDrone", result: options.result ?? null, notifications: [] });
    }
    if (path === "/api/bridge/drones") {
      if (options.expired) return respond({ ok: false, error: "SESSION_NOT_FOUND", message: "The session ended." });
      if (options.failedReads && requests.filter(r => r.path === path).length <= options.failedReads) {
        return respond({ ok: false, error: "READ_FAILED", message: "Lost the grid reply." });
      }
      if (options.firstRead && requests.filter((r) => r.path === path).length === 1) {
        return respond({ ok: true, bay: [], inSpace: options.firstRead, shipInfo: null, errors: {} });
      }
      return respond({ ok: true, bay: options.bayAfter ?? [], inSpace: options.inSpaceAfter, shipInfo: null, errors: {} });
    }
    return respond({ ok: true });
  }) as unknown as typeof fetch;
  return { fetch: fakeFetch, requests };
}

test("reconnect is the page's own call of the entity service, and lands the re-read", async () => {
  const store = createClientStore();
  const bff = makeFakeBff({ inSpaceAfter: [droneRow(DRONE_ID, true)] });
  const flow = createAppFlow(store, { fetch: bff.fetch });

  await flow.reconnectDrones([DRONE_ID]);

  // droneFunctions.py 254: entity.CmdReconnectToDrones(droneCandidates), the drones as one list, as a pilot's
  // write the page means.
  const write = bff.requests.find((r) => r.path === "/api/bridge/call" && r.body.method === "CmdReconnectToDrones");
  assert.deepEqual(write?.body, { service: "entity", method: "CmdReconnectToDrones", args: [[DRONE_ID]], kwargs: null, pilot: true, confirm: true });
  assert.equal(bff.requests.filter(r => r.path === "/api/bridge/drones").length, 1);
  const state = store.drones.get();
  assert.equal(state.lastAction, "Reconnect");
  assert.equal(state.silentDecline, null, "it worked — the drone is controlled now");
  assert.equal(state.inSpace?.[0]?.controlled, true);
});

test("launch distinguishes an empty reply from a refused launch and does not repeat either order", async () => {
  for (const items of [[], [["ShipInWarp", { type: "dict", entries: [] }]]]) {
    const store = createClientStore();
    const bff = makeFakeBff({ inSpaceAfter: [], result: { type: "dict", entries: [[DRONE_ID, { type: "list", items }]] } });
    const flow = createAppFlow(store, { fetch: bff.fetch });
    await flow.launchDrones([DRONE_ID]);
    if (items.length) {
      assert.equal(flow.dialogsSaid.get()[0]?.dialog, "ShipInWarp");
      assert.equal(store.drones.get().silentDecline, null);
    } else {
      assert.match(store.drones.get().silentDecline ?? "", /no newly launched drones/i);
    }
    assert.equal(bff.requests.filter((r) => r.body.method === "LaunchDrones").length, 1);
    assert.equal(bff.requests.filter(r => r.path === "/api/bridge/drones").length, 2, "one before and one after launch");
  }
});

test("a pilot's two behavior settings precede launch and a toggle sends only the changed attribute", async () => {
  const store = createClientStore();
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000001, characterName: "Local Pilot", corporationID: 1000001, stationID: null,
    structureID: null, solarSystemID: 30002187,
  } });
  const bff = makeFakeBff({ firstRead: [], inSpaceAfter: [droneRow(DRONE_ID, true)] });
  const behavior = { aggressive: false, focusFire: true };
  const flow = createAppFlow(store, { fetch: bff.fetch, droneSettingsFor: id => {
    assert.equal(id, 140000001);
    return behavior;
  } });
  await flow.launchDrones([]);
  assert.equal(bff.requests.length, 0);
  await flow.launchDrones([DRONE_ID]);
  await flow.changeDroneSettings(behavior, "focusFire");
  await flow.changeDroneSettings(behavior, "aggressive");
  const calls = bff.requests.filter(r => r.path === "/api/bridge/call").map(r => r.body);
  assert.deepEqual(calls.map(c => [c.service, c.method]), [
    ["dogmaIM", "ChangeDroneSettings"], ["ship", "LaunchDrones"],
    ["dogmaIM", "ChangeDroneSettings"], ["dogmaIM", "ChangeDroneSettings"],
  ]);
  const settings = calls.filter(c => c.method === "ChangeDroneSettings");
  assert.deepEqual(settings.map(c => c.args), [
    [{ type: "dict", entries: [[1275, false], [1297, true]] }],
    [{ type: "dict", entries: [[1297, true]] }],
    [{ type: "dict", entries: [[1275, false]] }],
  ]);
});

test("reconnect waits for the next grid tick without resending the order", async () => {
  const store = createClientStore();
  const bff = makeFakeBff({ firstRead: [droneRow(DRONE_ID, false)], inSpaceAfter: [droneRow(DRONE_ID, true)] });
  await createAppFlow(store, { fetch: bff.fetch }).reconnectDrones([DRONE_ID]);
  assert.equal(store.drones.get().silentDecline, null);
  assert.equal(store.drones.get().inSpace?.[0]?.controlled, true);
  assert.equal(bff.requests.filter((r) => r.body.method === "CmdReconnectToDrones").length, 1);
  assert.equal(bff.requests.filter(r => r.path === "/api/bridge/drones").length, 2, "stop reading as soon as control is confirmed");
});

test("reconnect reports each distinct EveSharper error five seconds apart, without a false silent refusal", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const values = { type: "dict", entries: [["targetTypeName", [4, 2454]], ["distance", 60000]] };
  const budget = { type: "dict", entries: [["droneName", [4, 2454]], ["droneBandwidthUsed", 5], ["bandwidthLeft", 0]] };
  const entries = [["EntityDistantCommand", values], ["MaxBandwidthExceeded2", budget]];
  const bff = makeFakeBff({ inSpaceAfter: [droneRow(DRONE_ID, false), droneRow(OTHER_DRONE_ID, false)],
    result: { type: "dict", entries } });
  const store = flying();
  const flow = createAppFlow(store, { fetch: bff.fetch });
  await flow.reconnectDrones([DRONE_ID, OTHER_DRONE_ID]);
  const messages = () => flow.dialogsSaid.get().map(d => [d.dialog, d.values]);
  assert.deepEqual(messages(), entries.slice(0, 1));
  t.mock.timers.tick(4999);
  assert.equal(messages().length, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(messages(), entries);
  assert.equal(bff.requests.filter(r => r.path === "/api/bridge/drones").length, 1);
  assert.equal(store.drones.get().silentDecline, null);
  assert.deepEqual(store.drones.get().orderReports, []);
});

test("a partial reconnect confirms the drone that regained control and preserves the named refusal", async () => {
  const store = flying();
  const rows = [droneRow(DRONE_ID, false), droneRow(OTHER_DRONE_ID, false)];
  const values = { type: "dict", entries: [["item", 2454], ["limit", 5]] };
  const bff = makeFakeBff({ firstRead: rows, inSpaceAfter: [droneRow(DRONE_ID, true), rows[1]],
    result: { type: "dict", entries: [["NoDroneManagementAbilitiesLeft", values]] } });
  const flow = createAppFlow(store, { fetch: bff.fetch });
  await flow.reconnectDrones([DRONE_ID, OTHER_DRONE_ID, DRONE_ID]);
  assert.deepEqual(bff.requests.map(r => r.body.method ?? r.path), ["CmdReconnectToDrones", "/api/bridge/drones", "/api/bridge/drones"]);
  assert.deepEqual(bff.requests[0]!.body.args, [[DRONE_ID, OTHER_DRONE_ID]]);
  assert.deepEqual(flow.dialogsSaid.get().map(d => [d.dialog, d.values]), [["NoDroneManagementAbilitiesLeft", values]]);
  assert.deepEqual(store.drones.get().inSpace?.map(d => d.controlled), [true, false]);
  assert.equal(store.drones.get().silentDecline, null);
});

test("leaving the ship cancels deferred reconnect notices", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = flying();
  const empty = { type: "dict", entries: [] };
  const bff = makeFakeBff({ inSpaceAfter: [], result: { type: "dict",
    entries: [["FakeItemNotFound", empty], ["ShipInWarp", empty]] } });
  const flow = createAppFlow(store, { fetch: bff.fetch });
  await flow.reconnectDrones([DRONE_ID, OTHER_DRONE_ID]);
  store.apply({ type: "flight/status", status: { ...store.flight.get().status!, shipID: 90 } });
  t.mock.timers.tick(5000);
  assert.deepEqual(flow.dialogsSaid.get().map(d => d.dialog), ["FakeItemNotFound"]);
});

test("reconnect verifies only the first 25 distinct candidates it actually sent", async () => {
  const store = flying();
  const ids = Array.from({ length: 27 }, (_, i) => DRONE_ID + i);
  const first = ids.slice(0, 25);
  const bff = makeFakeBff({ inSpaceAfter: first.map(id => droneRow(id, true)) });
  const flow = createAppFlow(store, { fetch: bff.fetch, reconnectWaitMs: 0 });
  await flow.reconnectDrones([]);
  assert.equal(bff.requests.length, 0);
  await flow.reconnectDrones(ids);
  assert.deepEqual(bff.requests[0]!.body.args, [first]);
  assert.equal(store.drones.get().silentDecline, null);
});

test("a drone that disappears during reconnect is never reported as controlled", async () => {
  const store = createClientStore();
  const bff = makeFakeBff({ inSpaceAfter: [] });
  await createAppFlow(store, { fetch: bff.fetch, reconnectWaitMs: 0 }).reconnectDrones([DRONE_ID]);
  assert.match(store.drones.get().silentDecline ?? "", /none of them answered/i);
});

test("⚠ reconnect judges by CONTROL, not by presence — the drone was never missing", async () => {
  const store = createClientStore();
  // Still in space, still not ours: the call achieved nothing.
  const bff = makeFakeBff({ inSpaceAfter: [droneRow(DRONE_ID, false)] });
  const flow = createAppFlow(store, { fetch: bff.fetch, reconnectWaitMs: 0 });

  await flow.reconnectDrones([DRONE_ID]);

  assert.match(store.drones.get().silentDecline ?? "", /none of them answered/i);
});

test("cargo and fleet hangar scoop each distinct ID once in order, then refresh inventory and holds", async () => {
  for (const method of ["Scoop", "ScoopToFleetHangar"]) {
    const store = flying();
    const bff = makeFakeBff({ inSpaceAfter: [] });
    const flow = createAppFlow(store, { fetch: bff.fetch });
    const ids = [DRONE_ID, OTHER_DRONE_ID, DRONE_ID];
    if (method === "Scoop") await flow.scoopToCargo(ids);
    else await flow.scoopToFleetHangar(ids);
    assert.deepEqual(bff.requests.filter(r => r.path === "/api/bridge/call").map(r => r.body),
      [DRONE_ID, OTHER_DRONE_ID].map(id => ({ service: "ship", method, args: [id], kwargs: null, pilot: true, confirm: true })));
    for (const path of ["/api/bridge/inventory", "/api/bridge/ship/ore-hold"]) {
      assert.equal(bff.requests.filter(r => r.path === path).length, 1, path);
    }
  }
});

test("an invalid grid, departure, replacement or restored drone control cancels a bay scoop", async () => {
  for (const change of ["gone", "invalid", "replaced", "controlled"] as const) {
    const bff = makeFakeBff({ inSpaceAfter: [], change });
    const flow = createAppFlow(flying(), { fetch: bff.fetch });
    await flow.scoopDrones([DRONE_ID]);
    if (change !== "controlled") await createAppFlow(flying(), { fetch: bff.fetch }).scoopToCargo(DRONE_ID);
    assert.equal(bff.requests.some(r => r.path === "/api/bridge/call"), false, change);
  }
});

test("a single pickup approaches once, Stop and a hull change cancel the remaining pickups", { timeout: 10000 }, async () => {
  await Promise.all((["bay", "cargo", "stop", "switch"] as const).map(async outcome => {
    const bff = makeFakeBff({ inSpaceAfter: [], change: outcome === "switch" ? "switch" : "approach" });
    const flow = createAppFlow(flying(), { fetch: bff.fetch });
    const commands = () => bff.requests.filter(r => r.path === "/api/bridge/call" && r.body.method !== "GetCurrentDungeonForCharacter").map(r => [r.body.method, r.body.args]);
    const move = outcome === "bay" ? flow.scoopDrones([DRONE_ID]) : flow.scoopToCargo([DRONE_ID, OTHER_DRONE_ID]);
    if (outcome === "stop") {
      for (let tick = 0; tick < 100 && !commands().length; tick++) await new Promise(resolve => setTimeout(resolve, 5));
      await flow.stopShip();
    }
    await move;
    const expected = outcome === "bay" ? [["ScoopDrone", [[DRONE_ID]]]] :
      outcome === "cargo" ? [["Scoop", [DRONE_ID]], ["Scoop", [OTHER_DRONE_ID]]] :
      outcome === "stop" ? [["CmdStop", []]] : [];
    assert.deepEqual(commands(), [["CmdFollowBall", [DRONE_ID, 50]], ...expected], outcome);
  }));
});

test("an EveSharper bay or range refusal ends the wait and produces one dialog with its parameters", async () => {
  for (const [key, entries] of [
    ["NotEnoughDroneBaySpace", [["volume", 5], ["available", 0]]],
    ["TargetNotWithinRangeGeneric", [["desiredRange", 2500], ["actualDistance", 2600], ["targetName", [4, 2488]]]],
  ] as const) {
    const store = flying();
    const values = { type: "dict", entries };
    const bff = makeFakeBff({ inSpaceAfter: [droneRow(DRONE_ID, false)],
      result: { type: "dict", entries: [[DRONE_ID, [key, values]]] } });
    const flow = createAppFlow(store, { fetch: bff.fetch, scoopLeaveWaitMs: 600 });
    await flow.scoopDrones([DRONE_ID]);
    assert.equal(bff.requests.filter(r => r.path === "/api/bridge/drones").length, 1);
    assert.deepEqual(flow.dialogsSaid.get().map(d => [d.dialog, d.values]), [[key, values]]);
    assert.equal(store.drones.get().silentDecline, null);
    assert.equal(store.drones.get().orderReports.length, 0);
  }
});

test("scoop judges by the drone LEAVING space", async () => {
  const store = flying();
  const bayAfter = [{ itemID: DRONE_ID, typeID: 2488, quantity: 1 }];
  const bff = makeFakeBff({ inSpaceAfter: [], bayAfter });
  const flow = createAppFlow(store, { fetch: bff.fetch });

  await flow.scoopDrones([DRONE_ID]);

  // droneFunctions.py 195: ship.ScoopDrone(objectIDs), as a pilot's write the page means; and then the drones, read.
  assert.deepEqual(bff.requests.filter(r => r.path.startsWith("/api/bridge/")).map((r) => [r.path, r.path === "/api/bridge/call" ? r.body : null]),
    [["/api/bridge/flight/status", null], ["/api/bridge/space/snapshot", null],
      ["/api/bridge/call", { service: "ship", method: "ScoopDrone", args: [[DRONE_ID]], kwargs: null, pilot: true, confirm: true }], ["/api/bridge/drones", null]]);
  assert.deepEqual(store.drones.get().bay, bayAfter);
  assert.equal(store.drones.get().silentDecline, null);
  assert.equal(store.drones.get().lastAction, "Scoop");
});

test("a missing grid reply after a scoop is recovered by reading, without another order", async () => {
  const store = flying();
  const bff = makeFakeBff({ inSpaceAfter: [], failedReads: 1 });
  await createAppFlow(store, { fetch: bff.fetch }).scoopDrones([DRONE_ID]);
  assert.equal(bff.requests.filter(r => r.body.method === "ScoopDrone").length, 1);
  assert.equal(bff.requests.filter(r => r.path === "/api/bridge/drones").length, 2);
  assert.deepEqual(store.drones.get().inSpace, []);
  assert.equal(store.drones.get().actionError, null);
  assert.equal(store.drones.get().silentDecline, null);
});

test("a lost session during the pre-launch read cancels the order", async () => {
  const store = createClientStore();
  const bff = makeFakeBff({ inSpaceAfter: [], expired: true });
  const flow = createAppFlow(store, { fetch: bff.fetch });
  await assert.rejects(flow.launchDrones([DRONE_ID]), /session/i);
  assert.deepEqual(bff.requests.map(r => r.path), ["/api/bridge/drones"]);
});

test("a scoop that moved only some of them counts the ones left behind", async () => {
  const store = createClientStore();
  const bff = makeFakeBff({ inSpaceAfter: [droneRow(OTHER_DRONE_ID, true)] });
  // A drone the server refused nothing of and that is still read as out is waited for, the drones read again
  // until it has gone (flow.ts: a scooped drone goes with the ballpark's update behind the call's answer, as a
  // launched one comes). This stand-in's drone never goes, and the wait is nothing here.
  const flow = createAppFlow(store, { fetch: bff.fetch, scoopLeaveWaitMs: 0 });

  await flow.scoopDrones([DRONE_ID, OTHER_DRONE_ID]);

  assert.match(store.drones.get().silentDecline ?? "", /1 of 2 stayed in space/i);
  assert.deepEqual(bff.requests.map(r => r.body.method ?? r.path), ["ScoopDrone", "/api/bridge/drones"]);
  assert.deepEqual(bff.requests[0]?.body.args, [[DRONE_ID, OTHER_DRONE_ID]]);
});

// ⚠ THE REGRESSION THIS PINS. The server's own sentence and "gave no reason"
// cannot both be true, and they would have rendered one line apart.
test("⚠ when the server DID explain, the decline stays silent about silence", async () => {
  const store = flying();
  const bff = makeFakeBff({
    inSpaceAfter: [droneRow(DRONE_ID, true)],
    // The exact retail shape captured live from a refused scoop.
    result: {
      type: "dict",
      entries: [
        [
          DRONE_ID,
          [
            "CustomNotify",
            {
              type: "dict",
              entries: [["notify", "That drone cannot currently be scooped into the drone bay."]],
            },
          ],
        ],
      ],
    },
  });
  const flow = createAppFlow(store, { fetch: bff.fetch });

  await flow.scoopDrones([DRONE_ID]);

  const state = store.drones.get();
  // The server's words reached the player…
  const dialogs = flow.dialogsSaid.get();
  assert.equal(dialogs.length, 1);
  assert.equal(dialogs[0]?.dialog, "CustomNotify");
  assert.match(dialogs[0]!.fallback, /cannot currently be scooped/i);
  assert.equal(state.orderReports.length, 0, "the same refusal must not appear twice");
  // …so nothing claims it said nothing.
  assert.equal(
    state.silentDecline,
    null,
    "a silent-decline note beside the server's own sentence is a contradiction",
  );
});

// Drone RECOVERY through the page controller: reconnect and scoop, the two
// verbs that reach a drone this hull cannot fly.
//
// An orphaned drone — one this character owns after a lost session, a ship swap
// or a pod and reboard — used to be unreachable from the web client entirely.
// Recall and Engage both need control the ship does not have, so the panel
// could show the drone and do nothing about it.
//
// The other claim here is about HONESTY, and it is the one that bit: a scoop
// the server declines answers with a per-drone CustomNotify ("That drone cannot
// currently be scooped into the drone bay" — captured live from Farmer's
// Warrior II). Those sentences render as order reports, so a verifier that also
// says "and the server gave no reason" is contradicting what is on screen a
// line above.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

const DRONE_ID = 9500001;
const OTHER_DRONE_ID = 9500002;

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

test("scoop judges by the drone LEAVING space", async () => {
  const store = createClientStore();
  const bayAfter = [{ itemID: DRONE_ID, typeID: 2488, quantity: 1 }];
  const bff = makeFakeBff({ inSpaceAfter: [], bayAfter });
  const flow = createAppFlow(store, { fetch: bff.fetch });

  await flow.scoopDrones([DRONE_ID]);

  // droneFunctions.py 195: ship.ScoopDrone(objectIDs), as a pilot's write the page means; and then the drones, read.
  assert.deepEqual(bff.requests.map((r) => [r.path, r.path === "/api/bridge/call" ? r.body : null]),
    [["/api/bridge/call", { service: "ship", method: "ScoopDrone", args: [[DRONE_ID]], kwargs: null, pilot: true, confirm: true }], ["/api/bridge/drones", null]]);
  assert.deepEqual(store.drones.get().bay, bayAfter);
  assert.equal(store.drones.get().silentDecline, null);
  assert.equal(store.drones.get().lastAction, "Scoop");
});

test("a missing grid reply after a scoop is recovered by reading, without another order", async () => {
  const store = createClientStore();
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
});

// ⚠ THE REGRESSION THIS PINS. The server's own sentence and "gave no reason"
// cannot both be true, and they would have rendered one line apart.
test("⚠ when the server DID explain, the decline stays silent about silence", async () => {
  const store = createClientStore();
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

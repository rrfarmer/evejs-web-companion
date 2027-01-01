// R24 slices C, D and E — the in-space cockpit, driven through the REAL live
// channel (a fake EventSource feeding the flow's own SSE handler, exactly as
// liveFlow.test.ts does), not through a back door.
//
// Three things are proved here that nothing else covers:
//
//   C  a module's cycle length reaches the panel, and the page can always say
//      WHICH figure it is holding — the pilot's real one (a server cycle event)
//      or the equipment's base one (attribute 73). The two are never conflated,
//      and the base one never displaces the real one.
//   D  the LIVE hold: an `OnItemsChanged` frame off the R10 push channel makes
//      the browser RE-READ the ship's holds. The notification is the trigger;
//      the ship stays the authority on what is in it.
//   E  the mining loop, step by step, with each step's OBSERVABILITY stated —
//      including the one that is not observable to a client at all.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow, type ActionMessage } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { decodeSpaceSnapshot } from "../bridge/space.ts";
import type { EventSourceLike } from "./api.ts";
import { deriveShipStats } from "../bridge/shipStats.ts";
import { unixMsToFiletime } from "../bridge/activity.ts";

const SHIP_ID = 9001;
const LASER_ID = 7700001;
const PASSIVE_ID = 7700002;
const LASER_TYPE = 483; // Miner II
const ROCK_ID = 50001248;
const ORE_TYPE = 1230; // Veldspar
const RAT_ID = 980000000130; // a Guristas Invader, as R29 actually fought
const RAT_WEAPON_TYPE = 2383;
const OUR_WEAPON_TYPE = 490; // 220mm Vulcan AutoCannon I
const CHARACTER_ID = 7;

const IN_SPACE = {
  inSpace: true,
  docked: false,
  solarSystemID: 30000142,
  stationID: null,
  structureID: null,
  shipID: SHIP_ID,
  shipMode: "STOP",
  shipSpeedFraction: 0,
};

interface FakeSource extends EventSourceLike {
  readonly url: string;
  closed: boolean;
  emit(frame: unknown): void;
  open(): void;
}

function makeFakeEventSource(): {
  factory: (url: string) => EventSourceLike;
  sources: FakeSource[];
} {
  const sources: FakeSource[] = [];
  const factory = (url: string): EventSourceLike => {
    const source: FakeSource = {
      url,
      closed: false,
      onmessage: null,
      onopen: null,
      onerror: null,
      emit(frame: unknown) {
        source.onmessage?.({ data: JSON.stringify(frame) });
      },
      open() {
        source.onopen?.();
      },
      close() {
        source.closed = true;
      },
    };
    sources.push(source);
    return source;
  };
  return { factory, sources };
}

/** One game-port frame, in the shape the BFF republishes over SSE. */
function notificationFrame(method: string, args: readonly unknown[], sequence: number) {
  return {
    source: "game-port",
    apiVersion: 1,
    type: "event",
    cursor: { epoch: "epoch-1", sequence },
    event: {
      kind: "notification",
      notification: { kind: "client", service: null, method, args, kwargs: null },
    },
  };
}

/** A whole fake world whose ore hold fills as the fake server grants ore. */
function makeWorld() {
  const state = { holdUsed: 0, holdReads: 0, snapshotReads: 0, ratShield: 1 };
  const fetchImpl = (async (input: unknown) => {
    const path = String(input);
    let status = 200;
    let body: unknown = { ok: true };

    if (path === "/api/bridge/select") {
      body = {
        ok: true,
        character: {
          characterID: CHARACTER_ID,
          characterName: "Test Pilot",
          stationID: null,
          structureID: null,
          solarSystemID: 30000142,
          corporationID: 98000000,
        },
        station: null,
        notifications: [],
      };
    } else if (path === "/api/bridge/flight/status") {
      body = { ok: true, flight: IN_SPACE, notifications: [] };
    } else if (path === "/api/bridge/ship/ore-hold") {
      state.holdReads += 1;
      body = {
        ok: true,
        activeShipID: SHIP_ID,
        stationID: null,
        holds: [
          {
            key: "ore",
            label: "Ore hold",
            items:
              state.holdUsed > 0
                ? [{ itemID: 77000001, typeID: ORE_TYPE, quantity: state.holdUsed }]
                : [],
            capacity: { capacity: 5000, used: state.holdUsed },
            present: true,
            error: null,
          },
          // A hold this hull does NOT have: its capacity attribute is
          // unpopulated, so the BFF reports it absent and the panel leaves it
          // out. Data, not special-casing.
          {
            key: "ice",
            label: "Ice hold",
            items: [],
            capacity: null,
            present: false,
            error: null,
          },
        ],
      };
    } else if (path === "/api/bridge/space/snapshot") {
      // R29: the AUTHORITATIVE health read. A shot arriving on the push channel
      // schedules one of these; the bars come from here, never from the shot.
      state.snapshotReads += 1;
      body = {
        ok: true,
        space: {
          inSpace: true,
          solarSystemID: 30000142,
          shipID: SHIP_ID,
          sampledAtMs: Date.now(),
          entities: [
            {
              kind: "ship",
              itemID: RAT_ID,
              typeID: 3841,
              groupID: 562,
              categoryID: 11,
              name: "Guristas Invader",
              ownerID: 1000127,
              radius: 30,
              position: { x: 0, y: 0, z: 0 },
              velocity: { x: 0, y: 0, z: 0 },
              isSelf: false,
              shieldRatio: state.ratShield,
              armorRatio: 1,
              hullRatio: 1,
            },
          ],
          ship: { itemID: SHIP_ID, typeID: 629, activeModuleIDs: [] },
        },
        notifications: [],
      };
    } else if (path.startsWith("/api/types/cycle-times")) {
      // Attribute 73 for a Miner II is 15000 ms. Static reference data.
      body = { ok: true, source: "static-data", baseCycleMs: { [LASER_TYPE]: 15000 } };
    } else if (path === "/api/names") {
      body = { ok: true, names: {} };
    } else if (path.startsWith("/api/")) {
      body = { ok: true, result: null, flight: IN_SPACE, notifications: [] };
    } else {
      status = 404;
      body = { ok: false, error: "NOT_FOUND", message: path };
    }
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() {
        return body;
      },
    };
  }) as unknown as typeof fetch;
  return { state, fetch: fetchImpl };
}

async function onlineFlow(reply?: (path: string, init?: RequestInit) => unknown, effectSimNow?: () => number) {
  const store = createClientStore();
  const world = makeWorld();
  const { factory, sources } = makeFakeEventSource();
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = reply?.(String(input), init);
    return response === undefined ? world.fetch(input, init) : Response.json(await response);
  };
  const flow = createAppFlow(store, { fetch, eventSource: factory, effectSimNow });
  await flow.selectCharacter(CHARACTER_ID);
  const source = sources[0];
  assert.ok(source, "coming online must open the live event channel");
  source.open();
  return { store, flow, source, state: world.state };
}

/**
 * Let the flow's OnItemsChanged coalescing window close (it is deliberately
 * longer than one frame, so a burst of ore grants costs one read).
 */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 300));
}

test("scanner windows are independent by target and kind, and refreshing hardware keeps the same reading", async () => {
  const { flow, source } = await onlineFlow(path => {
    if (path.startsWith("/api/client-data/dogma-types?")) return { ok: true, available: true, types: {
      561: { categoryID: 7, effects: [12] }, 222: { categoryID: 8, effects: [] },
    } };
  });
  await flow.loadSpaceSnapshot();
  const other = RAT_ID + 1;
  const cargo = (target: number, items: unknown[], sequence: number) =>
    source.emit(notificationFrame("OnCargoScanComplete", [target, { type: "list", items }], sequence));
  cargo(RAT_ID, [[222, 80], [222, 68]], 1);
  cargo(other, [], 2);
  const ship = (items: unknown[], sequence: number) =>
    source.emit(notificationFrame("OnShipScanCompleted", [RAT_ID, 40.25, 100, { type: "list", items }], sequence));
  ship([[561, 1], [561, 1], [222, 200], [222, 200]], 3);
  const initial = flow.shipScans.get()[0]!;
  assert.equal(initial.targetName, "Guristas Invader");
  assert.equal(initial.targetTypeID, 3841);
  await new Promise(resolve => setImmediate(resolve));
  const scan = flow.shipScans.get()[0]!;
  assert.strictEqual(scan.rows, initial.rows);
  assert.deepEqual(scan.groups, [
    { name: "High slots", rows: [{ typeID: 561, quantity: 2 }] },
    { name: "Charges", rows: [{ typeID: 222, quantity: null }] },
  ]);
  assert.deepEqual(flow.cargoScans.get().map(s => [s.targetID, s.rows.length]), [[RAT_ID, 2], [other, 0]]);
  cargo(RAT_ID, [[222, 50]], 4);
  assert.deepEqual(flow.cargoScans.get().map(s => [s.targetID, s.rows.length]), [[other, 0], [RAT_ID, 1]]);
  flow.closeCargoScan(RAT_ID);
  assert.equal(flow.cargoScans.get()[0]?.targetID, other);
  assert.strictEqual(flow.shipScans.get()[0], scan);
  ship([], 5);
  assert.equal(flow.shipScans.get().length, 1);
  assert.notStrictEqual(flow.shipScans.get()[0]?.rows, initial.rows);
  assert.deepEqual(flow.shipScans.get()[0]?.groups, []);
  flow.closeShipScan(RAT_ID);
  assert.deepEqual(flow.shipScans.get(), []);
  await flow.releaseSession();
  assert.deepEqual(flow.cargoScans.get(), []);
});

test("safe logoff uses ship calls and stream events, then releases the completed timer with the pilot", async () => {
  const calls: unknown[] = [];
  const { flow, store, source } = await onlineFlow((path, init) => {
    if (path !== "/api/bridge/call" || typeof init?.body !== "string") return;
    const call = JSON.parse(init.body);
    if (call.service !== "ship") return;
    calls.push([call.method, call.args]);
    return { ok: true, service: call.service, method: call.method, result: null, notifications: [] };
  });
  await flow.loadFlightStatus();
  const start = (seq: number) => source.emit(notificationFrame("OnSafeLogoffTimerStarted", [
    { type: "long", value: "134431026544395710" },
  ], seq));
  await flow.startSafeLogoff();
  assert.equal(flow.safeLogoff.get(), null);
  start(1);
  assert.equal(flow.safeLogoff.get()?.deadlineMs, 1_798_629_054_439);
  flow.setSafeLogoffQuit(true);
  await flow.abortSafeLogoff();
  assert.equal(flow.safeLogoff.get(), null);
  await flow.startSafeLogoff();
  start(2);
  assert.equal(flow.safeLogoff.get()?.quitting, false);
  source.emit(notificationFrame("OnSafeLogoffActivated", [], 3));
  assert.equal(flow.safeLogoff.get()?.completed, true);
  await flow.releaseSession();
  assert.equal(store.station.get().online, null);
  assert.equal(flow.safeLogoff.get(), null);
  assert.deepEqual(calls, [["SafeLogoff", []], ["AbortSafeLogoff", []], ["SafeLogoff", []]]);
});

test("the ship HUD combines GetAllInfo, local effect details and live changes without erasing other timers", async () => {
  const itemID = 9941031000019, typeID = 30845, iconID = 24303;
  const set = { type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items: [3993] }]] };
  const result = { type: "object", name: "util.KeyVal", args: { type: "dict", entries: [
    ["activeShipID", SHIP_ID],
    ["systemWideEffectsOnShip", { type: "dict", entries: [[[itemID, typeID], set]] }],
  ] } };
  const file = "res:/ui/texture/icons/StatusEffects/blackHole.png";
  let loadedIcons = 0;
  const { flow, store, source } = await onlineFlow(path => {
    if (path === "/api/bridge/bound-dogma") return { ok: true, reads: { GetAllInfo: { result } } };
    if (path === "/api/client-data/ship-traits?typeIDs=30845") {
      return { ok: true, available: true, traits: { [typeID]: { iconID } } };
    }
    if (path.startsWith("/api/client-data/dbuff-collections?") && path.includes(String(iconID))) {
      loadedIcons++;
      return { ok: true, iconFiles: { [iconID]: file } };
    }
  });
  await flow.loadFlightStatus();
  flow.wantBuffBar();
  await settle();
  const bar = () => flow.buffBar.get();
  assert.deepEqual(bar().systemEffects, [{ itemID, typeID, effectIDs: [3993] }]);
  assert.equal(bar().iconFiles.get(iconID), file);
  store.apply({ type: "space/snapshot", snapshot: {
    inSpace: true, solarSystemID: IN_SPACE.solarSystemID, shipID: SHIP_ID, sampledAtMs: 1000, entities: [], ship: null,
  } });
  source.emit(notificationFrame("OnJamStart", [SHIP_ID, 9002, 90000001, "electronic", 0, 20_000], 1));
  source.emit(notificationFrame("OnSystemWideEffectStart", [4002, itemID, typeID], 2));
  source.emit(notificationFrame("OnSystemWideEffectStop", [3993, itemID, typeID], 3));
  await settle();
  assert.deepEqual(bar().systemEffects, [{ itemID, typeID, effectIDs: [4002] }]);
  source.emit(notificationFrame("OnSystemWideEffectStop", [4002, itemID, typeID], 4));
  await settle();
  await flow.loadDogma();
  assert.deepEqual(bar().systemEffects, []);
  assert.equal(bar().activeJams.length, 1);
  assert.equal(loadedIcons, 1);
});

test("a full grid replaces tether and repair effects without requiring a session change", async () => {
  const { flow, source } = await onlineFlow();
  await flow.loadFlightStatus();
  const shown = () => flow.buffBar.get().shipEffects.map(effect => effect.guid);
  let sequence = 0;
  const link = (guid: string, start = true, ship = SHIP_ID) => source.emit(notificationFrame("OnSpecialFX",
    [ship, null, null, 101, null, guid, false, start, true, -1, null, null, 0], ++sequence));
  link("effects.Tethering");
  link("effects.TetheringRepair");
  await settle();
  assert.deepEqual(shown(), ["effects.Tethering", "effects.TetheringRepair"]);
  link("effects.TetheringRepair", false);
  await settle();
  assert.deepEqual(shown(), ["effects.Tethering"]);
  link("effects.TetheringRepair");
  source.emit(notificationFrame("DoBallClear", [], ++sequence));
  link("effects.TetheringRepair", true, RAT_ID);
  link("effects.Tethering");
  link("effects.Tethering");
  await settle();
  assert.deepEqual(shown(), ["effects.Tethering"]);
  source.emit(notificationFrame("DoBallClear", [], ++sequence));
  await settle();
  assert.deepEqual(shown(), []);
});

test("a second ship tethering to the same structure never grants or releases our protection", async () => {
  const { flow, source } = await onlineFlow();
  await flow.loadFlightStatus();
  let sequence = 0;
  const link = async (ship: number, start: boolean) => {
    source.emit(notificationFrame("OnSpecialFX",
      [ship, null, null, 101, null, "effects.Tethering", false, start, true, -1, null, null, 0,
        { targetRadius: 150000, linkBarrier: 160143 }], ++sequence));
    await settle();
    return flow.buffBar.get().shipEffects.map(effect => effect.guid);
  };
  assert.deepEqual(await link(RAT_ID, true), []);
  assert.deepEqual(await link(SHIP_ID, true), ["effects.Tethering"]);
  assert.deepEqual(await link(RAT_ID, false), ["effects.Tethering"]);
  assert.deepEqual(await link(RAT_ID, true), ["effects.Tethering"]);
  assert.deepEqual(await link(SHIP_ID, false), []);
});

test("command bonuses switch to the session hull before the next flight read", async () => {
  const { flow, store, source } = await onlineFlow();
  await flow.loadFlightStatus();
  let sequence = 0;
  const send = (method: string, ...args: unknown[]) => source.emit(notificationFrame(method, args, ++sequence));
  const pulse = (ship: number, value: number) => send("OnDbuffUpdated", ship, [[20, [value, null]]]);
  const strength = () => flow.buffBar.get().incoming.get(20)?.value;
  const next = SHIP_ID + 1;
  pulse(SHIP_ID, -9.9);
  await settle();
  assert.equal(strength(), -9.9);
  send("OnSessionChanged", { shipid: [SHIP_ID, { type: "long", value: String(next) }] });
  pulse(next, -12);
  await settle();
  assert.equal(store.flight.get().status?.shipID, SHIP_ID, "the previous flight status is still on screen");
  assert.equal(strength(), -12);
  send("OnDbuffUpdated", SHIP_ID, []);
  send("OnSessionChanged", { corpid: [10, 11] });
  await settle();
  assert.equal(strength(), -12);
  send("OnSessionChanged", { shipid: [next, null] });
  pulse(SHIP_ID, -9.9);
  pulse(next, -12);
  await settle();
  assert.equal(strength(), undefined);
});

test("tether and incoming jam timers belong to the new hull during an in-space ship change", async () => {
  const { flow, source } = await onlineFlow();
  await flow.loadFlightStatus();
  let sequence = 0;
  const send = (name: string, ...args: unknown[]) => source.emit(notificationFrame(name, args, ++sequence));
  const arrival = (ship: number, moduleID: number, effect: string) => {
    send("OnSpecialFX", ship, null, null, 101, null, effect, false, true, true, -1, null, null, 0);
    send("OnEwarStart", RAT_ID, moduleID, ship, "electronic");
    send("OnJamStart", RAT_ID, moduleID, ship, "electronic", 0, 20_000);
  };
  const next = SHIP_ID + 1;
  send("OnSessionChanged", { shipid: [SHIP_ID, next] });
  arrival(SHIP_ID, 80, "effects.TetheringRepair");
  arrival(next, 90, "effects.Tethering");
  await settle();
  const bar = flow.buffBar.get();
  assert.deepEqual(bar.shipEffects.map(fx => fx.guid), ["effects.Tethering"]);
  assert.deepEqual(bar.jammers.get("electronic")?.map(fx => fx.moduleID), [90]);
  assert.deepEqual(bar.activeJams.map(fx => fx.moduleID), [90]);
  assert.equal(bar.jamTimers.get("electronic")?.length, 1);
  send("OnSessionChanged", { shipid: [next, null] });
  arrival(next, 90, "effects.Tethering");
  await settle();
  assert.equal(flow.buffBar.get().shipEffects.length, 0);
  assert.equal(flow.buffBar.get().jammers.size, 0);
  assert.equal(flow.buffBar.get().activeJams.length, 0);
  assert.equal(flow.buffBar.get().jamTimers.size, 0);
});

test("death zone updates follow the local system and active ship, with an explicit protected state", async () => {
  const { flow, source } = await onlineFlow();
  await flow.loadFlightStatus();
  const system = IN_SPACE.solarSystemID;
  const tracking = { type: "objectex2", header: [[{ type: "token", value: "deathzone.targetTrackingState.TargetTrackingState" }],
    { type: "dict", entries: [
      ["_trackedSinceTimestamp", { type: "long", value: "134430679180398015" }],
      ["_safetyDuration", 8], ["_damageTickPeriod", 1], ["_peakHullDamageFractionPerTick", 0.4],
      ["_hullDamageFractionIncreasePerTick", 0.01],
    ] }] };
  const zone = () => flow.buffBar.get().deathZone;
  let sequence = 0;
  const send = async (method: string, ...args: unknown[]) => {
    source.emit(notificationFrame(method, args, ++sequence));
    await settle();
  };
  assert.equal(zone(), null);
  await send("OnDeathzoneStateUpdate", system, SHIP_ID, tracking);
  const expected = { graceEndsMs: 1_798_594_326_039 };
  assert.deepEqual(zone(), expected);
  await send("OnDeathzoneStateUpdate", system + 1, SHIP_ID, null);
  await send("OnDeathzoneStateUpdate", system, RAT_ID, null);
  await send("OnDeathzoneStateUpdate", system, SHIP_ID);
  await send("OnDeathzoneStateUpdate", system, SHIP_ID, {});
  await send("OnSessionChanged", { corpid: [10, 11] });
  assert.deepEqual(zone(), expected);
  await send("OnDeathzoneStateUpdate", system, SHIP_ID, null);
  assert.equal(zone(), "protected");
  await send("OnSessionChanged", { solarsystemid2: [system, system + 1] });
  assert.equal(zone(), null);
  await send("OnDeathzoneStateUpdate", system, SHIP_ID, tracking);
  assert.deepEqual(zone(), expected);
  await send("OnSessionChanged", { shipid: [SHIP_ID, SHIP_ID + 1] });
  assert.equal(zone(), null);
});

test("the effect bar receives Breacher Pod sets before the grid, ignores unrelated changes and resets on a new ship", async () => {
  const { flow, source } = await onlineFlow();
  await flow.loadFlightStatus();
  const rows = () => flow.buffBar.get().dotByTarget;
  const token = (value: string) => ({ type: "token", value });
  const set = (targetID: number) => ({ type: "objectex1", header: [token("__builtin__.set"), [{ type: "list", items: [
    { type: "objectex2", header: [[token("dotWeapons.common.dotAppInfo.DotApplicationInfo")], { type: "dict", entries: [
      ["_attackerID", CHARACTER_ID], ["_weaponTypeID", 85085], ["_targetID", targetID],
      ["_expiryTime", { type: "long", value: "134430679180398015" }],
      ["_maxDamage", 300], ["_maxHPNormalizedRatio", 0.01], ["_activityState", 2],
    ] }] },
  ] }]] });
  source.emit(notificationFrame("OnDotVictimUpdated", [RAT_ID, set(RAT_ID)], 1));
  await settle();
  assert.equal(rows().get(RAT_ID)?.[0]?.attackerID, CHARACTER_ID);
  source.emit(notificationFrame("OnSessionChanged", [{ corpid: [10, 20] }], 2));
  await settle();
  assert.equal(rows().size, 1);
  source.emit(notificationFrame("OnSessionChanged", [{ shipid: [SHIP_ID, SHIP_ID + 1] }], 3));
  await settle();
  assert.equal(rows().size, 0);
});

async function jamGrid() {
  const { flow, store, source } = await onlineFlow();
  await flow.loadFlightStatus();
  const grid = (ships: readonly number[], stateValid = true) => store.apply({
    type: "space/snapshot",
    snapshot: decodeSpaceSnapshot({
      inSpace: true, solarSystemID: IN_SPACE.solarSystemID, shipID: SHIP_ID, stateValid,
      ship: { itemID: SHIP_ID, typeID: 629 },
      entities: [SHIP_ID, ...ships].map(itemID => ({ itemID, typeID: 629, categoryID: 6, kind: "ship" })),
    }),
  });
  let count = 0;
  const start = (from: number, to: number, mod: number) => {
    source.emit(notificationFrame("OnJamStart", [from, mod, to, "electronic", 0, 20_000], ++count));
  };
  const cycles = () => flow.buffBar.get().activeJams.map(j => j.moduleID);
  const timers = () => (flow.buffBar.get().jamTimers.get("electronic") ?? []).map(t => t.sourceID);
  const incoming = () => store.space.get().jams.map(j => j.sourceBallID);
  const icon = (from: number, mod: number) => source.emit(notificationFrame("OnEwarStart", [from, mod, SHIP_ID, "electronic"], ++count));
  return { flow, grid, start, icon, cycles, timers, incoming };
}

test("the attacker's target timer clears when its target leaves even without incoming EWAR icons", async () => {
  const h = await jamGrid();
  h.grid([21, 22]);
  h.start(SHIP_ID, 21, 123);
  h.start(SHIP_ID, 22, 124);
  assert.deepEqual(h.cycles(), [123, 124]);
  assert.equal(h.flow.buffBar.get().jammers.size, 0);
  assert.deepEqual(h.incoming(), []);
  h.grid([22]);
  assert.deepEqual(h.cycles(), [124]);
  h.grid([21, 22]);
  assert.deepEqual(h.cycles(), [124]);
});

test("jam start may precede both its attacker and EWAR icon, and an incomplete scene cannot end a jam", async () => {
  const h = await jamGrid();
  h.grid([]);
  h.start(21, SHIP_ID, 123);
  h.grid([]);
  assert.deepEqual(h.incoming(), [21]);
  assert.deepEqual(h.timers(), [21]);
  h.grid([21, 22]);
  h.start(22, SHIP_ID, 124);
  h.grid([], false);
  assert.deepEqual(h.cycles(), [123, 124]);
  assert.deepEqual(h.incoming(), [21, 22]);
  h.grid([22]);
  assert.deepEqual(h.cycles(), [124]);
  assert.deepEqual(h.timers(), [22]);
  assert.deepEqual(h.incoming(), [22]);
  h.grid([21, 22]);
  assert.deepEqual(h.incoming(), [22]);
  h.grid([]);
  assert.deepEqual(h.cycles(), []);
  assert.deepEqual(h.incoming(), []);
  assert.deepEqual(h.timers(), []);
});

test("a partial update preserves the incoming HUD icon until a complete grid confirms departure", async () => {
  const h = await jamGrid();
  h.grid([21]);
  h.icon(21, 123);
  h.start(21, SHIP_ID, 123);
  const bar = h.flow.buffBar.get();
  assert.equal(bar.jammers.get("electronic")?.length, 1);
  h.grid([], false);
  assert.equal(h.flow.buffBar.get(), bar);
  h.grid([21]);
  assert.equal(h.flow.buffBar.get(), bar);
  h.grid([]);
  assert.equal(h.flow.buffBar.get().jammers.size, 0);
  assert.deepEqual(h.timers(), []);
  assert.deepEqual(h.cycles(), []);
  assert.deepEqual(h.incoming(), []);
});

// --- Slice C: cycle times ----------------------------------------------------

test("C: the BASE cycle length is attribute 73, and it is labelled as base", () => {
  const store = createClientStore();
  store.apply({ type: "targeting/base-cycles", cycles: { [LASER_ID]: 15000 } });

  const cycle = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(cycle.durationMs, 15000, "a Miner II runs a 15 s cycle at base");
  assert.equal(cycle.source, "base", "and the page is told that is the BASE figure");
  assert.equal(cycle.startedAtMs, null, "knowing the length is not knowing it is running");
});

test("C: a SERVER cycle event carries the effective duration, and it WINS over the base one", async () => {
  const { store, source } = await onlineFlow();

  // A trained pilot's Miner II cycles faster than its type says. Only the
  // server can know that — there is still no allowlisted read for effective
  // per-module attributes — so an OnGodmaShipEffect duration is the better
  // figure and must displace the base one.
  store.apply({ type: "targeting/base-cycles", cycles: { [LASER_ID]: 15000 } });
  source.emit(
    notificationFrame(
      "OnGodmaShipEffect",
      [LASER_ID, 67, 1, 1, 1, null, 1, 12750, true, null],
      1,
    ),
  );

  const cycle = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(cycle.durationMs, 12750);
  assert.equal(cycle.source, "server");
  assert.equal(cycle.startedAtMs !== null, true, "and now we know when the cycle began");
  assert.equal(cycle.repeating, true, "a laser left running repeats");
});

test("a timed push in a batch carries the server start and survives online and heat toggles", async () => {
  const now = 1_798_677_144_250;
  const { store, source } = await onlineFlow(undefined, () => now);
  const long = (n: bigint | number) => ({ type: "long", value: String(n) });
  const at = long(unixMsToFiletime(now - 200));
  const start = long(unixMsToFiletime(now - 500));
  const env = { type: "list", items: [LASER_ID, CHARACTER_ID, 42, long(ROCK_ID)] };
  const begin = ["OnGodmaShipEffect", long(LASER_ID), 67, at, 1, 1, env, start, { type: "real", value: 7500.5 }, 1000, null];
  source.emit(notificationFrame("OnMultiEvent", [[[begin, at]]], 1));
  const active = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.deepEqual(active.simulation, { start: now - 500, observed: now });
  assert.equal(active.effectID, 67);
  assert.equal(active.durationMs, 7500.5);
  assert.equal(active.repeating, true);
  assert.equal(active.targetID, ROCK_ID);
  let sequence = 1;
  for (const [effect, toggle, repeat] of [[16, 1, 1], [3001, 1, -1], [3001, 0, -1], [12, 0, 1]]) {
    source.emit(notificationFrame("OnGodmaShipEffect", [LASER_ID, effect, at, toggle, toggle, env, at, -1, repeat, null], ++sequence));
    assert.deepEqual(store.get().targeting.moduleCycles[LASER_ID], active);
  }
  source.emit(notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, at, 0, 0, env, start, -1, false, null], ++sequence));
  const stopped = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(stopped.startedAtMs, null);
  assert.equal(stopped.simulation, undefined);
  assert.equal(stopped.durationMs, 7500.5);
});

test("a missing cycle timestamp keeps a wall-clock fallback and a base cycle does not turn heat into an activation", async () => {
  const { store, source } = await onlineFlow();
  store.apply({ type: "targeting/base-cycles", cycles: { [LASER_ID]: 15000 } });
  source.emit(notificationFrame("OnGodmaShipEffect", [LASER_ID, 3001, 1, 1, 1, null, 1, -1, -1, null], 1));
  assert.equal(store.get().targeting.moduleCycles[LASER_ID]?.startedAtMs, null);
  source.emit(notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, 1, 1, 1, null, 1, 12750, false, null], 2));
  const cycle = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(cycle.simulation, undefined);
  assert.ok(cycle.startedAtMs);
});

test("C: the base figure never DOWNGRADES a server one", async () => {
  const { store, source } = await onlineFlow();
  source.emit(
    notificationFrame(
      "OnGodmaShipEffect",
      [LASER_ID, 67, 1, 1, 1, null, 1, 12750, true, null],
      1,
    ),
  );
  // A fitting reload re-seeds base times; it must not overwrite what the ship
  // actually reported.
  store.apply({ type: "targeting/base-cycles", cycles: { [LASER_ID]: 15000 } });

  assert.equal(store.get().targeting.moduleCycles[LASER_ID]!.durationMs, 12750);
  assert.equal(store.get().targeting.moduleCycles[LASER_ID]!.source, "server");
});

test("C: a stop event ends the running cycle but KEEPS the length we learned", async () => {
  const { store, source } = await onlineFlow();
  source.emit(
    notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, 1, 1, 1, null, 1, 12750, true, null], 1),
  );
  source.emit(
    notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, 1, 0, 0, null, 1, -1, false, null], 2),
  );

  const cycle = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(cycle.durationMs, 12750, "how long a cycle takes did not change");
  assert.equal(cycle.source, "server", "and it is still the server's figure");
  assert.equal(cycle.startedAtMs, null, "but nothing is running");
});

test("C: a module with no duration has NO cycle — never a zero one", async () => {
  const { store, source } = await onlineFlow();

  // -1 is the server's "this effect has no duration" (godmaMultiEvent.js:49).
  // A passive or instant effect must not acquire a fabricated cycle: a 0 ms
  // cycle would render as an instant one, which is a different claim entirely.
  source.emit(
    notificationFrame("OnGodmaShipEffect", [PASSIVE_ID, 16, 1, 1, 1, null, 1, -1, false, null], 1),
  );
  assert.equal(store.get().targeting.moduleCycles[PASSIVE_ID], undefined);

  // And the same when static data has no attribute 73 for the type.
  store.apply({ type: "targeting/base-cycles", cycles: { [PASSIVE_ID]: null } });
  assert.equal(store.get().targeting.moduleCycles[PASSIVE_ID], undefined);
});

test("C: a marshalled real duration is read as a number", async () => {
  const { store, source } = await onlineFlow();
  // The wire form of a duration can be a marshalled real rather than a bare
  // number (marshalModuleDurationWireValue, runtime.js:1225).
  source.emit(
    notificationFrame(
      "OnGodmaShipEffect",
      [LASER_ID, 67, 1, 1, 1, null, 1, { type: "real", value: 9000 }, false, null],
      1,
    ),
  );
  assert.equal(store.get().targeting.moduleCycles[LASER_ID]!.durationMs, 9000);
});

async function reloadRack(ready?: Promise<void>, namesKnown = true, wordsReady?: Promise<void>) {
  let sim = 5100;
  const { store, flow, source } = await onlineFlow((path, init) => {
    if (path === "/api/words" && String(init?.body).includes("LauncherLoadDelay")) {
      const reply = { ok: true, available: true, dialogs: { LauncherLoadDelay: { body: "Loading", type: "notify" } } };
      return wordsReady ? wordsReady.then(() => reply) : reply;
    }
    if (path === "/api/names") {
      const reply = { ok: true, names: namesKnown ? { "group:85": "Hybrid Charge", "group:74": "Hybrid Weapon" } : {} };
      return ready ? ready.then(() => reply) : reply;
    }
    if (path.startsWith("/api/client-data/type-meta?")) return {
      ok: true, available: true, types: { 222: { groupID: 85 }, 561: { groupID: 74 } },
    };
  }, () => sim);
  await flow.loadFlightStatus();
  await settle();
  const unknown = { used: 0, total: 0, known: false };
  const fit = (activeShipID: number) => store.apply({
    type: "fitting/loaded", activeShipID,
    slots: [LASER_ID, LASER_ID + 1].map((itemID, index) => ({
      family: "high", index, module: { itemID, typeID: 561, groupID: 74, online: true, charge: null },
    })),
    resources: { cpu: unknown, powergrid: unknown, capacitor: unknown, calibration: unknown },
    stats: deriveShipStats(new Map()), slotsError: null, resourcesError: null,
  });
  fit(SHIP_ID);
  let sequence = 0;
  return {
    fit,
    start: (modules: number[], type: number | null, ms: number) =>
      source.emit(notificationFrame("OnChargeBeingLoadedToModule", [modules, type, ms], ++sequence)),
    get: (id = LASER_ID) => store.fitting.get().reloads[id],
    advance: (ms: number) => { sim += ms; },
    notices: () => flow.dialogsSaid.get().filter(said => said.dialog === "LauncherLoadDelay"),
    generic: () => flow.dialogsSaid.get().filter(said => said.dialog === "CustomNotify"),
  };
}

test("a missing group record falls back to a duration without exposing group IDs", async () => {
  const rack = await reloadRack(undefined, false);
  rack.start([LASER_ID], 222, 5000);
  await settle();
  assert.deepEqual(rack.notices(), []);
  assert.deepEqual(rack.generic().map(n => n.fallback), ["Reloading for 5 seconds."]);
});

test("a paired reload posts one localized load notice and a cancellation clears only its named slot", async () => {
  const rack = await reloadRack();
  rack.start([LASER_ID, LASER_ID + 1], 222, 10000);
  await settle();
  assert.equal(rack.get()?.startedAtSimMs, 5100);
  assert.equal(rack.get(LASER_ID + 1)?.durationMs, 10000);
  assert.deepEqual(rack.notices().map(n => n.values), [{
    type: "dict", entries: [["ammoGroupName", [7, 85]], ["launcherGroupName", [7, 74]], ["time", 10]],
  }]);
  rack.start([LASER_ID], null, 0);
  assert.equal(rack.get(), undefined);
  rack.fit(SHIP_ID);
  assert.equal(rack.get(LASER_ID + 1)?.startedAtSimMs, 5100);
  rack.advance(10000);
  rack.start([LASER_ID], 222, 2000);
  assert.equal(rack.get(LASER_ID + 1), undefined);
  assert.equal(rack.get()?.startedAtSimMs, 15100);
});

test("a slow local dialog template cannot flash the fallback text before the localized strip", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const rack = await reloadRack(undefined, true, gate);
  rack.start([LASER_ID], 222, 5000);
  await settle();
  assert.deepEqual(rack.notices(), []);
  release();
  await settle();
  assert.equal(rack.notices().length, 1);
});

test("a reload strip waits for the two group names and rechecks cancellation before showing", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const rack = await reloadRack(gate);
  rack.start([LASER_ID], 222, 5000);
  await settle();
  assert.deepEqual(rack.notices(), []);
  rack.start([LASER_ID], null, 0);
  release();
  await settle();
  assert.deepEqual(rack.notices(), []);
});

test("a cancellation, different ship or elapsed reload suppresses a late load notice", async () => {
  for (const reason of ["cancel", "ship", "expiry"]) {
    const rack = await reloadRack();
    rack.start([LASER_ID], 222, 5000);
    if (reason === "cancel") rack.start([LASER_ID], null, 5000);
    if (reason === "ship") rack.fit(SHIP_ID + 1);
    if (reason === "expiry") rack.advance(5000);
    await settle();
    if (reason !== "expiry") assert.equal(rack.get(), undefined, reason);
    assert.deepEqual(rack.notices(), [], reason);
  }
});

test("C: in space a gun's rounds and its cycle come inside an OnMultiEvent, and one round count may come alone", async () => {
  const { store, source } = await onlineFlow();
  await settle();
  const GUN_ID = 7700003;
  const CHARGE_TYPE = 222; // a gun's charge: the rack reads its count off the (ship, flag, type) tuple
  store.apply({
    type: "dogma/loaded", error: null, allInfo: {
      activeShipID: SHIP_ID, characterID: CHARACTER_ID,
      ships: [{ itemID: GUN_ID, ownerID: CHARACTER_ID, locationID: SHIP_ID, typeID: OUR_WEAPON_TYPE, flagID: 27,
        attributes: [{ attributeID: 54, value: 500 }] }],
    },
  } as never);
  store.apply({
    type: "fitting/loaded",
    activeShipID: SHIP_ID,
    slots: [{ family: "high", index: 0, module: { itemID: GUN_ID, typeID: OUR_WEAPON_TYPE, groupID: null, online: true, charge: { itemID: [SHIP_ID, 27, CHARGE_TYPE], typeID: CHARGE_TYPE, quantity: 40 } } }],
    resources: {
      cpu: { used: 0, total: 0, known: false },
      powergrid: { used: 0, total: 0, known: false },
      capacitor: { used: 0, total: 0, known: false },
      calibration: { used: 0, total: 0, known: false },
    },
    stats: deriveShipStats(new Map()),
    slotsError: null,
    resourcesError: null,
  } as never);
  const rounds = () => store.get().fitting.slots[0]!.module!.charge?.quantity;
  const shot = (left: number) => ["OnModuleAttributeChange", CHARACTER_ID, [SHIP_ID, 27, CHARGE_TYPE], 805, 1, left, left + 1, 1];
  const at = (tick: number) => ({ type: "long", value: String(133000000000000000n + BigInt(tick)) });

  // runtime/dogmaEvents.js: each event paired with its time, the shots out of order.
  source.emit(notificationFrame("OnMultiEvent", [[
    [shot(38), at(2)],
    [["OnGodmaShipEffect", GUN_ID, 10, 1, 1, 1, null, 1, 4000, true, null], at(1)],
    [shot(39), at(1)],
  ]], 1));
  assert.equal(rounds(), 38, "the last shot's count, not the first one sent");
  const cycle = store.get().targeting.moduleCycles[GUN_ID]!;
  assert.equal(cycle.durationMs, 4000);
  assert.equal(cycle.source, "server");
  assert.notEqual(cycle.startedAtMs, null, "the gun is cycling");

  source.emit(notificationFrame("OnModuleAttributeChange", shot(37).slice(1), 2));
  assert.equal(rounds(), 37, "one change alone takes the count down too");

  // Changing a gun's effective range must not re-prime its magazine from
  // GetAllInfo or reset the active cycle while the tooltip is open.
  const before = store.get();
  const range = ["OnModuleAttributeChange", CHARACTER_ID, GUN_ID, 54, at(3), 237.03125, 500, at(3)];
  source.emit(notificationFrame("__MultiEvent", [["OnMultiEvent", [[[range, at(3)]]]]], 3));
  const after = store.get();
  assert.equal(after.dogma.allInfo?.ships[0]?.attributes[0]?.value, 237.03125);
  assert.equal(after.fitting.dogma, after.dogma.allInfo);
  assert.equal(after.fitting.slots, before.fitting.slots);
  assert.equal(after.fitting.reloads, before.fitting.reloads);
  assert.equal(after.targeting.moduleCycles[GUN_ID], cycle);
  assert.equal(rounds(), 37);
});

// --- Slice D: the LIVE hold --------------------------------------------------

test("D: an OnItemsChanged push makes the browser RE-READ the hold", async () => {
  const { store, flow, source, state } = await onlineFlow();

  await flow.loadMiningHolds();
  assert.equal(store.get().mining.holds[0]!.capacity?.used, 0);
  const before = state.holdReads;

  // The ore is granted server-side and OnItemsChanged is emitted
  // (miningRuntime.js:994-999 -> syncMinedOreChangesToSession). The frame
  // arrives; the browser does NOT trust the delta, it goes and asks the ship.
  state.holdUsed = 350;
  source.emit(
    notificationFrame(
      "OnItemsChanged",
      [{ type: "list", items: [] }, { type: "dict", entries: [] }, ["Ship", SHIP_ID, "ShipCargo"]],
      1,
    ),
  );
  await settle();

  assert.ok(state.holdReads > before, "the push triggered a fresh read of the hold");
  assert.equal(
    store.get().mining.holds[0]!.capacity?.used,
    350,
    "and the hold shows what the SHIP says, not what the notification claimed",
  );
});

test("D: a burst of OnItemsChanged frames coalesces into ONE re-read", async () => {
  const { flow, source, state } = await onlineFlow();
  await flow.loadMiningHolds();
  const before = state.holdReads;

  // Mining grants ore stack by stack, so one cycle can push several frames.
  for (let i = 0; i < 6; i += 1) {
    source.emit(notificationFrame("OnItemsChanged", [], i + 1));
  }
  await settle();

  assert.equal(state.holdReads - before, 1, "six frames, one read");
});

test("D: a hold the hull does not have is reported absent, so the panel leaves it out", async () => {
  const { store, flow } = await onlineFlow();
  await flow.loadMiningHolds();

  const holds = store.get().mining.holds;
  const ore = holds.find((hold) => hold.label === "Ore hold");
  const ice = holds.find((hold) => hold.label === "Ice hold");
  // Presence is decided by whether the capacity ATTRIBUTE is populated, which
  // is why a Venture and a Mammoth differ by DATA and neither is special-cased.
  assert.equal(ore?.present, true);
  assert.equal(ice?.present, false);
  assert.equal(ice?.capacity, null, "an absent hold has no reading, not a zero one");
});

test("D: a cycle event does not drag a hold read along with it", async () => {
  const { flow, source, state } = await onlineFlow();
  await flow.loadMiningHolds();
  const before = state.holdReads;

  source.emit(
    notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, 1, 1, 1, null, 1, 12750, true, null], 1),
  );
  await settle();

  assert.equal(state.holdReads, before, "each notification drives only what it is about");
});

// --- Slice E: the mining loop, and what is observable at each step ------------

test("E: the mining loop, step by step, with each step's observability", async () => {
  const { store, flow, source, state } = await onlineFlow();
  await flow.loadMiningHolds();

  // 1. LOCK THE ROCK. OBSERVABLE — but only through a RE-READ: `AddTarget`
  //    answers 200 while the lock is still being acquired, so R23 made
  //    `GetTargets` the authority and the page shows "Locking…" in between.
  store.apply({ type: "targeting/acquiring", targetID: ROCK_ID });
  assert.deepEqual(store.get().targeting.acquiringTargetIDs, [ROCK_ID]);
  store.apply({ type: "targeting/targets", targetIDs: [ROCK_ID] });
  assert.deepEqual(store.get().targeting.lockedTargetIDs, [ROCK_ID]);
  assert.deepEqual(store.get().targeting.acquiringTargetIDs, [], "the lock landed");

  // 2. SWITCH THE LASER ON. OBSERVABLE two ways, and both matter: the space
  //    snapshot's `ship.activeModuleIDs` is the SERVER's list of what is
  //    cycling (R23), and the OnGodmaShipEffect start event says how long one
  //    cycle takes and when this one began (R24).
  source.emit(
    notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, 1, 1, 1, null, 1, 15000, true, null], 1),
  );
  const started = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(started.startedAtMs !== null, true);
  assert.equal(started.repeating, true, "a laser left running repeats");

  // 3. ORE ACCRUES IN THE CORRECT HOLD. OBSERVABLE — the ore grant emits
  //    OnItemsChanged and the hold re-read shows it, in the hold the SERVER
  //    chose. The browser never picks a destination flag for mined ore.
  state.holdUsed = 700;
  source.emit(notificationFrame("OnItemsChanged", [], 2));
  await settle();
  assert.equal(store.get().mining.holds[0]!.capacity?.used, 700);

  // 4. THE ROCK'S REMAINING QUANTITY DROPS. OBSERVABLE, but NOT always: the
  //    snapshot carries `remainingQuantity` only when the scene's mining state
  //    has it, and a survey scan is what fills it in otherwise. When neither
  //    knows, the panel shows a dash — never a 0, which would read as a
  //    mined-out rock and send a player away from a full belt.
  store.apply({
    type: "mining/survey",
    survey: [{ itemID: ROCK_ID, yieldTypeID: ORE_TYPE, remainingQuantity: 4000 }],
    atMs: 1,
  });
  assert.equal(store.get().mining.survey[0]!.remainingQuantity, 4000);

  // 5. DEPLETION CLEARS THE LOCK AND REMOVES THE ROCK. OBSERVABLE — as an
  //    ABSENCE, which is the honest way to see it: the rock stops appearing in
  //    the snapshot and stops appearing in GetTargets. There is no "the rock
  //    you were mining is gone" event for a client to receive.
  store.apply({ type: "targeting/targets", targetIDs: [] });
  assert.deepEqual(store.get().targeting.lockedTargetIDs, []);

  // 6. A FULL HOLD STOPS THE CYCLE. ⚠ **NOT OBSERVABLE as a REASON.** The
  //    mining runtime returns `stopReason: "cargo"` INTERNALLY
  //    (miningRuntime.js:990) — it is a return value inside the server, not a
  //    notification. What a client sees is a stop event and a hold at capacity,
  //    and it must not claim to know that one caused the other.
  state.holdUsed = 5000;
  source.emit(notificationFrame("OnItemsChanged", [], 3));
  source.emit(
    notificationFrame("OnGodmaShipEffect", [LASER_ID, 67, 1, 0, 0, null, 1, -1, false, null], 4),
  );
  await settle();
  assert.equal(store.get().mining.holds[0]!.capacity?.used, 5000, "the hold is full");
  const stopped = store.get().targeting.moduleCycles[LASER_ID]!;
  assert.equal(
    stopped.startedAtMs,
    null,
    "and the laser stopped — but nothing on the wire says the fullness is WHY",
  );
  assert.equal(stopped.durationMs, 15000, "the cycle length we learned survives the stop");

  // 7. DEACTIVATE. OBSERVABLE — the same two surfaces as activation, and R23
  //    already verifies it against the snapshot's cycling list rather than
  //    against the Deactivate call's 200.
});

test("mining pushes update only the surveyed asteroid and are applied once", async () => {
  const { store, source, flow } = await onlineFlow();
  const rock = { itemID: 5020484735533, yieldTypeID: ORE_TYPE, remainingQuantity: 10 };
  const neighbor = { ...rock, itemID: rock.itemID + 1 };
  const basic = { ...rock, itemID: rock.itemID + 2, remainingQuantity: null };
  store.apply({ type: "mining/survey", survey: [rock, neighbor, basic], atMs: 1 });

  const actions: unknown[] = [];
  flow.onActionMessage(action => actions.push(action));
  const id = (itemID: number) => ({ type: "long", value: String(itemID) });
  const own = notificationFrame("OnOreMined", [{ type: "dict", entries: [
    ["itemID", id(rock.itemID)], ["oreType", ORE_TYPE], ["quantity_removed", 2],
    ["amountWasted", 1], ["amountCritBonus", 4],
  ] }], 1);
  source.emit(own);
  source.emit(own);
  assert.equal(actions.length, 1);
  assert.deepEqual(store.mining.get().survey, [{ ...rock, remainingQuantity: 7 }, neighbor, basic]);
  const progress = store.mining.get().surveyProgress;
  assert.equal(progress.get(rock.itemID)?.originalQuantity, 10);
  const extraction = progress.get(rock.itemID)?.extraction;
  assert.ok(extraction && extraction.atMs > 0);
  assert.deepEqual(extraction, { atMs: extraction.atMs, yieldQuantity: 2, residueQuantity: 1, criticalQuantity: 4 });
  assert.equal(progress.has(basic.itemID), false);

  source.emit(notificationFrame("OnOreMinedByOther", [id(rock.itemID), 8], 2));
  source.emit(notificationFrame("OnOreMinedByOther", [id(basic.itemID), 3], 3));
  source.emit(notificationFrame("OnOreMinedByOther", [id(neighbor.itemID), -3], 4));
  assert.deepEqual(store.mining.get().survey, [{ ...rock, remainingQuantity: 0 }, neighbor, basic]);
  assert.equal(store.mining.get().surveyAtMs, 1);
  assert.equal(store.mining.get().surveyProgress.get(rock.itemID)?.extraction, null);

  store.apply({ type: "mining/survey", survey: [{ ...rock, remainingQuantity: 0 }, neighbor, basic], atMs: 2 });
  assert.deepEqual(store.mining.get().surveyProgress.get(rock.itemID), { originalQuantity: 10, extraction: null });

  const grid = (itemIDs: readonly number[], stateValid = true) => store.apply({
    type: "space/snapshot",
    snapshot: decodeSpaceSnapshot({
      inSpace: true, solarSystemID: IN_SPACE.solarSystemID, shipID: SHIP_ID, stateValid,
      ship: { itemID: SHIP_ID, typeID: 629 },
      entities: itemIDs.map(itemID => ({ itemID, typeID: ORE_TYPE, categoryID: 25 })),
    }),
  });
  grid([rock.itemID, neighbor.itemID]);
  grid([], false);
  assert.equal(store.mining.get().survey.length, 3);
  grid([rock.itemID, neighbor.itemID]);
  grid([neighbor.itemID]);
  grid([rock.itemID, neighbor.itemID]);
  assert.deepEqual(store.mining.get().survey, [neighbor, basic]);
  assert.equal(store.mining.get().surveyProgress.has(rock.itemID), false);
});

// --- R29: the damage log ----------------------------------------------------
//
// A feasibility survey concluded that no NPC emits damage and that an "under
// attack" indicator was therefore impossible. That was WRONG, and these tests
// encode what the live wire actually did: sitting in a Perimeter asteroid belt
// with a rat shooting and NOTHING of ours firing, 16 `OnDamageMessage` frames
// arrived naming the rat as source and our ship as target. The payloads below
// are the real captured shapes, ids and all.
//
// The payload is a BARE marshaled dict, not a util.KeyVal, and `attackType` is
// the direction signal — "me" for our own shots, "otherPlayerWeapons" for shots
// at us. The direction is READ, never inferred from which id looks like a ship.

/** One shot, in the exact shape captured off the live SSE stream. */
function damageFrame(
  fields: {
    attackType: string;
    source: number;
    target: number;
    weapon: number;
    damage: number;
    hitQuality: number;
    attackerID: number | null;
  },
  sequence: number,
) {
  return notificationFrame(
    "OnDamageMessage",
    [
      {
        type: "dict",
        entries: [
          ["attackType", fields.attackType],
          ["source", fields.source],
          ["target", fields.target],
          ["weapon", fields.weapon],
          ["damage", fields.damage],
          ["splash", ""],
          ["hitQuality", fields.hitQuality],
          ["isBanked", false],
          ["attackerID", fields.attackerID],
        ],
      },
    ],
    sequence,
  );
}

function incoming(damage: number, sequence: number, hitQuality = 3) {
  return damageFrame(
    {
      attackType: "otherPlayerWeapons",
      source: RAT_ID,
      target: SHIP_ID,
      weapon: RAT_WEAPON_TYPE,
      damage,
      hitQuality,
      attackerID: RAT_ID,
    },
    sequence,
  );
}

function outgoing(damage: number, sequence: number) {
  return damageFrame(
    {
      attackType: "me",
      source: SHIP_ID,
      target: RAT_ID,
      weapon: OUR_WEAPON_TYPE,
      damage,
      hitQuality: 4,
      attackerID: null,
    },
    sequence,
  );
}

test("R29: a shot TAKEN lands in the log, named by who fired it", async () => {
  const { store, source } = await onlineFlow();

  source.emit(incoming(19.8, 1));
  await settle();

  const log = store.targeting.get().damageLog;
  assert.equal(log.length, 1, "the pushed shot reached the store");
  assert.equal(log[0]!.direction, "taken", "attackType said it was fired AT us");
  assert.equal(log[0]!.otherPartyID, RAT_ID, "and the other party is the shooter");
  assert.equal(log[0]!.weaponTypeID, RAT_WEAPON_TYPE);
  assert.equal(log[0]!.amount, 19.8);
});

test("R29: a shot DEALT is distinguished by attackType, not by guessing", async () => {
  const { store, source } = await onlineFlow();

  source.emit(outgoing(101.3, 1));
  await settle();

  const log = store.targeting.get().damageLog;
  assert.equal(log[0]!.direction, "dealt");
  assert.equal(
    log[0]!.otherPartyID,
    RAT_ID,
    "for a shot we fired, the other party is the TARGET",
  );
  assert.equal(log[0]!.weaponTypeID, OUR_WEAPON_TYPE);
});

test("R29: a MISS is kept, because zero damage is a real thing that happened", async () => {
  const { store, source } = await onlineFlow();

  // Two of the 16 live frames were misses: damage 0, hitQuality 0. Dropping
  // them would make a rat that is shooting and missing look like a rat that is
  // not shooting at all.
  source.emit(incoming(0, 1, 0));
  await settle();

  const log = store.targeting.get().damageLog;
  assert.equal(log.length, 1, "the miss was recorded");
  assert.equal(log[0]!.amount, 0);
  assert.equal(log[0]!.quality, 0);
});

test("R29: the log is a BOUNDED tail, never an unbounded ledger", async () => {
  const { store, source } = await onlineFlow();

  for (let i = 0; i < 60; i += 1) {
    source.emit(incoming(1 + i, i + 1));
  }
  await settle();

  const log = store.targeting.get().damageLog;
  assert.ok(log.length <= 40, `the tail is capped; saw ${log.length}`);
  assert.equal(
    log[log.length - 1]!.amount,
    60,
    "and it keeps the NEWEST shots — the oldest are the ones dropped",
  );
});

test("R29: a burst of shots coalesces into ONE authoritative health read", async (t) => {
  const { source, state } = await onlineFlow();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const before = state.snapshotReads;

  // One frigate produced 16 frames in a single engagement. The bars must not be
  // re-read once per bullet, and must NOT be derived from the shots at all.
  for (let i = 0; i < 16; i += 1) {
    source.emit(incoming(19.8, i + 1));
  }
  t.mock.timers.tick(999);
  assert.equal(state.snapshotReads, before);
  t.mock.timers.tick(1);
  await new Promise<void>(resolve => setImmediate(resolve));

  assert.equal(
    state.snapshotReads - before,
    1,
    "sixteen shots, one read of what the ship and target actually say",
  );
});

test("direct and stamped combat notices share the live cursor without producing damage or replaying a pulse", async () => {
  const { flow, source, store } = await onlineFlow();
  const notices: unknown[] = [];
  const stop = flow.onCombatNotice(notice => notices.push(notice));
  const other = 1990001554;
  const fields = { type: "dict", entries: [
    ["type", 3598], ["specialObject", { type: "long", value: String(other) }], ["amount", { type: "real", value: 63.75 }],
  ] };
  const aid = ["OnCombatMessage", "OnRemoteShieldBoostSource", fields];
  const drain = ["OnCombatMessage", "OnEnergyNeutDefender", fields];
  const jam = ["OnECMJamDefender", { type: "dict", entries: [["type", 1955], ["specialObject", other]] }];
  const stamp = (tick: number) => ({ type: "long", value: "13443288396448000" + tick });
  const batch = notificationFrame("OnMultiEvent", [{ type: "list", items: [
    [aid, stamp(2)], [drain, stamp(1)], [aid, stamp(2)], [["OnCombatMessage", "OnUnknown", fields], stamp(3)],
  ] }], 1);
  const before = store.targeting.get().damageLog;
  source.emit(batch);
  source.emit(batch);
  source.emit(notificationFrame("OnCombatMessage", jam, 2));
  source.emit(notificationFrame("__MultiEvent", [["OnMultiEvent", [[[aid, stamp(3)]]]]], 3));
  stop();
  source.emit(notificationFrame("OnCombatMessage", jam, 4));
  await settle();
  const shield = { key: "OnRemoteShieldBoostSource", counterpartID: other, moduleTypeID: 3598, amount: 63.75 };
  assert.deepEqual(notices, [
    { ...shield, key: "OnEnergyNeutDefender" }, shield, shield,
    { key: "OnECMJamDefender", counterpartID: other, moduleTypeID: 1955, amount: null }, shield,
  ]);
  assert.equal(store.targeting.get().damageLog, before);
});

test("the live bounty notification delivers the payout amount and modified flag", async () => {
  const { flow, source } = await onlineFlow();
  const messages: ActionMessage[] = [];
  const stop = flow.onActionMessage((message) => messages.push(message));
  try {
    for (const [sequence, amount, isModified] of [[1, 3000, false], [2, 4250, true]] as const) {
      source.emit(notificationFrame("OnBountyAddedToPayout", [{
        type: "object",
        name: "util.KeyVal",
        args: {
          type: "dict",
          entries: [
            ["enemyTypeID", 16877],
            ["amount", amount],
            ["payoutTime", { type: "long", value: "134444192000000000" }],
            ["isModified", isModified],
          ],
        },
      }], sequence));
    }
    await settle();

    assert.deepEqual(messages, [
      { kind: "bounty", amount: 3000, isModified: false },
      { kind: "bounty", amount: 4250, isModified: true },
    ]);
  } finally {
    stop();
  }
});

// Loading and unloading ammunition through the page controller.
//
// What matters here is the SHAPE OF THE CALL and what happens to a refusal.
//
// The page makes the client's own calls (bridge/dogmaWrites.ts): the dogma
// location's LoadAmmo and UnloadAmmo, naming the ship the pilot is flying and
// the place the charges lie or go, as a client names them
// (clientDogmaLocation.py 973 to 1141). Until 2026-10-10 the page asked a route
// of the BFF for each with a WORD for the place, and the BFF named the ship and
// the place itself. The panel still says "cargo" or "hangar"; what each means
// is worked out here from what the session says of the pilot.
//
// Compatibility is deliberately NOT decided here. Which charges a module accepts
// lives in dogma attributes the browser has no allowlisted read for, so an
// incompatible charge is the server's refusal to give — surfaced as the fitting
// slice's action error, in the server's own words.

import test from "node:test";
import assert from "node:assert/strict";

import type { EventSourceLike } from "./api.ts";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { spaceBody, SHIP_ID, SOLAR_SYSTEM_ID } from "./botFixtures.ts";

const MODULE_ID = 9988400094759;
const OTHER_MODULE_ID = 9988400094760;
const CHARGE_ID = 9988400094757;
const OTHER_CHARGE_ID = 9988400094758;
const CHARACTER_ID = 90000001;
const STATION_ID = 60003760;
const STRUCTURE_ID = 1030000000001;
/** invConst.flagHangar and flagCargo. */
const FLAG_HANGAR = 4;
const FLAG_CARGO = 5;

interface Recorded {
  readonly path: string;
  readonly body: Record<string, unknown>;
}

type Charge = { typeID: number; quantity: number } | null;

/** The guns and their loaded charges on the active ship. */
function fittingBody(charge: Charge, other?: Charge) {
  const rows: unknown[] = [
    { type: "packedrow", fields: { itemID: MODULE_ID, typeID: 485, groupID: 55, categoryID: 7, flagID: 27, quantity: -1 } },
  ];
  if (charge) {
    rows.push({
      type: "packedrow",
      fields: { itemID: 777, typeID: charge.typeID, groupID: 83, categoryID: 8, flagID: 27, quantity: charge.quantity },
    });
  }
  if (other) {
    rows.push(
      { type: "packedrow", fields: { itemID: OTHER_MODULE_ID, typeID: 485, groupID: 55, categoryID: 7, flagID: 28, quantity: -1 } },
      { type: "packedrow", fields: { itemID: 778, ...other, groupID: 83, categoryID: 8, flagID: 28 } },
    );
  }
  return {
    ok: true,
    activeShipID: SHIP_ID,
    slots: { type: "list", items: rows },
    shipInfo: {
      type: "dict",
      entries: [
        [
          SHIP_ID,
          {
            type: "object",
            name: "util.KeyVal",
            args: { type: "dict", entries: [["attributes", { type: "dict", entries: [[14, 4]] }]] },
          },
        ],
      ],
    },
    online: { type: "list", items: other ? [MODULE_ID, OTHER_MODULE_ID] : [MODULE_ID] },
    errors: {},
  };
}

interface Where {
  readonly stationID?: number | null;
  readonly structureID?: number | null;
}

/**
 * A flow for a pilot docked at Jita (or wherever `where` says), over a BFF whose
 * fitting read answers a scripted sequence of charge states and whose generic
 * call answers as the live server does: null, loaded or not, with `notifications`.
 * `refusal` makes the call a refusal in the server's words.
 */
function harness(options: {
  readonly where?: Where;
  readonly stream?: EventSourceLike;
  readonly effectSimNow?: () => number | undefined;
  /** No pilot is online: nothing has been chosen yet. */
  readonly nobody?: boolean;
  readonly states?: readonly Charge[];
  readonly other?: readonly Charge[];
  readonly stock?: readonly (readonly unknown[])[];
  readonly bank?: boolean;
  readonly notifications?: readonly unknown[];
  readonly refusal?: string;
} = {}) {
  const store = createClientStore();
  const docked = options.where ?? { stationID: STATION_ID };
  if (!options.nobody) store.apply({
    type: "character/online",
    character: {
      characterID: CHARACTER_ID,
      characterName: "Synthetic Pilot",
      stationID: docked.stationID ?? null,
      structureID: docked.structureID ?? null,
      solarSystemID: SOLAR_SYSTEM_ID,
      corporationID: 98000001,
    },
    station: null,
  });
  const requests: Recorded[] = [];
  const states = options.states ?? [null];
  let read = 0;
  const fakeFetch = (async (input: unknown, init?: { body?: unknown }) => {
    const path = new URL(String(input), "http://bff.test").pathname;
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    requests.push({ path, body });
    const respond = (status: number, payload: unknown) => ({
      ok: status >= 200 && status < 300,
      status,
      async json() {
        return payload;
      },
    });
    if (path === "/api/bridge/call" && body.service === "dogmaIM") {
      if (options.refusal !== undefined) return respond(409, { ok: false, error: "CALL_REFUSED", message: options.refusal });
      // The envelope the live server actually sends, loaded or not.
      return respond(200, { ok: true, service: "dogmaIM", method: body.method, result: null, notifications: options.notifications ?? [] });
    }
    if (path.startsWith("/api/bridge/fitting")) {
      const state = states[Math.min(read, states.length - 1)] ?? null;
      read += 1;
      return respond(200, fittingBody(state, options.other?.[read - 1]));
    }
    if (path === "/api/bridge/space/snapshot") {
      const snapshot = spaceBody() as { space: { ship: Record<string, unknown> } };
      if (options.bank) snapshot.space.ship.weaponBanks = { [MODULE_ID]: [OTHER_MODULE_ID] };
      return respond(200, snapshot);
    }
    if (options.stock && path === `/api/bridge/ship/${SHIP_ID}/bays`) {
      const items = options.stock[read - 1] ?? [];
      return respond(200, { ok: true, shipID: SHIP_ID, bays: [{ key: "cargo", present: true, items }] });
    }
    if (options.stock && path === "/api/client-data/dogma-types") {
      const gun = { categoryID: 7, effects: [], attributes: [[604, 83], [38, 1]] };
      const round = { categoryID: 8, effects: [], attributes: [[161, 0.1]] };
      return respond(200, { ok: true, available: true, types: { 485: gun, 185: round }, effects: {}, attributes: {} });
    }
    return respond(200, { ok: true });
  }) as unknown as typeof fetch;
  const flow = createAppFlow(store, { fetch: fakeFetch,
    ...(options.effectSimNow ? { effectSimNow: options.effectSimNow } : {}),
    ...(options.stream ? { livePush: false, eventSource: () => options.stream!, gamePortStreamOnly: true } : {}),
  });
  /** What the page asked of the dogma service, in order. */
  const calls = () => requests.filter((r) => r.path === "/api/bridge/call" && r.body.service === "dogmaIM").map((r) => r.body);
  /** The two routes, which nothing of the page's asks any more. */
  const routes = () => requests.filter((r) => r.path.startsWith("/api/bridge/dogma/ammo/")).map((r) => r.path);
  return { store, flow, requests, calls, routes };
}

const call = (method: string, args: unknown[]) => ({ service: "dogmaIM", method, args, kwargs: null, pilot: true, confirm: true });

async function emptyGun(previous: Charge = { typeID: 185, quantity: 1 }) {
  const stack = { itemID: CHARGE_ID, typeID: 185, quantity: 10, groupID: 83, categoryID: 8, flagID: FLAG_CARGO, singleton: false };
  const stream: EventSourceLike = { onmessage: null, onopen: null, onerror: null, close() {} };
  const h = harness({ stream, states: [previous, null, stack], stock: [[], [stack]] });
  await h.flow.loadFitting();
  await h.flow.loadFitting();
  const notice = (method: string, itemID: unknown, column: number) => {
    const row = { type: "packedrow", fields: { itemID, flagID: FLAG_CARGO, locationID: SHIP_ID } };
    const args = [method === "OnItemsChanged" ? [row] : row, { type: "dict", entries: [[column, 27]] }, SHIP_ID];
    h.flow.setLivePush(true);
    try {
      assert.ok(stream.onmessage);
      stream.onmessage({ data: JSON.stringify({
        source: "game-port", type: "event", cursor: { epoch: "rack", sequence: 1 },
        event: { kind: "notification", notification: { kind: "client", service: null, method, args, kwargs: null } },
      }) });
    } finally {
      h.flow.setLivePush(false);
    }
  };
  return { ...h, notice };
}

test("the ammo menu follows simulation time for a full magazine with a reload timer", async () => {
  let sim = 17_000;
  const h = harness({ states: [{ typeID: 185, quantity: 10 }], stock: [], effectSimNow: () => sim });
  await h.flow.loadFitting();
  const canUnload = async () => (await h.flow.rackAmmoMenu(MODULE_ID, { bankCount: 1 }))?.some(row => row.kind === "unload");
  assert.equal(await canUnload(), true);
  h.store.apply({ type: "fitting/reload-started", moduleIDs: [MODULE_ID], chargeTypeID: 185,
    atMs: Date.now() - 30_000, atSimMs: 10_000, durationMs: 10_000 });
  assert.equal(await canUnload(), false);
  sim = 19_999;
  assert.equal(await canUnload(), false);
  sim = 20_000;
  assert.equal(await canUnload(), true);
  assert.deepEqual(h.calls(), []);
});

test("a menu opened before reloading cannot unload a magazine that has since started loading", async () => {
  let sim = 1_000;
  const h = harness({ states: [{ typeID: 185, quantity: 10 }, null], stock: [], effectSimNow: () => sim });
  await h.flow.loadFitting();
  const menu = await h.flow.rackAmmoMenu(MODULE_ID, { bankCount: 1 });
  assert.ok(menu?.some(row => row.kind === "unload"));
  h.store.apply({ type: "fitting/reload-started", moduleIDs: [MODULE_ID], chargeTypeID: 185,
    atMs: Date.now(), atSimMs: sim, durationMs: 10_000 });
  await h.flow.unloadRackCharge(MODULE_ID);
  assert.deepEqual(h.calls(), []);
  sim += 10_000;
  await h.flow.unloadRackCharge(MODULE_ID);
  assert.equal(h.calls().length, 1);
  assert.equal(h.calls()[0]?.method, "UnloadAmmo");
});

test("an ammo menu resolving after the last shot cannot offer to unload the spent round", async () => {
  const h = harness({ states: [{ typeID: 185, quantity: 1 }], stock: [] });
  await h.flow.loadFitting();
  const opening = h.flow.rackAmmoMenu(MODULE_ID, { bankCount: 1 });
  h.store.apply({ type: "fitting/charge-quantity", changes: [{ shipID: SHIP_ID, flagID: 27, chargeTypeID: 185, quantity: 0 }] });
  assert.equal((await opening)?.some(row => row.kind === "unload"), false);
});

test("reload remembers the latest rounds seen only in live quantity changes, even after the last one fires", async () => {
  const h = await emptyGun({ typeID: 184, quantity: 5 });
  for (const quantity of [1, 0]) {
    h.store.apply({
      type: "fitting/charge-quantity", changes: [{ shipID: SHIP_ID, flagID: 27, chargeTypeID: 185, quantity }],
    });
    const gun = h.store.fitting.get().slots.find(slot => slot.module?.itemID === MODULE_ID)?.module;
    assert.ok(gun);
    assert.equal(gun.charge?.quantity ?? 0, quantity);
  }
  assert.deepEqual(await h.flow.reloadAll(), [{ moduleID: MODULE_ID, outcome: "changed" }]);
  assert.deepEqual(h.calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID], SHIP_ID])]);
});

for (const method of ["OnItemChange", "OnItemsChanged"]) {
  test(`${method} forgets a weapon's ammo on a flag change even if the weapon is refitted before the next read`, async () => {
    const h = await emptyGun();
    h.notice(method, MODULE_ID, 4);
    assert.deepEqual(await h.flow.reloadAll(), []);
    assert.deepEqual(h.calls(), []);
  });
}

test("moving the charge or changing a stack size preserves a gun's reload choice", async () => {
  for (const [item, column] of [[CHARGE_ID, 4], [MODULE_ID, 9], [[SHIP_ID, 27, 185], 4]] as const) {
    const h = await emptyGun();
    h.notice("OnItemChange", item, column);
    assert.deepEqual(await h.flow.reloadAll(), [{ moduleID: MODULE_ID, outcome: "changed" }]);
  }
});

test("a failed slot read preserves the last choice, a successful read with the gun removed forgets it", async () => {
  for (const slotsError of ["No reply", null]) {
    const h = await emptyGun();
    const fit = h.store.fitting.get();
    h.store.apply({ ...fit, type: "fitting/loaded", slots: [], slotsError });
    h.store.apply({ ...fit, type: "fitting/loaded" });
    assert.deepEqual(await h.flow.reloadAll(), slotsError ? [{ moduleID: MODULE_ID, outcome: "changed" }] : []);
  }
});

test("an empty gun cannot inherit a previous hull or physical slot's ammo choice", async () => {
  for (const change of ["slot", "ship", "leave"]) {
    const h = await emptyGun();
    const fit = h.store.fitting.get();
    if (change === "leave") h.store.apply({ type: "fitting/cleared" });
    h.store.apply({
      ...fit, type: "fitting/loaded", activeShipID: change === "ship" ? SHIP_ID + 1 : SHIP_ID,
      slots: change === "slot" ? fit.slots.map(slot => ({ ...slot, index: slot.index + 1 })) : fit.slots,
    });
    assert.deepEqual(await h.flow.reloadAll(), []);
    assert.equal(h.requests.filter(r => r.path === "/api/client-data/dogma-types").length, 0);
    assert.deepEqual(h.calls(), []);
  }
});

// A fresh rack can be visible before either inventory or bound dogma has loaded.
async function pairedRack(mode: "linked" | "separate" | "linkPending" | "exhausted", online: boolean) {
  const round = (quantity: number) => ({ typeID: 185, quantity });
  const stack = (itemID: number, quantity: number) => ({
    itemID, ...round(quantity), groupID: 83, categoryID: 8, flagID: FLAG_CARGO, singleton: false,
  });
  const first = stack(CHARGE_ID, 6);
  const second = stack(OTHER_CHARGE_ID, mode === "exhausted" ? 2 : mode === "separate" ? 8 : 16);
  const h = harness({
    where: online ? { stationID: null } : { stationID: STATION_ID },
    states: [round(2), round(10), round(10)],
    // While linked, leave the second count stale to exercise the HUD's bank check.
    other: [round(2), round(mode === "linkPending" ? 10 : 2), round(8)],
    bank: mode === "linked",
    stock: [[first, second], mode === "exhausted" ? [] : [stack(OTHER_CHARGE_ID, 6)]],
  });
  await h.flow.loadFitting();
  if (online) await h.flow.loadSpaceSnapshot();
  return h;
}

test("reload all sees a linked pair in space before opening inventory or priming dogma", async () => {
  const h = await pairedRack("linked", true);
  assert.deepEqual(await h.flow.reloadAll(), [{ moduleID: MODULE_ID, outcome: "changed" }]);
  assert.deepEqual(h.calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID, OTHER_CHARGE_ID], SHIP_ID])]);
});

test("reload all skips a second gun that filled on the first load before the station showed its link", async () => {
  const h = await pairedRack("linkPending", false);
  assert.deepEqual(await h.flow.reloadAll(), [{ moduleID: MODULE_ID, outcome: "changed" }]);
  assert.deepEqual(h.calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID, OTHER_CHARGE_ID], SHIP_ID])]);
  assert.equal(h.store.fitting.get().actionError, null);
});

test("separate guns reload in order without resubmitting a stack consumed by the first", async () => {
  const h = await pairedRack("separate", true);
  assert.deepEqual(await h.flow.reloadAll(), [
    { moduleID: MODULE_ID, outcome: "changed" }, { moduleID: OTHER_MODULE_ID, outcome: "changed" },
  ]);
  assert.deepEqual(h.calls(), [
    call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID, OTHER_CHARGE_ID], SHIP_ID]),
    call("LoadAmmo", [SHIP_ID, OTHER_MODULE_ID, [OTHER_CHARGE_ID], SHIP_ID]),
  ]);
});

test("reload all stops quietly when a preceding load emptied the hold", async () => {
  const h = await pairedRack("exhausted", false);
  assert.deepEqual(await h.flow.reloadAll(), [{ moduleID: MODULE_ID, outcome: "changed" }]);
  assert.equal(h.calls().length, 1);
});

test("ammunition is loaded by the page's own call: the ship, the one module, the stacks, and the ship as where they lie", async () => {
  const { flow, calls, routes } = harness();
  await flow.loadFitting();

  await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo");

  // clientDogmaLocation.py 991: LoadAmmo(shipID, moduleID, [chargeItemID, ...], chargeLocationID), as every one
  // Tranquility has recorded: one module by its ID, and the ship twice.
  assert.deepEqual(calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID], SHIP_ID])]);
  assert.deepEqual(routes(), [], "the route is not asked");
});

test("several modules go as a list, and every stack named goes with them", async () => {
  const { flow, calls } = harness();
  await flow.loadFitting();

  await flow.loadAmmo([MODULE_ID, OTHER_MODULE_ID], [CHARGE_ID, OTHER_CHARGE_ID], "cargo");

  // 996: LoadAmmoToModules(shipID, moduleIDs, chargeItemIDs, ammoLocationID).
  assert.deepEqual(calls(), [call("LoadAmmo", [SHIP_ID, [MODULE_ID, OTHER_MODULE_ID], [CHARGE_ID, OTHER_CHARGE_ID], SHIP_ID])]);
});

test("from the hangar the charges lie where the pilot is docked: the station, or the structure before it", async () => {
  const station = harness();
  await station.flow.loadFitting();
  await station.flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");
  assert.deepEqual(station.calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID], STATION_ID])]);

  // session.structureid or session.stationid.
  const structure = harness({ where: { structureID: STRUCTURE_ID } });
  await structure.flow.loadFitting();
  await structure.flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");
  assert.deepEqual(structure.calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID], STRUCTURE_ID])]);

  const both = harness({ where: { stationID: STATION_ID, structureID: STRUCTURE_ID } });
  await both.flow.loadFitting();
  await both.flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");
  assert.deepEqual(both.calls(), [call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID], STRUCTURE_ID])]);
});

test("from the hangar with the pilot in space nothing is asked: there is no hangar there, and the page says so", async () => {
  const { store, flow, calls, routes } = harness({ where: {} });
  await flow.loadFitting();

  const outcome = await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");

  assert.equal(outcome, "refused");
  assert.deepEqual([calls(), routes()], [[], []]);
  assert.match(store.fitting.get().actionError ?? "", /docked/i);
});

test("with no ship known nothing is asked: the call names the ship, and the page will not guess one", async () => {
  const { store, flow, calls, routes } = harness({ where: {} });

  assert.equal(await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo"), "refused");
  assert.equal(await flow.unloadAmmo([MODULE_ID], "cargo"), "refused");

  assert.deepEqual([calls(), routes()], [[], []]);
  assert.match(store.fitting.get().actionError ?? "", /ship/i);
  // Once the ship has been read in space, that is the ship, with the fitting still unread.
  await flow.loadSpaceSnapshot();
  await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo");
  assert.deepEqual(calls()[0], call("LoadAmmo", [SHIP_ID, MODULE_ID, [CHARGE_ID], SHIP_ID]));
});

test("with no pilot online nothing is asked: the place is named with the pilot, and there is none", async () => {
  const { store, flow, calls, routes } = harness({ nobody: true });
  await flow.loadFitting();

  assert.equal(await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo"), "refused");
  assert.equal(await flow.unloadAmmo([MODULE_ID], "cargo"), "refused");

  assert.deepEqual([calls(), routes()], [[], []]);
  assert.match(store.fitting.get().actionError ?? "", /not known yet/);
});

test("ammunition is unloaded by the page's own call: the modules as a list, and the place as the client names one", async () => {
  const { flow, calls, routes } = harness();
  await flow.loadFitting();

  await flow.unloadAmmo([MODULE_ID], "cargo");
  await flow.unloadAmmo([MODULE_ID, OTHER_MODULE_ID], "hangar");

  // clientDogmaLocation.py 1140, with the destinations of fittingSlotController.py 180 to 187:
  // (the ship, the pilot, the cargo flag), and (where the pilot is docked, the pilot, the hangar flag).
  assert.deepEqual(calls(), [
    call("UnloadAmmo", [SHIP_ID, [MODULE_ID], [SHIP_ID, CHARACTER_ID, FLAG_CARGO]]),
    call("UnloadAmmo", [SHIP_ID, [MODULE_ID, OTHER_MODULE_ID], [STATION_ID, CHARACTER_ID, FLAG_HANGAR]]),
  ]);
  // No quantity is named: the modules are emptied, which is all the panel asks for.
  assert.deepEqual(routes(), [], "the route is not asked");
});

test("unloading to the hangar with the pilot in space asks nothing", async () => {
  const { store, flow, calls } = harness({ where: {}, states: [{ typeID: 184, quantity: 160 }] });
  await flow.loadFitting();

  assert.equal(await flow.unloadAmmo([MODULE_ID], "hangar"), "refused");

  assert.deepEqual(calls(), []);
  assert.match(store.fitting.get().actionError ?? "", /docked/i);
});

test("both verbs re-read the fit afterwards — the panel shows what the SERVER did", async () => {
  const { flow, requests } = harness();
  await flow.loadFitting();

  await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");

  const order = requests.map((r) => r.path);
  const wrote = order.indexOf("/api/bridge/call");
  const reread = order.findIndex((p, i) => i > wrote && p.startsWith("/api/bridge/fitting"));
  assert.ok(wrote >= 0 && reread > wrote, "the fit is re-read after the load, not before");
});

// ⚠ THE INCOMPATIBLE-CHARGE PATH. The panel offers every charge in the chosen
// inventory on purpose, so this refusal is a NORMAL outcome rather than an edge
// case — it has to arrive in the player's words, not vanish.
test("⚠ a charge the module will not take surfaces the SERVER's own refusal", async () => {
  const { store, flow } = harness({ refusal: "That module cannot use that type of charge." });
  await flow.loadFitting();

  assert.equal(await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar"), "refused");

  assert.match(store.fitting.get().actionError ?? "", /cannot use that type of charge/i);
});

// --- ⚠ The silent decline ------------------------------------------------------
//
// MEASURED LIVE, and the reason this verification exists. dogmaIM.LoadAmmo
// returns null whether it loaded or refused, so the answer is the same flat
// envelope either way. Clicking "Load Arch Angel Carbonized Lead XL" into a
// 150mm Light AutoCannon I on a live Rifter produced exactly that, changed
// nothing, and told the player nothing at all. The RE-READ is the only authority.

test("⚠ a load that changed nothing is reported, not passed off as success", async () => {
  // Loaded before, identically loaded after: the XL round went nowhere.
  const loaded = { typeID: 184, quantity: 160 };
  const { store, flow } = harness({ states: [loaded, loaded] });

  await flow.loadFitting();
  await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");

  const message = store.fitting.get().actionError ?? "";
  assert.match(message, /loaded nothing/i);
  assert.match(message, /gave no reason/i);
  // And it points at the real cause without diagnosing this particular call.
  assert.match(message, /only takes certain kinds of charge/i);
});

test("a load that DID change what is held says nothing", async () => {
  const { store, flow } = harness({ states: [null, { typeID: 184, quantity: 160 }] });

  await flow.loadFitting();
  await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");

  assert.equal(store.fitting.get().actionError, null);
});

test("reloading the same type but a different amount counts as a change", async () => {
  const { store, flow } = harness({ states: [{ typeID: 184, quantity: 40 }, { typeID: 184, quantity: 160 }] });

  await flow.loadFitting();
  await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "hangar");

  assert.equal(store.fitting.get().actionError, null, "topping a stack up is a real load");
});

test("⚠ an unload that left the ammunition in place is reported", async () => {
  const loaded = { typeID: 184, quantity: 160 };
  const { store, flow } = harness({ states: [loaded, loaded] });

  await flow.loadFitting();
  await flow.unloadAmmo([MODULE_ID], "hangar");

  assert.match(store.fitting.get().actionError ?? "", /still loaded/i);
});

test("an unload that emptied the module says nothing", async () => {
  const { store, flow } = harness({ states: [{ typeID: 184, quantity: 160 }, null] });

  await flow.loadFitting();
  await flow.unloadAmmo([MODULE_ID], "hangar");

  assert.equal(store.fitting.get().actionError, null);
});

// In space the server QUEUES a load for the module's reload time, so the fit
// read straight after the call still shows the gun empty. Its announcement
// (`OnChargeBeingLoadedToModule`, which comes with the call's answer) is the
// proof the load is coming, and must not be reported as a load that did nothing.
const RELOAD_ANNOUNCED = {
  method: "OnChargeBeingLoadedToModule",
  args: [{ type: "list", items: [MODULE_ID] }, 184, 10000],
};

test("an in-space load the server queued and announced is reloading, not declined", async () => {
  const { store, flow } = harness({ where: {}, states: [null, null], notifications: [RELOAD_ANNOUNCED] });

  await flow.loadFitting();
  const outcome = await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo");

  assert.equal(outcome, "reloading");
  assert.equal(store.fitting.get().actionError, null);
  const reload = store.fitting.get().reloads[MODULE_ID];
  assert.equal(reload?.chargeTypeID, 184);
  assert.equal(reload?.durationMs, 10000);
});

test("an announcement from a bank member confirms this load only when the weapons are linked", async () => {
  for (const bank of [false, true]) {
    const other = { typeID: 184, quantity: 20 };
    const h = harness({
      where: {}, bank, states: [null, null], other: [other, other],
      notifications: [{ ...RELOAD_ANNOUNCED, args: [[OTHER_MODULE_ID], 184, 10000] }],
    });
    await h.flow.loadFitting();
    await h.flow.loadSpaceSnapshot();
    const outcome = await h.flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo");
    assert.equal(outcome, bank ? "reloading" : "unchanged");
  }
});

test("a previous announcement on this gun cannot confirm a later unchanged load", async () => {
  const h = harness({ where: {}, states: [null, null] });
  await h.flow.loadFitting();
  h.store.apply({ type: "fitting/reload-started", moduleIDs: [MODULE_ID], chargeTypeID: 184, durationMs: 10000, atMs: Date.now() });
  assert.equal(await h.flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo"), "unchanged");
});

test("without the announcement an unchanged fit is still a decline", async () => {
  const { store, flow } = harness({ where: {}, states: [null, null] });

  await flow.loadFitting();
  const outcome = await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo");

  assert.equal(outcome, "unchanged");
  assert.match(store.fitting.get().actionError ?? "", /loaded nothing/i);
});

test("a load the fit shows is changed", async () => {
  const { flow } = harness({ where: {}, states: [null, { typeID: 184, quantity: 160 }] });

  await flow.loadFitting();
  assert.equal(await flow.loadAmmo([MODULE_ID], [CHARGE_ID], "cargo"), "changed");
});

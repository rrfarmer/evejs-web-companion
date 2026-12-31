// A module overloaded and cooled from the page, through the real flow over a faked BFF.
//
// The flow's own test of this verb (writeVerification.test.ts) reads its source for the snapshot check. What it
// sends was reached by no test.
//
// It sends the client's own calls (bridge/dogmaWrites.ts): godma's Overload and StopOverload (godma.py 2074 and
// 2119), each with the module and the ID of the module's own overload effect, which the client's button finds
// among the module's effects (shipmodulebutton.py 231: the one of the overload category). Tranquility has one
// recorded so: Overload(moduleID, 3001) on the dogma location's object. Until 2026-10-10 the page asked a route
// of the BFF for each, with no effect named.

import test from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { PendingOverloads } from "./pendingOverload.ts";
import { createClientStore } from "../store/clientStore.ts";
import { fittingBody, namesBody, spaceBody, SOLAR_SYSTEM_ID } from "./botFixtures.ts";

// Two of the fixture ship's fitted modules: a web, whose type has an overload effect, and a strip miner, whose
// type has none.
const WEB = { itemID: 9988400023312, typeID: 527 };
const MINER = { itemID: 9988400037240, typeID: 17482 };
const WEB_OVERLOAD_EFFECT = 3001;

/** A flow with the fixture ship's fitting read, over a BFF that knows the two types' overload effects. */
async function harness(options: {
  readonly effectsFail?: () => boolean;
  readonly webEffect?: () => unknown;
  readonly deferred?: boolean;
  readonly reply?: (method: string, moduleID: number) => unknown;
} = {}) {
  const store = createClientStore();
  store.apply({ type: "character/online", character: {
    characterID: 140000005, characterName: "Test", stationID: null,
    structureID: null, solarSystemID: SOLAR_SYSTEM_ID, corporationID: 98000000,
  }, station: null });
  /** The static reads of overload effects, each by the types it asked of. */
  const effectReads: string[] = [];
  /** What the page asked of the server for the overload, in order. */
  const calls: Record<string, unknown>[] = [];
  const routes: string[] = [];
  const overloaded = new Set<number>();
  const active = new Set<number>();
  const flow = createAppFlow(store, { livePush: false, fetch: async (input, init) => {
    const url = new URL(String(input), "http://bff.test");
    const path = url.pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    let result: unknown = { ok: true };
    if (path === "/api/bridge/fitting") result = fittingBody();
    if (path === "/api/names") result = namesBody(body);
    if (path === "/api/types/cycle-times") result = { ok: true, source: "static-data", baseCycleMs: {}, capped: false, limit: 500 };
    if (path === "/api/types/overload-effects") {
      effectReads.push(url.searchParams.get("typeIDs") ?? "");
      if (options.effectsFail?.()) return Response.json({ ok: false, error: "STATIC_DATA_UNAVAILABLE", message: "The static data could not be read." }, { status: 503 });
      const asked = (url.searchParams.get("typeIDs") ?? "").split(",").map(Number);
      result = { ok: true, source: "static-data", capped: false, limit: 500,
        overloadEffectID: Object.fromEntries(asked.map(typeID => [String(typeID), typeID === WEB.typeID ? (options.webEffect ? options.webEffect() : WEB_OVERLOAD_EFFECT) : null])) };
    }
    if (path === "/api/bridge/space/snapshot") {
      const space = spaceBody({ activeModuleIDs: [...active] }) as { space: { ship: Record<string, unknown> } };
      space.space.ship.overloadedModuleIDs = [...overloaded];
      result = space;
    }
    if (path === "/api/bridge/dogma/module/overload" || path === "/api/bridge/dogma/module/stop-overload") routes.push(path);
    if (path === "/api/bridge/call" && body.service === "dogmaIM") {
      calls.push(body);
      const moduleID = Number((body.args as number[])[0]);
      if (!options.deferred && body.method === "Overload") overloaded.add(moduleID);
      if (!options.deferred && body.method === "StopOverload") overloaded.delete(moduleID);
      const answer = options.reply ? options.reply(body.method, moduleID) : moduleID;
      result = { ok: true, service: "dogmaIM", method: body.method, result: answer, notifications: [] };
    }
    return Response.json(result);
  } });
  await flow.loadFitting();
  return { store, flow, effectReads, calls, routes, active, overloaded };
}

const call = (method: string, moduleID: number, effectID: number) =>
  ({ service: "dogmaIM", method, args: [moduleID, effectID], kwargs: null, pilot: true, confirm: true });

test("a module is overloaded and cooled by the page's own calls, each naming the module's overload effect", async () => {
  const { store, flow, effectReads, calls, routes } = await harness();
  await flow.setModuleOverload(WEB.itemID, true);
  // godma.py 2075: GetDogmaLM().Overload(itemID, effectID), as a pilot's and as a write the page means.
  assert.deepEqual(calls, [call("Overload", WEB.itemID, WEB_OVERLOAD_EFFECT)]);
  assert.deepEqual(effectReads, [String(WEB.typeID)]);
  assert.deepEqual([store.targeting.get().lastAction, store.targeting.get().actionError, store.targeting.get().silentDecline], ["Overload", null, null]);

  await flow.setModuleOverload(WEB.itemID, false);
  // 2120: StopOverload, with the same effect. What a type's effect is was asked once and is kept.
  assert.deepEqual(calls.slice(1), [call("StopOverload", WEB.itemID, WEB_OVERLOAD_EFFECT)]);
  assert.deepEqual(effectReads, [String(WEB.typeID)]);
  assert.deepEqual([store.targeting.get().lastAction, store.targeting.get().actionError], ["Stop overloading", null]);
  assert.deepEqual(routes, [], "neither route is asked");
});

test("a module whose type has no overload effect is not asked of the server at all, as the client has no button for it", async () => {
  const { store, flow, effectReads, calls, routes } = await harness();
  await flow.setModuleOverload(MINER.itemID, true);
  assert.deepEqual([calls, routes], [[], []]);
  assert.deepEqual(effectReads, [String(MINER.typeID)]);
  assert.match(String(store.targeting.get().actionError), /^Overload refused: .*cannot be overloaded/);
  // And that it has none is kept too.
  await flow.setModuleOverload(MINER.itemID, true);
  assert.deepEqual(effectReads, [String(MINER.typeID)]);
});

test("a module that is not one of the ship's is not asked of the server either", async () => {
  const { store, flow, effectReads, calls, routes } = await harness();
  await flow.setModuleOverload(4242, true);
  assert.deepEqual([calls, routes, effectReads], [[], [], []]);
  assert.match(String(store.targeting.get().actionError), /^Overload refused: .*not fitted to this ship/);
});

test("an answer that is no effect's ID is no answer: nothing is sent, and nothing is kept of it", async () => {
  for (const said of ["3001", 0, -3, 1.5, true, {}]) {
    let answer: unknown = said;
    const { store, flow, effectReads, calls } = await harness({ webEffect: () => answer });
    await flow.setModuleOverload(WEB.itemID, true);
    assert.deepEqual(calls, [], JSON.stringify(said));
    assert.match(String(store.targeting.get().actionError), /^Overload refused: .*could not be read/, JSON.stringify(said));
    // Asked again, and answered properly, it goes.
    answer = WEB_OVERLOAD_EFFECT;
    await flow.setModuleOverload(WEB.itemID, true);
    assert.deepEqual([calls, effectReads.length], [[call("Overload", WEB.itemID, WEB_OVERLOAD_EFFECT)], 2], JSON.stringify(said));
  }
});

test("where a type's overload effect cannot be read nothing is sent, and it is asked for again the next time", async () => {
  let failing = true;
  const { store, flow, effectReads, calls } = await harness({ effectsFail: () => failing });
  await flow.setModuleOverload(WEB.itemID, true);
  assert.deepEqual(calls, []);
  assert.match(String(store.targeting.get().actionError), /^Overload refused: /);
  failing = false;
  await flow.setModuleOverload(WEB.itemID, true);
  assert.deepEqual(calls, [call("Overload", WEB.itemID, WEB_OVERLOAD_EFFECT)]);
  assert.equal(effectReads.length, 2);
  assert.equal(store.targeting.get().actionError, null);
});

test("a running module waits for the effect instead of reporting a declined start or stop", async () => {
  const { flow, store, active, overloaded } = await harness({ deferred: true });
  active.add(WEB.itemID);
  await flow.loadSpaceSnapshot();
  for (const on of [true, false]) {
    await flow.setModuleOverload(WEB.itemID, on);
    assert.equal(store.targeting.get().silentDecline, null);
    assert.equal(flow.moduleOverloadPending(WEB.itemID), on);
    assert.equal(store.space.get().snapshot?.ship?.overloadedModuleIDs?.includes(WEB.itemID), !on);
    await flow.loadSpaceSnapshot();
    assert.equal(flow.moduleOverloadPending(WEB.itemID), on);
    if (on) overloaded.add(WEB.itemID);
    else overloaded.delete(WEB.itemID);
    await flow.loadSpaceSnapshot();
    assert.equal(flow.moduleOverloadPending(WEB.itemID), null);
  }
});

test("a tagged rack receipt marks only the named cycling modules and permits a single-slot cancellation", async () => {
  const { flow, store, active, calls, overloaded } = await harness({
    deferred: true, reply: (method, id) => method.endsWith("Rack")
      ? { type: "list", items: [{ type: "long", value: String(id) }, 444] } : id,
  });
  for (const id of [WEB.itemID, MINER.itemID, 444]) active.add(id);
  await flow.loadSpaceSnapshot();
  await flow.setRackOverload(WEB.itemID, true);
  assert.equal(flow.moduleOverloadPending(WEB.itemID), true);
  assert.equal(flow.moduleOverloadPending(MINER.itemID), null);
  assert.equal(flow.moduleOverloadPending(444), null);
  await flow.setModuleOverload(WEB.itemID, false);
  assert.equal(flow.moduleOverloadPending(WEB.itemID), null);
  assert.equal(store.targeting.get().silentDecline, null);
  overloaded.add(WEB.itemID);
  await flow.loadSpaceSnapshot();
  await flow.setRackOverload(WEB.itemID, false);
  assert.equal(flow.moduleOverloadPending(WEB.itemID), false);
  overloaded.clear();
  await flow.loadSpaceSnapshot();
  assert.equal(flow.moduleOverloadPending(WEB.itemID), null);
  assert.deepEqual(calls.map(c => [c.method, c.args]), [
    ["OverloadRack", [WEB.itemID]], ["StopOverload", [WEB.itemID, WEB_OVERLOAD_EFFECT]], ["StopOverloadRack", [WEB.itemID]],
  ]);
});

test("an idle no-op or an unrelated reply still reports a silent decline", async () => {
  for (const running of [true, false]) {
    const { flow, store, active } = await harness({
      deferred: true, reply: () => running ? MINER.itemID : WEB.itemID,
    });
    if (running) active.add(WEB.itemID);
    await flow.loadSpaceSnapshot();
    await flow.setModuleOverload(WEB.itemID, true);
    assert.match(String(store.targeting.get().silentDecline), /not overloaded/);
    assert.equal(flow.moduleOverloadPending(WEB.itemID), null);
  }
});

test("ending a cycle clears the receipt even when heat never took effect", async () => {
  const { flow, active } = await harness({ deferred: true });
  active.add(WEB.itemID);
  await flow.loadSpaceSnapshot();
  await flow.setModuleOverload(WEB.itemID, true);
  assert.equal(flow.moduleOverloadPending(WEB.itemID), true);
  active.clear();
  await flow.loadSpaceSnapshot();
  assert.equal(flow.moduleOverloadPending(WEB.itemID), null);
});

test("a simultaneous burnout clears pending heat on both guns even if the rack receipt arrives after damage", () => {
  for (const first of ["receipt", "damage"]) {
    for (const on of [true, false]) {
      const ids = [11, 12];
      const ship = { itemID: 88, activeModuleIDs: ids, overloadedModuleIDs: on ? [] : ids, moduleDamage: {} };
      const ruined = { ...ship, moduleDamage: { 11: 1, 12: 1 } };
      const orders = new PendingOverloads();
      const order = orders.begin();
      if (first === "receipt") {
        orders.accept(order, ids, on, ship);
        assert.deepEqual(ids.map(id => orders.pending(id)), [on, on]);
        orders.observe(ruined);
      } else {
        orders.observe(ruined);
        orders.accept(order, ids, on, ruined);
      }
      assert.deepEqual(ids.map(id => orders.pending(id)), [null, null]);
      orders.observe(ship);
      assert.deepEqual(ids.map(id => orders.pending(id)), [null, null]);
    }
  }
});

test("only a confirmed manual offline command cues the legacy rack, once and before the dogma call", async () => {
  for (const answer of ["no", "yes", "already offline"] as const) {
    const { flow, store, calls } = await harness();
    const events: number[] = [];
    const off = flow.setRackModuleOnline(WEB.itemID, false, () => events.push(calls.length));
    const dialog = flow.dialogsSaid.get()[0];
    assert.equal(dialog?.dialog, "PutOffline");
    assert.deepEqual(events, []);
    if (answer === "already offline") {
      store.apply({ type: "fitting/module-online", shipID: store.fitting.get().activeShipID!, itemID: WEB.itemID, online: false });
    }
    flow.answerDialog(dialog!.n, answer !== "no");
    await off;
    assert.deepEqual(events, answer === "yes" ? [0] : []);
    assert.deepEqual(calls.map(c => [c.method, c.args]), answer === "yes" ? [["Deactivate", [WEB.itemID, "online"]]] : []);
  }
});

test("late rack responses do not overwrite a newer module order or follow the pilot into another hull", () => {
  const orders = new PendingOverloads();
  const ship = { itemID: 88, activeModuleIDs: [1, 2], overloadedModuleIDs: [] as number[], moduleDamage: {} };
  const first = orders.begin();
  orders.accept(orders.begin(), [1], false, ship);
  orders.accept(first, [1, 2], true, ship);
  assert.deepEqual([orders.pending(1), orders.pending(2)], [null, true]);
  orders.observe({ ...ship, activeModuleIDs: null, overloadedModuleIDs: null });
  assert.equal(orders.pending(2), true);
  orders.observe({ ...ship, itemID: 99 });
  assert.equal(orders.pending(2), null);
  const previous = orders.begin();
  orders.reset();
  orders.accept(previous, [1], true, ship);
  assert.equal(orders.pending(1), null);
  orders.accept(orders.begin(), [1], true, ship);
  orders.observe({ ...ship, moduleDamage: { 1: 1 } });
  assert.equal(orders.pending(1), null);
});

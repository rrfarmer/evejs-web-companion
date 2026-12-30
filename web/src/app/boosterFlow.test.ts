import test from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

const pilot = 140000001, station = 60008494, ship = 1990000004;
const item = { itemID: 3300000004, typeID: 28674, groupID: 303, categoryID: 20, quantity: 4, singleton: false, flagID: 4 };
const other = { ...item, itemID: 3300000005, typeID: 15457 };
const dose = (typeID: number, slot: number) => [typeID, { type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: [
  ["boosterTypeID", typeID], ["boosterSlot", { type: "real", value: slot }],
  ["boosterDuration", { type: "long", value: 60000 }],
  ["expiryTime", { type: "long", value: String(116444736000000000n + BigInt(Date.now() + 60000) * 10000n) }],
] } }];
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

async function online() {
  const store = createClientStore();
  const writes: Record<string, unknown>[] = [];
  const state = { entries: [] as unknown[], reads: 0, refuse: 0, hold: null as Promise<void> | null };
  const fetch = (async (input: unknown, init?: { body?: string }) => {
    const path = String(input), body = JSON.parse(init?.body ?? "{}");
    const json = (payload: unknown, status = 200) => ({ ok: status === 200, status, async json() { return payload; } });
    if (path === "/api/bridge/select") return json({ ok: true, character: {
      characterID: pilot, characterName: "Test Pilot", stationID: station, structureID: null, solarSystemID: 30002187, corporationID: 1000044,
    } });
    if (path === "/api/types/dogma")
      return json({ ok: true, attributes: { [item.typeID]: { 1087: 2 }, [other.typeID]: { 1087: 1 } } });
    if (path === "/api/bridge/call") {
      let result: unknown = null;
      if (body.method === "GetBoosters") {
        assert.equal(body.service, "skillHandler");
        assert.deepEqual(body.args, []);
        state.reads++;
        result = { type: "dict", entries: [...state.entries] };
        if (state.hold) await state.hold;
      }
      if (body.method === "UseBooster") {
        writes.push(body);
        if (body.args[0] === state.refuse) return json({ ok: false, error: "DOSE_REJECTED", message: "Dose refused." }, 409);
        state.entries.push(body.args[0] === item.itemID ? dose(item.typeID, 2) : dose(other.typeID, 1));
      }
      return json({ ok: true, method: body.method, service: body.service, result, notifications: [] });
    }
    return json({ ok: true });
  }) as unknown as typeof globalThis.fetch;
  const live: { onmessage: ((event: { data: string }) => void) | null; onopen: (() => void) | null;
    onerror: (() => void) | null; close(): void } = { onmessage: null, onopen: null, onerror: null, close() {} };
  const flow = createAppFlow(store, { fetch, eventSource: () => live, gamePortStreamOnly: true });
  await flow.selectCharacter(pilot);
  await settle();
  live.onopen?.();
  let sequence = 0;
  const notice = async () => {
    live.onmessage?.({ data: JSON.stringify({ source: "game-port", apiVersion: 1, type: "event",
      cursor: { epoch: "local", sequence: ++sequence },
      event: { kind: "notification", notification: { kind: "client", service: null,
        method: "OnServerBoostersChanged", args: [], kwargs: null } } }) });
    await settle();
  };
  const dockedRows = (rows = [item, other]) => store.apply({ type: "inventory/loaded", stationID: station, activeShipID: ship,
    hangar: { rows, capacity: null, error: null }, cargo: { rows: [], capacity: null, error: null } });
  const board = (shipID: number, docked: boolean) => store.apply({ type: "flight/status", status: {
    docked, inSpace: !docked, stationID: docked ? station : null, shipID, structureID: null,
    shipIsCapsule: false, shipMode: null, solarSystemID: 30002187, shipSpeedFraction: null, shipTypeID: 601,
  } });
  board(ship, true);
  dockedRows();
  return { store, flow, state, writes, notice, board, dockedRows };
}

test("a menu click uses a single dose, refreshes the occupied slot and refuses a second click", async () => {
  const { flow, writes } = await online();
  const run = await flow.boosterAction([item], "itemHangar");
  assert.ok(run);
  assert.equal(writes.length, 0);
  assert.equal(flow.augmentationUsed.get(), null);
  await Promise.all([run(), run()]);
  assert.equal(writes.length, 1);
  assert.deepEqual(flow.augmentationUsed.get(), { kind: "booster", typeID: item.typeID, slot: 2 });
  const { service, method, args, kwargs, pilot: selected, confirm } = writes[0]!;
  assert.deepEqual([service, method, args, kwargs, selected, confirm], ["dogmaIM", "UseBooster", [item.itemID, station], null, true, true]);
  assert.deepEqual(flow.activeBoosters.get()?.map(row => row.slot), [2]);
  assert.equal(await flow.boosterAction([item], "itemHangar"), null);
  await flow.logout();
  assert.equal(flow.activeBoosters.get(), null);
});

test("a ship change, a moved stack or a newly occupied slot cancels a stale selection", async () => {
  const { flow, state, board, dockedRows, writes } = await online();
  const before = await flow.boosterAction([item], "itemHangar");
  assert.ok(before);
  board(ship + 1, true);
  await before();
  const moved = await flow.boosterAction([item], "itemHangar");
  assert.ok(moved);
  dockedRows([]);
  await assert.rejects(moved(), /slots again/);
  dockedRows();
  const occupied = await flow.boosterAction([item], "itemHangar");
  assert.ok(occupied);
  state.entries.push(dose(777, 2));
  await assert.rejects(occupied(), /slots again/);
  assert.deepEqual(writes, []);
  assert.equal(flow.augmentationUsed.get(), null);
});

test("in flight only the current cargo hold can supply the dose", async () => {
  const { store, flow, board, writes } = await online();
  board(ship, false);
  assert.equal(await flow.boosterAction([item], "itemHangar"), null);
  assert.equal(await flow.boosterAction([item], "cargo"), null);
  store.apply({ type: "mining/holds", holds: [{ key: "cargo", label: "Cargo", capacity: null, items: [item], present: true, error: null }] });
  const run = await flow.boosterAction([item], "cargo");
  assert.ok(run);
  await run();
  assert.deepEqual(writes.map(order => order.args), [[item.itemID, ship]]);
});

test("a refused second dose still shows the committed one", async () => {
  const { flow, state, writes } = await online();
  state.refuse = other.itemID;
  const run = await flow.boosterAction([item, other], "itemHangar");
  assert.ok(run);
  await assert.rejects(run(), /refused/);
  assert.equal(writes.length, 2);
  assert.deepEqual(flow.augmentationUsed.get(), { kind: "booster", typeID: item.typeID, slot: 2 });
  assert.deepEqual(flow.activeBoosters.get()?.map(row => row.typeID), [item.typeID]);
});

test("an initial HUD read cannot put an expired dose back after the game port sends a change", async () => {
  const { flow, state, notice } = await online();
  let unblock!: () => void;
  state.entries.push(dose(item.typeID, 2));
  state.hold = new Promise<void>(resolve => { unblock = resolve; });
  const first = flow.loadActiveBoosters();
  await settle();
  state.hold = null;
  state.entries = [];
  await notice();
  assert.deepEqual(flow.activeBoosters.get(), []);
  unblock();
  await first;
  await flow.loadActiveBoosters();
  assert.deepEqual(flow.activeBoosters.get(), []);
  assert.equal(state.reads, 2);
  assert.equal(flow.augmentationUsed.get(), null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createClientStore } from "../store/clientStore.ts";
import { itemChanged, markItemSeen, markPlaceSeen, marketItemReceived, reconcileBadges, trackStorage, unseenItems } from "./inventoryBadging.ts";

const pilot = 140000001, wing = 140000002, local = 60008494, remote = 60002569;
const station = (id: number, characterID = pilot) => ({ kind: "station" as const, id, characterID });
const long = (n: number) => ({ type: "long", value: String(n) });
const delivery = (id: number, type = 603, location = remote) => [long(id), type, 4, long(location)];
type MarketFlow = Parameters<typeof marketItemReceived>[3];

function world(t: test.TestContext) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const saved = new Map<string, string>();
  const calls: number[] = [];
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  } });
  t.after(() => {
    trackStorage(null);
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  trackStorage(station(local));
  const flow = {
    async typeFacts(ids: readonly number[]) {
      calls.push(...ids);
      return new Map(ids.map(id => [id, id === 777 ? null : { categoryID: id === 603 ? 6 : 4 }]));
    },
    async structureInfo(location: number) {
      return location === 1030000000000 ? { solarSystemID: 30002187, typeID: 35835, ownerID: 98000001 } : null;
    },
  } as MarketFlow;
  return { flow, saved, calls };
}

test("a remote market delivery appears in the right hangar on arrival and belongs to one pilot", async t => {
  const { flow } = world(t);
  for (const args of [delivery(101), delivery(102, 34), delivery(101)]) await marketItemReceived(args, pilot, local, flow);
  assert.deepEqual(get(unseenItems), []);
  trackStorage(station(remote, wing));
  assert.deepEqual(get(unseenItems), []);
  trackStorage(station(remote));
  assert.deepEqual(get(unseenItems), [{ itemID: 101, place: "StationShips" }, { itemID: 102, place: "StationItems" }]);
  markItemSeen(101);
  trackStorage(null);
  trackStorage(station(remote));
  assert.deepEqual(get(unseenItems), [{ itemID: 102, place: "StationItems" }]);
  markPlaceSeen("StationItems");
  assert.deepEqual(get(unseenItems), []);
});

test("local item changes accept wrapped item and station IDs without an extra receipt alert", async t => {
  const { flow, calls } = world(t);
  const row = { type: "packedrow", fields: { itemID: long(103), ownerID: pilot, locationID: long(local),
    flagID: 4, categoryID: 6, groupID: 25, quantity: 1 } };
  const change = { type: "dict", entries: [[3, long(0)]] };
  itemChanged(row, change, true, pilot);
  await marketItemReceived(delivery(103, 603, local), pilot, local, flow);
  assert.deepEqual(get(unseenItems), []);
  assert.deepEqual(calls, []);
  itemChanged(row, change, false, pilot);
  assert.deepEqual(get(unseenItems), [{ itemID: 103, place: "StationShips" }]);
  itemChanged({ ...row, fields: { ...row.fields, ownerID: wing } }, change, false, pilot);
  assert.deepEqual(get(unseenItems), []);
});

test("only verified, non-PLEX remote hangar receipts reach the type lookup", async t => {
  const { flow, calls, saved } = world(t);
  for (const args of [delivery(111, 44992), [111, 34, 5, remote], delivery(111, 34, 30002187),
    delivery(111, 34, 1030000000001), [], [0, 34, 4, remote], [Number.MAX_SAFE_INTEGER + 1, 34, 4, remote],
    [...delivery(111), 1]]) {
    await marketItemReceived(args, pilot, local, flow);
  }
  assert.deepEqual(calls, []);
  await marketItemReceived(delivery(114, 777), pilot, local, flow);
  assert.equal(saved.size, 0);
  await marketItemReceived(delivery(115, 34, 1030000000000), pilot, null, flow);
  trackStorage(station(1030000000000));
  assert.deepEqual(get(unseenItems), [{ itemID: 115, place: "StationItems" }]);
});

test("prune restored badges only after a successful local read and retain newer deliveries", async t => {
  const { flow } = world(t);
  await marketItemReceived(delivery(120), pilot, local, flow);
  await marketItemReceived(delivery(121), pilot, local, flow);
  trackStorage(station(remote));
  const empty = createClientStore().inventory.get();
  const inventory = (stationID: number, error: string | null) => ({
    ...empty, loaded: true, stationID, hangar: { ...empty.hangar, rows: [
      { itemID: 120, typeID: 603, groupID: 25, categoryID: 6, flagID: 4, quantity: 1, singleton: false, volume: 2500 },
    ], error },
  });
  reconcileBadges(inventory(local, null));
  reconcileBadges(inventory(remote, "read error"));
  assert.equal(get(unseenItems).length, 2);
  await marketItemReceived(delivery(122), pilot, local, flow);
  reconcileBadges(inventory(remote, null));
  assert.deepEqual(get(unseenItems).map(u => u.itemID), [120, 122]);
});

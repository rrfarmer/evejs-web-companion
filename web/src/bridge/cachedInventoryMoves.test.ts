import { test } from "node:test";
import assert from "node:assert/strict";
import { createCachedInventoryMoves, lockedItemEntries } from "./cachedInventoryMoves.ts";
import { type JsonValue, readRowField } from "./wire.ts";

const row = (id: JsonValue) => ({ type: "packedrow", fields: { typeID: 2454, itemID: id } });
const indexed = (dict: JsonValue[] = [], key = "itemID") => ({
  type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CIndexedRowset" }],
    { type: "dict", entries: [["header", {}], ["columnName", key]] }], list: [], dict,
});
const id = 1990000515;
const hull = 1990000000;
const location = 60008494;
function fixture(locks: () => JsonValue, onWrite = () => {}) {
  const writes: string[] = [];
  const requests: string[] = [];
  const moves = createCachedInventoryMoves(() => ({
    activeShipID: hull, dockedAt: location, structureID: null, now: () => 42, corporationRole: 0n,
    isCorporationOwner: async () => false, blankLockValues: async () => null, current() {},
    ask: async (service, method) => {
      requests.push(service + "." + method);
      if (method === "GetItemsByLocation") return locks();
      if (method === "GetSelfInvItem") return row(hull);
      throw new Error("Unexpected method " + method);
    },
    act: async (service, method) => { onWrite(); writes.push(service + "." + method); return null; },
  }));
  const move = () => moves.act("invbroker", "Add", [id, location], { flag: 87, qty: 1 }, hull);
  return { moves, move, writes, requests };
}

test("package assembly sees a local inventory lock only while its move is pending", async () => {
  const f = fixture(() => indexed(), () => {
    assert.equal(f.moves.locallyLocked(id), true);
    assert.equal(f.moves.locallyLocked(id + 1), false);
  });
  await f.move();
  assert.equal(f.moves.locallyLocked(id), false);
  assert.deepEqual(f.writes, ["invbroker.Add"]);
});

test("a headed empty lock rowset permits a move and a later lock notification stops the next one", async () => {
  let current = indexed();
  const f = fixture(() => current);
  await f.move();
  assert.deepEqual(f.requests, ["itemLocking.GetItemsByLocation", "invbroker.GetSelfInvItem"]);
  assert.deepEqual(f.writes, ["invbroker.Add"]);
  const key = { type: "long", value: String(id) };
  current = indexed([[key, row(id)]]);
  f.moves.invalidate(location);
  await assert.rejects(f.move, /CrpItemIsLocked/);
  assert.deepEqual(f.writes, ["invbroker.Add"]);
  assert.equal(readRowField(lockedItemEntries(current)[0]![1], "typeID"), 2454);
});

test("invalid indexes and malformed locks fail closed before inventory writes", async () => {
  const invalid: JsonValue[] = [
    indexed([], "stationID"), indexed([[id, row(id + 1)]]), indexed([[id, {}]]), indexed([[false, row(false)]]),
    { ...indexed(), list: [row(id)] }, { ...indexed(), header: [] }, { type: "dict", entries: [[2 ** 54, row(id)]] },
    { type: "list", items: [] }, null,
  ];
  for (const response of invalid) {
    const f = fixture(() => response);
    await assert.rejects(f.move, /locked-item/);
    assert.deepEqual(f.writes, []);
  }
});

test("ordinary dictionaries retain their exact lock keys", async () => {
  const f = fixture(() => ({ type: "dict", entries: [[id, {}]] }));
  await assert.rejects(f.move, /CrpItemIsLocked/);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(lockedItemEntries({ type: "dict", entries: [] }), []);
});

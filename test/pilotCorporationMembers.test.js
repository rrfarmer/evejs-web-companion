"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { wireToBridgeJson } = require("../src/gamePort/bridgeJson");
const { corporationMemberIDsOf, createPilotCorporationMembers } = require("../src/gamePort/pilotCorporationMembers");

const rowset = (...list) => ({
  type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], { type: "dict", entries: [] }], list,
});
const row = ownerID => ({ type: "packedrow", fields: { ownerID, ownerName: "Local pilot" } });

test("GetEveOwners retains the IDs in the native rowset, including in a non-leading column", () => {
  const value = wireToBridgeJson(rowset(row(140000001n), {
    type: "packedrow", columns: [[Buffer.from("typeID"), 3], [Buffer.from("ownerID"), 20]], values: [1373, 140000002n],
  }));
  assert.deepEqual(corporationMemberIDsOf(value), [140000001, 140000002]);
  assert.deepEqual(corporationMemberIDsOf(wireToBridgeJson(rowset())), []);
  assert.throws(() => corporationMemberIDsOf({ ...rowset(), header: [] }), /rowset or list/);
  assert.throws(() => corporationMemberIDsOf(rowset(row(null))), /owner ID/);
  assert.deepEqual(corporationMemberIDsOf({ type: "list", items: [{
    type: "object", name: "util.Row", args: { type: "dict", entries: [["header", ["ownerID"]], ["line", [45]]] },
  }] }), [45]);
});

test("a failed corporation prime retries, a successful prime tracks changes and clearing discards it", async () => {
  const members = createPilotCorporationMembers();
  let asks = 0;
  const read = () => members.read(async () => ++asks === 1 ? null : rowset(row(40 + asks)), () => {});
  await assert.rejects(read(), /rowset/);
  const ids = await read();
  assert.deepEqual(ids, [42]);
  ids.push(999);
  members.feed({ method: "OnCorporationMemberChanged", args: [55, 43,
    { type: "dict", entries: [["corporationID", [20, 55]]] }] }, 55);
  assert.deepEqual(await read(), [42, 43]);
  assert.equal(asks, 2);
  members.clear();
  assert.deepEqual(await read(), [43]);
});

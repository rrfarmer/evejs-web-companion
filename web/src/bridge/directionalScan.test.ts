import test from "node:test";
import assert from "node:assert/strict";
import { dscanRows } from "./directionalScan.ts";

const list = (...items: unknown[]) => ({ type: "list", items });
const rowset = (headers: string[], ...rows: unknown[]) => ({
  type: "object", name: "eve.common.script.sys.rowset.Rowset",
  args: { type: "dict", entries: [["header", list(...headers)], ["RowClass", { type: "token", value: "carbon.common.script.sys.row.Row" }], ["lines", list(...rows)]] },
});
const drone = { id: 1990000515, groupID: 100, typeID: 2454 };

test("ConeScan decodes the game port's Rowset before filtering overview groups", () => {
  const reply = rowset(["id", "groupID", "typeID"], [40139383, 6, 45037], [drone.id, 100, 2454]);
  assert.deepEqual(dscanRows(reply), [{ id: 40139383, groupID: 6, typeID: 45037 }, drone]);
  assert.deepEqual(dscanRows(rowset(["typeID", "id", "groupID"], list(2454, { type: "long", value: String(drone.id) }, 100))), [drone]);
});

test("directional scan still accepts lists of plain and named records", () => {
  assert.deepEqual(dscanRows([drone]), [drone]);
  const named = { type: "object", name: "util.KeyVal", args: { type: "dict", entries: Object.entries(drone) } };
  assert.deepEqual(dscanRows(list(named)), [drone]);
});

test("empty and malformed scans produce no selectable contacts", () => {
  for (const sample of [null, [], rowset(["id", "groupID", "typeID"]), rowset(["typeID"], [2454]), list(null, {}, { id: 1 }), { items: 42 }]) {
    assert.deepEqual(dscanRows(sample), []);
  }
});

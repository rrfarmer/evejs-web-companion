import assert from "node:assert/strict";
import test from "node:test";
import { decodeJumpClones, decodeShipClones } from "./jumpClones.ts";
import type { JsonValue } from "./wire.ts";

const rows = (...entries: JsonValue[]): JsonValue => ({
  type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], {}],
  list: entries.map(fields => ({ type: "packedrow", fields })),
});
const roster = (clones: JsonValue, implants: JsonValue = null): JsonValue => ({
  type: "object", name: "utillib.KeyVal",
  args: { type: "dict", entries: [["clones", clones], ["implants", implants], ["timeLastJump", null]] },
});
const installed = { jumpCloneID: 142, ownerID: 140000001, locationID: 1990000516 };

test("a fresh jump clone roster may return None for implants, never for clones", () => {
  assert.deepEqual(decodeJumpClones(roster(rows())), { clones: [], lastJumpMs: null });
  assert.throws(() => decodeJumpClones(roster(null)), /roster/);
  assert.throws(() => decodeJumpClones(null), /roster/);
  assert.throws(() => decodeJumpClones(roster(rows(), 0)), /roster/);
});

test("packed clone and implant rows join by clone ID with Unicode names and unnamed clones", () => {
  const state = roster(rows({ ...installed, cloneName: { type: "wstring", value: "São" } },
    { ...installed, jumpCloneID: 143, locationID: 60008494, cloneName: null }),
    rows({ jumpCloneID: 143, typeID: 10212 }, { jumpCloneID: 143, typeID: 10213 }));
  assert.deepEqual(decodeJumpClones(state).clones, [
    { id: 142, locationID: 1990000516, name: "São", implants: [] },
    { id: 143, locationID: 60008494, name: "", implants: [10212, 10213] },
  ]);
});

test("a ship clone roster must belong to the current ship and identify every owner", () => {
  assert.deepEqual(decodeShipClones(rows(installed), installed.locationID), [{ id: 142, ownerID: 140000001 }]);
  assert.throws(() => decodeShipClones(rows(installed), 42), /active ship/);
  assert.throws(() => decodeShipClones(rows({ ...installed, ownerID: null }), installed.locationID), /active ship/);
  assert.throws(() => decodeShipClones(null, installed.locationID), /roster/);
});

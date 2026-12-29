import test from "node:test";
import assert from "node:assert/strict";
import { readCorporationBills } from "./corporationBills.ts";
import type { Ask } from "./ask.ts";
import type { JsonValue } from "./wire.ts";

const corporation = 98000001;
const alliance = 99000001;
const due = 134456207559370000n;
const columns = [
  ["billID", 3], ["billTypeID", 2], ["debtorID", 3], ["creditorID", 3], ["amount", 6],
  ["dueDateTime", 64], ["interest", 2], ["externalID", 20], ["paid", 17], ["externalID2", 20],
];

function officeBill(billID: number, debtorID: number): JsonValue {
  return {
    type: "packedrow", columns,
    header: { type: "objectex1", header: [{ type: "token", value: "blue.DBRowDescriptor" }, [columns]], list: [], dict: [] },
    fields: {
      billID, billTypeID: 2, debtorID, creditorID: 1000086, amount: { type: "real", value: 10000000.25 },
      dueDateTime: { type: "long", value: String(due) }, interest: 0, externalID: 27, paid: 0, externalID2: 60008494,
    },
  };
}

function bills(...list: JsonValue[]): JsonValue {
  return {
    type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }],
      { type: "dict", entries: [] }], list, dict: [],
  };
}

test("office bills preserve currency, due time and location, and split automatic payments by owner", async () => {
  const ask: Ask = async (service, method) => {
    if (service === "allianceRegistry" && method === "GetBills") return bills(officeBill(42, alliance));
    if (service === "billMgr" && method === "GetCorporationBills") return bills(officeBill(41, corporation));
    if (service === "billMgr" && method === "GetAutomaticPaySettings") {
      return { type: "dict", entries: [[alliance, { type: "dict", entries: [["divisionID", 1000], [2, true]] }]] };
    }
    throw new Error(method);
  };
  assert.deepEqual(await readCorporationBills(ask, "payable", alliance), [{
    id: 41, typeID: 2, amount: 10000000.25, interest: 0, debtorID: corporation, creditorID: 1000086,
    due, externalID: 27, locationID: 60008494, paid: false,
  }]);
  assert.deepEqual((await readCorporationBills(ask, "automatic", alliance)).map(row => row.id), [42]);
});

test("empty receivable CRowsets do not trigger automatic payment reads or a wallet error", async () => {
  const calls: string[] = [];
  const result = await readCorporationBills(async (service, method) => {
    calls.push(service + "." + method);
    return bills();
  }, "receivable", alliance);
  assert.deepEqual(result, []);
  assert.deepEqual(calls, ["billMgr.GetCorporationBillsReceivable", "allianceRegistry.GetBillsReceivable"]);
  await assert.rejects(readCorporationBills(async () => ({ type: "dict", entries: [] }), "receivable", null), /could not be read/);
});

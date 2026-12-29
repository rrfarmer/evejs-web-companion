import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeAllianceInfo, decodeRankedAlliances } from "./allianceInfo.ts";
import { personalRecipients } from "./evermarkMembership.ts";
import { decodeConcordLpRates, maximumConcordExchange } from "./concordLp.ts";
import type { Ask } from "./ask.ts";

const member = { characterID: 140000001, corporationID: 98000001, allianceID: 99000001 };
const now = 1798510130000;
const eligible = BigInt(now) * 10000n + 116444736000000000n - 30n * 864000000000n;
const executor = 98000002;
function alliance(executorCorpID = executor) {
  return { type: "packedrow", fields: { allianceID: member.allianceID, executorCorpID, memberCount: 21,
    allianceName: "Local alliance", allowWar: true, dictatorial: false, startDate: { type: "long", value: String(eligible) } } };
}

test("native alliance identity and ranked rows preserve membership, boolean flags and FILETIMEs", () => {
  const row = alliance();
  const info = decodeAllianceInfo(row);
  assert.equal(info?.executorCorpID, executor);
  assert.equal(info?.startDate, String(eligible));
  assert.equal(info?.allowWar, true);
  assert.equal(info?.dictatorial, false);
  const ranked = decodeRankedAlliances({ type: "objectex2",
    header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], { type: "dict", entries: [] }],
    list: [row], dict: [] });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0]?.memberCount, 21);
  assert.equal(ranked[0]?.allianceName, "Local alliance");
});

function fixture({ start = eligible, corporationID = member.corporationID, days = 30, executorDays = 30, executorID = executor } = {}) {
  const calls: string[] = [];
  const ask: Ask = async (service, method, args) => {
    calls.push(service + "." + method);
    if (method === "GetPrivateInfoOnCorpChange") {
      assert.deepEqual(args, [member.characterID]);
      return { type: "object", name: "utillib.KeyVal", args: { type: "dict",
        entries: [["corporationID", corporationID], ["corporationDateTime", { type: "long", value: String(start) }]] } };
    }
    if (method === "GetDaysInAlliance") {
      assert.equal(args[0], member.allianceID);
      return args[1] === member.corporationID ? days : executorDays;
    }
    if (method === "GetAlliancePublicInfo") return alliance(executorID);
    throw Error("unexpected call");
  };
  return { ask, calls };
}

test("a pilot in an NPC corporation, the wrong corporation or one tick short gets no recipients", async () => {
  for (const { pilot, data } of [
    { pilot: { ...member, corporationID: 1000002 }, data: fixture({ corporationID: 1000002 }) },
    { pilot: member, data: fixture({ start: eligible + 1n }) },
    { pilot: member, data: fixture({ corporationID: 98009999 }) },
    { pilot: member, data: fixture({ start: 0n }) },
  ]) {
    assert.deepEqual(await personalRecipients(data.ask, pilot, now), { minimumDays: 30, recipients: [] });
    assert.deepEqual(data.calls, ["charMgr.GetPrivateInfoOnCorpChange"]);
  }
});

test("on day 30, include the pilot's corporation and only an eligible, distinct executor", async () => {
  const data = fixture();
  assert.deepEqual((await personalRecipients(data.ask, member, now)).recipients, [member.corporationID, executor]);
  assert.deepEqual(data.calls, ["charMgr.GetPrivateInfoOnCorpChange", "allianceRegistry.GetDaysInAlliance",
    "allianceRegistry.GetAlliancePublicInfo", "allianceRegistry.GetDaysInAlliance"]);
  for (const config of [{ days: 29 }, { executorDays: 29 }, { executorID: member.corporationID }]) {
    assert.deepEqual((await personalRecipients(fixture(config).ask, member, now)).recipients, [member.corporationID]);
  }
  assert.deepEqual((await personalRecipients(fixture().ask, { ...member, allianceID: null }, now)).recipients, [member.corporationID]);
});

test("local CONCORD rates cannot overdraw or exceed the receiving balance limit", () => {
  const table = decodeConcordLpRates([[1000002, Math.fround(0.8)], [null, 3], [4, 0], [5, Infinity], true]);
  assert.equal(table.size, 1);
  assert.equal(maximumConcordExchange(99, 0, table.get(1000002)!), 79);
  assert.equal(maximumConcordExchange(99, 2147483646, table.get(1000002)!), 1);
  assert.throws(() => decodeConcordLpRates(null));
});

import test from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

const pilot = 140000001, corporationList = 1099609627777;
const long = (id: number | string) => ({ type: "long", value: String(id) });
const rows = (...members: object[]) => ({
  type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }]],
  list: members.map(fields => ({ type: "packedrow", fields })), dict: [],
});
const members = rows({ memberID: long(pilot), membershipType: 2 }, { memberID: long(0), membershipType: 0 });

function access(reply: (method: string) => unknown) {
  const calls: { service: string; method: string; args: unknown[] }[] = [];
  const flow = createAppFlow(createClientStore(), { livePush: false, fetch: (async (_input, init) => {
    const call = JSON.parse(String(init?.body ?? "{}"));
    calls.push(call);
    return new Response(JSON.stringify({ ok: true, service: call.service, method: call.method, result: reply(call.method), notifications: [] }), { status: 200 });
  }) as typeof fetch });
  return { flow, calls };
}

test("ownerGroupManager.Create returns the new ID and invalidates the pilot's lists once", async () => {
  for (const result of [7, long(7)]) {
    const { flow, calls } = access(() => result);
    const before = flow.accessGroupsChanged.get();
    assert.equal(await flow.createAccessGroup("Practice", "Gunners"), 7);
    assert.equal(flow.accessGroupsChanged.get(), before + 1);
    assert.deepEqual(calls.map(c => [c.service, c.method, c.args]), [["ownerGroupManager", "Create", ["Practice", "Gunners"]]]);
  }
  for (const bad of [0, -1, 1.2, null, long("9007199254740999"), { groupID: 10 }]) {
    const { flow } = access(() => bad);
    const before = flow.accessGroupsChanged.get();
    await assert.rejects(flow.createAccessGroup("Practice", ""), /access list/);
    assert.equal(flow.accessGroupsChanged.get(), before);
  }
});

test("single and batch member rowsets include Everyone and use long corporation list IDs", async () => {
  const { flow } = access(method => method === "GetMembers" ? members :
    { type: "dict", entries: [[long(corporationList), members], [7, rows()], [91, members]] });
  const expected = [{ memberID: pilot, membershipType: 2 }, { memberID: 0, membershipType: 0 }];
  assert.deepEqual(await flow.readAccessGroupMembers(corporationList), expected);
  const groups = await flow.readAccessGroupMembersMany([corporationList, 7]);
  assert.deepEqual(groups.get(corporationList), expected);
  assert.deepEqual(groups.get(7), []);
  assert.equal(groups.has(91), false);
});

test("group logs preserve membership, text and file times from packed rows", async () => {
  const { flow } = access(() => rows({ actionID: 2, characterID: long(pilot), ownerID: long(0),
    logDate: long("133444736000000000"), oldMembershipType: 0, newMembershipType: 3, oldText: null, newText: null },
    { actionID: 1, characterID: long(pilot), ownerID: null, logDate: long("133444736010000000"), oldText: "A", newText: "B" }));
  assert.deepEqual(await flow.readAccessGroupAudit(7), [
    { actionID: 2, characterID: pilot, ownerID: 0, dateMs: 1700000000000, oldMembershipType: 0, newMembershipType: 3, oldText: null, newText: null },
    { actionID: 1, characterID: pilot, ownerID: null, dateMs: 1700000001000, oldMembershipType: null, newMembershipType: null, oldText: "A", newText: "B" },
  ]);
});

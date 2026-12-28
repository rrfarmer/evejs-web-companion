"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { retailForm } = require("../src/gamePort/retailCalls");

test("bounty proxy takes a set of owners and a separate list of kill right targets", () => {
  const owners = { type: "list", items: [42, 48, 42] };
  const characters = { type: "list", items: [21, 31] };
  for (const [method, args] of [["GetBounties", [owners]], ["GetBountiesAndKillRights", [owners, characters]]]) {
    const form = retailForm("bountyProxy", method, args, null);
    assert.equal(form.proxy, true);
    assert.equal(form.status, "reshaped");
    const [set, targets] = form.args;
    assert.equal(set.type, "objectex1");
    assert.equal(set.header[0].value.toString(), "__builtin__.set");
    assert.deepEqual([...set.header[1][0].items].sort(), [42, 48]);
    assert.equal(targets, args[1]);
    assert.deepEqual(owners.items, [42, 48, 42]);
  }
  assert.equal(retailForm("bountyProxy", "GetBounties", [[false]], null).status, "differs");
});

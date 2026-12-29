"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { retailForm } = require("../src/gamePort/retailCalls");

test("the in-bay damage query sends a nonempty set over the bound Dogma connection", () => {
  const form = args => retailForm("dogmaIM", "GetLayerDamageValuesByItems", args, null);
  for (const ids of [[32, 61, 32], { type: "list", items: [61, 32] }]) {
    const reply = form([ids]);
    assert.equal(reply.status, "reshaped");
    const [set] = reply.args;
    assert.equal(set.type, "objectex1");
    assert.equal(set.header[0].value.toString(), "__builtin__.set");
    assert.deepEqual([...set.header[1][0].items].sort(), [32, 61]);
    assert.equal(reply.kwargs, null);
  }
  for (const ids of [[], [[]], [[0]], [[true]], [[-1]], [[1], [2]]]) {
    assert.equal(form(ids).status, "differs");
  }
});

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Use the same local JSONL export as the flight client. The route tests use injected data.
process.env.EVE_LOCAL_FLIGHT = "1";
const config = require("../src/config");
const staticData = require("../src/staticData");
const withExport = { skip: fs.existsSync(path.join(config.sdeDir, "types.jsonl")) ? false : "Local flight export unavailable" };

test("staticData.resolveNames batch-resolves across kinds and dedupes", withExport, () => {
  const result = staticData.resolveNames({
    items: [
      { kind: "type", id: 34 },
      { kind: "type", id: 34 }, // duplicate → resolved once
      { kind: "station", id: 60003760 },
      { kind: "system", id: 30000142 },
      { kind: "corporation", id: 1000044 },
      { kind: "faction", id: 500001 },
      { kind: "character", id: 140000001 },
      { kind: "category", id: 6 },
      { kind: "owner", id: 1000044 },
    ],
  });
  assert.equal(result.names["type:34"], "Tritanium");
  assert.equal(result.names["station:60003760"], "Jita IV - Moon 4 - Caldari Navy Assembly Plant");
  assert.equal(result.names["system:30000142"], "Jita");
  assert.equal(result.names["corporation:1000044"], "School of Applied Knowledge");
  assert.equal(result.names["faction:500001"], "Caldari State");
  // Pilot identities come from the active world and never from the reference export.
  assert.equal(result.names["character:140000001"], null);
  assert.equal(result.names["category:6"], "Ship");
  // The `owner` kind resolves an unknown-entity-type id (corp here) by trying
  // corp/faction/character/alliance in turn.
  assert.equal(result.names["owner:1000044"], "School of Applied Knowledge");
});

test("staticData.resolveNames resolves an agent's name from its ownerName", withExport, () => {
  const agents = staticData.getAgentsByID();
  const [agentID, agent] = agents.entries().next().value;
  const result = staticData.resolveNames({ items: [{ kind: "agent", id: agentID }] });
  assert.equal(result.names[`agent:${agentID}`], String(agent.ownerName));
});

test("staticData.resolveNames reports a definitive null for an unknown id", withExport, () => {
  const result = staticData.resolveNames({
    items: [
      { kind: "type", id: 999999999 },
      { kind: "character", id: 999999999 },
      { kind: "corporation", id: 999999999 },
    ],
  });
  // The key is present (so the client caches the outcome) but the value is null.
  assert.equal(Object.prototype.hasOwnProperty.call(result.names, "type:999999999"), true);
  assert.equal(result.names["type:999999999"], null);
  assert.equal(result.names["character:999999999"], null);
  assert.equal(result.names["corporation:999999999"], null);
});

test("staticData.resolveNames caps an oversized batch", withExport, () => {
  const items = [];
  for (let i = 0; i < 600; i++) {
    items.push({ kind: "type", id: 34 + i });
  }
  const result = staticData.resolveNames({ items });
  assert.equal(result.capped, true);
  assert.equal(result.limit, 500);
  // At most the cap of distinct keys were resolved.
  assert.ok(Object.keys(result.names).length <= 500);
});

test("the flight service never opens the legacy scanner name packs", async (t) => {
  const { once } = require("node:events");
  const { createApp } = require("../src/server");
  const pilot = { username: "pilot", accountID: 7, sessionID: "flight-test" };
  const app = createApp({
    eveStore: { getAccount: async () => pilot },
    eveGatewayClient: {},
    webAuth: { verifySessionToken: () => pilot, countConfiguredUsers: () => 1 },
    get serverSiteNames() { throw new Error("the offline profile opened the pack reader"); },
  });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/site-names`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messageIDs: [456] }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, available: false, names: {} });
});

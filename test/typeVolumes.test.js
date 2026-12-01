"use strict";

// A type's volume, as static reference data: GET /api/types/volumes.
//
// WHY IT EXISTS: a retail client has every type's volume in its own static data, and shows it beside whatever
// lists items. The page has no such data: the BFF's routes that list items have sent each type's volume beside
// the server's answer (`volumes`). Where the page asks the server itself (what is at a station of the pilot's
// things, since 2026-10-11), it asks the volumes here, once for a type, as it asks a type's cycle time
// (/api/types/cycle-times). No gateway call, no live session: this cannot vary by player.
//
// The route is read against an injected staticData.

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("events");

const { createApp } = require("../src/server");
const { createSdeBuiltData } = require("../src/clientData/sdeBuiltData");
const { createEffectiveCatalog } = require("../src/effectiveCatalog");
const { loginProgram } = require("./helpers/catalogLogin");

const COOKIE_TOKEN = "raw-signed-login-cookie";
const SESSION_ID = "signed-random-session-id";
const ACCOUNT = { username: "pilot", accountID: 4, role: "0", banned: false };
const ORIGINAL_FETCH = global.fetch;
const activeServers = new Set();
// What the static tables say of a type: a Reaper's 15,800 m³, a stack's fraction of one, a type with a volume of
// nought, one whose volume is no number, and one with no volume said at all.
const FIXTURE_TYPES = { 588: { typeID: 588, volume: 15800 }, 34: { typeID: 34, volume: 0.01 }, 7001: { typeID: 7001, volume: 0 }, 7002: { typeID: 7002, volume: "big" }, 7003: { typeID: 7003 }, 7004: { typeID: 7004, volume: -5 } };

async function startTestServer({ asked = [], staticData, sdeBuiltData, clientConstants, effectiveCatalog } = {}) {
  const app = createApp({
    eveStore: { async getAccount(username) { return username === ACCOUNT.username ? { ...ACCOUNT } : null; } },
    eveGatewayClient: {},
    webAuth: {
      createSessionToken() { return COOKIE_TOKEN; },
      verifySessionToken(token) { return token === COOKIE_TOKEN ? { username: ACCOUNT.username, accountID: ACCOUNT.accountID, sessionID: SESSION_ID } : null; },
      countConfiguredUsers() { return 1; },
    },
    staticData: staticData ?? { getType(typeID) { asked.push(typeID); return FIXTURE_TYPES[typeID] ?? null; } },
    sdeBuiltData: sdeBuiltData ?? createSdeBuiltData({ jsonl: () => new Map() }),
    clientConstants: clientConstants ?? { packagedVolumes: async () => null },
    effectiveCatalog,
    errorLogger() {},
  });
  const server = app.listen(0, "127.0.0.1");
  activeServers.add(server);
  await once(server, "listening");
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, asked };
}

async function getVolumes(baseUrl, query, options = {}) {
  const headers = options.authenticated === false ? {} : { cookie: `evejs_web_poc=${COOKIE_TOKEN}` };
  const response = await ORIGINAL_FETCH(`${baseUrl}/api/types/volumes${query}`, { headers });
  return { response, payload: await response.json() };
}

test.afterEach(async () => {
  const closing = [];
  for (const server of activeServers) {
    activeServers.delete(server);
    closing.push(new Promise((resolve, reject) => { server.close((error) => (error ? reject(error) : resolve())); }));
  }
  await Promise.all(closing);
});

test("GET /api/types/volumes preserves the finite assembled volume and missing packaged fields", async () => {
  const { baseUrl, asked } = await startTestServer();
  const { response, payload } = await getVolumes(baseUrl, "?typeIDs=588,34,588,%207001%20,7002,7003,7004,999,,0,-4,junk,1.5");
  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    ok: true, source: "static-data",
    volumes: { 588: 15800, 34: 0.01, 7001: 0, 7002: null, 7003: null, 7004: -5, 999: null },
    packaged: { 588: null, 34: null, 7001: null, 7002: null, 7003: null, 7004: null, 999: null },
    capped: false, limit: 500,
  });
  // A type is looked up once however often it is named, and what is no type's ID is not looked up at all.
  assert.deepEqual(asked, [588, 34, 7001, 7002, 7003, 7004, 999]);
});

test("GET /api/types/volumes with nothing asked answers nothing", async () => {
  const { baseUrl, asked } = await startTestServer();
  for (const query of ["", "?typeIDs=", "?other=1"]) {
    const { response, payload } = await getVolumes(baseUrl, query);
    assert.deepEqual([response.status, payload.volumes, payload.capped], [200, {}, false], query);
  }
  assert.deepEqual(asked, []);
});

test("GET /api/types/volumes answers no more types than its limit, and says it stopped", async () => {
  const { baseUrl, asked } = await startTestServer();
  const many = Array.from({ length: 503 }, (_, at) => 20000 + at);
  const { response, payload } = await getVolumes(baseUrl, `?typeIDs=${many.join(",")}`);
  assert.equal(response.status, 200);
  assert.deepEqual([Object.keys(payload.volumes).length, payload.capped, payload.limit, asked.length], [500, true, 500, 500]);
  assert.equal(Object.hasOwn(payload.volumes, "20500"), false);
  // As many as the limit is all of them: nothing was left out, and it does not say so.
  const all = await getVolumes(baseUrl, `?typeIDs=${many.slice(0, 500).join(",")}`);
  assert.deepEqual([Object.keys(all.payload.volumes).length, all.payload.capped], [500, false]);
});

test("GET /api/types/volumes says each type is unknown where the static tables cannot be asked at all", async () => {
  const { baseUrl } = await startTestServer({ staticData: {} });
  const { response, payload } = await getVolumes(baseUrl, "?typeIDs=588,34");
  assert.deepEqual([response.status, payload.volumes], [200, { 588: null, 34: null }]);
});

test("GET /api/types/volumes requires the web login session", async () => {
  const { baseUrl, asked } = await startTestServer();
  const { response, payload } = await getVolumes(baseUrl, "?typeIDs=588", { authenticated: false });
  assert.deepEqual([response.status, payload.error, asked], [401, "AUTH_REQUIRED", []]);
});

test("packaged volumes fall back to the SDE and explicit effective catalog records", async () => {
  const modType = 2100000919;
  const unmeasured = 2100000920;
  const effectiveCatalog = createEffectiveCatalog();
  effectiveCatalog.observeLogin(loginProgram({ additions: { itemTypes: [
    { typeID: modType, name: "Fixture hauler", categoryID: 6, groupID: 28, published: true, volume: 42000, packagedVolume: 7600 },
    { typeID: unmeasured, name: "Fixture custom hull", categoryID: 6, groupID: 28, published: true, volume: 45000 },
  ] } }));
  const { baseUrl } = await startTestServer({
    effectiveCatalog,
    staticData: { getType: id => FIXTURE_TYPES[id] ?? effectiveCatalog.getType(id) },
    sdeBuiltData: createSdeBuiltData({ jsonl: file => {
      assert.equal(file, "types.jsonl");
      return new Map([
        [588, { _key: 588, volume: 15800, packagedVolume: 2500 }],
        [34, { _key: 34, volume: 0.01, packagedVolume: 0.01 }],
        [7001, { _key: 7001, volume: 0, packagedVolume: 0 }],
        [7003, { _key: 7003, volume: 100 }],
      ]);
    } }),
  });
  const { response, payload } = await getVolumes(baseUrl, `?typeIDs=588,34,7001,7003,${modType},${unmeasured}`);
  assert.equal(response.status, 200);
  assert.deepEqual(payload.volumes, { 588: 15800, 34: 0.01, 7001: 0, 7003: null, [modType]: 42000, [unmeasured]: 45000 });
  assert.deepEqual(payload.packaged, { 588: 2500, 34: 0.01, 7001: 0, 7003: null, [modType]: 7600, [unmeasured]: null });
});

test("client packaged volumes take precedence over SDE values", async () => {
  const { baseUrl } = await startTestServer({
    clientConstants: { packagedVolumes: async () => ({ byType: new Map([[588, 2400]]), byGroup: new Map() }) },
    sdeBuiltData: createSdeBuiltData({ jsonl: () => new Map([[588, { _key: 588, packagedVolume: 2500 }]]) }),
  });
  const { response, payload } = await getVolumes(baseUrl, "?typeIDs=588,34");
  assert.equal(response.status, 200);
  assert.deepEqual(payload.packaged, { 588: 2400, 34: 0.01 });
});

test("an unavailable SDE leaves assembled volumes readable", async () => {
  const { baseUrl } = await startTestServer({
    sdeBuiltData: createSdeBuiltData({ jsonl: () => { throw Error("The SDE could not be read"); } }),
  });
  const { response, payload } = await getVolumes(baseUrl, "?typeIDs=588");
  assert.equal(response.status, 200);
  assert.equal(payload.volumes[588], 15800);
  assert.equal(payload.packaged[588], null);
});

"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { EventEmitter } = require("node:events");
const { configureLocalFlight, flightHeaders, localImage } = require("../src/localFlight");
const { worldGateway, WORLD_GATEWAY } = require("../src/gamePort/worldGateway");
const { createPublicGateway } = require("../src/gamePort/publicGateway");
const { createFlightTables } = require("../src/clientData/flightTables");
const { overviewFilters, compressionPairs } = require("../scripts/flight-assets");

test("inventory compression includes only pairs present in the local export, sorted by source", () => {
  const data = new Map([[9, { compressedTypeID: 42 }], [4, { compressedTypeID: 8 }],
    [10, { compressedTypeID: 8 }], [1, { compressedTypeID: 2 }]]);
  assert.deepEqual(compressionPairs(data, new Set([1, 2, 4, 8, 9])), [[1, 2], [4, 8]]);
});

test("overview filters combine related groups once, while preserving charge and exclusion rules", () => {
  const defaults = {
    categories: [1, 2], exclude: [4], special: { npc: { combined: [1, 2] } }, charge: 2, bombs: [6],
  };
  const groups = new Map([1, 2, 3, 4, 5, 6].map(id => [id, {
    name: { en: "Group " + id }, categoryID: id < 5 ? 1 : 2,
  }]));
  const categories = new Map([[1, { name: { en: "Ships" } }], [2, { name: { en: "Charges" } }]]);
  assert.deepEqual(overviewFilters(defaults, groups, categories, label => label.toUpperCase()), [
    { category: "Charges", groups: [{ name: "Group 6", groupIDs: [6] }] },
    { category: "NPC", groups: [{ name: "COMBINED", groupIDs: [1, 2] }] },
    { category: "Ships", groups: [{ name: "Group 3", groupIDs: [3] }] },
  ]);
});

test("offline flight ignores old deployment endpoints, tokens and native mode", () => {
  const env = { HOST: "0.0.0.0", PORT: "80", EVE_BACKEND: "evejs", EVEJS_NATIVE_CLIENT: "auto",
    EVEJS_PUBLIC_GATEWAY_URL: "https://example.invalid", EVEJS_GATEWAY_URL: "http://example.invalid",
    EVEJS_GAME_HOST: "example.invalid", EVEJS_XMPP_HOST: "example.invalid", EVEJS_WEB_GATEWAY_TOKEN: "old",
    EVEJS_PILOT_TRANSPORT_OVERRIDES: "1:gateway" };
  env.EVEJS_GAMESTORE_DB = "stale";
  env.EVEJS_ICON_CACHE_DIR = "stale";
  configureLocalFlight(env);
  assert.deepEqual([env.HOST, env.PORT, env.EVE_BACKEND], ["127.0.0.1", "26500", "evesharper"]);
  assert.equal(env.EVEJS_GAME_HOST, env.HOST);
  assert.equal(env.EVEJS_XMPP_HOST, env.HOST);
  assert.equal(env.EVEJS_NATIVE_CLIENT, "off");
  assert.equal(env.EVEJS_PILOT_TRANSPORT, "gameport");
  assert.equal(env.EVEJS_PILOT_TRANSPORT_OVERRIDES, "");
  assert.equal(env.EVEJS_PUBLIC_GATEWAY_URL, WORLD_GATEWAY);
  assert.equal(env.EVEJS_GATEWAY_URL, undefined);
  assert.equal(env.EVEJS_WEB_GATEWAY_TOKEN, undefined);
  assert.equal(env.EVEJS_GAMESTORE_DB, undefined);
  assert.equal(env.EVEJS_ICON_CACHE_DIR, undefined);
});

test("flight page and image relay only allow local origins", () => {
  assert.ok(localImage(new URL("http://127.0.0.1:26001/Character/1_64.jpg")));
  for (const base of ["http://127.0.0.1:26500", "https://example.invalid", "http://x@127.0.0.1:26001",
    "http://127.0.0.1.example.invalid:26001", "http://127.0.0.1:26001@example.invalid"]) {
    assert.equal(localImage(new URL(base)), false);
  }
  for (const port of [26500, 5173]) {
    const headers = flightHeaders(port);
    const policy = headers["Content-Security-Policy"].split("; ");
    assert.ok(policy.includes("default-src 'self'"));
    assert.ok(policy.includes("connect-src 'self' blob: data: ws://127.0.0.1:" + port));
    assert.ok(policy.includes("form-action 'self'"));
    assert.equal(headers["X-DNS-Prefetch-Control"], "off");
  }
});

test("the flight indexes join a local export and reuse the projected type rows", () => {
  const source = {
    groups: [[5, { categoryID: 16, name: { en: "Skills" } }]],
    types: [[42, { groupID: 5, name: { en: "Navigation" }, packagedVolume: 4 }]],
    typeDogma: [[42, { dogmaEffects: [{ effectID: 61 }], dogmaAttributes: [{ attributeID: 7, value: 101 }] }]],
    dogmaEffects: [[61, { effectName: "test" }]],
    mapSolarSystems: [[8, { name: { en: "System" }, regionID: 1, securityStatus: 0.9 }]],
    mapRegions: [[1, { name: { en: "Region" } }]],
    npcStations: [[9, { solarSystemID: 8, ownerID: 31, typeID: 4 }]],
    npcCharacters: [[55, { locationID: 9, corporationID: 31, name: { en: "Pilot" }, agent: { level: 1 } }]],
    npcCorporations: [[31, { factionID: 71 }]],
    mapStargates: [[12, { solarSystemID: 8, destination: { stargateID: 13, solarSystemID: 10 } }]],
  };
  const table = createFlightTables({
    buildJsonlIndex: name => new Map(source[name.split(".")[0]]),
    NPC_STATION_NAME_LABELS: { planet: 1, moon: 2, station: 3, stationWithoutOperation: 4 },
    getLocalizedReferenceName: (kind, id) => kind + id,
  });
  const item = table("itemTypes").types[0];
  assert.equal(item.groupName, "Skills");
  assert.equal(item.name, "Navigation");
  assert.equal(table("skillTypes").skills[0], item);
  assert.equal(table("packagedVolumes").byType.get(42), 4);
  assert.deepEqual(table("typeDogma").typesByTypeID[42], { typeID: 42, effects: [61], attributes: { 7: 101 } });
  assert.equal(table("typeDogma").effectTypesByID[61].effectName, "test");
  const station = table("stations").stations[0];
  assert.deepEqual([station.regionName, station.solarSystemName, station.stationName, station.security],
    ["Region", "System", "localizedStation9", 0.9]);
  assert.equal(table("stargates").stargates[0].destinationSolarSystemID, 10);
  assert.deepEqual(table("agentAuthority").agentsByID[55], { agentID: 55, ownerName: "Pilot", level: 1,
    stationID: 9, solarSystemID: 8, corporationID: 31, factionID: 71 });
});

// Only the declarative fields are read from a login. No received program runs.
function loginProgram({ account = 3, login = 17, port = 26003, seconds = 30, token = "test.first.grant" } = {}) {
  const wrap = (data, name) => "b64decode('" + Buffer.from(data).toString("base64") + "'), '<evesharper-" + name + ">', 'exec')";
  const fields = { ticket: "'" + token + "'", account, login, port, renew_seconds: seconds };
  const preamble = Object.entries(fields).map(([k, v]) => "_evesharper_gateway_" + k + " = " + v).join("\n");
  const bytes = Buffer.from(wrap(wrap(preamble, "gateway_ticket"), "gateway_ticket_guard"));
  const header = Buffer.alloc(5);
  header[0] = 0x74;
  header.writeUInt32LE(bytes.length, 1);
  return Buffer.concat([header, bytes]);
}

function loginSession() {
  return { userID: 3, clientID: 17, onClose(fn) { this.close = fn; } };
}

test("a gateway grant belongs to exactly one authenticated login and loopback port", () => {
  assert.throws(() => worldGateway("http://example.invalid", () => {}), /local gateway/);
  const gateway = worldGateway(WORLD_GATEWAY, () => {});
  for (const bad of [null, Buffer.from("data"), loginProgram().subarray(0, 15), loginProgram({ account: 4 }),
    loginProgram({ login: 18 }), loginProgram({ port: 80 }), loginProgram({ seconds: 0 }), loginProgram({ token: "invalid" })]) {
    gateway.bind(loginSession(), bad);
    assert.throws(() => gateway.headers(3), /active world login/);
  }
  const original = loginSession(), next = loginSession();
  gateway.bind(original, loginProgram());
  assert.throws(() => gateway.headers(4), /active world login/);
  gateway.bind(next, loginProgram({ token: "test.next.grant" }));
  original.close();
  assert.deepEqual(gateway.headers(3), { authorization: "test.next.grant" });
  next.close();
  assert.throws(() => gateway.headers(3), /active world login/);
});

test("renewal uses the authenticated game connection and stops at logout", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const resets = [], calls = [];
  const gateway = worldGateway(WORLD_GATEWAY, id => resets.push(id));
  const session = loginSession();
  session.call = async (...args) => { calls.push(args); return [Buffer.from("test.next.grant"), 60]; };
  gateway.bind(session, loginProgram());
  t.mock.timers.tick(30000);
  await Promise.resolve();
  assert.deepEqual(calls, [["evesharperGatewayTicket", "RenewTicket", []]]);
  assert.deepEqual(gateway.headers(3), { authorization: "test.next.grant" });
  assert.deepEqual(resets, [3]);
  session.close();
  t.mock.timers.tick(60000);
  assert.equal(calls.length, 1);
  assert.deepEqual(resets, [3, 3]);
});

test("gateway requests and notices use the login and close together", async () => {
  const streams = [], closed = [];
  const gateway = createPublicGateway({ url: WORLD_GATEWAY, localWorld: true, origin: "test",
    schema: { hasMessage: () => true, encode: () => Buffer.from("message") },
    connect: url => {
      assert.equal(url, WORLD_GATEWAY);
      return Object.assign(new EventEmitter(), {
        request(headers) {
          streams.push(headers);
          return Object.assign(new EventEmitter(), { write() {}, close() {} });
        },
        close() {}, destroy() { closed.push(url); },
      });
    },
  });
  const pilot = { userID: 3, characterID: 12 };
  await assert.rejects(gateway.request(pilot, "test"), /active world login/);
  assert.equal(streams.length, 0);
  const session = loginSession();
  gateway.bindWorldLogin(session, loginProgram());
  const stop = gateway.consume(pilot, () => {});
  const waiting = gateway.request(pilot, "test");
  assert.deepEqual(streams.map(row => row.authorization), ["test.first.grant", "test.first.grant"]);
  session.close();
  await assert.rejects(waiting, /connection closed/);
  assert.deepEqual(closed, [WORLD_GATEWAY]);
  stop();
  gateway.close();
});

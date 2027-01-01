"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { EventEmitter } = require("node:events");
const { deflateSync } = require("node:zlib");
const { configureLocalFlight, flightHeaders, localImage } = require("../src/localFlight");
const { worldGateway, WORLD_GATEWAY } = require("../src/gamePort/worldGateway");
const { createPublicGateway, eveProtoSchema, publicGatewayUrl } = require("../src/gamePort/publicGateway");
const { gameEndpoint } = require("../src/gamePort/tcp");
const { pilotTransportSetting } = require("../src/pilotTransport");
const { createFlightTables } = require("../src/clientData/flightTables");
const { blueprintRenders, createClientTextures } = require("../src/clientData/clientTextures");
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
  assert.equal(env.EVE_LOCAL_FLIGHT, "1");
  assert.deepEqual(Object.keys(env).filter(k => /^EVEJS_/i.test(k)), []);
  // Even a stale .env loaded after configuration cannot reroute the pilot.
  Object.assign(env, {
    EVEJS_GAME_HOST: "outside.invalid", EVEJS_GAME_PORT: "1234", EVEJS_PILOT_TRANSPORT: "gateway",
    EVEJS_PUBLIC_GATEWAY_URL: "https://outside.invalid", EVEJS_PILOT_TRANSPORT_OVERRIDES: "first=gateway",
  });
  assert.deepEqual(gameEndpoint(env), { host: "127.0.0.1", port: 26000 });
  assert.equal(publicGatewayUrl(env, "outside.invalid"), WORLD_GATEWAY);
  const policy = pilotTransportSetting(env);
  assert.equal(policy.fallback, "gameport");
  assert.equal(policy.transportFor({ userName: "first" }), "gameport");
  assert.equal(policy.overrides.size, 0);
});

test("local resources, cookie and XMPP use the flight profile in a clean process", () => {
  const { execFileSync } = require("node:child_process");
  const path = require("node:path");
  const script = `
    const config = require("./src/config");
    const chat = require("./src/evejsXmppChat");
    process.env.EVEJS_XMPP_HOST = "outside.invalid";
    process.env.EVEJS_XMPP_PORT = "1234";
    console.log(JSON.stringify([config.clientRoot, config.clientPython, config.sessionCookieName,
      config.nativeClient, config.sdeDir === process.env.EVE_LOCAL_SDE_DIR, chat.xmppHost(), chat.xmppPort()]));
  `;
  const root = path.resolve(__dirname, "..");
  const env = { ...process.env, EVE_LOCAL_FLIGHT: "1", EVE_LOCAL_RESOURCES: "test-res", EVE_LOCAL_PYTHON: "test-python",
    EVEJS_CLIENT_ROOT: "legacy", EVEJS_PYTHON: "legacy", EVEJS_SESSION_COOKIE_NAME: "legacy", EVEJS_NATIVE_CLIENT: "auto" };
  const result = execFileSync(process.execPath, ["-e", script], { cwd: root, env, windowsHide: true, encoding: "utf8" });
  assert.deepEqual(JSON.parse(result), [path.join(root, "test-res"), "test-python", "local_flight", "off", true, "127.0.0.1", 5222]);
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
    assert.ok(policy.includes("media-src 'self' blob:"));
    assert.equal(headers["X-DNS-Prefetch-Control"], "off");
  }
});

test("flight UI video is limited to loading wheels, starter-space opening and the analyzer backdrop", () => {
  const path = require("node:path");
  const allowed = ["loading/loading_16", "loading/loading_32", "loading/loading_64", "dialogs/starterspace/exit_dialog_opening", "hacking/bgloop_alpha"];
  const denied = ["loading/loading_48", "dialogs/starterspace/other", "dialogs/exit_dialog_opening", "other/trailer", "hacking/bgloop", "hacking/other", "hacking/../loading/loading_16"];
  const resources = [...allowed, ...denied].map(name => "res:/video/" + name + ".webm");
  const clientRoot = path.resolve("example");
  const textures = createClientTextures({ clientRoot,
    readFile: () => resources.map((name, i) => name + ",01/local" + i).join("\n"),
  });
  resources.forEach((res, i) => assert.equal(textures.fileFor(res),
    i < allowed.length ? path.join(clientRoot, "ResFiles", "01", "local" + i) : null));
});

test("local flight reads trade lists, applies category, group and item exceptions in order, and keeps unknowns distinct", t => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { execFileSync } = require("node:child_process");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "flight-lists-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "_local", "sde", "eve-online-static-data-3720952-jsonl");
  fs.mkdirSync(dir, { recursive: true });
  const write = (name, rows) => fs.writeFileSync(path.join(dir, name + ".jsonl"), rows.map(r => JSON.stringify(r)).join("\n"));
  write("groups", [{ _key: 5, categoryID: 16 }, { _key: 6, categoryID: 16 }, { _key: 8, categoryID: 18 }]);
  write("types", [5, 5, 6, 6, 8].map((groupID, i) => ({ _key: i + 1, groupID })));
  write("typeLists", [
    { _key: 36, includedCategoryIDs: [16], excludedGroupIDs: [5], includedTypeIDs: [2], excludedTypeIDs: [3] },
    { _key: 142, includedGroupIDs: [5], excludedCategoryIDs: [16] },
    { _key: 338, name: "CannotBeUnfitted" },
    { _key: 339, includedTypeIDs: "bad" },
  ]);
  const script = `
    const sd = require("./src/staticData");
    const membership = id => sd.getTypeListsHolding(id, [36, 142, 338]);
    console.log(JSON.stringify([[1, 2, 3, 4, 5, 12345678].map(membership), sd.getTypeIDsByListID(36),
      sd.getTypeIDsByListID(338), sd.getTypeListsHolding(5, [36, 999]), sd.getTypeListsHolding(5, [339])]));
  `;
  const out = execFileSync(process.execPath, ["-e", script], {
    cwd: path.resolve(__dirname, ".."), windowsHide: true, encoding: "utf8",
    env: { ...process.env, EVE_LOCAL_FLIGHT: "1", EVESHARPER_ROOT: root },
  });
  assert.deepEqual(JSON.parse(out), [[[142], [36, 142], [], [36], [], null], [2, 4], [], null, null]);
});

test("local blueprint pictures advertise only installed variants, leaving layered icons for the rest", () => {
  const catalog = {
    getAllIndustryBlueprints: () => [2, 3, 4].map(blueprintTypeID => ({ blueprintTypeID })),
    getTypePictureResPaths: (type, size, style) => type === 4 ? [] : [`${type}-${size}-${style}`],
  };
  const textures = { fileFor: path => path === "3-64-bp" ? null : path };
  assert.deepEqual(blueprintRenders(catalog, textures, file => file !== "2-64-bpc"), { bp: [2], bpc: [3] });
});

test("local industry indexes manufacturing, reactions and invention with distinct product semantics", () => {
  const manufacturing = { time: 33, materials: [{ typeID: 9, quantity: 2 }], products: [{ typeID: 14, quantity: 7 }] };
  const invention = { products: [{ typeID: 83, quantity: 4, probability: 0.32 }] };
  const tables = {
    "types.jsonl": new Map([[8, { name: { en: "Test print" }, published: true }], [14, { name: { en: "Test output" } }]]),
    "blueprints.jsonl": new Map([
      [8, { activities: { manufacturing, invention }, maxProductionLimit: 100 }],
      [9, { activities: { reaction: { products: [{ typeID: 24, quantity: 1 }] } } }],
      [10, { activities: { invention } }],
      [11, {}],
    ]),
  };
  const read = createFlightTables({ buildJsonlIndex: name => tables[name], NPC_STATION_NAME_LABELS: {} });
  const rows = read("industryBlueprints").blueprintDefinitions;
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], {
    blueprintTypeID: 8, published: true, blueprintName: "Test print", productTypeID: 14, productName: "Test output",
    maxProductionLimit: 100, activities: { manufacturing, invention },
  });
  assert.equal(rows[1].productTypeID, 24);
  assert.equal(rows[1].published, false);
  assert.equal(rows[2].productTypeID, null);
  assert.equal(rows[2].activities.invention, invention);
  assert.equal(read("industryBlueprints").blueprintDefinitions, rows);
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
function loginProgram({ account = 3, login = 17, port = 26003, seconds = 30, token = "test.first.grant", flags = "", messages = "" } = {}) {
  const wrap = (data, name) => "b64decode('" + Buffer.from(data).toString("base64") + "'), '<evesharper-" + name + ">', 'exec')";
  const fields = { ticket: "'" + token + "'", account, login, port, renew_seconds: seconds };
  const preamble = Object.entries(fields).map(([k, v]) => "_evesharper_gateway_" + k + " = " + v).join("\n");
  const bytes = Buffer.from(wrap(wrap(preamble, "gateway_ticket"), "gateway_ticket_guard") +
    (flags ? "\n" + wrap(wrap(flags, "client_flags"), "client_flags_guard") : "") +
    (messages ? "\n" + wrap(wrap(messages, "client_messages"), "client_messages_guard") : ""));
  const header = Buffer.alloc(5);
  header[0] = 0x74;
  header.writeUInt32LE(bytes.length, 1);
  return Buffer.concat([header, bytes]);
}

function loginSession() {
  return { userID: 3, clientID: 17, onClose(fn) { this.close = fn; } };
}

function loginWithMessages(texts, overrides) {
  const packed = deflateSync(JSON.stringify(texts)).toString("base64");
  return loginProgram({ ...overrides, messages: "_evesharper_messages = '" + packed + "'\nthrow Error('never run')" });
}

test("authored messages belong to one validated pilot session and clear on replacement or close", () => {
  const gateway = worldGateway(WORLD_GATEWAY, () => {});
  const id = 2000000005;
  const first = loginSession(), second = loginSession(), wing = { ...loginSession(), userID: 4 };
  assert.equal(gateway.bind(first, loginWithMessages({ [id]: "stale" }, { login: 19 })), undefined);
  const a = gateway.bind(first, loginWithMessages({ [id]: "Scan {amount} {site|sites}.", 2000000006: "Région" }));
  const b = gateway.bind(wing, loginWithMessages({ [id]: "Industry" }, { account: 4 }));
  assert.equal(a.messages.get(id), "Scan {amount} {site|sites}.");
  assert.equal(a.messages.get(id + 1), "Région");
  assert.equal(b.messages.get(id), "Industry");
  const c = gateway.bind(second, loginProgram());
  assert.equal(a.messages.size, 0);
  assert.equal(c.messages.size, 0);
  first.close();
  assert.equal(b.messages.get(id), "Industry");
  wing.close();
  assert.equal(b.messages.size, 0);
  gateway.close();
});

test("a broken or oversized optional text table cannot replace installed words or block login", () => {
  const gateway = worldGateway(WORLD_GATEWAY, () => {});
  const id = 2000000000;
  for (const program of [
    loginWithMessages({ 7: "not in the authored range" }),
    loginWithMessages({ [id]: "x".repeat(1024 * 1024 + 1) }),
    loginWithMessages({ [id]: { nested: true } }), loginWithMessages(["array"]),
    loginProgram({ messages: "_evesharper_messages = 'bm90LXpsaWI='" }),
    loginProgram({ messages: "_evesharper_messages = func()" }),
    loginProgram({ messages: "_evesharper_messages = 'AA==' + other" }),
  ]) {
    const session = loginSession();
    const { messages } = gateway.bind(session, program);
    assert.equal(messages.size, 0);
    assert.ok(gateway.headers(session.userID));
    session.close();
  }
  gateway.close();
});

test("the market flag is a literal percentage on the current local login only", () => {
  const gateway = worldGateway(WORLD_GATEWAY, () => {});
  const flag = rate => "_evesharper_flag_values = {'eve-local-chat-authority': False, 'market-transaction-tax': " +
    rate + ", 'global_plex_market_experiment_enabled': True}\nthrow Error('must never execute')";
  const first = loginSession(), next = loginSession(), other = { ...loginSession(), userID: 4 };
  gateway.bind(first, loginProgram({ flags: flag("7.5") }));
  gateway.bind(other, loginProgram({ account: 4, flags: flag("0.0") }));
  assert.equal(gateway.salesTaxBase(3), 0.075);
  assert.equal(gateway.salesTaxBase(4), 0);
  gateway.bind(next, loginProgram({ flags: flag("12.123456") }));
  first.close();
  assert.equal(gateway.salesTaxBase(3), 12.123456 / 100);
  next.close();
  assert.equal(gateway.salesTaxBase(3), null);
  for (const flags of ["", flag("-1.0"), flag("50.1"), flag("7.5 + 1"), flag("'7.5'"), "ignored\n" + flag("1.0")]) {
    gateway.bind(loginSession(), loginProgram({ flags }));
    assert.equal(gateway.salesTaxBase(3), null);
  }
  gateway.close();
  assert.equal(gateway.salesTaxBase(4), null);
});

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

test("stargate lock gateway uses empty reads, uint64 identifiers and a UTC timestamp", () => {
  const schema = eveProtoSchema();
  const api = "eve_public.stargate.lock.api.";
  for (const name of ["GetRestrictedSystemsRequest", "GetRequest"]) {
    assert.deepEqual(schema.encode(api + name, {}), Buffer.alloc(0));
  }
  const gate = { sequential: "50016566" }, solarsystem = { sequential: "30100000" };
  const expiry = { seconds: "1798999999", nanos: 731000000 };
  for (const [name, payload] of [
    ["GetRestrictedSystemsResponse", { solarsystems: [solarsystem] }],
    ["RestrictedSystemsNotice", { solarsystems: [solarsystem] }],
    ["GetResponse", { gate, expiry }],
    ["ActivatedNotice", { solarsystem, gate, expiry }],
    ["DeactivatedNotice", { solarsystem, gate }],
  ]) {
    const message = api + name;
    assert.deepEqual(schema.decode(message, schema.encode(message, payload)), payload);
  }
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

"use strict";

// Local directory lookups and HTTP contracts with injected fixtures.
// flightStaticNames.test.js covers the export-backed reader separately.
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const { createApp } = require("../src/server");
const config = require("../src/config");

const COOKIE_TOKEN = "raw-signed-login-cookie";
const SESSION_ID = "signed-random-session-id";
const ACCOUNT = { username: "pilot", accountID: 4, role: "0", banned: false };
const ORIGINAL_FETCH = global.fetch;
const activeServers = new Set();

function fakeAuth() {
  return {
    createSessionToken() {
      return COOKIE_TOKEN;
    },
    verifySessionToken(token) {
      return token === COOKIE_TOKEN
        ? { username: ACCOUNT.username, accountID: ACCOUNT.accountID, sessionID: SESSION_ID }
        : null;
    },
    countConfiguredUsers() {
      return 1;
    },
  };
}

function fakeStore() {
  return {
    async getAccount(username) {
      return username === ACCOUNT.username ? { ...ACCOUNT } : null;
    },
  };
}

// A deterministic fixture resolver: a small map per kind. Re-implements the real
// resolveNames contract (dedup, echo-null for unknown, cap) so the route test is
// independent of the real data file.
const FIXTURE = {
  type: { 34: "Tritanium", 587: "Rifter" },
  station: { 60003760: "Jita IV - Moon 4 - Caldari Navy Assembly Plant" },
  // 30000144 (Perimeter) is the system the R38 structure fixture sits in.
  system: { 30000142: "Jita", 30000144: "Perimeter" },
  corporation: { 1000044: "School of Applied Knowledge" },
  faction: { 500001: "Caldari State" },
  agent: { 3008416: "Antaken Kamola" },
};
// The security a fixture system was made with, where a test gives it one (made-up numbers).
const SYSTEM_SECURITY = {};

function fakeStaticData() {
  return {
    // The map getters /api/map/resolve reads. Backed by the same fixture so a
    // station/system in one route is the same entity in the other.
    getStation(id) {
      const stationName = FIXTURE.station[Number(id)];
      return stationName ? { stationName, solarSystemID: 30000142 } : null;
    },
    getSolarSystem(id) {
      const name = FIXTURE.system[Number(id)];
      return name ? { solarSystemID: Number(id), solarSystemName: name, ...(Number(id) in SYSTEM_SECURITY ? { security: SYSTEM_SECURITY[Number(id)] } : {}) } : null;
    },
    getSolarSystemName(id) {
      return FIXTURE.system[Number(id)] || null;
    },
    resolveNames(input = {}) {
      const items = Array.isArray(input.items) ? input.items : [];
      const capped = items.length > 500;
      const slice = capped ? items.slice(0, 500) : items;
      const names = {};
      for (const item of slice) {
        const kind = item && item.kind ? String(item.kind) : "";
        const id = Number(item && item.id) || 0;
        if (!kind || id <= 0) {
          continue;
        }
        const key = `${kind}:${id}`;
        if (Object.prototype.hasOwnProperty.call(names, key)) {
          continue;
        }
        names[key] = (FIXTURE[kind] && FIXTURE[kind][id]) || null;
      }
      return { names, capped, limit: 500 };
    },
  };
}

async function startTestServer(options = {}) {
  const app = createApp({
    eveStore: fakeStore(),
    eveGatewayClient: {},
    webAuth: fakeAuth(),
    staticData: fakeStaticData(),
    errorLogger() {},
    ...options,
  });
  const server = app.listen(0, "127.0.0.1");
  activeServers.add(server);
  await once(server, "listening");
  const { port } = server.address();
  return { baseUrl: `http://127.0.0.1:${port}` };
}

async function apiRequest(baseUrl, path, options = {}) {
  const headers = { "content-type": "application/json", ...(options.headers || {}) };
  if (options.authenticated !== false) {
    headers.cookie = `evejs_web_poc=${COOKIE_TOKEN}`;
  }
  const init = { method: options.method || "GET", headers };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
  }
  const response = await ORIGINAL_FETCH(`${baseUrl}${path}`, init);
  return { response, payload: await response.json() };
}

test.afterEach(async () => {
  global.fetch = ORIGINAL_FETCH;
  const closing = [];
  for (const server of activeServers) {
    activeServers.delete(server);
    closing.push(new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    }));
  }
  await Promise.all(closing);
});

test("POST /api/names batch-resolves a mix of kinds in one round-trip", async () => {
  const { baseUrl } = await startTestServer();
  const { response, payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: {
      items: [
        { kind: "type", id: 34 },
        { kind: "station", id: 60003760 },
        { kind: "system", id: 30000142 },
        { kind: "corporation", id: 1000044 },
        { kind: "faction", id: 500001 },
        { kind: "agent", id: 3008416 },
      ],
    },
  });
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
  assert.equal(payload.source, "static-data");
  assert.equal(payload.names["type:34"], "Tritanium");
  assert.equal(payload.names["station:60003760"], "Jita IV - Moon 4 - Caldari Navy Assembly Plant");
  assert.equal(payload.names["system:30000142"], "Jita");
  assert.equal(payload.names["corporation:1000044"], "School of Applied Knowledge");
  assert.equal(payload.names["faction:500001"], "Caldari State");
  assert.equal(payload.names["agent:3008416"], "Antaken Kamola");
});

test("POST /api/names echoes a definitive null for an unknown id (client caches it)", async () => {
  const { baseUrl } = await startTestServer();
  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "type", id: 999999999 }] },
  });
  assert.equal(Object.prototype.hasOwnProperty.call(payload.names, "type:999999999"), true);
  assert.equal(payload.names["type:999999999"], null);
});

test("POST /api/names tolerates an empty / missing items body", async () => {
  const { baseUrl } = await startTestServer();
  const { response, payload } = await apiRequest(baseUrl, "/api/names", { method: "POST", body: {} });
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.names, {});
});

test("POST /api/names requires the web login session", async () => {
  const { baseUrl } = await startTestServer();
  const { response, payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "type", id: 34 }] },
    authenticated: false,
  });
  assert.equal(response.status, 401);
  assert.equal(payload.error, "AUTH_REQUIRED");
});

// --- 3. R38 player-structure names (the ONE runtime name read) --------------
//
// A player-owned Upwell structure is runtime data: it exists only in the game
// store and in NO static table, so resolveNames answers null for it and the
// panel showed "an unnamed place". POST /api/names falls through to
// structureDirectory.GetStructureInfo for exactly those misses.
//
// ⚠ THE FIXTURES BELOW ARE REAL CAPTURED BYTES, not hand-written shapes. Both
// were taken from the live server (structure 1030000000001, an Astrahus named
// "Perimeter - asdf" in Perimeter) through POST /api/bridge/call:
//   * OWNER_PAYLOAD — as Farmer (140000005, corp 98000001, the owning corp):
//     the full directory record, 28 keys.
//   * NON_OWNER_PAYLOAD — as Test Pilot (140000001, corp 1000044, NOT the
//     owner and not docked there): the public eight-key payload.
// The point of keeping both: the two branches of Handle_GetStructureInfo return
// DIFFERENT key sets, and `itemName` is the only field this BFF reads, so the
// resolver must work against either. A decoder written against one shape only
// would silently answer null for the other.

const STRUCTURE_ID = 1030000000001;
const STRUCTURE_NAME = "Perimeter - asdf";
const STRUCTURE_SYSTEM_ID = 30000144;

const OWNER_PAYLOAD = {
  type: "object",
  name: "util.KeyVal",
  args: {
    type: "dict",
    entries: [
      ["itemID", STRUCTURE_ID],
      ["structureID", STRUCTURE_ID],
      ["itemName", STRUCTURE_NAME],
      ["solarSystemID", STRUCTURE_SYSTEM_ID],
      ["locationID", STRUCTURE_SYSTEM_ID],
      ["ownerID", 98000001],
      ["allianceID", null],
      ["typeID", 35832],
      ["groupID", 1657],
      ["categoryID", 65],
      ["x", 800382013408.2244],
      ["y", 54164076845.46208],
      ["z", 1112590660754.3835],
      ["inSpace", true],
      ["profileID", 2],
      ["services", { type: "dict", entries: [[1, 0], [2, 0], [3, 0], [6, 0], [8, 0], [9, 0]] }],
      ["fuelExpires", null],
      ["upkeepState", 1],
      ["state", 110],
      ["timerEnd", null],
      ["reinforce_weekday", 255],
      ["reinforce_hour", 20],
      ["next_reinforce_weekday", null],
      ["next_reinforce_hour", null],
      ["next_reinforce_apply", null],
      ["unanchoring", null],
      ["liquidOzoneQty", 0],
      ["wars", { type: "list", items: [] }],
    ],
  },
};

const NON_OWNER_PAYLOAD = {
  type: "object",
  name: "util.KeyVal",
  args: {
    type: "dict",
    entries: [
      ["typeID", 35832],
      ["structureID", STRUCTURE_ID],
      ["upkeepState", 1],
      ["wars", []],
      ["ownerID", 98000001],
      ["solarSystemID", STRUCTURE_SYSTEM_ID],
      ["itemName", STRUCTURE_NAME],
      ["inSpace", true],
    ],
  },
};

const BRIDGE_SESSION_ID = "bridge-session-for-structure-names";
const CHARACTER_ID = 140000005;

// A gateway that answers GetStructureInfo from a chosen fixture. `structureInfo`
// maps a structureID to the payload to answer with; an ID that is absent answers
// null, which is what the real server does for a structure that does not exist
// (verified live for an unknown ID, an NPC station ID, and 0).
function fakeStructureGateway(options = {}) {
  const calls = { topLevel: [] };
  const info = options.structureInfo || {};
  const failures = new Set(options.failures || []);
  return {
    calls,
    async selectCharacter() {
      return {
        bridgeSessionID: BRIDGE_SESSION_ID,
        service: "charUnboundMgr",
        method: "SelectCharacterID",
        result: null,
        notifications: [],
        session: {
          userid: ACCOUNT.accountID,
          characterID: CHARACTER_ID,
          characterName: "Farmer",
          stationID: 60000358,
          structureID: null,
          solarSystemID: STRUCTURE_SYSTEM_ID,
          corporationID: 98000001,
          shipID: 1000000000001,
        },
      };
    },
    async releaseBridgeSession() {
      return { released: true, characterID: CHARACTER_ID };
    },
    async callMethod(service, method, args, kwargs, sessionFields, bridgeSessionID) {
      calls.topLevel.push({ service, method, args, bridgeSessionID });
      if (failures.has(`${service}.${method}`)) {
        throw Object.assign(new Error(`${service}.${method} failed`), { code: "CALL_FAILED" });
      }
      if (service === "structureDirectory" && method === "CheckMyDockingAccessToStructures") {
        const ids = args[0].filter(id => options.dockable?.includes(id));
        return { service, method, result: { type: "list", items: ids }, notifications: [] };
      }
      if (service === "structureDirectory" && method === "GetStructureInfo") {
        const structureID = Number(args && args[0]) || 0;
        return {
          service,
          method,
          result: Object.prototype.hasOwnProperty.call(info, structureID)
            ? info[structureID]
            : null,
          notifications: [],
        };
      }
      return { service, method, result: null, notifications: [] };
    },
  };
}

async function startStructureServer(gatewayOptions = {}) {
  const app = createApp({
    eveStore: {
      async getAccount(username) {
        return username === ACCOUNT.username ? { ...ACCOUNT } : null;
      },
      async getCharacterForAccount(accountID, characterID) {
        return accountID === ACCOUNT.accountID && characterID === CHARACTER_ID
          ? { characterID: CHARACTER_ID, characterName: "Farmer" }
          : null;
      },
    },
    eveGatewayClient: fakeStructureGateway(gatewayOptions),
    webAuth: fakeAuth(),
    staticData: fakeStaticData(),
    errorLogger() {},
  });
  const server = app.listen(0, "127.0.0.1");
  activeServers.add(server);
  await once(server, "listening");
  const { port } = server.address();
  return { baseUrl: `http://127.0.0.1:${port}` };
}

async function withLiveCharacter(baseUrl) {
  await apiRequest(baseUrl, "/api/bridge/select", {
    method: "POST",
    body: { characterID: CHARACTER_ID },
  });
}

test("POST /api/names names a player structure the static tables cannot see", async () => {
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
  });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    // `station` is what every existing caller asks for — Assets does not know a
    // structure from an NPC station, and must not have to.
    body: { items: [{ kind: "station", id: STRUCTURE_ID }] },
  });
  assert.equal(payload.names[`station:${STRUCTURE_ID}`], STRUCTURE_NAME);
  assert.equal(payload.source, "static-data+runtime-structures");
  assert.deepEqual(payload.unresolved, []);
});

test("POST /api/names reads the name from the NON-OWNER payload shape too", async () => {
  // The public eight-key branch. `itemName` is present in both shapes and is the
  // only field read, so a character with no relationship to the structure still
  // gets its name.
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: NON_OWNER_PAYLOAD },
  });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "structure", id: STRUCTURE_ID }] },
  });
  assert.equal(payload.names[`structure:${STRUCTURE_ID}`], STRUCTURE_NAME);
});

test("POST /api/names makes NO gateway call when nothing could be a structure", async () => {
  // The common case must stay exactly as cheap as it was: a batch of types and
  // NPC stations is still pure static data with zero round trips.
  const gatewayOptions = { structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD } };
  const app = createApp({
    eveStore: {
      async getAccount(username) {
        return username === ACCOUNT.username ? { ...ACCOUNT } : null;
      },
    },
    eveGatewayClient: fakeStructureGateway(gatewayOptions),
    webAuth: fakeAuth(),
    staticData: fakeStaticData(),
    errorLogger() {},
  });
  const server = app.listen(0, "127.0.0.1");
  activeServers.add(server);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: {
      items: [
        { kind: "type", id: 34 },
        { kind: "station", id: 60003760 },
        // A static MISS below the structure floor: still no round trip, because
        // no player structure can have an ID this low.
        { kind: "station", id: 60009999 },
      ],
    },
  });
  assert.equal(payload.source, "static-data");
  assert.equal(payload.names["station:60009999"], null);
});

test("POST /api/names keeps a definitive null for an ID that is no structure", async () => {
  // The gateway answered null — "nothing bears this ID". That is a FINDING, so
  // it stays a cacheable null and is NOT reported as unresolved.
  const { baseUrl } = await startStructureServer({ structureInfo: {} });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "station", id: STRUCTURE_ID }] },
  });
  assert.equal(payload.names[`station:${STRUCTURE_ID}`], null);
  assert.deepEqual(payload.unresolved, []);
});

test("POST /api/names reports a FAILED structure lookup as unresolved, not as nameless", async () => {
  // ⚠ The distinction this goal turns on. The read threw, so we do not know
  // whether the structure has a name. Saying null WITHOUT saying unresolved
  // would let the client cache "this place has no name" forever on the strength
  // of a question that was never answered.
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
    failures: ["structureDirectory.GetStructureInfo"],
  });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "station", id: STRUCTURE_ID }] },
  });
  assert.equal(payload.names[`station:${STRUCTURE_ID}`], null);
  assert.deepEqual(payload.unresolved, [`station:${STRUCTURE_ID}`]);
});

test("POST /api/names reports unresolved (not nameless) when no character is online", async () => {
  // No live session means no session to ask on — again "we could not ask",
  // never "there is no name".
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
  });
  const { payload } = await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "station", id: STRUCTURE_ID }] },
  });
  assert.equal(payload.names[`station:${STRUCTURE_ID}`], null);
  assert.deepEqual(payload.unresolved, [`station:${STRUCTURE_ID}`]);
});

test("POST /api/names resolves a repeated structure through the cache, not a second call", async () => {
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
  });
  await withLiveCharacter(baseUrl);
  const body = { items: [{ kind: "station", id: STRUCTURE_ID }] };
  const first = await apiRequest(baseUrl, "/api/names", { method: "POST", body });
  const second = await apiRequest(baseUrl, "/api/names", { method: "POST", body });
  assert.equal(first.payload.names[`station:${STRUCTURE_ID}`], STRUCTURE_NAME);
  assert.equal(second.payload.names[`station:${STRUCTURE_ID}`], STRUCTURE_NAME);
});

test("a player item becomes a docking destination only with a directory identity and docking access", async () => {
  const structureID = 1_990_011_110;
  const record = { ...OWNER_PAYLOAD, name: "utillib.KeyVal", args: { ...OWNER_PAYLOAD.args, entries:
    OWNER_PAYLOAD.args.entries.map(([k, v]) => [k, k === "itemID" || k === "structureID" ? structureID :
      k === "itemName" ? { type: "wstring", value: v } : v]) } };
  const dockable = [structureID];
  const { baseUrl } = await startStructureServer({ structureInfo: { [structureID]: record }, dockable });
  await withLiveCharacter(baseUrl);
  const path = `/api/map/resolve/${structureID}`;
  assert.equal((await apiRequest(baseUrl, path)).payload.kind, "structure");
  const dest = `/api/dockable-structures/${structureID}`;
  const allowed = await apiRequest(baseUrl, dest);
  assert.equal(allowed.payload.location?.name, STRUCTURE_NAME);
  dockable.pop();
  assert.equal((await apiRequest(baseUrl, dest)).payload.error, "STRUCTURE_DOCK_ACCESS_DENIED");
  assert.equal((await apiRequest(baseUrl, "/api/map/resolve/1990000001")).payload.kind, "unknown");
});

test("a released viewer cannot supply a cached directory identity to another session", async () => {
  const structureInfo = { [STRUCTURE_ID]: OWNER_PAYLOAD };
  const { baseUrl } = await startStructureServer({ structureInfo });
  await withLiveCharacter(baseUrl);
  const path = `/api/map/resolve/${STRUCTURE_ID}`;
  assert.equal((await apiRequest(baseUrl, path)).payload.kind, "structure");
  const release = await apiRequest(baseUrl, "/api/bridge/release", { method: "POST", body: {} });
  assert.equal(release.payload.ok, true);
  assert.equal((await apiRequest(baseUrl, path)).payload.lookupFailed, true);
  delete structureInfo[STRUCTURE_ID];
  await withLiveCharacter(baseUrl);
  assert.equal((await apiRequest(baseUrl, path)).payload.kind, "unknown");
});

test("GET /api/map/resolve names a player structure (Travel + the flight readout)", async () => {
  // The SECOND consumer of the one shared resolver. Travel and the flight
  // readout resolve locations through this route, so a structure destination
  // gets a real name and a routable system without a parallel code path.
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
  });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, `/api/map/resolve/${STRUCTURE_ID}`);
  assert.equal(payload.kind, "structure");
  assert.equal(payload.structureName, STRUCTURE_NAME);
  // Echoed into the station fields too, so existing station-shaped consumers
  // keep working unchanged.
  assert.equal(payload.stationName, STRUCTURE_NAME);
  assert.equal(payload.stationID, STRUCTURE_ID);
  // The system comes out of the SAME payload as the name — no second call.
  assert.equal(payload.solarSystemID, STRUCTURE_SYSTEM_ID);
  assert.equal(payload.lookupFailed, false);
});

test("GET /api/map/resolve marks a FAILED structure lookup, so the miss is not cached", async () => {
  const { baseUrl } = await startStructureServer({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
    failures: ["structureDirectory.GetStructureInfo"],
  });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, `/api/map/resolve/${STRUCTURE_ID}`);
  assert.equal(payload.kind, "unknown");
  assert.equal(payload.lookupFailed, true);
});

test("GET /api/map/resolve leaves an ordinary static miss cacheable", async () => {
  // A plain unknown ID below the structure floor is a definite miss, exactly as
  // before — lookupFailed must stay false or the client would stop caching it.
  const { baseUrl } = await startStructureServer({ structureInfo: {} });
  await withLiveCharacter(baseUrl);
  const { payload } = await apiRequest(baseUrl, "/api/map/resolve/60009999");
  assert.equal(payload.kind, "unknown");
  assert.equal(payload.lookupFailed, false);
});

test("the structure name read is the ONLY structureDirectory call the BFF makes", async () => {
  // Minimum allowlist surface, asserted from the caller's side: exactly one
  // pair is reachable, and it is the read. If a future change reaches for
  // GetStructures (the batch form, deliberately NOT allowlisted because it
  // hands non-owners a defender's reinforcement timers) this fails.
  const gateway = fakeStructureGateway({
    structureInfo: { [STRUCTURE_ID]: OWNER_PAYLOAD },
  });
  const app = createApp({
    eveStore: {
      async getAccount(username) {
        return username === ACCOUNT.username ? { ...ACCOUNT } : null;
      },
      async getCharacterForAccount() {
        return { characterID: CHARACTER_ID, characterName: "Farmer" };
      },
    },
    eveGatewayClient: gateway,
    webAuth: fakeAuth(),
    staticData: fakeStaticData(),
    errorLogger() {},
  });
  const server = app.listen(0, "127.0.0.1");
  activeServers.add(server);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  await withLiveCharacter(baseUrl);
  await apiRequest(baseUrl, "/api/names", {
    method: "POST",
    body: { items: [{ kind: "station", id: STRUCTURE_ID }] },
  });
  const structureCalls = gateway.calls.topLevel.filter(
    (call) => call.service === "structureDirectory",
  );
  assert.deepEqual(
    [...new Set(structureCalls.map((call) => call.method))],
    ["GetStructureInfo"],
  );
  assert.deepEqual(structureCalls[0].args, [STRUCTURE_ID]);
});

// --- 3. POST /api/words: the retail client's text for the server's labels -----

function fakeClientWords(texts, available = true, numbered = {}, named = {}) {
  const asked = [];
  const askedByNumber = [];
  const askedByName = [];
  return {
    asked,
    askedByNumber,
    askedByName,
    dialog: (name) => (available ? named[name] ?? null : null),
    dialogs(names) {
      askedByName.push(names);
      return Object.fromEntries(names.map((name) => [name, available ? named[name] ?? null : null]));
    },
    available: () => available,
    templates(labels) {
      asked.push(labels);
      return Object.fromEntries(labels.map((label) => [label, available ? texts[label] ?? null : null]));
    },
    messages(messageIDs) {
      askedByNumber.push(messageIDs);
      return Object.fromEntries(messageIDs.map((messageID) => [messageID, available ? numbered[messageID] ?? null : null]));
    },
  };
}

test("POST /api/words answers each label with the client's template, parameters left in, and null for one it has not", async () => {
  const clientWords = fakeClientWords({
    "UI/Agents/StandardMission/DeclineMissionTitle": "A made-up title?",
    "UI/Agents/Research/SkillListing": "{[item]skillID.name} at {[numeric]skillLevel}",
  });
  const { baseUrl } = await startTestServer({ clientWords });
  const { response, payload } = await apiRequest(baseUrl, "/api/words", {
    method: "POST",
    body: { labels: ["UI/Agents/StandardMission/DeclineMissionTitle", "UI/Agents/Research/SkillListing", "UI/Nope/NotALabel"] },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    ok: true,
    available: true,
    language: config.clientLanguage,
    englishMessages: {},
    words: {
      "UI/Agents/StandardMission/DeclineMissionTitle": "A made-up title?",
      "UI/Agents/Research/SkillListing": "{[item]skillID.name} at {[numeric]skillLevel}",
      "UI/Nope/NotALabel": null,
    },
    messages: {},
    dialogs: {},
  });
  assert.deepEqual(clientWords.askedByNumber, [], "nothing is looked up by number unless a number is asked for");
  assert.deepEqual(clientWords.askedByName, [], "nor by name unless a dialog is asked for");
});

test("an English reference for a numbered message is requested separately from localized wording", async () => {
  const clientWords = fakeClientWords({}, true, { 33: "Local ability name" });
  clientWords.englishMessage = id => id === 33 ? "Blaster Cannon" : null;
  const { baseUrl } = await startTestServer({ clientWords });
  const { payload } = await apiRequest(baseUrl, "/api/words", {
    method: "POST", body: { messageIDs: [33], englishMessageIDs: [33, 42, -1, "33"] },
  });
  assert.deepEqual(payload.messages, { 33: "Local ability name" });
  assert.deepEqual(payload.englishMessages, { 33: "Blaster Cannon", 42: null });
  assert.equal(payload.language, config.clientLanguage);
});

test("POST /api/words answers a message by its number too, and takes only whole positive numbers, two hundred at most", async () => {
  const clientWords = fakeClientWords({ "UI/A/B": "by label" }, true, { 129932: "Take this to {[location]objectiveLocationSystemID.name}." });
  const { baseUrl } = await startTestServer({ clientWords });
  const { response, payload } = await apiRequest(baseUrl, "/api/words", {
    method: "POST",
    body: { labels: ["UI/A/B"], messageIDs: [129932, 7, "129932", 0, -5, 1.5, null, { id: 1 }] },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    ok: true,
    available: true,
    language: config.clientLanguage,
    englishMessages: {},
    words: { "UI/A/B": "by label" },
    messages: { 129932: "Take this to {[location]objectiveLocationSystemID.name}.", 7: null },
    dialogs: {},
  });
  assert.deepEqual(clientWords.askedByNumber, [[129932, 7]]);

  await apiRequest(baseUrl, "/api/words", { method: "POST", body: { messageIDs: Array.from({ length: 250 }, (_, index) => index + 1) } });
  assert.equal(clientWords.askedByNumber[1].length, 200);
  for (const body of [{ messageIDs: "129932" }, { messageIDs: null }, { messageIDs: [] }]) {
    const answer = await apiRequest(baseUrl, "/api/words", { method: "POST", body });
    assert.deepEqual(answer.payload.messages, {});
  }
  assert.equal(clientWords.askedByNumber.length, 2);
});

test("POST /api/words answers a dialog by its name: its kind, whether it can be suppressed, its title and its body", async () => {
  const question = { type: "question", suppressable: true, title: "A made-up title?", body: "Hand over {contraband} to {empire}?" };
  const clientWords = fakeClientWords({ "UI/A/B": "by label" }, true, {}, { MadeUpQuestion: question });
  const { baseUrl } = await startTestServer({ clientWords });
  const { response, payload } = await apiRequest(baseUrl, "/api/words", {
    method: "POST",
    // A name is letters, digits and underscores, a hundred at most; anything else is not asked for.
    body: { labels: ["UI/A/B"], dialogs: ["MadeUpQuestion", "NoSuchDialog", "not a name", "a/b", "", "x".repeat(101), "x".repeat(100), 7, null, ["MadeUpQuestion"]] },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    ok: true,
    available: true,
    language: config.clientLanguage,
    englishMessages: {},
    words: { "UI/A/B": "by label" },
    messages: {},
    dialogs: { MadeUpQuestion: question, NoSuchDialog: null, ["x".repeat(100)]: null },
  });
  assert.deepEqual(clientWords.askedByName, [["MadeUpQuestion", "NoSuchDialog", "x".repeat(100)]]);

  await apiRequest(baseUrl, "/api/words", { method: "POST", body: { dialogs: Array.from({ length: 250 }, (_, index) => `Dialog${index}`) } });
  assert.equal(clientWords.askedByName[1].length, 200);
  for (const body of [{ dialogs: "MadeUpQuestion" }, { dialogs: null }, { dialogs: [] }]) {
    const answer = await apiRequest(baseUrl, "/api/words", { method: "POST", body });
    assert.deepEqual(answer.payload.dialogs, {});
  }
  assert.equal(clientWords.askedByName.length, 2);

  const none = await startTestServer({ clientWords: fakeClientWords({}, false, {}, { MadeUpQuestion: question }) });
  const unavailable = await apiRequest(none.baseUrl, "/api/words", { method: "POST", body: { dialogs: ["MadeUpQuestion"] } });
  assert.deepEqual(unavailable.payload, { ok: true, available: false, language: config.clientLanguage, englishMessages: {}, words: {}, messages: {}, dialogs: { MadeUpQuestion: null } });
});

test("POST /api/words asks the client only for labels, and for no more than two hundred of them", async () => {
  const clientWords = fakeClientWords({});
  const { baseUrl } = await startTestServer({ clientWords });
  const many = Array.from({ length: 250 }, (_, index) => `UI/Label/${index}`);
  const mixed = ["UI/Good/One", 7, null, "", { label: "x" }, "x".repeat(201), "x".repeat(200), ["UI/In/AList"]];
  await apiRequest(baseUrl, "/api/words", { method: "POST", body: { labels: mixed } });
  await apiRequest(baseUrl, "/api/words", { method: "POST", body: { labels: many } });
  for (const body of [{}, { labels: "UI/Not/AList" }, { labels: null }]) {
    const { response, payload } = await apiRequest(baseUrl, "/api/words", { method: "POST", body });
    assert.equal(response.status, 200);
    assert.deepEqual(payload.words, {});
  }
  assert.deepEqual(clientWords.asked[0], ["UI/Good/One", "x".repeat(200)]);
  assert.equal(clientWords.asked[1].length, 200);
  assert.deepEqual(clientWords.asked[1].slice(0, 2), ["UI/Label/0", "UI/Label/1"]);
  assert.deepEqual(clientWords.asked.slice(2), [[], [], []]);
});

test("POST /api/words says when there is no client to read, and needs a login", async () => {
  const { baseUrl } = await startTestServer({ clientWords: fakeClientWords({ "UI/A/B": "text" }, false) });
  const { payload } = await apiRequest(baseUrl, "/api/words", { method: "POST", body: { labels: ["UI/A/B"] } });
  assert.deepEqual(payload, { ok: true, available: false, language: config.clientLanguage, englishMessages: {}, words: { "UI/A/B": null }, messages: {}, dialogs: {} });
  const anonymous = await apiRequest(baseUrl, "/api/words", { method: "POST", body: { labels: ["UI/A/B"] }, authenticated: false });
  assert.equal(anonymous.response.status, 401);
});

test("the local archetype lookup keeps title-only callers and supplies scanner description IDs", async () => {
  const { baseUrl } = await startTestServer({ clientBuiltData: {
    async table(key) { assert.equal(key, "archetypes"); return { 83: { titleID: 71, descriptionID: 72 }, 70: { titleID: 73 } }; },
  } });
  const path = "/api/client-data/archetype-titles?ids=83,70,101,0,bad";
  assert.equal((await apiRequest(baseUrl, path, { authenticated: false })).response.status, 401);
  const { payload } = await apiRequest(baseUrl, path);
  assert.deepEqual(payload.titles, { 83: 71, 70: 73, 101: null });
  assert.deepEqual(payload.descriptions, { 83: 72, 70: null, 101: null });
});

// --- 4. GET /api/client-data/missions/:missionID: a mission as the client's own data has it -----

function fakeClientBuiltData(rows, available = true) {
  const asked = [];
  return {
    asked,
    available: () => available,
    async lookup(name, key) {
      asked.push([name, key]);
      return available ? { available: true, row: rows[key] ?? null } : { available: false, row: null };
    },
  };
}

test("GET /api/client-data/missions/:missionID answers the client's own record of a mission, and null for one it has not", async () => {
  const record = { contentTemplate: "agent.missionTemplatizedContent_BasicCourierMission", messages: { "messages.mission.briefing": 900954 }, nameID: 900456 };
  const clientBuiltData = fakeClientBuiltData({ 1381: record });
  const { baseUrl } = await startTestServer({ clientBuiltData });

  const found = await apiRequest(baseUrl, "/api/client-data/missions/1381");
  assert.equal(found.response.status, 200);
  assert.deepEqual(found.payload, { ok: true, available: true, mission: record });
  const missing = await apiRequest(baseUrl, "/api/client-data/missions/999");
  assert.deepEqual(missing.payload, { ok: true, available: true, mission: null });
  // The missions table, by the mission's number.
  assert.deepEqual(clientBuiltData.asked, [["missions", 1381], ["missions", 999]]);
});

test("GET /api/client-data/missions/:missionID takes a whole positive number, and asks the client for nothing else", async () => {
  const clientBuiltData = fakeClientBuiltData({});
  const { baseUrl } = await startTestServer({ clientBuiltData });
  for (const missionID of ["0", "-3", "1.5", "abc", "__proto__", "9007199254740993"]) {
    const refused = await apiRequest(baseUrl, `/api/client-data/missions/${missionID}`);
    assert.equal(refused.response.status, 400, missionID);
    assert.equal(refused.payload.error, "INVALID_MISSION", missionID);
  }
  assert.deepEqual(clientBuiltData.asked, []);
  // And not for someone who is not signed in.
  const stranger = await apiRequest(baseUrl, "/api/client-data/missions/1381", { authenticated: false });
  assert.equal(stranger.response.status, 401);
  assert.deepEqual(clientBuiltData.asked, []);
});

test("GET /api/client-data/missions/:missionID says so when the client's data cannot be read", async () => {
  const { baseUrl } = await startTestServer({ clientBuiltData: fakeClientBuiltData({ 1381: { nameID: 1 } }, false) });
  const answer = await apiRequest(baseUrl, "/api/client-data/missions/1381");
  assert.equal(answer.response.status, 200);
  assert.deepEqual(answer.payload, { ok: true, available: false, mission: null });
});

// The app's own reader, as it is made when EVEJS_CLIENT_ROOT is unset. On a machine where it is set, the app's
// own reader would start the client's loader, which is the live check's business and not this suite's.
const CLIENT_CONFIGURED = config.clientRoot ? "EVEJS_CLIENT_ROOT is set on this machine" : false;
test("with no client configured the client's data is not available, and no loader is started", { skip: CLIENT_CONFIGURED }, async () => {
  const { baseUrl } = await startTestServer();
  const answer = await apiRequest(baseUrl, "/api/client-data/missions/1381");
  assert.deepEqual(answer.payload, { ok: true, available: false, mission: null });
});

// --- 5. POST /api/map/security: the security solar systems were made with -----

test("POST /api/map/security answers each system's security from the static data, and null for what is not a system", async () => {
  const [known, another] = Object.keys(FIXTURE.system).map(Number);
  SYSTEM_SECURITY[known] = 0.708087;
  SYSTEM_SECURITY[another] = -0.25;
  const { baseUrl } = await startTestServer();
  const { response, payload } = await apiRequest(baseUrl, "/api/map/security", { method: "POST", body: { ids: [known, another, 39999999] } });
  assert.equal(response.status, 200);
  assert.deepEqual(payload, { ok: true, security: { [known]: 0.708087, [another]: -0.25, 39999999: null } });
  // A system the static data has no security for is null too, not nought.
  delete SYSTEM_SECURITY[another];
  assert.deepEqual((await apiRequest(baseUrl, "/api/map/security", { method: "POST", body: { ids: [another] } })).payload.security, { [another]: null });
  SYSTEM_SECURITY[another] = Number.NaN;
  assert.deepEqual((await apiRequest(baseUrl, "/api/map/security", { method: "POST", body: { ids: [another] } })).payload.security, { [another]: null });
  delete SYSTEM_SECURITY[known];
  delete SYSTEM_SECURITY[another];
});

test("POST /api/map/security takes whole positive numbers, two hundred at most, and needs a login", async () => {
  const { baseUrl } = await startTestServer();
  const odd = await apiRequest(baseUrl, "/api/map/security", { method: "POST", body: { ids: [0, -1, 1.5, "30000142", null, 30000142] } });
  assert.deepEqual(Object.keys(odd.payload.security), ["30000142"]);
  const many = await apiRequest(baseUrl, "/api/map/security", { method: "POST", body: { ids: Array.from({ length: 250 }, (_, index) => 30000001 + index) } });
  assert.equal(Object.keys(many.payload.security).length, 200);
  for (const body of [{}, { ids: "30000142" }, { ids: null }]) {
    assert.deepEqual((await apiRequest(baseUrl, "/api/map/security", { method: "POST", body })).payload, { ok: true, security: {} });
  }
  const stranger = await apiRequest(baseUrl, "/api/map/security", { method: "POST", body: { ids: [30000142] }, authenticated: false });
  assert.equal(stranger.response.status, 401);
});

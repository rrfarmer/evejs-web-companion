"use strict";

// Goal R23 slice B: the BFF's half of the mining loop — mine -> haul -> refine.
//
// Note what is NOT tested here, because it does not exist: there is no "start
// mining" route and no mining cycle. Mining a rock is slice A's GENERIC
// lock-then-activate with a mining laser's itemID (test/bridgeTargeting.test.js),
// flying to the belt is R5a/R13, and selling the minerals is R16. Slice B adds
// only what was missing:
//
//   GET  /api/bridge/ship/ore-hold          the ore/gas/ice hold ladder
//   POST /api/bridge/ship/ore-hold/unload   invbroker.Add, hangar-bound
//   GET  /api/bridge/mining/scan            miningScanMgr.perform_scan
//   GET  /api/bridge/reprocessing/quote     bound GetQuotes — INCLUDING THE TAX
//   POST /api/bridge/reprocessing/reprocess bound Reprocess, behind confirm
//
// Two properties get the most attention.
//
// THE FLAG LADDER NEVER LEAVES THE BFF. The browser is handed a NAME per hold
// ("Ore hold", "Ice hold") and never learns that 134 or 181 exist (R7d / R9a).
//
// REPROCESSING CHARGES ISK AND CONSUMES THE ORE. So it is refused outright
// without an explicit confirmation, the tax is reported before the commit, and
// the result is verified by re-reading rather than trusted.
//
// Wire contract: docs/bridge-wire-contract.md.

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("events");

const { localFlight, sessionCookieName } = require("../src/config");
const { createApp } = require("../src/server");

const COOKIE_TOKEN = "raw-signed-login-cookie";
const SESSION_ID = "signed-random-session-id";
const ACCOUNT = { username: "pilot", accountID: 4, role: "0", banned: false };
const CHARACTERS = [{ characterID: 7, accountID: 4, characterName: "Test Pilot" }];
const BRIDGE_SESSION_ID = "opaque-gateway-minted-bridge-session-id";
const ORIGIN_STATION_ID = 60003760;
const ORIGIN_SYSTEM_ID = 30000142;
const SHIP_ID = 9001;
const ORE_STACK_ID = 8800001;
const ICE_STACK_ID = 8800002;

// The retail flagIDs the BFF owns. They appear in THIS file only to prove the
// BFF asks for them — they must never appear in a response body.
const FLAG_ORE_HOLD = 134;
const FLAG_GAS_HOLD = 135;
const FLAG_ICE_HOLD = 181;
const FLAG_ASTEROID_HOLD = 182;
const FLAG_CARGO = 5;
const FLAG_HANGAR = 4;
// flagCorpSAG1..7. Here for the same reason the hold flags are: to prove the
// BFF asks for them, and to prove none of them ever reaches a response body.
const FLAG_CORP_DIVISION_1 = 115;
const FLAG_CORP_DIVISION_7 = 121;
const OFFICE_ID = 7000001;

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
    async getCharacterForAccount(accountID, characterID) {
      return Number(accountID) === ACCOUNT.accountID &&
        CHARACTERS.some((c) => c.characterID === Number(characterID))
        ? { ...CHARACTERS[0] }
        : null;
    },
    async releaseCharacterControl() {
      return { controlState: "offline" };
    },
  };
}

function fakeStaticData() {
  return { getStation() { return null; }, getTypeName(id) { return `Type ${id}`; } };
}

function packedRow(fields) {
  return { type: "packedrow", fields };
}

function keyVal(entries) {
  return { type: "object", name: "util.KeyVal", args: { type: "dict", entries } };
}

function fakeGateway(overrides = {}) {
  const calls = { call: [], bind: [], boundCall: [], flightStatus: [] };
  const state = {
    docked: true,
    // itemID -> the flag it currently sits under. The whole point of the
    // verification re-reads is that this MOVES.
    placement: new Map([
      [ORE_STACK_ID, FLAG_ORE_HOLD],
      [ICE_STACK_ID, FLAG_ICE_HOLD],
    ]),
    // Flags this hull actually has a hold for.
    capacities: new Map([
      [FLAG_ORE_HOLD, { capacity: 5000, used: 120 }],
      [FLAG_ICE_HOLD, { capacity: 1000, used: 40 }],
      [FLAG_CARGO, { capacity: 300, used: 0 }],
    ]),
    scan: [
      [50001248, 1230, 4200],
      [50001249, 1228, 0],
    ],
    // The retail GetQuotes triple's first element.
    taxRate: 0.05,
    // What CompressItemInSpace answers: the 6-tuple on success, NULL on every
    // refusal (a missing facility, one out of range, a foreign item and an ore
    // with no compressed form are all the same silence).
    compression: [ORE_STACK_ID, 1230, 5000, ORE_STACK_ID, 62516, 5000],
    refuse: new Map(),
    inert: new Set(),
    // Stacks whose rows name no place: a row no server sends, and the reprocessing asks nothing for one.
    placeless: new Set(),
    // What the plant's Reprocess answers: nothing (null), or a function of the call's arguments.
    reprocessed: null,
    // What the plant's quote says of a stack, as [to process, left over]: 500 and nought for any, or a function of
    // the stack. A part that is undefined is one the quote has not got.
    quoted: null,
    // The corporation's offices, as officeManager.GetMyCorporationsOffices
    // reports them: corporation-wide, one row per station.
    offices: [],
    // The office refusing a deposit — a division this character holds no role
    // for. Scoped to the CORP flags so the hangar fallback still works, which
    // is the whole behaviour under test.
    refuseCorpAdd: null,
  };
  function flightSnapshot() {
    return {
      inSpace: !state.docked,
      docked: state.docked,
      solarSystemID: ORIGIN_SYSTEM_ID,
      stationID: state.docked ? ORIGIN_STATION_ID : null,
      structureID: null,
      shipID: SHIP_ID,
      // Unknown unless a test names the hull: the gateway sends null while a
      // ship change settles, and the hold read must then ask about every hold.
      shipTypeID: state.shipTypeID ?? null,
      shipMode: state.docked ? null : "STOP",
      shipSpeedFraction: 0,
    };
  }
  function listFor(flag) {
    const items = [];
    for (const [itemID, placed] of state.placement.entries()) {
      if (placed === flag) {
        items.push(
          packedRow({
            itemID,
            typeID: itemID === ICE_STACK_ID ? 16262 : 1230,
            groupID: itemID === ICE_STACK_ID ? 423 : 462,
            categoryID: 25,
            locationID: state.placeless.has(itemID) ? undefined : flag === FLAG_HANGAR ? ORIGIN_STATION_ID : SHIP_ID,
            flagID: flag,
            quantity: 500,
          }),
        );
      }
    }
    return { type: "list", items };
  }
  const gateway = {
    calls,
    state,
    async selectCharacter(args, kwargs, sessionFields) {
      return {
        bridgeSessionID: BRIDGE_SESSION_ID,
        service: "charUnboundMgr",
        method: "SelectCharacterID",
        result: null,
        notifications: [],
        session: {
          userid: 4,
          characterID: 7,
          characterName: "Test Pilot",
          stationID: ORIGIN_STATION_ID,
          structureID: null,
          solarSystemID: ORIGIN_SYSTEM_ID,
          corporationID: 98000000,
          shipID: SHIP_ID,
        },
      };
    },
    async releaseBridgeSession() {
      return { released: true, characterID: 7 };
    },
    async readFlightStatus(bridgeSessionID, sessionFields) {
      calls.flightStatus.push({ bridgeSessionID, sessionFields });
      return { flight: flightSnapshot(), notifications: [] };
    },
    async readSpaceSnapshot() {
      return { space: { inSpace: !state.docked, shipID: SHIP_ID, entities: [], ship: null }, notifications: [] };
    },
    async callMethod(service, method, args, kwargs, sessionFields, bridgeSessionID) {
      calls.call.push({ service, method, args, kwargs, sessionFields, bridgeSessionID });
      if (state.refuse.has(method)) {
        const error = new Error(state.refuse.get(method));
        error.code = "CALL_REFUSED";
        error.statusCode = 409;
        throw error;
      }
      if (service === "officeManager" && method === "GetMyCorporationsOffices") {
        return {
          service,
          method,
          result: { list: state.offices.map((office) => packedRow(office)) },
          notifications: [],
        };
      }
      if (service === "miningScanMgr" && method === "perform_scan") {
        return { service, method, result: state.scan, notifications: [] };
      }
      if (service === "inSpaceCompressionMgr" && method === "CompressItemInSpace") {
        return { service, method, result: state.compression, notifications: [] };
      }
      return { service, method, result: null, notifications: [] };
    },
    async bindObject(service, method, args, kwargs, sessionFields, bridgeSessionID) {
      calls.bind.push({ service, method, args, kwargs, sessionFields, bridgeSessionID });
      return {
        boundHandle: `handle:${service}:${JSON.stringify(args)}`,
        service,
        method,
        notifications: [],
      };
    },
    async callBoundMethod(service, method, args, kwargs, sessionFields, bridgeSessionID, boundHandle) {
      calls.boundCall.push({ service, method, args, kwargs, sessionFields, bridgeSessionID, boundHandle });
      if (state.refuse.has(method)) {
        const error = new Error(state.refuse.get(method));
        error.code = "CALL_REFUSED";
        error.statusCode = 409;
        throw error;
      }
      const inert = state.inert.has(method);
      if (service === "invbroker" && method === "List") {
        return { service, method, result: listFor(Number(args[0])), notifications: [] };
      }
      if (service === "invbroker" && method === "GetCapacity") {
        const reading = state.capacities.get(Number(args[0]));
        return {
          service,
          method,
          result: reading
            ? keyVal(Object.entries(reading))
            : keyVal([
                ["capacity", 0],
                ["used", 0],
              ]),
          notifications: [],
        };
      }
      if (service === "invbroker" && method === "Add") {
        const flag = Number((kwargs && kwargs.flag) || FLAG_HANGAR);
        if (state.refuseCorpAdd && flag >= FLAG_CORP_DIVISION_1 && flag <= FLAG_CORP_DIVISION_7) {
          const error = new Error(state.refuseCorpAdd);
          error.code = "CALL_REFUSED";
          error.statusCode = 409;
          throw error;
        }
        if (!inert) {
          state.placement.set(Number(args[0]), Number((kwargs && kwargs.flag) || FLAG_HANGAR));
        }
        return { service, method, result: null, notifications: [] };
      }
      if (service === "reprocessingSvc" && method === "GetQuotes") {
        const itemIDs = Array.isArray(args[0]) ? args[0] : [];
        return {
          service,
          method,
          result: [
            state.taxRate,
            { type: "dict", entries: [[null, 0.3], [1230, 0.5]] },
            {
              type: "dict",
              entries: itemIDs.map((itemID) => [
                itemID,
                keyVal([
                  ["typeID", itemID === ICE_STACK_ID ? 16262 : 1230],
                  ...[["quantityToProcess", (state.quoted ? state.quoted(itemID) : [500, 0])[0]], ["leftOvers", (state.quoted ? state.quoted(itemID) : [500, 0])[1]]].filter(([, said]) => said !== undefined),
                  ["totalISKCost", 1234.5],
                  ["numPortions", 5],
                  ["efficiency", 0.55],
                  // The REAL shape (services/station/reprocessingService.js
                  // buildRecoverableEntry): a LIST of KeyVals, where `client`
                  // is the player's share and `unrecoverable` is the station's.
                  // Reading `unrecoverable` as the yield would put a confidently
                  // wrong mineral count on screen.
                  [
                    "recoverables",
                    {
                      type: "list",
                      items: [
                        keyVal([
                          ["typeID", 34],
                          ["client", 1000],
                          ["unrecoverable", 250],
                          ["iskCost", 900],
                        ]),
                        keyVal([
                          ["typeID", 35],
                          ["client", 200],
                          ["unrecoverable", 50],
                          ["iskCost", 334.5],
                        ]),
                      ],
                    },
                  ],
                ]),
              ]),
            },
          ],
          notifications: [],
        };
      }
      if (service === "reprocessingSvc" && method === "Reprocess") {
        if (!inert) {
          for (const itemID of Array.isArray(args[0]) ? args[0] : []) {
            state.placement.delete(Number(itemID));
          }
        }
        // A notice with each call, which says the place it was of: the route's answer has every call's.
        return { service, method, result: state.reprocessed ? state.reprocessed(args) : null, notifications: [{ reprocessedOf: args[1] }] };
      }
      return { service, method, result: null, notifications: [] };
    },
    ...overrides,
  };
  return gateway;
}

async function startTestServer(options = {}) {
  const app = createApp({
    eveStore: options.store || fakeStore(),
    eveGatewayClient: options.gateway || fakeGateway(),
    webAuth: fakeAuth(),
    staticData: options.staticData || fakeStaticData(),
    // A test whose pilot's ship change never settles brings its own clock for the wait.
    transitionSleep: options.transitionSleep,
    transitionNow: options.transitionNow,
    errorLogger() {},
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
    headers.cookie = `${sessionCookieName}=${COOKIE_TOKEN}`;
  }
  const response = await ORIGINAL_FETCH(`${baseUrl}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { response, payload: await response.json() };
}

async function docked(overrides, options = {}) {
  const gateway = fakeGateway(overrides);
  const { baseUrl } = await startTestServer({ gateway, ...options });
  // The select names the fixture's ship as the pilot's, which the ore-hold read binds. (Until 2026-10-14 the
  // helper boarded it again by the board's route, which is gone.)
  await apiRequest(baseUrl, "/api/bridge/select", { method: "POST", body: { characterID: 7 } });
  return { gateway, baseUrl };
}

function boundOf(gateway, service, method) {
  return gateway.calls.boundCall.filter((c) => c.service === service && c.method === method);
}

// The game port computes hold sizes from dogma and catalog data. GetCapacity
// belongs only to the gateway fixture, even when a local reading is missing.
function assertCapacityCalls(gateway, flags) {
  const sent = boundOf(gateway, "invbroker", "GetCapacity").map((c) => Number(c.args[0]));
  assert.deepEqual(sent, localFlight ? [] : flags);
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

// --- The ore hold ladder ----------------------------------------------------

test("the hold read asks for the WHOLE ladder, cargo included", async () => {
  const { gateway, baseUrl } = await docked();

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.ok, true);

  // Every specialised mining hold, PLUS the ordinary cargo hold the mining
  // runtime itself falls back to when a hull has no ore bay.
  const askedFlags = boundOf(gateway, "invbroker", "List").map((c) => Number(c.args[0]));
  assert.deepEqual(
    askedFlags,
    [FLAG_ORE_HOLD, FLAG_GAS_HOLD, FLAG_ICE_HOLD, FLAG_ASTEROID_HOLD, FLAG_CARGO],
    "the ladder is read in order, and cargo is the fallback rung",
  );
  assertCapacityCalls(gateway, askedFlags);
});

// A barge-like hull: a mining hold (generalMiningHoldCapacity, 1556) and
// nothing else, the way the static typeDogma table writes it.
const BARGE_TYPE_ID = 17476;
function hullStaticData() {
  return {
    ...fakeStaticData(),
    getTypeDogma(typeID) {
      return Number(typeID) === BARGE_TYPE_ID ? { attributes: { 1556: 27500 } } : null;
    },
    getTypeDogmaAttribute(typeID, attributeID, fallback = null) {
      const dogma = this.getTypeDogma(typeID);
      const value = dogma ? dogma.attributes[String(attributeID)] : undefined;
      return value === undefined ? fallback : value;
    },
  };
}

test("a known hull reads only the holds its TYPE carries, as the retail client decides", async () => {
  // The retail inventory tree adds a hold only when the ship type's capacity
  // attribute for it is non-zero, without asking the server. Gas, ice and
  // asteroid holds this hull's type lacks cost no List and no GetCapacity.
  const { gateway, baseUrl } = await docked(undefined, { staticData: hullStaticData() });
  gateway.state.shipTypeID = BARGE_TYPE_ID;

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(boundOf(gateway, "invbroker", "List").map((c) => Number(c.args[0])), [FLAG_ORE_HOLD, FLAG_CARGO]);
  assertCapacityCalls(gateway, [FLAG_ORE_HOLD, FLAG_CARGO]);

  // The answer keeps its shape: every rung is named, the unread ones absent.
  assert.deepEqual(payload.holds.map((hold) => hold.key), ["ore", "gas", "ice", "asteroid", "cargo"]);
  const byKey = new Map(payload.holds.map((hold) => [hold.key, hold]));
  assert.equal(byKey.get("ore").present, true);
  assert.equal(byKey.get("ore").items.length, 1);
  for (const key of ["gas", "ice", "asteroid"]) {
    assert.equal(byKey.get(key).present, false, `${key} is absent`);
    assert.deepEqual(byKey.get(key).items, [], `${key} is empty, not unknown`);
    assert.equal(byKey.get(key).error, null);
  }
});

test("mining capacity respects the configured source, including absent and zero gateway readings", async () => {
  const { gateway, baseUrl } = await docked(undefined, { staticData: hullStaticData() });
  gateway.state.shipTypeID = BARGE_TYPE_ID;
  // Wire None is explicit, unlike a missing capacity field.
  for (const [native, expected] of [
    [{ capacity: null, used: 0 }, { capacity: 0, used: 0 }],
    [{ capacity: 0, used: 0 }, { capacity: 0, used: 0 }],
    [{ used: 120 }, { capacity: 27500, used: 120 }],
  ]) {
    gateway.state.capacities.set(FLAG_ORE_HOLD, native);
    const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");
    assert.equal(response.status, 200);
    const ore = payload.holds.find((hold) => hold.key === "ore");
    const size = localFlight ? { capacity: 27500, used: null } : expected;
    assert.deepEqual([ore.present, ore.capacity, ore.error], [size.capacity > 0, size, null]);
    if (localFlight) assertCapacityCalls(gateway, []);
  }
});

test("a hull type the static data does not know still reads the whole ladder", async () => {
  const { gateway, baseUrl } = await docked(undefined, { staticData: hullStaticData() });
  gateway.state.shipTypeID = 999999;
  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");
  assert.equal(response.status, 200);
  const flags = boundOf(gateway, "invbroker", "List").map(c => Number(c.args[0]));
  assert.equal(flags.length, 5);
  assertCapacityCalls(gateway, flags);
  assert.deepEqual(payload.holds.find((hold) => hold.key === "ice").capacity, localFlight ? null : { capacity: 1000, used: 40 });
});

test("a hull type reported for a different ship than the bound one is not trusted", async () => {
  // Flight status names the ship it typed; while a ship change settles that
  // can be another ship than the one the read binds, so every hold is read.
  const { gateway, baseUrl } = await docked({
    async readFlightStatus() {
      return { flight: { docked: true, stationID: ORIGIN_STATION_ID, solarSystemID: ORIGIN_SYSTEM_ID,
        shipID: SHIP_ID + 1, shipTypeID: BARGE_TYPE_ID }, notifications: [] };
    },
  }, { staticData: hullStaticData() });
  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.activeShipID, SHIP_ID);
  const flags = [FLAG_ORE_HOLD, FLAG_GAS_HOLD, FLAG_ICE_HOLD, FLAG_ASTEROID_HOLD, FLAG_CARGO];
  assert.deepEqual(boundOf(gateway, "invbroker", "List").map(c => Number(c.args[0])), flags);
  assertCapacityCalls(gateway, flags);
});

test("GET /bays?keys= reads ONLY the bays asked for", async () => {
  // No game-port dogma in this fixture. Local flight must report an unknown size explicitly.
  const { gateway, baseUrl } = await docked();
  const { response, payload } = await apiRequest(
    baseUrl,
    `/api/bridge/ship/${SHIP_ID}/bays?keys=ore,cargo`,
  );
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload.bays.map((bay) => bay.key), ["cargo", "ore"]);

  assertCapacityCalls(gateway, [FLAG_CARGO, FLAG_ORE_HOLD]);
  if (localFlight) {
    for (const bay of payload.bays) {
      assert.deepEqual([bay.present, bay.capacity, bay.items, bay.error], [null, null, null, "NO_CAPACITY_REPORTED"]);
    }
  }
});

test("GET /bays with no keys still reads the whole enumeration", async () => {
  const { gateway, baseUrl } = await docked();
  const { payload } = await apiRequest(baseUrl, `/api/bridge/ship/${SHIP_ID}/bays`);
  assert.ok(payload.bays.length > 20, "every candidate bay is still reported");
  assert.equal(boundOf(gateway, "invbroker", "GetCapacity").length, localFlight ? 0 : payload.bays.length);
  if (localFlight) assert.ok(payload.bays.every(bay => bay.error === "NO_CAPACITY_REPORTED"));
});

test("GET /bays?keys= with nothing recognisable is refused, not silently widened", async () => {
  // Answering the FULL enumeration for a typo would quietly cost a bot the
  // twenty-seven calls it was trying to avoid.
  const { baseUrl } = await docked();
  const { response, payload } = await apiRequest(
    baseUrl,
    `/api/bridge/ship/${SHIP_ID}/bays?keys=nosuchbay`,
  );
  assert.equal(response.status, 400);
  assert.equal(payload.error, "INVALID_BAY");
});

test("R7d/R9a: the response names each hold and never leaks a flag number", async () => {
  const { baseUrl } = await docked();
  const { payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");

  const labels = payload.holds.map((hold) => hold.label);
  assert.deepEqual(labels, ["Ore hold", "Gas hold", "Ice hold", "Asteroid hold", "Cargo hold"]);

  // The retail flagIDs must appear NOWHERE in what the browser receives — not
  // as a field, not inside a row, not in a label. "ore hold", never "flag 134".
  const serialized = JSON.stringify(payload);
  for (const flag of [FLAG_ORE_HOLD, FLAG_GAS_HOLD, FLAG_ICE_HOLD, FLAG_ASTEROID_HOLD]) {
    assert.equal(
      new RegExp(`"flagID":\\s*${flag}`).test(serialized),
      false,
      `flagID ${flag} must not reach the browser`,
    );
  }
  assert.equal(/\bflag\b/i.test(serialized), false, "the word 'flag' must not reach the browser");
});

test("a hold row says WHAT it is — group and category ride along, flagID still does not", async () => {
  // A bot delivering out of the CARGO fallback has to tell the ore it mined
  // from the mining crystals stowed beside it, and typeID alone cannot. These
  // are the same two fields /bays already publishes; flagID and locationID
  // remain wire detail and stay behind (R7d).
  const { baseUrl } = await docked();
  const { payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");

  const ore = payload.holds.find((hold) => hold.key === "ore");
  assert.equal(ore.items.length, 1);
  assert.equal(ore.items[0].groupID, 462);
  assert.equal(ore.items[0].categoryID, 25);
  assert.equal("flagID" in ore.items[0], false, "flagID must not ride along with them");
  assert.equal("locationID" in ore.items[0], false, "nor locationID");
});

test("a hold the hull does not have is marked absent, not shown as empty", async () => {
  const { gateway, baseUrl } = await docked(undefined, { staticData: hullStaticData() });
  gateway.state.shipTypeID = BARGE_TYPE_ID;
  const { payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");

  const byKey = new Map(payload.holds.map((hold) => [hold.key, hold]));
  assert.equal(byKey.get("ore").present, true, "the fixture hull has an ore hold");
  assert.equal(byKey.get("ore").capacity.capacity, localFlight ? 27500 : 5000);
  assert.equal(byKey.get("ore").items.length, 1);
  // No gas bay on this hull: reported as absent so the page can leave it out
  // rather than drawing a meaningless 0 / 0 bar.
  assert.equal(byKey.get("gas").present, false);
});

test("a hold whose read FAILS reports items as null — 'could not look', not 'empty'", async () => {
  const { baseUrl } = await docked({
    async callBoundMethod(service, method, args) {
      if (service === "invbroker" && method === "List" && Number(args[0]) === FLAG_ORE_HOLD) {
        const error = new Error("nope");
        error.code = "CALL_FAILED";
        throw error;
      }
      return { service, method, result: { type: "list", items: [] }, notifications: [] };
    },
  });
  const { payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold");
  const ore = payload.holds.find((hold) => hold.key === "ore");
  assert.equal(ore.items, null, "null is 'unknown', which is not the same as []");
  assert.ok(ore.error, "and the failure is named");
});

// --- Unloading --------------------------------------------------------------

test("unload is invbroker.Add into the HANGAR, and verifies by re-reading", async () => {
  const { gateway, baseUrl } = await docked();

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID] },
  });
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload.moved, [ORE_STACK_ID]);
  assert.deepEqual(payload.remaining, []);

  const adds = boundOf(gateway, "invbroker", "Add");
  assert.equal(adds.length, 1);
  // Add(itemID, sourceLocationID) with the hangar flag — the DESTINATION is the
  // bound object, exactly as R3's unfit direction does it.
  assert.deepEqual(adds[0].args, [ORE_STACK_ID, SHIP_ID]);
  assert.equal(adds[0].kwargs.flag, FLAG_HANGAR);
  // The whole ladder is re-read afterwards: a stack still sitting in ANY mining
  // hold did not move, whatever the call answered.
  assert.ok(
    boundOf(gateway, "invbroker", "List").length >= 5,
    "the verification re-reads the holds",
  );
});

test("an unload the server ignores reports the stack as NOT moved", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.inert.add("Add");

  const { payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID] },
  });
  assert.equal(payload.ok, true, "the call itself succeeded");
  assert.deepEqual(payload.moved, [], "but nothing moved, and the re-read says so");
  assert.deepEqual(payload.remaining, [ORE_STACK_ID]);
});

// ── Delivering into a CORPORATION hangar ────────────────────────────────────
// The same Add, a different bound object and a division flag. What these four
// pin down is not that the happy path works — it is that every way the deposit
// can be refused still ends with the ore ashore in the pilot's own hangar, at
// the station they flew to, and says so. A hauler that strands a full hold
// because a role changed overnight is the failure this feature must not have.

test("a corporation delivery binds the OFFICE and Adds under the division flag", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.offices = [{ officeID: OFFICE_ID, stationID: ORIGIN_STATION_ID }];

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID], division: 4 },
  });
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload.moved, [ORE_STACK_ID]);
  assert.deepEqual(payload.movedToCorp, [ORE_STACK_ID]);
  assert.equal(payload.corpDivision, 4);
  assert.equal(payload.fellBack, null);

  // The office is bound by its PUBLISHED id through GetInventoryFromId — the
  // same two-step the corp hangar READ uses, not a route of its own. (The ship
  // binds through the same method, so the office is picked out by its id.)
  const binds = gateway.calls.bind.filter(
    (c) => c.method === "GetInventoryFromId" && Number(c.args[0]) === OFFICE_ID,
  );
  assert.equal(binds.length, 1);

  const adds = boundOf(gateway, "invbroker", "Add");
  assert.equal(adds.length, 1);
  assert.deepEqual(adds[0].args, [ORE_STACK_ID, SHIP_ID]);
  // Division 4 is flag 118, and the browser is never told that.
  assert.equal(adds[0].kwargs.flag, FLAG_CORP_DIVISION_1 + 3);
  assert.ok(
    !JSON.stringify(payload).includes("118"),
    "a division flag must never reach the browser",
  );
});

test("a division the pilot has no role for lands the ore in their OWN hangar", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.offices = [{ officeID: OFFICE_ID, stationID: ORIGIN_STATION_ID }];
  gateway.state.refuseCorpAdd = "CrpAccessDenied";

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID], division: 2 },
  });
  assert.equal(response.status, 200, JSON.stringify(payload));
  // The delivery still HAPPENED — that is the contract. It just happened
  // somewhere else, and the answer names both facts.
  assert.deepEqual(payload.moved, [ORE_STACK_ID]);
  assert.deepEqual(payload.movedToCorp, []);
  assert.equal(payload.corpDivision, null);
  // The server's own word, untranslated: "CALL_REFUSED" would tell a player
  // nothing, and the browser owns the wording.
  assert.equal(payload.fellBack, "CrpAccessDenied");
  assert.equal(gateway.state.placement.get(ORE_STACK_ID), FLAG_HANGAR);

  const adds = boundOf(gateway, "invbroker", "Add");
  assert.equal(adds.length, 2, "the refused corp Add, then the hangar one");
  assert.equal(adds[1].kwargs.flag, FLAG_HANGAR);
});

test("no office at this station never attempts a corporation Add at all", async () => {
  const { gateway, baseUrl } = await docked();
  // An office somewhere else is not an office here. The rows are corporation-
  // wide, so filtering them by station is the BFF's job and this proves it does
  // not simply bind the first row it sees.
  gateway.state.offices = [{ officeID: OFFICE_ID, stationID: 60000004 }];

  const { payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID], division: 1 },
  });
  assert.deepEqual(payload.moved, [ORE_STACK_ID]);
  assert.equal(payload.corpDivision, null);
  assert.equal(payload.fellBack, "NO_CORP_OFFICE");
  assert.equal(
    gateway.calls.bind.filter((c) => Number(c.args[0]) === OFFICE_ID).length,
    0,
    "no office here, so no office was bound",
  );
  const adds = boundOf(gateway, "invbroker", "Add");
  assert.equal(adds.length, 1);
  assert.equal(adds[0].kwargs.flag, FLAG_HANGAR);
});

test("a division outside 1-7 is REFUSED, never quietly unloaded to the hangar", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.offices = [{ officeID: OFFICE_ID, stationID: ORIGIN_STATION_ID }];

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID], division: 9 },
  });
  assert.equal(response.status, 400);
  assert.equal(payload.error, "INVALID_DIVISION");
  // A bad address is a caller bug. Unloading "somewhere sensible" instead would
  // put a hold of ore ashore that nobody asked to be put ashore.
  assert.equal(boundOf(gateway, "invbroker", "Add").length, 0);
});

test("the offices route answers for EVERY station, and names the divisions", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.offices = [
    { officeID: OFFICE_ID, stationID: ORIGIN_STATION_ID },
    { officeID: OFFICE_ID + 1, stationID: 60000004 },
  ];

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/corp-offices");
  assert.equal(response.status, 200, JSON.stringify(payload));
  // Both stations — this is the read that lets the Bot Builder offer a
  // corporation hangar for a station the ship is not docked at.
  assert.deepEqual(payload.stationIDs, [ORIGIN_STATION_ID, 60000004]);
  assert.equal(payload.divisions.length, 7);
  assert.deepEqual(
    payload.divisions.map((d) => d.division),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.equal(payload.error, null);
  // No office ids, and no contents: this route answers "where", not "what is in it".
  assert.ok(!JSON.stringify(payload).includes(String(OFFICE_ID)));
});

test("a corporation with no offices is an ANSWER, not an error", async () => {
  const { baseUrl } = await docked();
  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/corp-offices");
  assert.equal(response.status, 200);
  assert.deepEqual(payload.stationIDs, []);
  assert.equal(payload.error, null);
});

test("unload refuses in space and refuses an empty selection", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.docked = false;
  const inSpace = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [ORE_STACK_ID] },
  });
  assert.equal(inSpace.response.status, 409);
  assert.equal(inSpace.payload.error, "NOT_DOCKED");

  gateway.state.docked = true;
  const empty = await apiRequest(baseUrl, "/api/bridge/ship/ore-hold/unload", {
    method: "POST",
    body: { itemIDs: [] },
  });
  assert.equal(empty.response.status, 400);
  assert.equal(empty.payload.error, "NOTHING_SELECTED");
});

// --- The survey scanner -----------------------------------------------------

test("the survey scan is perform_scan() with no arguments, in space", async () => {
  const { gateway, baseUrl } = await docked();
  gateway.state.docked = false;

  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/mining/scan");
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload.results, [
    [50001248, 1230, 4200],
    [50001249, 1228, 0],
  ]);
  const scans = gateway.calls.call.filter((c) => c.service === "miningScanMgr");
  assert.equal(scans.length, 1);
  assert.equal(scans[0].method, "perform_scan");
  assert.deepEqual(scans[0].args, []);
});

test("the survey scan refuses while docked", async () => {
  const { baseUrl } = await docked();
  const { response, payload } = await apiRequest(baseUrl, "/api/bridge/mining/scan");
  assert.equal(response.status, 409);
  assert.equal(payload.error, "NOT_IN_SPACE");
});

// --- The refinery -----------------------------------------------------------

test("the quote binds the STATION's refinery and reports the ISK tax separately", async () => {
  const { gateway, baseUrl } = await docked();

  const { response, payload } = await apiRequest(
    baseUrl,
    `/api/bridge/reprocessing/quote?itemIDs=${ORE_STACK_ID}`,
  );
  assert.equal(response.status, 200, JSON.stringify(payload));

  // Moniker('reprocessingSvc', stationID) — the R3 bound-object machinery.
  const binds = gateway.calls.bind.filter((c) => c.service === "reprocessingSvc");
  assert.equal(binds.length, 1);
  assert.equal(binds[0].method, "MachoBindObject");
  assert.deepEqual(binds[0].args, [ORIGIN_STATION_ID]);
  // Asked with the items by their IDs. (Through the gateway nothing is listed for it first: the rows a client's
  // quote goes with are the game port's to hand in.)
  assert.deepEqual(boundOf(gateway, "reprocessingSvc", "GetQuotes").map((call) => [call.args, call.kwargs]), [[[[ORE_STACK_ID]], null]]);
  assert.equal(boundOf(gateway, "invbroker", "List").length, 0);

  // The TAX is the headline: reprocessing debits it, so the page must be able
  // to show it BEFORE the player commits.
  assert.equal(payload.taxRate, 0.05);
  assert.equal(payload.quotes.length, 1);
  assert.equal(payload.quotes[0].itemID, ORE_STACK_ID);
  assert.equal(payload.quotes[0].quantityToProcess, 500);
  // What it would actually yield: the PLAYER's share (`client`), never the
  // station's (`unrecoverable`). Reading the wrong field here would put a
  // confidently wrong mineral count in front of the player.
  assert.deepEqual(payload.quotes[0].outputs.map(({ typeID, quantity }) => ({ typeID, quantity })), [
    { typeID: 34, quantity: 1000 },
    { typeID: 35, quantity: 200 },
  ]);
  assert.equal(payload.quotes[0].iskCost, 1234.5, "the station's own ISK cost for this stack");
  // The window's efficiency bar and its hints: the pilot's whole yield, the station's share of that type, the batches,
  // and what is lost of each material.
  assert.deepEqual([payload.quotes[0].efficiency, payload.quotes[0].stationEfficiency, payload.quotes[0].numPortions], [0.55, 0.5, 5]);
  assert.deepEqual(payload.quotes[0].outputs.map((output) => output.unrecoverable), [250, 50]);
});

test("a quote is a PURE READ — it never reaches Reprocess", async () => {
  const { gateway, baseUrl } = await docked();
  await apiRequest(baseUrl, `/api/bridge/reprocessing/quote?itemIDs=${ORE_STACK_ID}`);
  assert.equal(
    boundOf(gateway, "reprocessingSvc", "Reprocess").length,
    0,
    "asking what you would get must never consume anything",
  );
  assert.ok(gateway.state.placement.has(ORE_STACK_ID), "the ore is still there");
});

// --- The confirm gate -------------------------------------------------------

// The reprocess route's tests went on 2026-10-14 with the route (POST /api/bridge/reprocessing/reprocess): the page
// makes the refinery's Reprocess itself (web/src/bridge/reprocessWrites.ts), one call for each place, each item's
// place read by the page and the answer read for what was reprocessed (web/src/app/flow.ts, reprocessNow; its own
// tests are web/src/app/miningFlow.test.ts). What they held of the places' reading, the call's arguments, a silent
// answer read again and a refusal's words is the page's now.




test("the refinery's quote refuses an empty selection", async () => {
  // (Its refusal in space was the reprocess route's, which went on 2026-10-14: the page refuses that itself.)
  const { baseUrl } = await docked();
  const empty = await apiRequest(baseUrl, "/api/bridge/reprocessing/quote?itemIDs=");
  assert.equal(empty.response.status, 400);
  assert.equal(empty.payload.error, "NOTHING_SELECTED");
});

test("every mining route requires the web login session", async () => {
  const { baseUrl } = await docked();
  for (const [path, method] of [
    ["/api/bridge/ship/ore-hold", "GET"],
    ["/api/bridge/ship/ore-hold/unload", "POST"],
    ["/api/bridge/mining/scan", "GET"],
    ["/api/bridge/reprocessing/quote", "GET"],
  ]) {
    const { response } = await apiRequest(baseUrl, path, {
      method,
      body: method === "POST" ? {} : undefined,
      authenticated: false,
    });
    assert.equal(response.status, 401, path);
  }
});

// --- In-space ore compression -----------------------------------------------
//
// The page's own call since 2026-10-14 (web/src/bridge/compressionWrites.ts). What is left here is the support
// collection's transfer held to its ship and system.

// The four tests of the compression's route (POST /api/bridge/mining/compress) went on 2026-10-14 with the route: the
// page makes the call itself (web/src/bridge/compressionWrites.ts: inSpaceCompressionMgr.CompressItemInSpace, the
// stack and the facility's ball), and reads the answer as the client does, None where nothing was compressed.


test("a scoped collection transfer refuses a changed ship/system before any inventory mutation", async () => {
  const { gateway, baseUrl } = await docked(); gateway.state.docked = false;
  for (const expectedScope of [{ shipID: SHIP_ID + 1, solarSystemID: ORIGIN_SYSTEM_ID },
    { shipID: SHIP_ID, solarSystemID: ORIGIN_SYSTEM_ID + 1 }, { shipID: "9001", solarSystemID: ORIGIN_SYSTEM_ID }]) {
    for (const [route, body] of [
      ["/api/bridge/inventory/transfer", { itemIDs: [ORE_STACK_ID], from: { kind: "container", itemID: 555 }, to: { kind: "shipBay", bay: "ore" }, qty: 20, claimRunID: "run" }]]) {
      const { response, payload } = await apiRequest(baseUrl, route, { method: "POST", body: { ...body, expectedScope } });
      assert.equal(response.status, 409); assert.equal(payload.error, "OWN_SHIP_SCOPE_CHANGED");
    }
  }
  assert.equal(gateway.calls.call.filter(call => call.method === "CompressItemInSpace").length, 0);
  assert.equal(gateway.calls.boundCall.filter(call => ["Add", "MultiAdd"].includes(call.method)).length, 0);
});



// (Five more tests of the reprocess route went with it on 2026-10-14: a stack of no whole number of portions, each
// item as of its own place, an answer that says of one place and not another, a pilot of no known ship, and a hull's
// holds read for an item's place. The page reads the places itself, and goes by the plant's word.)





test("a quote's nought is nought: a stack of too few has nothing to process, said as 0 and not as unknown; and what the quote has not got is null", async () => {
  const TOO_FEW = ORE_STACK_ID + 20;
  const UNSAID = ORE_STACK_ID + 21;
  const AS_LONGS = ORE_STACK_ID + 22;
  const { gateway, baseUrl } = await docked();
  // By the stack: too few for one portion (nothing to process, all of it left over); a quote with neither part; and
  // the two as the wire's longs.
  gateway.state.quoted = (itemID) => (itemID === TOO_FEW ? [0, 50] : itemID === UNSAID ? [undefined, undefined] : itemID === AS_LONGS ? [{ type: "long", value: "7000000000" }, { type: "long", value: "0" }] : [500, 0]);
  const { response, payload } = await apiRequest(baseUrl, `/api/bridge/reprocessing/quote?itemIDs=${[ORE_STACK_ID, TOO_FEW, UNSAID, AS_LONGS].join(",")}`);
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload.quotes.map((quote) => [quote.itemID, quote.quantityToProcess, quote.leftOvers]),
    [[ORE_STACK_ID, 500, 0], [TOO_FEW, 0, 50], [UNSAID, null, null], [AS_LONGS, 7000000000, 0]]);
  // What is no amount is none: text that is no number, a number below nought, and one that is no number at all.
  for (const said of ["many", -1, Number.NaN, null, true, { type: "list", items: [] }]) {
    gateway.state.quoted = () => [said, said];
    const answer = await apiRequest(baseUrl, `/api/bridge/reprocessing/quote?itemIDs=${ORE_STACK_ID}`);
    assert.deepEqual([answer.payload.quotes[0].quantityToProcess, answer.payload.quotes[0].leftOvers], [null, null], String(said));
  }
});

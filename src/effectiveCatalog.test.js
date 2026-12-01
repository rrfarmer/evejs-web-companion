"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { loginProgram, marshal } = require("../test/helpers/catalogLogin");
const { createClientBuiltData } = require("./clientData/clientBuiltData");
const { createSdeBuiltData } = require("./clientData/sdeBuiltData");
const { createInProcessFetch } = require("./inProcessFetch");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "wc-effective-catalog-"));
process.env.EVEJS_WEB_POC_DATA_DIR = path.join(scratch, "wc");
process.env.EVEJS_GAMESTORE_DATA_DIR = path.join(scratch, "static");
process.env.EVEJS_SDE_DIR = path.join(scratch, "sde");
process.env.EVEJS_CLIENT_ROOT = "";
test.after(() => {
  const resolved = fs.realpathSync(scratch);
  assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
  assert.match(path.basename(resolved), /^wc-effective-catalog-/);
  fs.rmSync(resolved, { recursive: true, force: true });
});

const FixtureHauler = 2100000919;
const Bestower = 1944;
const OtherHull = 2100000920;
const ModModule = 2100000921;
const ModMaterial = 2100000922;
const Unknown = 2100000999;
const ModEffect = 2100000998;
const Afterburner = 12056;
const AmarrHauler = 3343;
const SpaceshipCommand = 3327;
const corporationID = 20;
const characterID = 10;
const account = { accountID: 7, username: "fixture", banned: false };

function type(typeID, name, categoryID, groupID) {
  return { typeID, name, categoryID, groupID, published: true, volume: 123, basePrice: 500, portionSize: 1, marketGroupID: 85 };
}

const installed = [
  type(Bestower, "Bestower", 6, 28), type(Afterburner, "10MN Afterburner I", 7, 46),
  type(AmarrHauler, "Amarr Hauler", 16, 257), type(SpaceshipCommand, "Spaceship Command", 16, 257),
];
const stockTypes = new Map(installed.map(row => [row.typeID, row]));
function staticTable(name, value) {
  const directory = path.join(process.env.EVEJS_GAMESTORE_DATA_DIR, name);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "data.json"), JSON.stringify(value));
}
staticTable("itemTypes", { types: installed });
staticTable("typeDogma", { typesByTypeID: { [Bestower]: { attributes: { 182: AmarrHauler, 277: 1 }, effects: [] } } });

const { createApp } = require("./server");
const { GamePortSession } = require("./gamePort/session");
const { createEffectiveCatalog } = require("./effectiveCatalog");

const nativeCatalog = {
  additions: {
    itemTypes: [
      type(FixtureHauler, "FixtureHauler", 6, 28), type(OtherHull, "Test Mod Transport", 6, 999),
      type(ModModule, "Test Mod Module", 7, 46), type(ModMaterial, "Test Mod Material", 4, 18),
    ],
    typeDogma: {
      [FixtureHauler]: { typeID: FixtureHauler, attributes: { 12: 5, 182: AmarrHauler, 277: 1 }, effects: [] },
      [OtherHull]: { typeID: OtherHull, attributes: { 12: 4 }, effects: [] },
      [ModModule]: { typeID: ModModule, attributes: { 73: 1000 }, effects: [ModEffect], defaultEffectID: ModEffect },
    },
  },
  effects: { [ModEffect]: { effectID: ModEffect, name: "fixtureCycle", effectCategoryID: 1, durationAttributeID: 73 } },
};

function savedFitting(fittingID, name, shipTypeID, moduleTypeID) {
  return [fittingID, {
    type: "object", args: { type: "dict", entries: Object.entries({
      fittingID, name, shipTypeID, ownerID: corporationID, savedDate: "134386123032690000",
      fitData: { type: "list", items: [{ type: "tuple", items: [moduleTypeID, 19, 1] }] },
    }) },
  }];
}

const gateway = {
  async callMethod(service, method) {
    assert.deepEqual([service, method], ["corpFittingMgr", "GetFittings"]);
    return { result: { type: "dict", entries: [
      savedFitting(32, "Corp FixtureHauler", FixtureHauler, Afterburner),
      savedFitting(34, "Corp Bestower Hauler", Bestower, Afterburner),
      savedFitting(35, "Other transport", OtherHull, ModModule),
      savedFitting(36, "Unknown hull", Unknown, Afterburner),
    ] } };
  },
};

const tables = {
  requiredSkillsForTypes: { [Bestower]: [[AmarrHauler, 1]], [AmarrHauler]: [[SpaceshipCommand, 3]] },
  groupCategories: { 28: 6, 46: 7 },
  metaGroupNameIDs: {},
  dogmaAttributes: { 73: { name: "duration" }, 182: { name: "requiredSkill1" } },
  typeBasePrices: Object.fromEntries(installed.map(row => [row.typeID, row.basePrice])),
  typePublished: Object.fromEntries(installed.map(row => [row.typeID, row.published])),
  typePortionSizes: Object.fromEntries(installed.map(row => [row.typeID, row.portionSize])),
  typesGroupIDsOrdered: { [Bestower]: 28, "#order": [Bestower] },
};
const installedData = {
  async table(name) { return tables[name] ?? null; },
  async rows(name, ids) {
    if (name === "types") return Object.fromEntries(ids.map(id => [id, stockTypes.get(id) ?? null]));
    return {};
  },
};

test("GamePort publishes one catalog for training, ship reviews and Dogma while retaining stock types", async () => {
  const effectiveCatalog = createEffectiveCatalog();
  const app = createApp({
    effectiveCatalog,
    eveStore: {
      async getAccount() { return account; },
      async listCharactersForAccount() { return [{ ...account, characterID, corporationID, characterName: "Fixture pilot" }]; },
    },
    eveGatewayClient: gateway,
    webAuth: { verifySessionToken: () => ({ ...account, sessionID: "fixture-account" }) },
    clientBuiltData: installedData,
    sdeBuiltData: {
      table: () => assert.fail("An installed table is available"),
      rows: () => assert.fail("Installed rows are available"),
    },
  });
  const baseUrl = "http://catalog.test";
  const request = createInProcessFetch(app, { baseUrl, fetch: () => assert.fail("Unexpected external request") });
  async function read(route, body) {
    const response = await request(new URL(route, baseUrl), {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { authorization: "Bearer fixture", "content-type": "application/json" },
    });
    const json = await response.json();
    assert.equal(response.status, 200, JSON.stringify(json));
    return json;
  }

  const catalogPath = `/api/ship-provisioning/review?characterID=${characterID}&providerCharacterID=${characterID}&fittingID=0`;
  const readCatalog = async () => (await read(catalogPath)).definitions;
  const skillsQuery = `/api/client-data/required-skills?typeIDs=${FixtureHauler},${Bestower},${Unknown}`;
  assert.deepEqual((await readCatalog()).contracts.map(fit => fit.name), ["Corp Bestower Hauler"]);
  const before = (await read(skillsQuery)).required;
  assert.deepEqual(before[Bestower], { [AmarrHauler]: 1 });
  assert.deepEqual(before[SpaceshipCommand], {});
  assert.deepEqual(before[FixtureHauler], {});

  const session = new GamePortSession({ transport: {}, onLoginProgram: effectiveCatalog.observeLogin });
  session._runHandshakeFunction([loginProgram(nativeCatalog)]);
  const { contracts, invalid } = await readCatalog();
  assert.deepEqual(contracts.map(fit => fit.name), ["Corp FixtureHauler", "Corp Bestower Hauler", "Other transport"]);
  assert.equal(contracts.find(fit => fit.definition.fittingID === 32).shipTypeID, FixtureHauler);
  assert.deepEqual(invalid.map(row => row.fittingID), [36]);
  const graph = await read(skillsQuery + `,${OtherHull},${ModMaterial}`);
  assert.deepEqual(graph.required[FixtureHauler], { [AmarrHauler]: 1 });
  assert.deepEqual(graph.order[FixtureHauler], [[AmarrHauler, 1]]);
  assert.deepEqual(graph.required[Bestower], before[Bestower]);
  assert.deepEqual(graph.required[AmarrHauler], { [SpaceshipCommand]: 3 });
  assert.deepEqual(graph.required[OtherHull], {});
  assert.equal(Object.hasOwn(graph.required, Unknown), false);
  assert.equal(Object.hasOwn(graph.required, ModMaterial), false);

  const names = await read("/api/names", { items: [FixtureHauler, Bestower, OtherHull, ModModule, ModMaterial, Unknown]
    .map(id => ({ kind: "type", id })) });
  assert.deepEqual(names.names, {
    [`type:${FixtureHauler}`]: "FixtureHauler", [`type:${Bestower}`]: "Bestower", [`type:${OtherHull}`]: "Test Mod Transport",
    [`type:${ModModule}`]: "Test Mod Module", [`type:${ModMaterial}`]: "Test Mod Material", [`type:${Unknown}`]: null,
  });
  assert.ok((await read("/api/market/find?q=FixtureHauler")).matches.some(row => row.typeID === FixtureHauler));
  const meta = (await read(`/api/client-data/type-meta?typeIDs=${OtherHull}`)).types;
  assert.equal(meta[OtherHull].groupID, 999);
  assert.equal(meta[OtherHull].categoryID, 6);
  const prices = await read(`/api/client-data/type-prices?typeIDs=${ModModule}`);
  assert.equal(prices.published[ModModule], true);
  assert.equal(prices.basePrice[ModModule], 500);

  const dogma = await read(`/api/client-data/dogma-types?typeIDs=${FixtureHauler},${ModModule},${Unknown}`);
  assert.deepEqual(dogma.types[FixtureHauler].requiredSkills, [AmarrHauler]);
  assert.equal(dogma.types[ModModule].defaultEffectID, ModEffect);
  assert.equal(dogma.effects[ModEffect].name, "fixtureCycle");
  assert.equal(dogma.types[Unknown], null);
  const rawDogma = await read("/api/types/dogma", { typeIDs: [FixtureHauler, ModModule], attributeIDs: [12, 73] });
  assert.deepEqual(rawDogma.attributes, { [FixtureHauler]: { 12: 5 }, [ModModule]: { 73: 1000 } });
  const groups = await effectiveCatalog.withEffectiveCatalog(installedData).table("typesGroupIDsOrdered");
  assert.equal(groups, tables.typesGroupIDsOrdered);

  session._runHandshakeFunction(Buffer.from("ordinary login program"));
  assert.equal((await readCatalog()).contracts.length, 3);
  assert.equal(createEffectiveCatalog().getType(FixtureHauler), null);
  assert.equal(graph.available, false);
  assert.deepEqual(graph.unknownTypeIDs.sort(), [Unknown, ModMaterial].sort());
});

test("the BFF wires its live type readers into GamePort, including specialized hold Dogma", t => {
  const pilotPort = require("./gamePort/pilots");
  const factory = t.mock.method(pilotPort, "createGamePortPilots");
  const app = createApp({ env: { EVEJS_PILOT_TRANSPORT: "gameport" }, eveStore: {} });
  assert.equal(factory.mock.callCount(), 1);
  const options = factory.mock.calls[0].arguments[0];
  const first = new GamePortSession({ transport: {}, onLoginProgram: options.onLoginProgram });
  const second = new GamePortSession({ transport: {}, onLoginProgram: options.onLoginProgram });
  const { shipHasHold } = require("./clientData/holdCapacity");
  const gasFlag = 135, gasCapacity = 1557;
  const hasGasHold = () => shipHasHold(gasFlag, id => options.typeAttribute(FixtureHauler, id),
    options.typeGroup(FixtureHauler), { byFlag: new Map([[gasFlag, gasCapacity]]) });

  function checkStock() {
    assert.deepEqual(options.typeNames(Bestower), { name: "Bestower", groupName: "" });
    assert.deepEqual(options.typeFacts(Bestower), { groupID: 28, categoryID: 6 });
    assert.deepEqual(options.typeBasePrice(Bestower), { basePrice: 500, portionSize: 1 });
    assert.equal(options.typeAttribute(Bestower, 182), AmarrHauler);
    assert.deepEqual(options.typeEffects(Bestower), []);
  }
  checkStock();
  assert.equal(options.typeGroup(FixtureHauler), null);
  assert.equal(hasGasHold(), false);
  const catalog = structuredClone(nativeCatalog);
  const hull = catalog.additions.itemTypes.find(row => row.typeID === FixtureHauler);
  hull.groupName = "Hauler";
  const dogma = catalog.additions.typeDogma[FixtureHauler];
  dogma.attributes[gasCapacity] = 12000;
  dogma.effects = [ModEffect];
  // A partial row for an installed hull cannot overwrite its name, price or Dogma.
  catalog.additions.itemTypes.push({ typeID: Bestower, name: "Conflicting name", categoryID: 6, groupID: 999, published: true });
  catalog.additions.typeDogma[Bestower] = { typeID: Bestower, attributes: { 12: 0 }, effects: [ModEffect] };
  first._runHandshakeFunction(loginProgram(catalog));
  assert.deepEqual(options.typeNames(FixtureHauler), { name: "FixtureHauler", groupName: "Hauler" });
  assert.deepEqual(options.typeFacts(FixtureHauler), { groupID: 28, categoryID: 6 });
  assert.equal(options.typeGroup(FixtureHauler), 28);
  assert.deepEqual(options.typeBasePrice(FixtureHauler), { basePrice: 500, portionSize: 1 });
  assert.equal(options.effectCategory(ModEffect), 1);
  assert.deepEqual(options.typeEffects(FixtureHauler).map(e => e.name), ["fixtureCycle"]);
  assert.equal(hasGasHold(), true);
  assert.equal(options.typeAttribute(FixtureHauler, gasCapacity), 12000);
  second._runHandshakeFunction(marshal("ordinary_login()"));
  assert.equal(options.typeAttribute(FixtureHauler, gasCapacity), 12000);
  dogma.attributes[gasCapacity] = 16500;
  catalog.effects[ModEffect].name = "revisedCycle";
  second._runHandshakeFunction(loginProgram(catalog));
  assert.deepEqual(options.typeEffects(FixtureHauler).map(e => e.name), ["revisedCycle"]);
  assert.equal(options.typeAttribute(FixtureHauler, gasCapacity), 16500);
  checkStock();
  assert.equal(app.locals.gamePortPilots.size, 0);
});

test("only the documented carrier can extend data or recover a known native reply", () => {
  const catalog = createEffectiveCatalog();
  const digest = require("node:crypto").createHash("sha256").update(marshal("fixture_native()")).digest("hex");
  const session = new GamePortSession({ transport: {}, onLoginProgram: catalog.observeLogin,
    handshakeFunctions: new Map([[digest, "recorded reply"]]) });
  assert.equal(session._runHandshakeFunction(loginProgram(nativeCatalog)), "recorded reply");
  assert.equal(session._runHandshakeFunction(loginProgram(nativeCatalog, "different()")), "");
  const unrelated = createEffectiveCatalog();
  unrelated.observeLogin(Buffer.from(JSON.stringify({ catalog: nativeCatalog })));
  assert.equal(unrelated.getType(FixtureHauler), null);
  for (const change of [c => { c.additions.typeDogma[FixtureHauler].attributes[12] = "5"; },
    c => { c.additions.typeDogma[ModModule].defaultEffectID = 999; }]) {
    const invalid = structuredClone(nativeCatalog);
    change(invalid);
    unrelated.observeLogin(loginProgram(invalid));
    assert.equal(unrelated.getType(FixtureHauler), null);
  }
});

test("stock rows and skill values win, merged tables are reused", async () => {
  const catalog = createEffectiveCatalog();
  const incoming = structuredClone(nativeCatalog);
  incoming.additions.typeDogma[FixtureHauler].attributes[277] = 9;
  catalog.observeLogin(loginProgram(incoming));
  const original = { [FixtureHauler]: [[42, 2]] };
  const wrapped = catalog.withEffectiveCatalog({ table: async () => original,
    rows: async () => ({ [FixtureHauler]: { iconID: 42, marketGroupID: 73 } }) });
  assert.deepEqual((await wrapped.rows("types", [FixtureHauler]))[FixtureHauler], { iconID: 42, marketGroupID: 73 });
  const table = await wrapped.table("requiredSkillsForTypes");
  assert.deepEqual(table[FixtureHauler], [[42, 2]]);
  assert.equal(await wrapped.table("requiredSkillsForTypes"), table);
});

test("without client data ordinary required-skills and mixed type-meta retain unavailable", async () => {
  const effectiveCatalog = createEffectiveCatalog();
  effectiveCatalog.observeLogin(loginProgram(nativeCatalog));
  const empty = { available: () => false, table: async () => null, rows: async () => null };
  const app = createApp({ effectiveCatalog, clientBuiltData: empty, sdeBuiltData: installedData,
    eveStore: { getAccount: async () => account }, eveGatewayClient: gateway,
    webAuth: { verifySessionToken: () => ({ ...account, sessionID: "read-only" }) } });
  const baseUrl = "http://catalog.test";
  const fetch = createInProcessFetch(app, { baseUrl, fetch: () => assert.fail() });
  async function read(route) {
    const response = await fetch(new URL("/api/client-data/" + route, baseUrl), { headers: { authorization: "Bearer fixture" } });
    assert.equal(response.status, 200);
    return response.json();
  }
  assert.equal((await read("required-skills?typeIDs=" + Bestower)).available, false);
  assert.equal((await read("type-meta?typeIDs=" + FixtureHauler + "," + Bestower)).available, false);
  assert.equal((await read("type-meta?typeIDs=" + FixtureHauler)).available, true);
  assert.deepEqual((await read("required-skills?typeIDs=" + FixtureHauler)).required[FixtureHauler], { [AmarrHauler]: 1 });
});

test("Dogma keeps the installed source for the whole request when a Windows loader can run", async () => {
  const effectID = 42;
  const effectiveCatalog = createEffectiveCatalog();
  effectiveCatalog.observeLogin(loginProgram(nativeCatalog));
  const app = createApp({
    effectiveCatalog,
    clientBuiltData: {
      ...installedData,
      tablesAvailable: () => true,
      async table(name) {
        if (name === "groupCategories") return null;
        return installedData.table(name);
      },
      async rows(name, ids) {
        if (name === "dogmaEffects") return null;
        if (name === "typeDogma") {
          return { [Bestower]: { dogmaAttributes: [{ attributeID: 73, value: 1000 }], dogmaEffects: [{ effectID }] } };
        }
        return installedData.rows(name, ids);
      },
    },
    sdeBuiltData: {
      async table(name) {
        return name === "groupCategories" ? { 28: 99 } : null;
      },
      async rows(name) {
        return name === "dogmaEffects" ? { [effectID]: { effectName: "effect from a different build" } } : null;
      },
    },
    eveStore: { getAccount: async () => account }, eveGatewayClient: gateway,
    webAuth: { verifySessionToken: () => ({ ...account, sessionID: "installed-dogma" }) },
  });
  const baseUrl = "http://catalog.test";
  const fetch = createInProcessFetch(app, { baseUrl, fetch: () => assert.fail("Unexpected external request") });
  const response = await fetch(new URL(`/api/client-data/dogma-types?typeIDs=${Bestower},${ModModule}`, baseUrl), {
    headers: { authorization: "Bearer fixture" },
  });
  const answer = await response.json();
  assert.equal(response.status, 200, JSON.stringify(answer));
  assert.equal(answer.available, true);
  assert.equal(new Map(answer.types[Bestower].attributes).get(73), 1000);
  assert.equal(answer.types[Bestower].categoryID, null);
  assert.equal(answer.effects[effectID], null);
  assert.equal(answer.types[ModModule].defaultEffectID, ModEffect);
  assert.equal(answer.effects[ModEffect].name, "fixtureCycle");
});

test("an installed loader's failed core Dogma read retains the unavailable response", async () => {
  const app = createApp({
    clientBuiltData: {
      ...installedData,
      tablesAvailable: () => true,
      async table(name) {
        return name === "dogmaAttributes" ? null : installedData.table(name);
      },
    },
    sdeBuiltData: installedData,
    eveStore: { getAccount: async () => account }, eveGatewayClient: gateway,
    webAuth: { verifySessionToken: () => ({ ...account, sessionID: "failed-dogma" }) },
  });
  const baseUrl = "http://catalog.test";
  const fetch = createInProcessFetch(app, { baseUrl, fetch: () => assert.fail("Unexpected external request") });
  const response = await fetch(new URL(`/api/client-data/dogma-types?typeIDs=${Bestower}`, baseUrl), {
    headers: { authorization: "Bearer fixture" },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, available: false, types: {}, effects: {}, attributes: {} });
});

test("a mounted client can supply the belt catalogue while the SDE supplies Dogma", async () => {
  const clientRoot = path.join(scratch, "mounted-client");
  const mapFolder = path.join(clientRoot, "tq", "bin64", "staticdata");
  fs.mkdirSync(mapFolder, { recursive: true });
  const map = new DatabaseSync(path.join(mapFolder, "mapObjects.db"));
  try {
    map.exec(`
      CREATE TABLE celestials (solarSystemID, celestialID, celestialNameID, typeID, groupID, orbitID, orbitIndex, celestialIndex);
      CREATE TABLE npcStations (solarSystemID, stationID, typeID, orbitID, orbitIndex, celestialIndex);
      INSERT INTO celestials VALUES (30000001, 40000001, NULL, 15, 9, 40000000, 1, 1);
    `);
  } finally {
    map.close();
  }
  const clientBuiltData = createClientBuiltData({
    clientRoot,
    run: null,
    readFile: () => assert.fail("The Windows loaders should not read the resource index"),
    onError: error => assert.fail(error.message),
  });
  assert.equal(clientBuiltData.available(), true);
  const capacity = 12345;
  const miner = 483;
  const miningEffect = 67;
  const sde = {
    "types.jsonl": [{ _key: 23, groupID: 12, capacity }, { _key: miner, groupID: 54, published: true }],
    "groups.jsonl": [{ _key: 12, categoryID: 2 }, { _key: 54, categoryID: 7 }],
    "typeDogma.jsonl": [{ _key: miner, dogmaAttributes: [{ attributeID: 77, value: 10 }],
      dogmaEffects: [{ effectID: miningEffect, isDefault: true }] }],
    "dogmaAttributes.jsonl": [{ _key: 38, name: "capacity" }, { _key: 77, name: "miningAmount" }],
    "dogmaEffects.jsonl": [{ _key: miningEffect, name: "miningLaser", durationAttributeID: 73, effectCategoryID: 1 }],
  };
  const effectiveCatalog = createEffectiveCatalog();
  effectiveCatalog.observeLogin(loginProgram(nativeCatalog));
  const app = createApp({
    effectiveCatalog, clientBuiltData,
    sdeBuiltData: createSdeBuiltData({ jsonl: name => new Map((sde[name] ?? []).map(row => [row._key, row])) }),
    eveStore: { getAccount: async () => account }, eveGatewayClient: gateway,
    webAuth: { verifySessionToken: () => ({ ...account, sessionID: "mounted-client" }) },
  });
  assert.equal(app.locals.nativeClientOn, false);
  const baseUrl = "http://catalog.test";
  const fetch = createInProcessFetch(app, { baseUrl, fetch: () => assert.fail("Unexpected external request") });
  async function read(route) {
    const response = await fetch(new URL("/api/client-data/" + route, baseUrl), { headers: { authorization: "Bearer fixture" } });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.available, true);
    return result;
  }
  const system = await read("system-objects/30000001");
  assert.deepEqual(system.objects.map(({ itemID, groupID }) => [itemID, groupID]), [[40000001, 9]]);

  const container = await read("dogma-types?typeIDs=23");
  assert.equal(new Map(container.types[23].attributes).get(38), capacity);
  const mixed = await read(`dogma-types?typeIDs=${miner},${ModModule},${Unknown}`);
  assert.equal(mixed.types[miner].categoryID, 7);
  assert.equal(new Map(mixed.types[miner].attributes).get(77), 10);
  assert.equal(mixed.types[miner].defaultEffectID, miningEffect);
  assert.equal(mixed.effects[miningEffect].durationAttributeID, 73);
  assert.equal(mixed.types[ModModule].defaultEffectID, ModEffect);
  assert.equal(mixed.types[ModModule].source.kind, "GAMEPORT_LOGIN_CATALOG");
  assert.equal(mixed.effects[ModEffect].name, "fixtureCycle");
  assert.equal(mixed.types[Unknown], null);
});

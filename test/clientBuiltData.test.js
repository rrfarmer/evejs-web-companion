"use strict";

// The retail client's built data, read by the client's own loader.
//
// What runs the loader is injected here: the real one starts a Python that
// hosts the client's own, which no test machine is promised to have. The rows
// are made up, in the shape scripts/client-built-data.py prints a mission in.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createClientBuiltData, readJumpBridgeAttributes, readNpcAttackFlags, TABLES } = require("../src/clientData/clientBuiltData");

const ROOT = path.join("X:", "client");
const INDEX = [
  "res:/staticdata/dialogs.static,aa/aa01_dialogs,ffff,10,5",
  "res:/staticData/Missions.fsdbinary,5f/5f05_missions,c34c,1265112,202049",
  "",
].join("\n");
const MISSIONS = {
  875: { contentTemplate: "agent.missionTemplatizedContent_BasicKillMission", killMission: { dungeonID: 900 }, messages: { "messages.mission.briefing": 900450 }, nameID: 900260 },
  1381: { contentTemplate: "agent.missionTemplatizedContent_BasicCourierMission", messages: { "messages.mission.briefing": 900954, "messages.mission.offered.agentsays": 900955 }, nameID: 900456 },
};

/** A client on a made-up disk, and a loader that prints `printed` and counts its runs. */
function client({ printed = JSON.stringify(MISSIONS), index = INDEX, fails = null, clientRoot = ROOT, ...options } = {}) {
  const runs = [];
  const read = [];
  const errors = [];
  let release = null;
  const held = options.hold ? new Promise((resolve) => { release = resolve; }) : null;
  const data = createClientBuiltData({
    clientRoot,
    python: "a-python",
    readFile(file, encoding) {
      read.push([file, encoding]);
      if (index === null) throw new Error("ENOENT: no such file");
      return index;
    },
    async run(how) {
      runs.push(how);
      if (held) await held;
      if (fails) throw fails;
      return printed;
    },
    onError: (error) => errors.push(error.message),
  });
  return { data, runs, read, errors, release: () => release && release() };
}
test("manual stargate quotes read the installed alignment component once for all gates", async () => {
  const index = "res:/staticData/spaceComponentsByType.fsdbinary,aa/components,ffff,100,25\n";
  const rows = { 77918: { minCost: 10000, alignmentRestrictionList: [500011, 500010] } };
  const { data, runs } = client({ index, printed: JSON.stringify(rows) });
  assert.deepEqual(await data.table("stargateTolls"), rows);
  assert.deepEqual(await data.table("stargateTolls"), rows);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].loader, "spaceComponentsByTypeLoader");
  assert.equal(runs[0].attribute, "alignmentBasedToll");
});

test("NPC penalties use the installed enforcement component and keep criminal priority", async () => {
  const index = "res:/staticData/spaceComponentsByType.fsdbinary,aa/components,ffff,100,25\n";
  const { data, runs } = client({ index, printed: JSON.stringify({
    100: { enforceCriminalFlag: 0, enforceSuspectFlag: 1 },
    110: { enforceCriminalFlag: 1, enforceSuspectFlag: 1 },
    120: { enforceCriminalFlag: 0, enforceSuspectFlag: 0 },
    130: null, 140: {}, broken: { enforceCriminalFlag: 1 },
  }) });
  assert.deepEqual(await readNpcAttackFlags(data), { 100: "suspect", 110: "criminal" });
  assert.equal(runs[0].loader, "spaceComponentsByTypeLoader");
  assert.equal(runs[0].attribute, "enforceCriminalFlag");
  assert.equal(await readNpcAttackFlags({ table: async () => null }), null);
});


test("jump gates use only the requested installed space component for both restrictions and cost", async () => {
  const index = "res:/staticData/spaceComponentsByType.fsdbinary,aa/components,ffff,100,25\n";
  const bridge = { restrictionTypeList: 400, zone1Modifier: 0, zone2Modifier: 1, zone3Modifier: 2, zone4Modifier: 3, zone5Modifier: 4 };
  const { data, runs } = client({ index, printed: JSON.stringify({ 35841: bridge }) });
  const expected = { restrictionTypeList: 400, zoneModifiers: [0, 1, 2, 3, 4] };
  assert.deepEqual(await readJumpBridgeAttributes(data, 35841), expected);
  assert.deepEqual(await readJumpBridgeAttributes(data, 35841), expected);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].loader, "spaceComponentsByTypeLoader");
  assert.equal(runs[0].attribute, "structureJumpBridge");
  assert.deepEqual(runs[0].keys, [35841]);
  assert.equal(await readJumpBridgeAttributes(data, 621), null);
  assert.equal(await readJumpBridgeAttributes(data, NaN), null);
  assert.equal(runs.length, 2);
});

test("incomplete bridge components cannot authorize a hull or advertise a cost", async () => {
  const valid = { restrictionTypeList: 5, zone1Modifier: 0, zone2Modifier: 3, zone3Modifier: 6, zone4Modifier: 9, zone5Modifier: 11 };
  for (const row of [null, {}, { ...valid, restrictionTypeList: 0 }, { ...valid, zone4Modifier: -1 }, { ...valid, zone1Modifier: undefined }])
    assert.equal(await readJumpBridgeAttributes({ rows: async () => ({ 35841: row }) }, 35841), null);
});

test("each table is one of the client's loaders over its own file, named in lower case as the index is kept", () => {
  // The first tables as they were written; every table (there are many more since) a loader over a static file.
  assert.deepEqual(Object.fromEntries(["missions", "npcCorporations", "npcCorporationDivisions", "accountingEntryTypes", "dungeonObjectives"].map((name) => [name, TABLES[name]])), {
    missions: { loader: "missionsLoader", resource: "res:/staticdata/missions.fsdbinary" },
    npcCorporations: { loader: "npcCorporationsLoader", resource: "res:/staticdata/npccorporations.fsdbinary" },
    npcCorporationDivisions: { loader: "npcCorporationDivisionsLoader", resource: "res:/staticdata/npccorporationdivisions.fsdbinary" },
    // eveaccounting/data.py AccountingEntryTypes: res:/staticdata/accountingEntryTypes.fsdbinary, by its loader.
    accountingEntryTypes: { loader: "accountingEntryTypesLoader", resource: "res:/staticdata/accountingentrytypes.fsdbinary" },
    dungeonObjectives: { loader: "dungeonObjectivesLoader", resource: "res:/staticdata/dungeonobjectives.fsdbinary" },
  });
  for (const table of Object.values(TABLES)) {
    assert.equal(table.resource, table.resource.toLowerCase());
    assert.match(table.loader, /Loader$/);
    assert.match(table.resource, /^res:\/staticdata\/[a-z0-9_]+\.fsdbinary$/);
  }
});

/** What status() says of every table before any is read. */
const UNREAD = Object.fromEntries(Object.keys(TABLES).map((name) => [name, { loaded: false, rows: 0, error: null }]));

test("a table is read by the client's loader, from where the client's index says its file is", async () => {
  const { data, runs, read, errors } = client();
  assert.equal(data.available(), true);
  // Nothing is read until something is asked for.
  assert.deepEqual(runs, []);
  assert.deepEqual(read, []);
  assert.deepEqual(data.status(), { available: true, tablesAvailable: true, python: "a-python", tables: UNREAD });

  assert.deepEqual(await data.lookup("missions", 1381), { available: true, row: MISSIONS[1381] });
  assert.deepEqual(read, [[path.join(ROOT, "tq", "resfileindex.txt"), "utf8"]]);
  // The index is matched whatever its case; the loader gets the client's own folder, its module and the file.
  assert.deepEqual(runs, [{
    python: "a-python",
    binFolder: path.join(ROOT, "tq", "bin64"),
    loader: "missionsLoader",
    dataFile: path.join(ROOT, "ResFiles", "5f/5f05_missions"),
  }]);
  assert.deepEqual(errors, []);
  assert.deepEqual(data.status().tables.missions, { loaded: true, rows: 2, error: null });
});

test("a row is found by its number or by the number as text; one the client does not have is null", async () => {
  const { data } = client();
  assert.deepEqual(await data.lookup("missions", "875"), { available: true, row: MISSIONS[875] });
  assert.deepEqual(await data.lookup("missions", 875), { available: true, row: MISSIONS[875] });
  assert.deepEqual(await data.lookup("missions", 999), { available: true, row: null });
  // What every object has is not a row.
  for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.deepEqual(await data.lookup("missions", key), { available: true, row: null }, key);
  }
  assert.deepEqual(await data.table("missions"), MISSIONS);
});

test("a table is read once, however many ask and however many at once", async () => {
  const { data, runs, release } = client({ hold: true });
  const asked = [data.lookup("missions", 875), data.lookup("missions", 1381), data.table("missions")];
  release();
  const [first, second, whole] = await Promise.all(asked);
  assert.deepEqual(first.row, MISSIONS[875]);
  assert.deepEqual(second.row, MISSIONS[1381]);
  assert.deepEqual(whole, MISSIONS);
  await data.lookup("missions", 875);
  assert.equal(runs.length, 1);
});

test("with no client there is nothing to read, and nothing is run", async () => {
  const { data, runs, read, errors } = client({ clientRoot: null });
  assert.equal(data.available(), false);
  assert.deepEqual(await data.lookup("missions", 875), { available: false, row: null });
  assert.equal(await data.table("missions"), null);
  assert.deepEqual(runs, []);
  assert.deepEqual(read, []);
  // And it is no failure: nothing was tried.
  assert.deepEqual(errors, []);
  assert.deepEqual(data.status(), { available: false, tablesAvailable: false, python: "a-python", tables: UNREAD });
});

test("a mounted client's direct resources and loader-backed tables have separate availability", async () => {
  const data = createClientBuiltData({
    clientRoot: ROOT,
    run: null,
    readFile: () => assert.fail("A loader-backed read must stop before reading the index"),
  });
  assert.equal(await data.table("missions"), null);
  assert.equal(await data.rows("missions", [875]), null);
  assert.deepEqual(data.status(), { available: true, tablesAvailable: false, python: "python", tables: UNREAD });
});

test("a table this does not read is not one, and nothing is run for it", async () => {
  const { data, runs, read } = client();
  for (const name of ["dungeons", "constructor", "__proto__", ""]) {
    assert.deepEqual(await data.lookup(name, 1), { available: false, row: null }, name);
  }
  assert.deepEqual(runs, []);
  assert.deepEqual(read, []);
});

test("a loader that cannot be run costs the table, says why, and is not run again", async () => {
  const { data, runs, errors } = client({ fails: new Error("The client's missionsLoader could not be run: python is not there") });
  assert.deepEqual(await data.lookup("missions", 875), { available: false, row: null });
  assert.equal(await data.table("missions"), null);
  assert.deepEqual(await data.lookup("missions", 1381), { available: false, row: null });
  assert.equal(runs.length, 1);
  assert.deepEqual(errors, ["The client's missionsLoader could not be run: python is not there"]);
  assert.deepEqual(data.status().tables.missions, { loaded: false, rows: 0, error: "The client's missionsLoader could not be run: python is not there" });
});

test("a client whose index has no such file, or no index at all, costs the table without running anything", async () => {
  const without = client({ index: "res:/staticdata/dialogs.static,aa/aa01_dialogs,ffff,10,5\n" });
  assert.deepEqual(await without.data.lookup("missions", 875), { available: false, row: null });
  assert.deepEqual(without.runs, []);
  assert.match(without.data.status().tables.missions.error, /index has no res:\/staticdata\/missions\.fsdbinary/);

  const none = client({ index: null });
  assert.deepEqual(await none.data.lookup("missions", 875), { available: false, row: null });
  assert.deepEqual(none.runs, []);
  assert.match(none.data.status().tables.missions.error, /ENOENT/);
});

test("what the loader printed must be a table", async () => {
  for (const printed of ["", "not json", "null", "[]", "3", "\"text\""]) {
    const { data, errors } = client({ printed });
    assert.deepEqual(await data.lookup("missions", 875), { available: false, row: null }, JSON.stringify(printed));
    assert.equal(errors.length, 1, JSON.stringify(printed));
  }
});

test("each table is read on its own, by its own loader, and reading one reads no other", async () => {
  const runs = [];
  const data = createClientBuiltData({
    clientRoot: ROOT,
    readFile: () => ["res:/staticdata/npccorporations.fsdbinary,71/7149_corps,e8b1,71305,1", "res:/staticdata/npccorporationdivisions.fsdbinary,4d/4d27_divisions,ffc8,3468,1"].join("\n"),
    async run(how) {
      runs.push(how.loader);
      return how.loader === "npcCorporationsLoader" ? JSON.stringify({ 1000002: { factionID: 500001, nameID: 9 } }) : JSON.stringify({ 22: { nameID: 900109 } });
    },
  });
  assert.deepEqual(await data.lookup("npcCorporationDivisions", 22), { available: true, row: { nameID: 900109 } });
  assert.deepEqual(runs, ["npcCorporationDivisionsLoader"]);
  assert.deepEqual(await data.lookup("npcCorporations", 1000002), { available: true, row: { factionID: 500001, nameID: 9 } });
  assert.deepEqual(runs, ["npcCorporationDivisionsLoader", "npcCorporationsLoader"]);
  // The index has no missions file here: that table fails alone.
  assert.deepEqual(await data.lookup("missions", 1), { available: false, row: null });
  assert.deepEqual(await data.lookup("npcCorporationDivisions", 22), { available: true, row: { nameID: 900109 } });
  assert.equal(runs.length, 2);
});

// The rows read by the keys asked for (typeDogma, types, typeMaterials: too big to read whole) from a made-up index.
const ROWS_INDEX = [
  "res:/staticdata/typedogma.fsdbinary,aa/aa01_typedogma,ffff,10,5",
  "res:/staticdata/types.fsdbinary,bb/bb01_types,ffff,10,5",
  "",
].join("\n");

test("the client's index is read once, whatever is read from it and however often", async () => {
  const { data, read } = client({ index: ROWS_INDEX, printed: JSON.stringify({ 587: { mass: 1 } }) });
  await data.rows("typeDogma", [587]);
  await data.rows("types", [587]);
  await data.rows("typeDogma", [588]);
  assert.equal(read.length, 1);
});

test("rows a Python that is not there cannot read are not asked of it again, nor is the index read again", async () => {
  const spawnFailed = new Error("The client's typeDogmaLoader could not be run: spawn python ENOENT");
  const { data, runs, read, errors } = client({ index: ROWS_INDEX, fails: spawnFailed });
  // A fight's worth of asking: the same rows and others, again and again.
  for (let at = 0; at < 20; at += 1) assert.equal(await data.rows("typeDogma", [587, 600 + at]), null);
  assert.equal(runs.length, 1);
  assert.equal(read.length, 1);
  assert.deepEqual(errors, [spawnFailed.message]);
  assert.equal(data.status().tables.typeDogma.error, spawnFailed.message);
  // Each table fails on its own: another is still tried, once.
  assert.equal(await data.rows("types", [587]), null);
  assert.equal(await data.rows("types", [587]), null);
  assert.equal(runs.length, 2);
  assert.equal(read.length, 1);
});

test("rows of a file the index has not, or with no index at all, are not looked for again", async () => {
  const without = client({ index: ROWS_INDEX });
  for (let at = 0; at < 5; at += 1) assert.equal(await without.data.rows("typeMaterials", [34]), null);
  assert.deepEqual(without.runs, []);
  assert.equal(without.errors.length, 1);
  assert.match(without.errors[0], /index has no res:\/staticdata\/typematerials\.fsdbinary/);

  const none = client({ index: null });
  for (let at = 0; at < 5; at += 1) assert.equal(await none.data.rows("typeDogma", [587]), null);
  assert.equal(none.read.length, 1);
  assert.equal(none.errors.length, 1);
});

test("rows whose loader was stopped for its time are asked for again, and read when it finishes", async () => {
  let runs = 0;
  const data = createClientBuiltData({
    clientRoot: ROOT,
    readFile: () => ROWS_INDEX,
    async run() {
      runs += 1;
      if (runs === 1) throw Object.assign(new Error("The client's typeDogmaLoader could not be run: timed out"), { transient: true });
      return JSON.stringify({ 587: { mass: 1 } });
    },
  });
  assert.equal(await data.rows("typeDogma", [587]), null);
  assert.deepEqual(await data.rows("typeDogma", [587]), { 587: { mass: 1 } });
  assert.deepEqual(await data.rows("typeDogma", [587]), { 587: { mass: 1 } });
  assert.equal(runs, 2);
});

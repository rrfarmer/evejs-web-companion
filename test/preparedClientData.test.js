"use strict";

// The client data that tools/Setup/Prepare-ClientData.ps1 decodes on Windows, as a container reads it.
// The rows here are made up; the layout is the preparer's.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createClientBuiltData } = require("../src/clientData/clientBuiltData");
const { createClientConstants } = require("../src/clientData/clientConstants");
const { FORMAT, createPreparedClientData, findPreparedClientData, printedTable } = require("../src/clientData/preparedClientData");
const { FILE, constantsList } = require("../tools/Setup/write-client-constants.cjs");

const REPO = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(REPO, ...parts), "utf8").replaceAll("\r\n", "\n");

function fixture(t, { format = FORMAT, build = "1234567" } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "prepared-client-data-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const clientRoot = path.join(folder, "client");
  const root = path.join(folder, "client-tables");
  const prepared = path.join(root, "1234567");
  fs.mkdirSync(path.join(clientRoot, "tq"), { recursive: true });
  fs.writeFileSync(path.join(clientRoot, "tq", "start.ini"), "[main]\r\nversion=24.02\r\nbuild = 1234567\r\n");
  fs.writeFileSync(path.join(clientRoot, "tq", "resfileindex.txt"),
    ["types", "typedogma", "requiredskillsfortypes"].map((name) => `res:/staticdata/${name}.fsdbinary,aa/${name},0,1,1`).join("\n"));
  for (const name of ["tables", "constants"]) fs.mkdirSync(path.join(prepared, name), { recursive: true });
  fs.writeFileSync(path.join(prepared, "manifest.json"), JSON.stringify({ format, build, tables: 3, failed: [] }));
  const table = (loader, rows) => fs.writeFileSync(path.join(prepared, "tables", `${loader}.json`), `{\n${rows.join(",\n")}\n}\n`);
  return { clientRoot, root, prepared, table };
}

test("a build is found when it was prepared in this layout, and the problem says what to run when not", (t) => {
  const { clientRoot, root, prepared } = fixture(t);
  assert.deepEqual(findPreparedClientData({ clientRoot, root }), { folder: prepared, build: "1234567", problem: null });

  // The client was updated: the folder of the old build stays, and is not the one of this build.
  fs.writeFileSync(path.join(clientRoot, "tq", "start.ini"), "build=1234568\n");
  const updated = findPreparedClientData({ clientRoot, root });
  assert.equal(updated.folder, null);
  assert.match(updated.problem, /build 1234568 is not prepared\. Run PrepareClientData\.bat/);

  const other = fixture(t, { format: FORMAT + 1 });
  assert.match(findPreparedClientData(other).problem, /prepared by another version/);
  assert.equal(findPreparedClientData({ clientRoot: null, root }).folder, null);
});

test("a whole table, one attribute and single rows are what the Windows loader prints", async (t) => {
  const { clientRoot, prepared, table } = fixture(t);
  // Text that looks like the layout's own marks must not be read as them.
  table("typesLoader", [
    '"587":{"factionID":500002,"note":"a \\"groupID\\":1, }] b\\\\","groupID":25,"published":true}',
    '"34":{"groupID":18,"inner":{"groupID":7},"factionID":null}',
  ]);
  table("requiredSkillsForTypesLoader", ['"587":{"3327":1,"3301":2}']);
  table("typeDogmaLoader", [
    '"10":{"dogmaAttributes":[{"attributeID":604,"value":83.0},{"attributeID":605,"value":0.0},{"attributeID":9,"value":4.0}]}',
    '"11":{"dogmaAttributes":[{"attributeID":9,"value":4.0}]}',
  ]);
  const errors = [];
  const { runLoader } = createPreparedClientData(prepared);
  const data = createClientBuiltData({ clientRoot, run: runLoader, onError: (error) => errors.push(error.message) });

  assert.deepEqual(await data.table("typeGroups"), { 587: 25, 34: 18 });
  assert.deepEqual(await data.table("typeFactions"), { 587: 500002 }, "a row with no value for the attribute is left out");
  assert.deepEqual((await data.table("typesGroupIDsOrdered"))["#order"], [587, 34], "the loader's order is kept");
  assert.deepEqual(await data.table("requiredSkillsForTypes"), { 587: [[3327, 1], [3301, 2]] });
  assert.deepEqual(await data.table("typeChargeGroups"), { 10: [83] });
  assert.deepEqual(await data.rows("types", [34, 587, 999]), {
    34: { groupID: 18, inner: { groupID: 7 }, factionID: null },
    587: { factionID: 500002, note: 'a "groupID":1, }] b\\', groupID: 25, published: true },
    999: null,
  });
  assert.deepEqual(JSON.parse(printedTable(prepared, { loader: "typesLoader", attribute: "groupID", keys: [34] })), { 34: 18 });
  assert.deepEqual(errors, []);

  assert.equal(await data.table("raceNameIDs"), null);
  assert.match(errors[0], /no res:\/staticdata\/races\.fsdbinary/);
  await assert.rejects(runLoader({ loader: "racesLoader" }), /has no racesLoader/);
  await assert.rejects(runLoader({ loader: "../manifest" }), /Not a loader's name/);
});

test("a set of the client's constants is read by what the set asks for", async (t) => {
  const { clientRoot, prepared } = fixture(t);
  fs.writeFileSync(path.join(prepared, "constants", "dogmaStaticGroups.json"), '{"categoryCharge":8}');
  const constants = createClientConstants({ clientRoot, run: createPreparedClientData(prepared).runModule });
  assert.deepEqual(await constants.dogmaStaticGroups(), { categoryCharge: 8 });
});

test("the preparer has the same layout number, constants and Python sources as the readers", () => {
  assert.equal(Number(/^\$ClientDataFormat = (\d+)$/m.exec(read("tools", "Setup", "WebClient-Config.ps1"))[1]), FORMAT);
  assert.equal(read(path.relative(REPO, FILE)), constantsList(),
    "run: node tools/Setup/write-client-constants.cjs (and raise the layout number in both places)");
  const preparer = read("tools", "Setup", "Prepare-ClientData.ps1");
  const sources = [...preparer.matchAll(/Get-PythonSource "([\w.-]+)" "(\w+)"/g)];
  assert.equal(sources.length, 3);
  for (const [, script, name] of sources) assert.match(read("scripts", script), new RegExp(`^${name} = r'''[^]*?'''$`, "m"));
});

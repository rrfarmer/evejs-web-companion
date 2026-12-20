"use strict";

// The Gridcheck plugin (tools/gridcheck-plugin), with no server, no docker and no browser: what it
// plans and how it reads. The live proof is its scenarios, run with `gridcheck run pi-haul` and the
// like. See docs/gridcheck.md.
//
// GRIDCHECK_CHECKOUT=<a Gridcheck checkout> also loads every scenario and recipe through Gridcheck's
// own validator. Without it that test is skipped, as Gridcheck is not a dependency of this repo.

const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const plan = require("../tools/gridcheck-plugin/colonyPlan");
const { botEvents, newestRun, runFinished } = require("../tools/gridcheck-plugin/tool/botLog");
const { nodeFromFlags, nodeProblems } = require("../tools/gridcheck-plugin/tool/nodes");
const web = require("../tools/gridcheck-plugin/tool/webClient");
const { callsIn } = require("../tools/gridcheck-plugin/tool/serviceCalls");
const { stopBrowser } = require("../tools/gridcheck-plugin/tool/browser");
const { steps } = require("../tools/gridcheck-plugin/tool");
const { createCompanionServer } = require("../tools/gridcheck-plugin/server");

const PLUGIN_DIR = path.join(__dirname, "..", "tools", "gridcheck-plugin");
const GRIDCHECK = String(process.env.GRIDCHECK_CHECKOUT || "").trim();

const INFOS = [
  { typeID: 1, planetRestrictionTypeID: 2016, pinEntityType: "command" },
  { typeID: 2, planetRestrictionTypeID: 2016, pinEntityType: "spaceport" },
  { typeID: 3, planetRestrictionTypeID: 2016, pinEntityType: "ecu" },
  { typeID: 4, planetRestrictionTypeID: 2016, pinEntityType: "process", processorTier: "basic" },
  { typeID: 5, planetRestrictionTypeID: 2016, pinEntityType: "process", processorTier: "advanced" },
  { typeID: 9, planetRestrictionTypeID: 11, pinEntityType: "command" },
];
const lookups = {
  pinTypes: plan.pinTypesFor(2016, INFOS),
  typeIDOf: (name) => ({ "Base Metals": 2267, "Aqueous Liquids": 2268, Water: 3645 })[name],
  schematicFor: (name) => ({ schematicID: 121, typeID: name === "Water" ? 3645 : 0, quantity: 20 }),
};

test("a planet's pin types are its own, and a missing one is named", () => {
  assert.deepStrictEqual(plan.pinTypesFor(2016, INFOS), { command: 1, ecu: 3, launchpad: 2, factory: 4 });
  assert.throws(() => plan.pinTypesFor(11, INFOS), /no ecu pin for planet type 11/);
});

test("the command centre is placed and upgraded before anything else, or the next pin is refused on CPU", () => {
  const { changes, extractors } = plan.planPins({ planetID: 7, extract: [{ resource: "Base Metals" }] }, lookups);
  assert.deepStrictEqual(changes.map((change) => change[0]).slice(0, 3), [plan.COMMAND.CREATE_PIN, plan.COMMAND.UPGRADE_COMMAND_CENTER, plan.COMMAND.CREATE_PIN]);
  assert.deepStrictEqual(changes[1][1], [[1, 1], 5]);
  assert.deepStrictEqual(extractors, [{ resourceTypeID: 2267, into: "launchpad", make: null }]);
});

test("a factory gets its recipe and a link to the launchpad", () => {
  const { changes, extractors } = plan.planPins({ planetID: 7, level: 3, extract: [{ resource: "Aqueous Liquids", make: "Water" }] }, lookups);
  assert.ok(changes.some(([command, args]) => command === plan.COMMAND.SET_SCHEMATIC && args[1] === 121));
  assert.strictEqual(changes.filter(([command]) => command === plan.COMMAND.CREATE_LINK).length, 3);
  assert.deepStrictEqual(extractors[0].make, { typeID: 3645, quantity: 20 });
  assert.deepStrictEqual(changes[1][1][1], 3);
});

test("a colony spec's problems are named", () => {
  assert.deepStrictEqual(plan.specProblems({ planetID: 7, extract: [{ resource: "x" }] }), []);
  assert.match(plan.specProblems({ extract: [] }).join(";"), /planetID.*extract/);
  assert.match(plan.specProblems({ planetID: 7, extract: [{ resource: "x", into: "moon" }] }).join(), /into/);
  assert.match(plan.specProblems({ planetID: 7, extra: 1, extract: [{ resource: "x" }] }).join(), /extra: unknown key/);
  assert.match(plan.specProblems({ planetID: 7, extract: [{ resource: "x", make: "y", into: "command" }] }).join(), /make always delivers/);
  assert.throws(() => plan.planPins({ planetID: 0, extract: [] }, lookups), /planetID/);
});

test("a programme's yield goes where the row says", () => {
  const placed = plan.placedPins([
    { pinID: 10, kind: "command" }, { pinID: 11, kind: "spaceport" }, { pinID: 13, kind: "ecu" }, { pinID: 12, kind: "ecu" }, { pinID: 14, kind: "process" },
  ]);
  assert.deepStrictEqual(placed, { command: 10, pad: 11, ecus: [12, 13], factories: [14] });
  const routes = (row, factory = null) => plan.programChange({ ecu: 12, plan: row, placed, factory, yieldPerCycle: 400, firstRoute: 1 }).changes
    .filter(([command]) => command === plan.COMMAND.CREATE_ROUTE).map(([, args]) => args);
  assert.deepStrictEqual(routes({ resourceTypeID: 5, into: "launchpad", make: null }), [[[2, 1], [12, 11], 5, 400]]);
  assert.deepStrictEqual(routes({ resourceTypeID: 5, into: "command", make: null }), [[[2, 1], [12, 11, 10], 5, 400]]);
  assert.deepStrictEqual(routes({ resourceTypeID: 5, into: "launchpad", make: { typeID: 6, quantity: 20 } }, 14),
    [[[2, 1], [12, 11, 14], 5, 400], [[2, 2], [14, 11], 6, 20]]);
});

test("aging moves stored times back, and never a cycle length or an empty time", () => {
  const ticks = 864_000_000_000n;
  const colony = { lastSimulationTime: "134382489515870000", pins: [
    { lastRunTime: "134382489515870000", lastLaunchTime: "0", cycleTime: "72000000000", expiryTime: "134388489515870000", contents: { 2267: 5 } },
  ] };
  assert.strictEqual(plan.rewindColony(colony, 2), 3);
  assert.strictEqual(colony.pins[0].lastRunTime, String(134382489515870000n - 2n * ticks));
  assert.strictEqual(colony.pins[0].lastLaunchTime, "0");
  assert.strictEqual(colony.pins[0].cycleTime, "72000000000");
  assert.deepStrictEqual(colony.pins[0].contents, { 2267: 5 });
});

test("a colony reads as what is running, what has finished and what is waiting", () => {
  const entityOf = (typeID) => ({ 1: "command", 2: "spaceport", 3: "ecu" })[typeID];
  const row = plan.summarize({ planetID: 7, level: 5, routes: [{}], pins: [
    { typeID: 1, contents: { 9: 10 } },
    { typeID: 2, contents: { 9: 30, 8: 2 } },
    { typeID: 3, expiryTime: "2000" },
    { typeID: 3, expiryTime: "500" },
    { typeID: 3 },
  ] }, { entityOf, filetimeNow: 1000n });
  assert.deepStrictEqual(row, { planetID: 7, pins: 5, level: 5, extractors: 3, extracting: 1, finished: 2, launchpadUnits: 32, commandUnits: 10, routes: 1 });
});

test("every connection the web client makes goes to the tree's block: nothing is left at a stock port", () => {
  const ports = { game: 33860, gateway: 33862, gatewayTls: 33863, xmpp: 33870 };
  const env = web.containerEnv(ports, { sdeFolder: "sde-jsonl" });
  for (const name of web.HANDLED_CONNECTION_VARS) assert.ok(env[name], `${name} is set`);
  const text = Object.values(env).join(" ");
  for (const stock of ["26000", "26001", "26002", "26003", "5222", "443"]) assert.ok(!text.includes(`:${stock}`), `${stock} is not used`);
  assert.match(env.EVEJS_GATEWAY_URL, /:33862\//);
  assert.strictEqual(env.EVEJS_XMPP_PORT, "33870");
});

test("the web client presents the mounted client install's build, and doesn't try to run it", () => {
  const env = web.containerEnv({ game: 33860, gateway: 33862, gatewayTls: 33863, xmpp: 33870 }, { sdeFolder: "sde-jsonl" });
  assert.strictEqual(env.EVEJS_CLIENT_ROOT, "/srv/eve-client");
  assert.strictEqual(env.EVEJS_NATIVE_CLIENT, "off");
});

test("the 3D client gets this tree's server, a place for its assets, and the checkout's tables when it has them", (t) => {
  const env = web.containerEnv({ game: 33860, gateway: 33862, gatewayTls: 33863, xmpp: 33870 }, { sdeFolder: "sde-jsonl" });
  assert.strictEqual(env.EVE_BACKEND, "evejs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gridcheck-tables-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const io = { e2eDir: path.join(dir, "gridcheck") };
  const without = web.clientDataMounts(io, path.join(dir, "checkout"));
  assert.strictEqual(without.length, 2);
  assert.match(without[1], /client-assets:\/app\/_local\/client-assets$/);
  fs.mkdirSync(path.join(dir, "checkout", "_local", "client-tables"), { recursive: true });
  assert.match(web.clientDataMounts(io, path.join(dir, "checkout"))[3], /client-tables:\/app\/_local\/client-tables:ro$/);
});

test("the page's service calls are read from a request's body and from a socket's frame", () => {
  const call = { service: "industryManager", method: "GetJobsByOwner", args: [98000001, true] };
  const read = [{ name: "industryManager.GetJobsByOwner", args: [98000001, true] }];
  assert.deepStrictEqual(callsIn(JSON.stringify(call)), read);
  assert.deepStrictEqual(callsIn(JSON.stringify({ id: 4, path: "/api/bridge/call", body: JSON.stringify(call) })), read);
  assert.deepStrictEqual(callsIn(JSON.stringify({ calls: [call, { service: "map", method: "GetStationInfo" }] })).map((found) => found.name), ["industryManager.GetJobsByOwner", "map.GetStationInfo"]);
  assert.deepStrictEqual(callsIn("a method, not JSON"), []);
  assert.deepStrictEqual(callsIn(null), []);
});

// A tree whose server speaks `build`, whose Play.bat names `launcher`, beside installs of `installed`.
function clientTree(t, { build = 3396210, launcher = null, installed = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gridcheck-tree-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tree = path.join(dir, "tree");
  fs.mkdirSync(path.join(tree, "server", "src", "network"), { recursive: true });
  if (build) fs.writeFileSync(path.join(tree, "server", "src", "network", "protocolProfile.js"), `const P = { clientVersion: 24.01, clientBuild: ${String(build).replace(/(\d)(?=(\d{3})+$)/g, "$1_")} };\n`);
  for (const installBuild of installed) {
    fs.mkdirSync(path.join(dir, "clients", `EVE Online - ${installBuild}`, "tq"), { recursive: true });
    fs.writeFileSync(path.join(dir, "clients", `EVE Online - ${installBuild}`, "tq", "start.ini"), `[main]\r\nbuild = ${installBuild}\r\n`);
  }
  if (launcher) {
    fs.mkdirSync(path.join(tree, "tools", "ClientSETUP", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(tree, "tools", "ClientSETUP", "scripts", "EvEJSConfig.bat"), `@echo off\r\nset "EVEJS_CLIENT_PATH=${path.join(dir, "clients", launcher, "tq")}"\r\n`);
  }
  return { tree, clients: path.join(dir, "clients") };
}

test("the client install is the one whose build the tree's server speaks", (t) => {
  const { tree, clients } = clientTree(t, { installed: [3396210, 3724492] });
  assert.strictEqual(web.serverClientBuild(tree), 3396210);
  const fromFolder = web.chooseClient({ treeRoot: tree, client: clients });
  assert.deepStrictEqual([path.basename(fromFolder.root), fromFolder.build], ["EVE Online - 3396210", 3396210]);
  const fromInstall = web.chooseClient({ treeRoot: tree, client: path.join(clients, "EVE Online - 3396210") });
  assert.strictEqual(fromInstall.build, 3396210);
  const fromTq = web.chooseClient({ treeRoot: tree, client: path.join(clients, "EVE Online - 3396210", "tq") });
  assert.strictEqual(fromTq.root, path.join(clients, "EVE Online - 3396210"));
});

test("without --client, the install the tree's Play.bat names is used", (t) => {
  const { tree, clients } = clientTree(t, { installed: [3396210], launcher: "EVE Online - 3396210" });
  const chosen = web.chooseClient({ treeRoot: tree });
  assert.strictEqual(chosen.root, path.join(clients, "EVE Online - 3396210"));
  assert.match(chosen.source, /EvEJSConfig\.bat$/);
});

test("an install of another build, or none at all, is refused by name", (t) => {
  const { tree, clients } = clientTree(t, { installed: [3724492], launcher: "EVE Online - 3724492" });
  assert.throws(() => web.chooseClient({ treeRoot: tree }), /build 3396210.*holds build 3724492/);
  assert.throws(() => web.chooseClient({ treeRoot: tree, client: path.join(clients, "EVE Online - 3724492") }), /holds build 3724492.*--client/);
  assert.throws(() => web.chooseClient({ treeRoot: tree, client: path.join(tree, "server") }), /holds no install/);
  const bare = clientTree(t);
  assert.throws(() => web.chooseClient({ treeRoot: bare.tree }), /none is named.*--client/);
  const unknown = clientTree(t, { build: null, installed: [3396210] });
  assert.throws(() => web.chooseClient({ treeRoot: unknown.tree, client: unknown.clients }), /can't tell which client build/);
});

test("a checkout that reads a connection variable this plugin doesn't set is found", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "companion-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "src", "deep"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src", "a.js"), "process.env.EVEJS_GATEWAY_URL; process.env.EVEJS_PILOT_TRANSPORT; process.env.EVEJS_ICON_CACHE_DIR;");
  assert.deepStrictEqual(web.unhandledConnectionVars(dir), []);
  fs.writeFileSync(path.join(dir, "src", "deep", "b.js"), "process.env.EVEJS_MARKET_HOST; process.env.EVEJS_NEW_THING_URL;");
  fs.writeFileSync(path.join(dir, "src", "deep", "b.test.js"), "process.env.EVEJS_TEST_PORT;");
  assert.deepStrictEqual(web.unhandledConnectionVars(dir), ["EVEJS_MARKET_HOST", "EVEJS_NEW_THING_URL"]);
});

test("code the BFF runs outside src is read too, and what it installed is not", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "companion-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "web", "src", "nav"), { recursive: true });
  fs.mkdirSync(path.join(dir, "plugins", "one", "node_modules", "dep"), { recursive: true });
  fs.writeFileSync(path.join(dir, "web", "src", "nav", "macro.ts"), "process.env.EVEJS_BOT_URL;");
  fs.writeFileSync(path.join(dir, "plugins", "one", "backend.mjs"), "process.env.EVEJS_PLUGIN_HOST;");
  fs.writeFileSync(path.join(dir, "plugins", "one", "node_modules", "dep", "index.js"), "process.env.EVEJS_DEP_PORT;");
  assert.deepStrictEqual(web.unhandledConnectionVars(dir), ["EVEJS_BOT_URL", "EVEJS_PLUGIN_HOST"]);
});

test("only this tree's web client is this tree's to stop, and with no slot none is", () => {
  const names = ["gridcheck-web-1", "gridcheck-web-12", "gridcheck-web-2"];
  assert.deepStrictEqual(web.containersOfSlot(names, 1), ["gridcheck-web-1"]);
  assert.deepStrictEqual(web.containersOfSlot(names, null), []);
  assert.deepStrictEqual(web.containersOfSlot(names, undefined), []);
});

test("an image says what it was built from, and one this plugin didn't build says nothing", () => {
  assert.deepStrictEqual(web.builtFrom({ "gridcheck.commit": "abc1234", "gridcheck.dirty": "true" }), { commit: "abc1234", dirty: true });
  assert.deepStrictEqual(web.builtFrom({ "gridcheck.commit": "abc1234", "gridcheck.dirty": "false" }), { commit: "abc1234", dirty: false });
  assert.deepStrictEqual(web.builtFrom({ other: "x" }), { commit: null, dirty: false });
  assert.deepStrictEqual(web.builtFrom(null), { commit: null, dirty: false });
});

test("a step's mistakes are found when it is read", () => {
  const problems = (name, raw) => {
    const found = [];
    steps[name].parse(raw, { problem: (key, message) => found.push(`${key}: ${message}`) });
    return found.join("; ");
  };
  assert.strictEqual(problems("colony", { colony: { planetID: 7, extract: [{ resource: "Base Metals" }] } }), "");
  assert.match(problems("colony", { colony: { planetID: 7, extract: [{ resource: "x", into: "moon" }] } }), /into/);
  assert.strictEqual(problems("colonyStock", { colonyStock: { planetID: 7, pin: "command", type: "Base Metals", quantity: 5 } }), "");
  assert.match(problems("colonyStock", { colonyStock: { planetID: 7, pin: "commandcentre", type: "Base Metals", quantity: 5 } }), /pin: launchpad or command/);
  assert.match(problems("colonyStock", { colonyStock: { planetID: 7, pin: "command", type: "Base Metals" } }), /quantity/);
  assert.strictEqual(problems("webUp", { webUp: true }), "");
  assert.strictEqual(problems("webUp", { webUp: { build: false, image: "x" } }), "");
  assert.match(problems("webUp", { webUp: { biuld: false } }), /biuld: unknown key/);
  assert.strictEqual(problems("webFly", { webFly: "e2efly", pilot: "Window Pilot" }), "");
  assert.match(problems("webFly", { webFly: "e2efly" }), /pilot: .*card/);
  assert.strictEqual(problems("webDrag", { webDrag: { text: "Ammo" }, to: { css: ".slot" } }), "");
  assert.match(problems("webDrag", { webDrag: { text: "Ammo" } }), /to:/);
  assert.strictEqual(problems("webCalls", { webCalls: "industryManager.CompleteJob", atLeast: 1 }), "");
  assert.strictEqual(problems("webCalls", { webCalls: "industryManager.GetJobsByOwner", last: true, count: 0 }), "");
  assert.strictEqual(problems("webCalls", { webCalls: "industryManager.GetJobsByOwner", forget: true }), "");
  assert.match(problems("webCalls", { webCalls: "GetJobsByOwner", count: 0 }), /<service>\.<method>/);
  assert.match(problems("webCalls", { webCalls: "industryManager.GetJobsByOwner" }), /count, atLeast or forget/);
  assert.match(problems("webCalls", { webCalls: "industryManager.GetJobsByOwner", count: -1 }), /count/);
  assert.match(problems("colonyAge", { colonyAge: 8, planetID: "x" }), /planetID/);
  assert.strictEqual(problems("fleetForm", { fleetForm: ["e2eflee"] }), "");
  assert.match(problems("fleetForm", { fleetForm: "e2eflee" }), /member accounts/);
  assert.match(problems("fleetForm", { fleetForm: ["e2eflee"], boss: 5 }), /boss/);
  assert.match(problems("fleetForm", { fleetForm: ["e2eflee", "e2eflee"] }), /each member account once/);
  assert.match(problems("fleetForm", { fleetForm: ["e2eflee"], boss: "e2eflee" }), /boss: not one of the members/);
  assert.match(problems("shipHealth", { shipHealth: {} }), /at least one/);
  assert.strictEqual(problems("shipHealth", { shipHealth: { shield: 0, armor: 0.4 }, user: "e2eflee" }), "");
  assert.match(problems("shipHealth", { shipHealth: { armour: 0.4 } }), /armour: unknown key/);
  assert.match(problems("shipHealth", { shipHealth: { armor: 40 } }), /armor: a fraction/);
  assert.match(problems("shipHealth", { shipHealth: { hull: 0 } }), /does not destroy/);
  const fit = { name: "Hauler", ship: "Bestower", items: [["Expanded Cargohold I", 11], ["10MN Afterburner I", 19, 1]] };
  assert.strictEqual(problems("corpFitting", { corpFitting: fit }), "");
  assert.match(problems("corpFitting", { corpFitting: { ...fit, hull: "x" } }), /hull: unknown key/);
  assert.match(problems("corpFitting", { corpFitting: { ...fit, items: [] } }), /corpFitting.items/);
  assert.match(problems("corpFitting", { corpFitting: { ...fit, items: [["Expanded Cargohold I", 0]] } }), /items\[0\]/);
  assert.match(problems("corpFitting", { corpFitting: { ...fit, ship: "" } }), /hull's type name/);
  assert.strictEqual(problems("corpFitting", { corpFitting: { ...fit, ship: 1944 } }), "");
  assert.strictEqual(problems("corpOffice", { corpOffice: { isk: 100000000 } }), "");
  assert.strictEqual(problems("corpOffice", { corpOffice: {} }), "");
  assert.match(problems("corpOffice", { corpOffice: { isk: -1 } }), /positive whole number/);
  assert.match(problems("corpOffice", { corpOffice: { price: 1 } }), /price: unknown key/);
  assert.strictEqual(problems("corpStock", { corpStock: { division: 1, items: [[1944, 1], ["Expanded Cargohold I", 5]] } }), "");
  assert.match(problems("corpStock", { corpStock: { division: 8, items: [[1944]] } }), /division from 1 to 7/);
  assert.match(problems("corpStock", { corpStock: { division: 1, items: [] } }), /corpStock.items/);
  assert.match(problems("corpStock", { corpStock: { division: 1, items: [["Bestower", 0]] } }), /items\[0\]/);
});

test("goods the colony refuses are a refusal, and a pin must be one it knows", () => {
  let answer = { success: false, errorMsg: "NO_ROOM" };
  const modules = {
    "services/planet/planetRuntimeStore": {
      getColony: () => ({ pins: [{ pinID: 1, typeID: 10 }, { pinID: 2, typeID: 20 }] }),
      addCommodityToColonyPin: () => answer,
    },
    "services/planet/planetStaticData": {
      getPinEntityType: (typeID) => ({ 10: "command", 20: "spaceport" })[typeID],
      listPITypeInfos: () => [{ typeID: 2267, typeName: "Base Metals" }],
    },
  };
  const { routes } = createCompanionServer({ require: (name) => modules[name] });
  const stock = (pin) => routes["POST /companion/colony/stock"]({ body: { characterID: 9, planetID: 7, pin, type: "Base Metals", quantity: 5 } });
  assert.strictEqual(stock("command").statusCode, 400);
  assert.match(stock("command").body.error, /NO_ROOM/);
  answer = { success: true };
  assert.deepStrictEqual(stock("command").body, { ok: true, pinID: 1 });
  assert.deepStrictEqual(stock("launchpad").body, { ok: true, pinID: 2 });
  assert.match(stock("commandcentre").body.error, /launchpad or command/);
});

test("stopping the browser never kills a pid its host doesn't claim", async (t) => {
  const e2eDir = fs.mkdtempSync(path.join(os.tmpdir(), "companion-"));
  const someoneElse = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  const gone = new Promise((resolve) => { someoneElse.on("exit", resolve); });
  const claiming = http.createServer((_request, response) => response.end(JSON.stringify({ ok: true, pid: someoneElse.pid + 1 })));
  await new Promise((resolve) => { claiming.listen(0, "127.0.0.1", resolve); });
  t.after(async () => {
    someoneElse.kill();
    await gone;
    claiming.close();
    fs.rmSync(e2eDir, { recursive: true, force: true });
  });
  const io = {
    e2eDir,
    pidAlive: () => assert.fail("a pid nobody claimed was looked at"),
    sleep: async () => {},
  };
  const saved = (port) => {
    fs.mkdirSync(web.baseDir(io), { recursive: true });
    fs.writeFileSync(path.join(web.baseDir(io), "browser.json"), JSON.stringify({ pid: someoneElse.pid, port }));
  };

  // The host is gone: nothing answers on its port.
  const closed = http.createServer();
  await new Promise((resolve) => { closed.listen(0, "127.0.0.1", resolve); });
  const closedPort = closed.address().port;
  await new Promise((resolve) => { closed.close(resolve); });
  saved(closedPort);
  assert.strictEqual(await stopBrowser(io), true);

  // Something answers there, under another pid.
  saved(claiming.address().port);
  assert.strictEqual(await stopBrowser(io), true);

  assert.strictEqual(someoneElse.exitCode, null);
  assert.strictEqual(someoneElse.signalCode, null);
  assert.ok(!fs.existsSync(path.join(web.baseDir(io), "browser.json")));
});

test("a node names something on the page, and a bad one says why", () => {
  assert.deepStrictEqual(nodeProblems("Refresh"), []);
  assert.deepStrictEqual(nodeProblems({ role: "button", name: "Add", exact: true }), []);
  assert.deepStrictEqual(nodeProblems({ within: { role: "region" }, role: "button" }), []);
  assert.match(nodeProblems({ exact: true }).join(), /needs one of/);
  assert.match(nodeProblems({ name: "Add" }).join(), /name goes with role/);
  assert.match(nodeProblems({ text: "x", kind: 1 }).join(), /kind: unknown key/);
  assert.match(nodeProblems({ text: "x", within: {} }).join(), /within: a node needs/);
  assert.deepStrictEqual(nodeFromFlags({ role: "tab", name: "Stock", exact: true, index: "1" }), { role: "tab", name: "Stock", exact: true, index: 1 });
  assert.strictEqual(nodeFromFlags({ timeout: "3" }), null);
});

test("a bot run reads from its flight recorder, and a pause counts as its end", () => {
  const line = (kind, extra) => ({ t: "2026-11-04T06:58:10.000Z", kind, run: "a", ...extra });
  const lines = [
    { t: "2026-11-04T06:00:00.000Z", kind: "end", run: "old", status: "stopped" },
    line("decide", { status: "running", phase: "Starting" }),
    line("decide", { status: "running", phase: "Starting" }),
    line("decide", { status: "running", phase: "Waiting between actions" }),
    line("issue", { says: "undock", phase: "Leaving", why: "Leaving the station." }),
    line("result", { says: "undock", ok: false, error: "refused" }),
    line("decide", { status: "paused", phase: "Paused", reason: "No Epithal" }),
  ];
  assert.strictEqual(newestRun(lines), "a");
  assert.strictEqual(newestRun([]), null);
  assert.ok(runFinished(lines, "a"));
  assert.ok(!runFinished(lines.slice(0, 5), "a"));
  const events = botEvents(lines, "a", 7);
  assert.deepStrictEqual(events.map((event) => event.what), ["phase", "issue", "result", "end"]);
  assert.strictEqual(events[1].why, "Leaving the station.", "an issue keeps the sentence the page shows");
  assert.strictEqual(events[2].ok, false);
  assert.strictEqual(events[3].status, "paused");
  assert.strictEqual(events[3].reason, "No Epithal");
  assert.strictEqual(events[0].characterID, 7);
});

test("every shipped scenario and recipe loads, and a step's fields survive the core's own names", { skip: !GRIDCHECK && "no GRIDCHECK_CHECKOUT" }, () => {
  const { createToolRegistry } = require(path.resolve(GRIDCHECK, "core", "plugins"));
  const { loadRecipe, listRecipes } = require(path.resolve(GRIDCHECK, "core", "recipes"));
  const { validateScenario } = require(path.resolve(GRIDCHECK, "core", "scenario"));
  const registry = createToolRegistry({ active: [{ name: "companion", plugin: require("../tools/gridcheck-plugin/plugin"), dir: PLUGIN_DIR }], skipped: [] });
  const scenarios = fs.readdirSync(path.join(PLUGIN_DIR, "scenarios")).filter((name) => name.endsWith(".json"));
  assert.ok(scenarios.length >= 6);
  for (const name of scenarios) {
    const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "scenarios", name), "utf8"));
    const scenario = validateScenario(raw, { source: name, defaultName: path.basename(name, ".json"), registry, recipeExists: () => true });
    for (const step of scenario.setup) {
      if (step.type === "webClick" || step.type === "webDrag" || step.type === "webExpect" || step.type === "webFill" || step.type === "webSelect") assert.ok(step.locator, `${name}: ${step.type} keeps its node`);
      if (step.type === "colonyStock") assert.ok(step.commodity, `${name}: colonyStock keeps its commodity`);
      if (step.type === "pluginSignal") assert.ok(step.backend, `${name}: pluginSignal keeps its plugin`);
    }
  }
  const recipe = loadRecipe("pi-colonies", { registry, resolveSystemID: (text) => text });
  assert.deepStrictEqual(recipe.steps.filter((step) => step.type === "login").map((step) => step.user), ["e2epi", "e2epi2"]);
  assert.deepStrictEqual(recipe.steps.filter((step) => step.type === "colony").map((step) => step.spec.planetID), [40161463, 40161469, 40161464]);
  assert.ok(listRecipes({ registry }).some((row) => row.name === "pi-colonies"));
});

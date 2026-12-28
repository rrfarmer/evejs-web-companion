"use strict";

// A source index, never a coverage score. The decompile is read as plain text.
// The client is never launched. All method names come from the two checkouts.
const fs = require("node:fs");
const path = require("node:path");
const { RETAIL_CALLS, GAME_PORT_ONLY_CALLS, TRANSPORT_OWN_CALLS } = require("../src/gamePort/retailCalls");
const { gatewayAllowlist } = require("../contracts/evejs-web-bridge-contract.json");
const web = path.resolve(__dirname, "../web/src");
const read = file => fs.readFileSync(file, "utf8");
const source = file => read(path.join(web, file));
const matches = (raw, pattern) => Array.from(raw.matchAll(pattern), m => m[1]);
const except = (a, b) => [...a].filter(value => !b.has(value)).sort();

function between(text, left, right) {
  const start = text.indexOf(left);
  const end = text.indexOf(right, start + left.length);
  if (start === -1 || end === -1) throw Error("Could not find the source block starting at " + left);
  return text.slice(start, end);
}

// IDs that differ beyond case or underscore placement.
const aliases = {
  mapbeta: "map", pvpfilamenteventwindow: "pvpFilamentEvents", rafflewindow: "hyperNet",
  mercenaryden: "mercenaryDens", ledger: "miningLedger", fittingmgmt: "fittingmanagement",
  chatchannels: "channels", addressbook: "contacts", comparetool: "compare",
  pointerwnd: "pointerWindow", aurumstore: "newEdenStore",
};
const normalize = id => id.toLowerCase().replaceAll("_", "");
function compareMenus(python) {
  const dir = path.join(python, "eve/client/script/ui/shared/neocom/neocom");
  const ids = new Map(Array.from(read(path.join(python, "neocom2/btnIDs.py"))
    .matchAll(/^(\w+)\s*=\s*['"]([^'"]+)['"]/gm), m => [m[1], m[2]]));
  const constants = between(read(path.join(dir, "neocomConst.py")), "RAWDATA_EVEMENU_", "RAWDATA_SKILLS");
  const variants = read(path.join(dir, "neocomConstForFeatureFlags.py"));
  const insertions = between(read(path.join(dir, "neocomRawData.py")), "def GetEveMenuRawData", "def GetNeocomDefaultRawData");
  const symbols = matches([constants, variants.slice(variants.indexOf("RAWDATA_EVEMENU_")), insertions].join("\n"),
    /BTNTYPE_(?!GROUP\b)\w+\s*,\s*btnIDs\.(\w+)/g);
  const native = new Set(symbols.map(key => {
    if (!ids.has(key)) throw Error("Unresolved menu ID " + key);
    const id = normalize(ids.get(key));
    return normalize(aliases[id] || id);
  }));
  const menu = source("play/neocom.ts");
  const webIDs = new Set(["export const EVE_MENU:", "const EVE_MENU_FOOTER ="].flatMap(start =>
    matches(between(menu, start, "\n];").replaceAll("\r", ""), /\bid:\s*"([^"]+)"/g)));
  const app = source("ui/PlayApp.svelte");
  const routes = new Set([
    ...matches(between(app, "const NEOCOM_TABS:", "\n  };"), /\b(\w+):\s*"\w+"/g),
    ...matches(between(app, "function neocomOpen(", "function toggleBountyOffice("), /\bid === "(\w+)"/g),
  ]);
  const normalized = new Set([...webIDs].map(normalize));
  if (!native.size || !webIDs.size || !routes.size) throw Error("Could not read menu definitions.");
  return { native: native.size, web: webIDs.size, missingWebID: except(native, normalized),
    webOnlyID: except(normalized, native), noRoute: except(webIDs, routes) };
}

function commandIndex(python) {
  const native = new Set(matches(read(path.join(python, "eve/client/script/ui/eveCommands.py")),
    /^    def ((?:Cmd)?(?:Toggle|Open|Show)\w+)\(/gm));
  const shortcuts = source("play/clientShortcuts.ts").split(/\r?\n/).filter(line => line.trim().startsWith('{"cmd":'))
    .map(line => JSON.parse(line.trim().replace(/,$/, "")));
  if (!native.size || !shortcuts.length) throw Error("Could not read commands.");
  const wanted = new Set([...native, ...shortcuts.map(c => c.cmd)]);
  const found = new Set();
  for (const file of fs.readdirSync(web, { recursive: true })) {
    if (!/\.(ts|svelte)$/.test(file) || /(\.test\.|\.d\.ts$|clientShortcuts\.ts$)/.test(file)) continue;
    const code = source(file).replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^\s*\/\/.*$/gm, "");
    for (const name of code.match(/\b\w+\b/g) ?? []) if (wanted.has(name)) found.add(name);
  }
  // spaceView.ts dispatches a family of hotkeys by regular expression.
  const view = source("play/spaceView.ts");
  for (const re of view.matchAll(/const (?:slot|rack) = \/(\^Cmd[^/]+)\/\.exec\(cmd\)/g)) {
    const pattern = new RegExp(re[1]);
    for (const name of wanted) if (pattern.test(name)) found.add(name);
  }
  const byCategory = {};
  for (const row of shortcuts) {
    const cat = byCategory[row.category] ??= { total: 0, unreferenced: [] };
    cat.total++;
    if (!found.has(row.cmd)) cat.unreferenced.push(row.cmd);
  }
  return { menuDefinitions: native.size, noLiteral: except(native, found), shortcutCount: shortcuts.length, byCategory };
}

function rpcIndex(types) {
  if (!Array.isArray(types) || !types.some(t => t.calls?.length && t.name)) throw Error("Missing service metadata.");
  const exported = new Set();
  for (const service of types) for (const name of [service.name, ...(service.aliases ?? [])]) {
    for (const method of service.calls) exported.add(name + "." + method);
  }
  const allowed = new Set([...gatewayAllowlist.pairs, ...GAME_PORT_ONLY_CALLS]);
  const surfaces = new Set([...allowed, ...TRANSPORT_OWN_CALLS, ...Object.keys(RETAIL_CALLS)]);
  const byStatus = {};
  for (const [pair, entry] of Object.entries(RETAIL_CALLS)) (byStatus[entry.status] ??= []).push(pair);
  // Reflection misses explicit dispatch, bound methods and local cache reads.
  // A name match says nothing about arguments, permissions or response shapes.
  const local = new Set([...(byStatus.local ?? []), ...(byStatus["web-only"] ?? [])]);
  const candidates = except(surfaces, local);
  return {
    methodDeclarations: types.reduce((n, t) => n + t.calls.length, 0), exportedNames: exported.size,
    sharedPolicy: gatewayAllowlist.pairs.length, gamePortOnly: GAME_PORT_ONLY_CALLS.length,
    policyUnion: allowed.size, inventoried: surfaces.size, compared: candidates.length,
    exactNameMatches: candidates.filter(pair => exported.has(pair)).length,
    withoutAttributeMatch: except(candidates, exported),
    retailClassification: Object.fromEntries(Object.entries(byStatus).map(([status, list]) => [status, list.length])),
    webOnlyOrLocal: [...local].sort(), differs: byStatus.differs ?? [],
  };
}

if (require.main === module) {
  const [python, reportFile] = process.argv.slice(2);
  const report = { menu: compareMenus(python), commands: commandIndex(python), rpc: rpcIndex(JSON.parse(read(0).replace(/^\uFEFF/, ""))) };
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
  console.log("Neocom IDs (including feature variants)", report.menu);
  const { byCategory, shortcutCount, menuDefinitions, noLiteral } = report.commands;
  console.log("Open, Show and Toggle definitions", menuDefinitions, "without literal reference", noLiteral.length);
  console.log("Shortcut declarations", shortcutCount, "without a reference or rack handler",
    Object.values(byCategory).reduce((n, group) => n + group.unreferenced.length, 0));
  const rpc = report.rpc;
  console.log("RPC name matches", rpc.exactNameMatches, "of", rpc.compared, "after excluding known local and web-only helpers.");
  console.log("This is an index of candidates for review. It cannot verify functional parity.");
  console.log("Local report", reportFile);
}
module.exports = { commandIndex, compareMenus, rpcIndex };

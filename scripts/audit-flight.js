"use strict";

// A source index, never a coverage score. The decompile is read as plain text.
// The client is never launched. All method names come from the two checkouts.
const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const { readResourceIndex } = require("../src/clientData/clientWords");
const { createClientBuiltData } = require("../src/clientData/clientBuiltData");
const { shipTraitIcon } = require("../web/src/ui/shipTraitIcons.ts");
const { RETAIL_CALLS, GAME_PORT_ONLY_CALLS, TRANSPORT_OWN_CALLS } = require("../src/gamePort/retailCalls");
const { BASE_PILOT_CALLS, pilotCallSet } = require("../src/gamePort/callPolicy");
const web = path.resolve(__dirname, "../web/src");
const read = file => fs.readFileSync(file, "utf8");
const source = file => read(path.join(web, file));
const matches = (raw, pattern) => Array.from(raw.matchAll(pattern), m => m[1]);
const except = (a, b) => [...a].filter(value => !b.has(value)).sort();

function withoutComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^[\t ]*\/\/.*$/gm,
    comment => comment.replace(/[^\n]/g, " "));
}

// Keep generated paths separate from the count of literal references.
function textureIndex(clientRoot, folder = web, traits = null) {
  if (!clientRoot) return { available: false };
  const catalog = path.resolve(clientRoot, "tq", "resfileindex.txt");
  if (!fs.existsSync(catalog)) return { available: false };
  const index = readResourceIndex(read(catalog));
  const root = path.resolve(clientRoot, "ResFiles");
  const references = new Map();
  for (const file of fs.readdirSync(folder, { recursive: true }).sort()) {
    if (!/\.(ts|svelte|css)$/.test(file) || /(\.test\.|\.d\.ts$)/.test(file)) continue;
    const lines = withoutComments(read(path.join(folder, file))).split("\n");
    for (const [i, line] of lines.entries()) {
      for (const hit of line.matchAll(/(?:res:\/|\/client-res\/)(ui\/texture\/[\w+\-./@ ]+\.(?:png|jpg|webp|svg|dds))\b/gi)) {
        const key = "res:/" + hit[1].toLowerCase();
        if (!references.has(key)) references.set(key, []);
        references.get(key).push(file.split(path.sep).join("/") + ":" + (i + 1));
      }
    }
  }
  function missingResources(resources) {
    const missing = [];
    for (const [key, sites] of resources) {
      const location = index.get(key);
      if (!location) missing.push({ key, sites, reason: "unindexed" });
      else {
        const file = path.resolve(root, location);
        if (!file.startsWith(root + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
          missing.push({ key, sites, reason: "unavailable" });
        }
      }
    }
    return missing;
  }
  const report = { available: true, distinct: references.size, missing: missingResources(references) };
  if (traits) {
    const icons = new Map();
    for (const name of new Set(Object.values(traits))) {
      const key = shipTraitIcon(name).replace("/client-res/", "res:/");
      icons.set(key, ["StationPanel ship trait " + name]);
    }
    report.shipTraits = { distinct: icons.size, missing: missingResources(icons) };
  }
  return report;
}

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

// Shared session prompts and windows sit outside the Neocom. A handler
// alone can receive a server event without giving the pilot a way to reply.
function sessionWindows(app = source("ui/App.svelte"), flight = source("ui/PlayApp.svelte")) {
  function mounts(svelte) {
    const markup = svelte.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/g, "");
    const names = new Set();
    for (const [, component, attributes] of markup.matchAll(/<([A-Z]\w+)\s+([^>]+)/g)) {
      if (!/\{session\}/.test(attributes)) continue;
      if (/\binFront\s*=/.test(attributes)) names.add(component);
      // ThreeJS mounts a result for each target inside its own desktop
      // window. Visibility follows that window's minimized state.
      if (component === "FlightScanResult" && /\{scan\}/.test(attributes)
        && /\bminimized\s*=\s*\{\w+\.minimized\}/.test(attributes)) names.add("ScannerWindows");
    }
    return names;
  }
  const shared = mounts(app), fly = mounts(flight);
  return { shared: [...shared].sort(), missingInFlight: except(shared, fly), flightOnly: except(fly, shared) };
}

// A missing command name says little about keyboard parity. Text fields,
// focused inventories and tab navigation can handle the key directly.
function shortcutReview(shortcuts, found) {
  const focusCommands = new Set(["OnReturn", "OnCtrlA", "OnCtrlC", "OnCtrlX", "OnCtrlV", "OnTab", "OnShiftTab"]);
  const byCategory = {}, focusedControls = [], outsideOfflineScope = [], needsReview = [];
  for (const row of shortcuts) {
    const cat = byCategory[row.category] ??= { total: 0, unreferenced: [] };
    cat.total++;
    if (found.has(row.cmd)) continue;
    cat.unreferenced.push(row.cmd);
    if (row.locked && focusCommands.has(row.cmd)) focusedControls.push(row.cmd);
    else if (row.cmd === "OpenContextualOffersWindow") outsideOfflineScope.push(row.cmd);
    else needsReview.push(row.cmd);
  }
  return { byCategory, shortcutReview: { focusedControls, outsideOfflineScope, needsReview } };
}

function commandIndex(python) {
  const commands = read(path.join(python, "eve/client/script/ui/eveCommands.py"));
  const native = new Set(matches(commands, /^    def ((?:Cmd)?(?:Toggle|Open|Show)\w+)\(/gm));
  const mapping = commands.split("    def SetDefaultShortcutMappingGAME(")[1]?.split(/\r?\n    def /)[0];
  if (!mapping) throw Error("Missing native keyboard mapping.");
  const nativeShortcuts = new Set(matches(mapping, /\bc\(self\.(\w+)\s*,/g));
  const shortcuts = source("play/clientShortcuts.ts").split(/\r?\n/).filter(line => line.trim().startsWith('{"cmd":'))
    .map(line => JSON.parse(line.trim().replace(/,$/, "")));
  if (!native.size || !shortcuts.length) throw Error("Could not read commands.");
  const declared = new Set(shortcuts.map(c => c.cmd));
  const wanted = new Set([...native, ...nativeShortcuts, ...declared]);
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
  return { menuDefinitions: native.size, noLiteral: except(native, found), shortcutCount: shortcuts.length, ...shortcutReview(shortcuts, found),
    nativeDirectMappings: nativeShortcuts.size, noShortcutDeclaration: except(nativeShortcuts, declared) };
}

// Bound targets can dispatch without a method attribute. Keep these as leads,
// including static string checks that a service delegates to a helper class.
function dispatchEvidence(types, folder) {
  const owners = new Map(types.map(t => [t.owner, t.name]));
  const evidence = new Map();
  if (!folder) return evidence;
  const checks = new Map(), callers = [];
  for (const file of fs.readdirSync(folder, { recursive: true }).sort()) {
    if (!file.endsWith(".cs") || file.split(path.sep).some(p => p === "obj" || p === "bin")) continue;
    const code = read(path.join(folder, file)).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, s => s.replace(/[^\n]/g, " "));
    const classes = new Set(matches(code, /\bclass\s+(\w+)/g));
    const location = line => file.split(path.sep).join("/") + ":" + line;
    // A helper can also parse other services' commands. Only collect the
    // alternatives inside the actual predicate, never every string in its file.
    if (classes.size === 1) {
      const [owner] = classes;
      for (const group of code.matchAll(/\bstatic\s+bool\s+(\w+)\s*\(\s*string\s+(\w+)\s*\)\s*=>\s*\2\s+is\s+("\w+"(?:\s+or\s+"\w+")*)\s*;/g)) {
        const check = owner + "." + group[1];
        const terms = new Map();
        for (const term of group[3].matchAll(/"(\w+)"/g)) {
          const index = group.index + group[0].indexOf(group[3]) + term.index;
          terms.set(term[1], location(code.slice(0, index).split("\n").length));
        }
        checks.set(check, checks.has(check) ? null : terms);
      }
    }
    const services = new Set([...classes].map(owner => owners.get(owner)).filter(Boolean));
    if (services.size !== 1) continue;
    const [name] = services;
    const lines = code.split("\n");
    for (let i = 0; i < lines.length; i++) {
      for (const token of matches(lines[i], /"(\w+)"/g)) {
        const key = name + "." + token;
        if (!evidence.has(key)) evidence.set(key, { location: location(i + 1) });
      }
      for (const check of matches(lines[i], /\bif\s*\(\s*(\w+\.\w+)\s*\(\s*(?:method|call\.Method)\s*\)\s*\)/g)) {
        callers.push({ name, check, calledAt: location(i + 1) });
      }
    }
  }
  for (const { name, check, calledAt } of callers) {
    for (const [token, location] of checks.get(check) ?? []) {
      const key = name + "." + token;
      if (!evidence.has(key)) evidence.set(key, { location, check, calledAt });
    }
  }
  return evidence;
}

// A method word can belong to a different service, a reply decoder or a
// dynamically selected call. Keep those weaker references separate from two
// adjacent string arguments. Neither proves an action was sent or succeeded.
function browserEvidence(pairs, folder = web) {
  const sought = new Set(pairs);
  const byMethod = new Map();
  const result = Object.fromEntries(pairs.map(pair => [pair, { literalPair: [], methodOnly: [] }]));
  for (const pair of pairs) {
    const name = pair.split(".")[1];
    if (!byMethod.has(name)) byMethod.set(name, []);
    byMethod.get(name).push(pair);
  }
  for (const file of fs.readdirSync(folder, { recursive: true }).sort()) {
    if (!/\.(ts|svelte)$/.test(file) || /(\.test\.|\.d\.ts$)/.test(file)) continue;
    const code = withoutComments(read(path.join(folder, file)));
    const name = file.split(path.sep).join("/");
    const locations = new Map();
    const at = offset => name + ":" + code.slice(0, offset).split("\n").length;
    for (const m of code.matchAll(/\(\s*["'](\w+)["']\s*,\s*["'](\w+)["']/g)) {
      const pair = m[1] + "." + m[2];
      const index = m.index + m[0].length - m[2].length - 2;
      locations.set(index, pair);
      if (sought.has(pair)) result[pair].literalPair.push(at(index));
    }
    for (const m of code.matchAll(/["'](\w+)["']/g)) {
      const targets = byMethod.get(m[1]);
      if (!targets || locations.has(m.index)) continue;
      const site = at(m.index);
      for (const pair of targets) result[pair].methodOnly.push(site);
    }
  }
  return result;
}

function rpcIndex(types, folder) {
  if (!Array.isArray(types) || !types.some(t => t.calls?.length && t.name)) throw Error("Missing service metadata.");
  const exported = new Set();
  for (const service of types) for (const name of [service.name, ...(service.aliases ?? [])]) {
    for (const method of service.calls) exported.add(name + "." + method);
  }
  const allowed = pilotCallSet();
  const surfaces = new Set([...allowed, ...TRANSPORT_OWN_CALLS, ...Object.keys(RETAIL_CALLS)]);
  const byStatus = {};
  for (const [pair, entry] of Object.entries(RETAIL_CALLS)) (byStatus[entry.status] ??= []).push(pair);
  // Reflection misses explicit dispatch, bound methods and local cache reads.
  // A name match says nothing about arguments, permissions or response shapes.
  const local = new Set([...(byStatus.local ?? []), ...(byStatus["web-only"] ?? [])]);
  const candidates = except(surfaces, local);
  const unmatched = except(candidates, exported);
  const evidence = dispatchEvidence(types, folder);
  const attributedViaOtherService = {}, sourceOnly = {}, needsReview = [];
  for (const pair of unmatched) {
    // pilots.js obtains a skillMgr2 bound object and selects the configured
    // achievement service in the local profile. Preserve the exact-name count.
    const wire = pair.replace(/^skillHandler\./, "skillMgr2.");
    if (exported.has(wire)) attributedViaOtherService[pair] = wire;
    else if (evidence.has(wire)) sourceOnly[pair] = { wire, ...evidence.get(wire) };
    else needsReview.push(pair);
  }
  return {
    methodDeclarations: types.reduce((n, t) => n + t.calls.length, 0), exportedNames: exported.size,
    basePolicy: BASE_PILOT_CALLS.length, gamePortOnly: GAME_PORT_ONLY_CALLS.length,
    policyUnion: allowed.size, inventoried: surfaces.size, compared: candidates.length,
    withoutCallForm: except(allowed, new Set(Object.keys(RETAIL_CALLS))),
    exactNameMatches: candidates.filter(pair => exported.has(pair)).length,
    withoutAttributeMatch: unmatched, attributedViaOtherService, sourceOnly, needsReview,
    retailClassification: Object.fromEntries(Object.entries(byStatus).map(([status, list]) => [status, list.length])),
    webOnlyOrLocal: [...local].sort(), differs: byStatus.differs ?? [],
  };
}

async function main() {
  const [python, reportFile, services] = process.argv.slice(2);
  const report = { menu: compareMenus(python), commands: commandIndex(python), rpc: rpcIndex(JSON.parse(read(0).replace(/^\uFEFF/, "")), services) };
  report.rpc.reviewSites = browserEvidence(report.rpc.needsReview);
  report.sessionWindows = sessionWindows();
  const env = path.resolve(__dirname, "../.env");
  const local = process.env.EVE_LOCAL_RESOURCES ?? (fs.existsSync(env) ? parseEnv(read(env)).EVE_LOCAL_RESOURCES : null);
  const traits = local ? await createClientBuiltData({ clientRoot: local }).infoBubbleElementIcons() : null;
  report.textures = textureIndex(local, web, traits);
  if (report.textures.available) console.log("Static UI texture paths", report.textures.distinct, "missing local resources", report.textures.missing.length);
  else console.log("Texture check skipped. No local resource index was available.");
  const icons = report.textures.shipTraits;
  if (icons) console.log("Generated ship trait icons", icons.distinct, "missing local resources", icons.missing.length);
  else console.log("Ship trait check skipped. No local icon table was available.");
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
  console.log("Neocom IDs (including feature variants)", report.menu);
  console.log("Shared session windows", report.sessionWindows.shared.length, "missing mounts in flight", report.sessionWindows.missingInFlight);
  const { byCategory, shortcutCount, menuDefinitions, noLiteral } = report.commands;
  console.log("Open, Show and Toggle definitions", menuDefinitions, "without literal reference", noLiteral.length);
  console.log("Native direct mappings missing a shortcut declaration", report.commands.noShortcutDeclaration);
  console.log("Shortcut declarations", shortcutCount, "without a reference or rack handler",
    Object.values(byCategory).reduce((n, group) => n + group.unreferenced.length, 0));
  console.log("Unreferenced shortcuts by handling", report.commands.shortcutReview);
  const rpc = report.rpc;
  console.log("Permitted pilot calls without a recorded argument form", rpc.withoutCallForm.length);
  const refs = rpc.reviewSites;
  const literals = Object.values(refs).filter(r => r.literalPair.length).length;
  const words = Object.values(refs).filter(r => !r.literalPair.length && r.methodOnly.length).length;
  console.log("Review sites in web/src", literals, "literal pairs,", words, "method words only,",
    rpc.needsReview.length - literals - words, "without either reference.");
  console.log("RPC name matches", rpc.exactNameMatches, "of", rpc.compared, "after excluding known local and web-only helpers.");
  console.log("Different service", Object.keys(rpc.attributedViaOtherService).length, "source leads", Object.keys(rpc.sourceOnly).length, "unresolved", rpc.needsReview.length);
  console.log("This is an index of candidates for review. It cannot verify functional parity.");
  console.log("Local report", reportFile);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { commandIndex, shortcutReview, compareMenus, rpcIndex, browserEvidence, sessionWindows, textureIndex };

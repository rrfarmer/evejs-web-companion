"use strict";

// Populate only ignored, build-specific files. No launcher, connection or running game required.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const config = require("../src/config");
const { buildJsonlIndex } = require("../src/staticData");
const { createClientWords } = require("../src/clientData/clientWords");
const { clientBuild, openResFiles } = require("../tools/client-extract/lib/resfiles.mjs");
const { clientTable } = require("../tools/client-extract/lib/clientTable.mjs");

// The space menus need just these components from the local static table.
function prepareDeployables(folder) {
  const rf = openResFiles(config.clientRoot);
  const rows = JSON.parse(clientTable(rf, config.clientRoot, "spaceComponentsByType"));
  const types = [];
  const components = { activate: [], scoop: [], cargoBay: {}, fitting: {} };
  for (const [key, row] of Object.entries(rows)) {
    const id = Number(key);
    if (row.deploy) types.push([id, Boolean(row.deploy.requiresFleet)]);
    if (row.activate) components.activate.push(id);
    if (row.scoop) components.scoop.push(id);
    if (row.cargoBay) components.cargoBay[id] = [row.cargoBay.accessRange, Boolean(row.cargoBay.allowFreeForAll)];
    if (row.fitting) components.fitting[id] = row.fitting.range;
  }
  if (!types.length) throw new Error("Missing deployable type data.");
  fs.writeFileSync(path.join(folder, "deployableTypes.json"), JSON.stringify({ source: config.sdeBuild, types, components }));
  console.log("Space menu data ready for " + types.length + " deployables.");
}

// Match the world's compression table. The export can contain references to
// retired types, which must not turn on the Compress action in Inventory.
function compressionPairs(source, types) {
  return [...source].filter(([id, item]) => types.has(id) && types.has(item.compressedTypeID))
    .map(([id, item]) => [id, item.compressedTypeID]).sort(([a], [b]) => a - b);
}

function overviewFilters(defaults, groups, categories, translate) {
  const included = new Set(defaults.categories);
  const excluded = new Set(defaults.exclude);
  const special = new Map();
  for (const [category, rows] of Object.entries(defaults.special)) {
    for (const [name, groupIDs] of Object.entries(rows)) {
      const row = { category: translate(category), name: translate(name), groupIDs };
      for (const id of groupIDs) special.set(id, row);
    }
  }

  const result = new Map();
  for (const [id, { categoryID, name }] of groups) {
    if (!included.has(categoryID) || excluded.has(id)) continue;
    if (categoryID === defaults.charge && !defaults.bombs.includes(id)) continue;
    const combined = special.get(id);
    const category = combined?.category ?? categories.get(categoryID)?.name?.en;
    const label = combined?.name ?? name?.en;
    if (!category || !label) throw new Error("Missing name for overview group " + id);
    if (!result.has(category)) result.set(category, new Map());
    const groupIDs = combined?.groupIDs ?? [id];
    result.get(category).set(groupIDs.join(","), { name: label, groupIDs });
  }
  const compare = (a, b) => a.localeCompare(b, "en", { sensitivity: "base" });
  return [...result.keys()].sort(compare).map(category => ({
    category, groups: [...result.get(category).values()].sort((a, b) => compare(a.name, b.name)),
  }));
}

function prepareOverview(folder, code) {
  const defaults = JSON.parse(execFileSync(config.clientPython, [
    "-I", path.join(config.repoRoot, "tools", "client-extract", "offlineOverview.py"), code,
  ], { encoding: "utf8", windowsHide: true }));
  const words = createClientWords({ clientRoot: config.clientRoot });
  const translate = label => {
    const text = words.template(label);
    if (!text) throw new Error("Missing overview label " + label);
    return text;
  };
  const states = defaults.states.map(row => ({
    ...row, text: translate(row.text), hint: row.hint ? translate(row.hint) : null,
  }));
  const categories = overviewFilters(defaults, buildJsonlIndex("groups.jsonl"), buildJsonlIndex("categories.jsonl"), translate);
  const { flag, background, filterGroups } = defaults;
  if (!states.length || !categories.length || !flag.length || !background.length) throw new Error("Empty overview data.");
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, data] of Object.entries({
    overviewStates: { states },
    overviewStateOrders: { flag, background, filterGroups },
    overviewFilterGroups: { categories },
  })) {
    fs.writeFileSync(path.join(folder, name + ".json"), JSON.stringify({ source: config.sdeBuild, ...data }));
  }
  console.log("Overview defaults ready for " + states.length + " states and " + categories.length + " categories.");
}

function main() {
  const code = process.env.EVE_LOCAL_CODE;
  if (!config.localFlight || !config.clientRoot || !code || clientBuild(config.clientRoot) !== config.sdeBuild) {
    throw new Error("Set EVE_LOCAL_RESOURCES and EVE_LOCAL_CODE for build " + config.sdeBuild + " in the offline profile.");
  }
  const folder = path.join(config.repoRoot, "_local", "client-assets", config.sdeBuild);
  const run = (script, args) => execFileSync(process.execPath, [
    path.join(config.repoRoot, "tools", "client-extract", script), "--client", config.clientRoot, ...args,
  ], { stdio: "inherit", windowsHide: true });
  prepareOverview(folder, code);
  if (process.argv.includes("--overview-only")) return;
  prepareDeployables(folder);
  const pairs = compressionPairs(buildJsonlIndex("compressibleTypes.jsonl"), buildJsonlIndex("types.jsonl"));
  if (!pairs.length) throw new Error("Missing compression data.");
  fs.writeFileSync(path.join(folder, "compressibleTypes.json"), JSON.stringify({ source: config.sdeBuild, pairs }));
  console.log("Inventory compression data ready for " + pairs.length + " types.");
  run("asteroidCounts.mjs", []);
  if (process.argv.includes("--tables-only")) return;
  run("extract.mjs", ["--sde", config.sdeDir, "--type-graphics", "--gfx-turrets", "--fx", "effects.Laser", "--overview"]);
  run("audio.mjs", ["--bank", "all"]);
}

if (require.main === module) main();
module.exports = { overviewFilters, compressionPairs };

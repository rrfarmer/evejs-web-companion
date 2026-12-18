"use strict";

// ── The client data prepared on Windows ──────────────────────────────────────
//
// The client's .fsdbinary tables, and the lists in its code, can only be read by
// the client's own Windows modules. On Windows those are run when a table is
// first asked for (clientBuiltData.js, clientConstants.js,
// clientNotificationFormats.js). In a Linux container they cannot be, so
// tools/Setup/Prepare-ClientData.ps1 runs them on the player's PC, once for each
// client build, and this reads what it wrote:
//
//   _local/client-tables/<build>/manifest.json             {format, build, tables, failed}
//                                tables/<loader>.json      the whole table, one row a line, in the loader's order
//                                constants/<set>.json      a set of clientConstants.js's CONSTANTS
//                                notificationFormats.json
//
// Each reader here answers the text the Windows one prints, so what is made of it stays the same.

const fs = require("node:fs");
const path = require("node:path");

// The same number as $ClientDataFormat in tools/Setup/WebClient-Config.ps1.
const FORMAT = 1;
const PREPARED_ROOT = path.join(__dirname, "..", "..", "_local", "client-tables");
const CHARGE_GROUP_ATTRIBUTES = new Set([604, 605, 606, 609]);

/** The build an installed client is of (tq/start.ini), or null. */
function installedClientBuild(clientRoot) {
  if (!clientRoot) return null;
  try {
    return /^\s*build\s*=\s*(\d+)/im.exec(fs.readFileSync(path.join(clientRoot, "tq", "start.ini"), "utf8"))?.[1] ?? null;
  } catch {
    return null;
  }
}

/** {folder, build, problem}: the prepared data of the installed client, or why there is none. */
function findPreparedClientData({ clientRoot, root = PREPARED_ROOT }) {
  const build = installedClientBuild(clientRoot);
  if (!build) return { folder: null, build, problem: clientRoot ? "The client's build could not be read from tq/start.ini." : "No client is configured." };
  const folder = path.join(root, build);
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
  } catch {
    return { folder: null, build, problem: `The client data of build ${build} is not prepared. Run PrepareClientData.bat on Windows, then restart.` };
  }
  if (manifest?.format !== FORMAT || String(manifest.build) !== build) {
    return { folder: null, build, problem: `The client data of build ${build} was prepared by another version. Run PrepareClientData.bat on Windows again, then restart.` };
  }
  return { folder, build, problem: null };
}

// Where the JSON value that begins at `at` ends. The text is the preparer's own: valid, with no spaces.
function valueEnd(text, at) {
  const first = text.charCodeAt(at);
  if (first !== 0x7b && first !== 0x5b && first !== 0x22) {
    while (at < text.length && text[at] !== "," && text[at] !== "}" && text[at] !== "]") at += 1;
    return at;
  }
  let depth = 0;
  for (; at < text.length; at += 1) {
    const char = text.charCodeAt(at);
    if (char === 0x22) {
      for (at += 1; text.charCodeAt(at) !== 0x22; at += 1) if (text.charCodeAt(at) === 0x5c) at += 1;
      if (depth === 0) return at + 1;
    } else if (char === 0x7b || char === 0x5b) depth += 1;
    else if (char === 0x7d || char === 0x5d) {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
  }
  return at;
}

/** The text of one of an object's own values, or null. As text, so that a dict in it keeps its order. */
function memberText(object, name) {
  if (object[0] !== "{") return null;
  const wanted = JSON.stringify(name);
  if (!object.includes(wanted)) return null;
  let at = 1;
  while (at < object.length && object[at] === '"') {
    const keyEnd = valueEnd(object, at);
    const end = valueEnd(object, keyEnd + 1);
    if (object.slice(at, keyEnd) === wanted) return object.slice(keyEnd + 1, end);
    at = end + 1;
  }
  return null;
}

// What client-built-data.py prints of a row for an attribute: null where the row is left out.
function attributeText(loader, attribute, row) {
  // InfoSvc._AddUsedWithTypeIDs reads the charge groups only.
  if (loader === "typeDogmaLoader" && attribute === "chargeGroups") {
    const attributes = JSON.parse(memberText(row, "dogmaAttributes") ?? "[]") ?? [];
    const groups = attributes.filter((entry) => CHARGE_GROUP_ATTRIBUTES.has(entry.attributeID) && entry.value > 0).map((entry) => Math.trunc(entry.value));
    return groups.length ? JSON.stringify(groups) : null;
  }
  const text = memberText(row, attribute);
  return text === "null" ? null : text;
}

const tableFile = (folder, loader) => {
  if (!/^\w+Loader$/.test(loader)) throw new Error(`Not a loader's name: ${loader}`);
  const file = path.join(folder, "tables", `${loader}.json`);
  if (!fs.existsSync(file)) throw new Error(`The prepared client data has no ${loader}. Run PrepareClientData.bat -Force on Windows.`);
  return file;
};

/** Each row of a prepared table as [key text, value text]. */
function* rowTexts(printed) {
  for (let start = printed.indexOf("\n") + 1; start > 0 && printed[start] === '"';) {
    const end = printed.indexOf("\n", start);
    const line = printed.slice(start, printed[end - 1] === "," ? end - 1 : end);
    const keyEnd = valueEnd(line, 0);
    yield [line.slice(0, keyEnd), line.slice(keyEnd + 1)];
    start = end + 1;
  }
}

/** The prepared form of `client-built-data.py <loader> [attribute] [keys]`: the text it prints. */
function printedTable(folder, { loader, attribute = null, keys = null }) {
  const printed = fs.readFileSync(tableFile(folder, loader), "utf8");
  if (!attribute && !keys) return printed;
  const wanted = keys && new Set(keys.map((key) => JSON.stringify(String(key))));
  const parts = [];
  for (const [key, row] of rowTexts(printed)) {
    if (wanted && !wanted.has(key)) continue;
    const value = attribute ? attributeText(loader, attribute, row) : row;
    if (value !== null && value !== "null") parts.push(`${key}:${value}`);
  }
  return `{${parts.join(",")}}`;
}

/** Readers over one prepared build, each in the place of its Windows one (its `run`). */
function createPreparedClientData(folder) {
  // Rows are asked for a few at a time, of tables up to 60 MB: where each row is in its file, found once.
  const indexes = new Map();
  async function rowIndex(loader) {
    const file = tableFile(folder, loader);
    const bytes = await fs.promises.readFile(file);
    const rows = new Map();
    for (let start = bytes.indexOf(10) + 1; start > 0 && bytes[start] === 0x22;) {
      const end = bytes.indexOf(10, start);
      const keyEnd = bytes.indexOf(0x22, start + 1) + 1;
      rows.set(bytes.toString("latin1", start + 1, keyEnd - 1), [keyEnd + 1, (bytes[end - 1] === 0x2c ? end - 1 : end) - keyEnd - 1]);
      start = end + 1;
    }
    return { file, rows };
  }

  async function rowsByKey(loader, attribute, keys) {
    if (!indexes.has(loader)) {
      const reading = rowIndex(loader);
      indexes.set(loader, reading);
      reading.catch(() => indexes.delete(loader));
    }
    const { file, rows } = await indexes.get(loader);
    const parts = [];
    const handle = await fs.promises.open(file, "r");
    try {
      for (const key of keys) {
        const place = rows.get(String(key));
        if (!place) continue;
        const { buffer } = await handle.read(Buffer.allocUnsafe(place[1]), 0, place[1], place[0]);
        const row = buffer.toString("utf8");
        const value = attribute ? attributeText(loader, attribute, row) : row;
        if (value !== null && value !== "null") parts.push(`"${key}":${value}`);
      }
    } finally {
      await handle.close();
    }
    return `{${parts.join(",")}}`;
  }

  return {
    /** clientBuiltData.js's runLoader. */
    async runLoader({ loader, attribute = null, keys = null }) {
      return keys ? rowsByKey(loader, attribute, keys) : printedTable(folder, { loader, attribute });
    },
    /** clientConstants.js's runModule. */
    async runModule({ module, names }) {
      const { CONSTANTS } = require("./clientConstants");
      const set = Object.keys(CONSTANTS).find((name) => CONSTANTS[name].module === module && CONSTANTS[name].names.join() === names.join());
      if (!set) throw new Error(`The prepared client data has nothing of ${module}.`);
      return fs.promises.readFile(path.join(folder, "constants", `${set}.json`), "utf8");
    },
    /** clientNotificationFormats.js's runFormats. */
    runFormats: async () => fs.promises.readFile(path.join(folder, "notificationFormats.json"), "utf8"),
  };
}

module.exports = { FORMAT, PREPARED_ROOT, createPreparedClientData, findPreparedClientData, installedClientBuild, printedTable };

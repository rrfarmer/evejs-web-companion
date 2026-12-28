"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const localFlight = process.env.EVE_LOCAL_FLIGHT === "1";
if (localFlight) require("./localFlight").configureLocalFlight(process.env);
const defaultEveRoot = path.resolve(repoRoot, "..", "eve.js");
const eveRoot = localFlight ? path.resolve(process.env.EVESHARPER_ROOT || path.join(repoRoot, "..", "EveSharper"))
  : path.resolve(process.env.EVEJS_ROOT || defaultEveRoot);
const dataDir = localFlight ? path.join(repoRoot, "data", "local-flight")
  : path.resolve(process.env.EVEJS_WEB_POC_DATA_DIR || path.join(repoRoot, "data"));

// The SDE build this POC's static reads are pinned to.
//
// EveJS moves this number with tools/ClientUpdate/pins.json, whose own `pins`
// list only names files inside that repo -- nothing rewrites a constant over
// here. So it is READ at startup rather than hardcoded, and a client update on
// the server side no longer silently leaves this repo a build behind.
//
// Note the number is the build the tables are STAMPED with, not CCP's archive
// number: CCP does not publish an SDE for every client build, so EveJS
// downloads its newest archive (SDE_ARCHIVE_BUILD) and extracts it as the
// pinned build (tools/DatabaseCreator/validate-sde-directory.js --stamp).
// Only the stamped build ever names a folder, which is what we need here.
//
// In order of truth:
//   1. the gameStore manifest's build -- what the tables we actually read were
//      generated from, and present for a mounted evejs-data volume as well as
//      a host checkout
//   2. EveJS's pins.json (targets.sde.build) -- its declared pin, for when the
//      gameStore has not been built yet
//   3. the newest eve-online-static-data-<build>-jsonl folder on disk
//   4. FALLBACK_SDE_BUILD, so a missing EveJS checkout still boots
const FALLBACK_SDE_BUILD = "3724492";

/** A build number from JSON at `file`, via `pick`, or null. Never throws: every source here is optional. */
function buildFromJson(file, pick) {
  try {
    const value = pick(JSON.parse(fs.readFileSync(file, "utf8")));
    return Number.isInteger(Number(value)) && Number(value) > 0 ? String(value) : null;
  } catch {
    return null;
  }
}

/** The newest build with an SDE folder under `dir`, or null. */
function newestSdeBuild(dir) {
  try {
    const builds = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => /^eve-online-static-data-(\d+)-jsonl$/.exec(entry.name)?.[1])
      .filter(Boolean)
      .map(Number);
    return builds.length ? String(Math.max(...builds)) : null;
  } catch {
    return null;
  }
}

// Where the static gameStore tables and the SDE JSONL live.
//
// There are TWO layouts in the wild and they are not the same shape:
//
//   native EveJS  ->  <eveRoot>/_local/gameStore/data
//                     <eveRoot>/_local/sde/eve-online-static-data-<build>-jsonl
//   docker EveJS  ->  /var/lib/evejs/gameStore/data          (the evejs-data volume)
//                     /var/lib/evejs/sde/eve-online-static-data-<build>-jsonl
//
// Defaulting to the native layout keeps every existing host setup working with
// no env at all. The two overrides exist so a containerised BFF can mount the
// evejs-data volume read-only and read the AUTHORITATIVE tables the running
// server was built from, instead of whatever stale copy happens to sit in a
// host checkout's _local/.
const gamestoreDataDir = path.resolve(
  process.env.EVEJS_GAMESTORE_DATA_DIR ||
    path.join(eveRoot, "_local", "gameStore", "data"),
);

// The folder holding the eve-online-static-data-<build>-jsonl directories.
// Set this, not EVEJS_SDE_DIR, when only the LAYOUT differs: the build is then
// still derived, so a containerised BFF does not pin a number in a compose file
// and go stale the next time EveJS is updated. EVEJS_SDE_DIR remains the escape
// hatch for an SDE in a genuinely unusual place.
const sdeRoot = path.resolve(
  process.env.EVEJS_SDE_ROOT || path.join(eveRoot, "_local", "sde"),
);

// The gameStore manifest sits beside the data directory it describes, in both
// layouts, and names the build its tables were generated from.
// The export revision (3720952) isn't the build spoken on the game port.
const SDE_BUILD = localFlight ? FALLBACK_SDE_BUILD :
  buildFromJson(path.join(gamestoreDataDir, "..", "manifest.json"), (m) => m.build) ||
  buildFromJson(
    path.join(eveRoot, "tools", "ClientUpdate", "pins.json"),
    (p) => p.targets && p.targets.sde && p.targets.sde.build,
  ) ||
  newestSdeBuild(sdeRoot) ||
  FALLBACK_SDE_BUILD;

const sdeDir = localFlight ? path.join(eveRoot, "_local", "sde", "eve-online-static-data-3720952-jsonl") : path.resolve(
  process.env.EVEJS_SDE_DIR ||
    path.join(sdeRoot, `eve-online-static-data-${SDE_BUILD}-jsonl`),
);
// The local asset reader runs as a child process and needs the same export.
if (localFlight) process.env.EVE_LOCAL_SDE_DIR = sdeDir;
const clientPath = localFlight ? process.env.EVE_LOCAL_RESOURCES : process.env.EVEJS_CLIENT_ROOT;

module.exports = {
  localFlight,
  repoRoot,
  dataDir,
  // Optional local client-derived seasonal rewards. Generated data stays in ignored operator storage.
  seasonalCampaignsPath: path.resolve(process.env.EVEJS_SEASONAL_CAMPAIGNS_FILE || path.join(dataDir, "seasonal-campaigns.json")),
  // Build 3698585 ships both the full Opportunities board and two Journal variants.
  jobBoardMode: ["without-missions", "disabled"].includes(process.env.EVEJS_JOB_BOARD_MODE)
    ? process.env.EVEJS_JOB_BOARD_MODE : "full",
  iconCacheDir: path.resolve(process.env.EVEJS_ICON_CACHE_DIR || path.join(dataDir, "icon-cache")),
  iconCacheUrlPath: "/icon-cache",
  eveRoot,
  sdeBuild: SDE_BUILD,
  gamestoreDataDir,
  sdeRoot,
  sdeDir,
  gamestorePath: path.resolve(
    process.env.EVEJS_GAMESTORE_DB ||
      path.join(eveRoot, "_local", "gameStore", "gamestore.sqlite"),
  ),
  // Where the player's own copy of the retail client is installed (the folder
  // holding `tq` and `ResFiles`). Its localisation data is read from there, at
  // run time, for the text of the labels the server sends. Unset: no client's
  // words, and the web client words what it can itself.
  clientRoot: clientPath ? path.resolve(clientPath) : null,
  clientLanguage: (process.env.EVEJS_CLIENT_LANGUAGE || "en-us").trim().toLowerCase(),
  // The 64-bit Python 3 that hosts the client's own Python when one of the
  // client's built data tables is read (src/clientData/clientBuiltData.js).
  clientPython: (localFlight ? process.env.EVE_LOCAL_PYTHON : process.env.EVEJS_PYTHON) || "python",
  // Whether game-port pilots run that client's own Python, the native client
  // layer (docs/native-layer-optional-plan.md). "auto", the default, runs it
  // when clientRoot names an install. "off" never does; the install's words
  // and data are still read for the page. server.js refuses any other value.
  nativeClient: localFlight ? "off" : (process.env.EVEJS_NATIVE_CLIENT || "auto").trim().toLowerCase(),
  // Which emulator this BFF sits in front of. "evesharper" (the default) has NO REST gateway: the game port is the
  // only door, accounts sign in with their real password (held in this process's memory only, src/heldCredentials.js)
  // and nothing on the login -> roster -> select journey calls src/eveGatewayClient.js. "evejs" is the Node
  // emulator with its /_evejs-web/v1 gateway, as before. server.js refuses any other value.
  eveBackend: (process.env.EVE_BACKEND || "").trim().toLowerCase() || "evesharper",
  host: process.env.HOST || "127.0.0.1",
  port: Number.parseInt(process.env.PORT || "26500", 10) || 26500,
  // A browser sends a cookie to every port of a host. Two companions on one host need two names, or each sign-in
  // replaces the other one's.
  sessionCookieName: localFlight ? "local_flight" : (process.env.EVEJS_SESSION_COOKIE_NAME || "").trim() || "evejs_web_poc",
  sessionTtlMs: 12 * 60 * 60 * 1000,
  // Farmer's hosted grant is bounded to 72 hours; its token remains valid
  // through the additional bounded home/dock cleanup window.
  hostedRunPolicy: Object.freeze({
    maxRuntimeMinutes: 72 * 60,
    defaultRuntimeMinutes: 12 * 60,
    durationChoices: Object.freeze([60, 240, 720, 1440, 2880, 4320]),
  }),
};

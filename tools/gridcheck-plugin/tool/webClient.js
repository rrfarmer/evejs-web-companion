"use strict";

// The web client under test: its BFF, built from a checkout into an image and run in a container on
// this tree's port block, on a volume of its own that goes when it stops.
//
// Everything it connects to must be this tree's server. The companion's defaults are the stock
// ports, which on this machine may be a server people play on, so a variable left unset here is a
// connection to that server. containerEnv sets every one, and web up refuses a checkout or a prebuilt
// image that reads a host, port or URL variable this file doesn't know.

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

// In the tree's block of 20 ports (core/ports.js): the core takes up to +10.
const WEB_OFFSET = 11;
const CONTAINER_PORT = 26500;
const HOST_FROM_CONTAINER = "host.docker.internal";
const COMMIT_LABEL = "gridcheck.commit";
const DIRTY_LABEL = "gridcheck.dirty";
const BOT_LOGS = "/app/data/bot-logs";
// The tables PrepareClientData.bat decoded, which the 3D client's windows read, and the 3D assets the BFF
// extracts as the page asks for them. The assets are kept with this tree, so the next run has them.
const CLIENT_TABLES = path.join("_local", "client-tables");
const TABLES_MOUNT = "/app/_local/client-tables";
const ASSETS_MOUNT = "/app/_local/client-assets";
// Where the BFF's own code is: src/botHost.js runs web/src, and a plugin's backend is its own process.
const BFF_CODE = ["src", "web/src", "plugins"];
// The EVE client install the BFF reads, read-only. Its build is the one the BFF presents to the server.
const CLIENT_MOUNT = "/srv/eve-client";
// Where a tree's server names the client build it speaks, and where the tree's Play.bat names its client.
const PROTOCOL_PROFILE = path.join("src", "network", "protocolProfile.js");
const LAUNCHER_CONFIG = path.join("tools", "ClientSETUP", "scripts", "EvEJSConfig.bat");

const HANDLED_CONNECTION_VARS = new Set([
  "EVEJS_GATEWAY_URL", "EVEJS_GAME_HOST", "EVEJS_GAME_PORT", "EVEJS_PUBLIC_GATEWAY_URL", "EVEJS_XMPP_HOST", "EVEJS_XMPP_PORT",
]);

function baseDir(io) {
  return path.join(io.e2eDir, "companion");
}

function settingsFile(io) {
  return path.join(baseDir(io), "settings.json");
}

function readSettings(io) {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(io), "utf8"));
  } catch (_error) {
    return {};
  }
}

function writeSettings(io, settings) {
  fs.mkdirSync(baseDir(io), { recursive: true });
  fs.writeFileSync(settingsFile(io), `${JSON.stringify(settings, null, 2)}\n`);
}

// Runs a program to its end, without blocking the run's watch. -> { status, stdout, stderr }
function run(command, args, { cwd, timeoutMs = 120_000, logFile = null } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const log = logFile ? fs.createWriteStream(logFile) : null;
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      if (log) log.write(chunk);
      else stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      if (log) log.write(chunk);
      stderr += chunk;
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    const finish = (status, extra = "") => {
      clearTimeout(timer);
      if (log) log.end();
      resolve({ status, stdout, stderr: `${stderr}${extra}` });
    };
    child.on("error", (error) => finish(127, error.message));
    child.on("close", (status) => finish(status === null ? 1 : status));
  });
}

async function docker(args, options) {
  return run("docker", args, options);
}

// This tree's own server, or nothing: the bridge vouches for it, and only a server `gridcheck up`
// started has its whole port block on record.
function serverPorts(io) {
  const handshake = io.requireHandshake();
  const started = io.readRun();
  const ports = started && started.ports;
  if (!ports || !handshake.ports || ports.game !== handshake.ports.game) {
    throw new io.CliError("the web client runs against a server `gridcheck up` started, so every port it needs is known; this one wasn't");
  }
  return ports;
}

const webPort = (ports) => ports.game + WEB_OFFSET;
const webUrl = (ports) => `http://127.0.0.1:${webPort(ports)}`;
const containerName = (ports) => `gridcheck-web-${ports.slot}`;
const volumeName = (ports) => `gridcheck-web-data-${ports.slot}`;

// The container's environment. Every connection it makes goes to `ports`. The client install is
// there for its build and its files; the container can't run it, so the native client layer is off.
function containerEnv(ports, { sdeFolder }) {
  const host = HOST_FROM_CONTAINER;
  return {
    EVE_BACKEND: "evejs",
    EVEJS_GATEWAY_URL: `http://${host}:${ports.gateway}/_evejs-web/v1`,
    EVEJS_GAME_HOST: host,
    EVEJS_GAME_PORT: String(ports.game),
    EVEJS_PUBLIC_GATEWAY_URL: `https://${host}:${ports.gatewayTls}`,
    EVEJS_XMPP_HOST: host,
    EVEJS_XMPP_PORT: String(ports.xmpp),
    EVEJS_ROOT: "/srv/evejs",
    EVEJS_GAMESTORE_DATA_DIR: "/srv/evejs/_local/gameStore/data",
    EVEJS_SDE_DIR: `/srv/evejs/_local/sde/${sdeFolder}`,
    EVEJS_WEB_POC_DATA_DIR: "/app/data",
    EVEJS_CLIENT_ROOT: CLIENT_MOUNT,
    EVEJS_NATIVE_CLIENT: "off",
    PORT: String(CONTAINER_PORT),
    HOST: "0.0.0.0",
    NODE_ENV: "production",
  };
}

const unhandled = (names) => [...new Set(names)].filter((name) => !HANDLED_CONNECTION_VARS.has(name)).sort();

// The connection variables a checkout reads and containerEnv doesn't set. -> names
function unhandledConnectionVars(checkout) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") walk(file);
      } else if (/\.[cm]?[jt]s$/.test(entry.name) && !/\.test\./.test(entry.name)) {
        for (const match of fs.readFileSync(file, "utf8").matchAll(/\bEVEJS_(?:[A-Z0-9]+_)*(?:HOST|PORT|URL)\b/g)) found.push(match[0]);
      }
    }
  };
  for (const folder of BFF_CODE) {
    const dir = path.join(checkout, folder);
    if (fs.existsSync(dir)) walk(dir);
  }
  return unhandled(found);
}

// The same, read from inside an image that wasn't just built from the checkout. -> names
async function unhandledConnectionVarsInImage(io, image) {
  const folders = BFF_CODE.map((folder) => `/app/${folder}`).join(" ");
  const grep = `grep -rhosE --exclude='*.test.*' --include='*.js' --include='*.cjs' --include='*.mjs' --include='*.ts' ` +
    `'EVEJS_([A-Z0-9]+_)*(HOST|PORT|URL)\\b' ${folders}; exit 0`;
  const reply = await docker(["run", "--rm", "--network", "none", "--entrypoint", "sh", image, "-c", grep]);
  if (reply.status !== 0) throw new io.CliError(`couldn't read the image ${image}: ${String(reply.stderr).trim()}`);
  return unhandled(reply.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
}

function refuseUnhandled(io, names) {
  if (!names.length) return;
  throw new io.CliError(`this web client reads ${names.join(", ")}, which this plugin doesn't set, so it could reach a server ` +
    "other than this tree's. Add them to containerEnv (tools/gridcheck-plugin/tool/webClient.js in the web client) first.");
}

function sdeFolderIn(reference) {
  const root = path.join(reference, "_local", "sde");
  let names = [];
  try {
    names = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && /-jsonl$/.test(entry.name)).map((entry) => entry.name);
  } catch (_error) {
    return null;
  }
  return names[0] || null;
}

// The client build a tree's server speaks: clientBuild in its protocol profile. -> number, or null
function serverClientBuild(treeRoot) {
  let serverDir = "server";
  try {
    serverDir = JSON.parse(fs.readFileSync(path.join(treeRoot, "gridcheck.config.json"), "utf8")).serverDir || serverDir;
  } catch (_error) {
    // A tree without one keeps its server in server/.
  }
  try {
    const match = /\bclientBuild\s*:\s*([\d_]+)/.exec(fs.readFileSync(path.join(treeRoot, serverDir, PROTOCOL_PROFILE), "utf8"));
    return match ? Number(match[1].replace(/_/g, "")) : null;
  } catch (_error) {
    return null;
  }
}

// An install's build, from its tq/start.ini. -> number, or null when it isn't an install
function installBuild(root) {
  try {
    const match = /^[ \t]*build[ \t]*=[ \t]*(\d+)[ \t]*\r?$/im.exec(fs.readFileSync(path.join(root, "tq", "start.ini"), "utf8"));
    return match ? Number(match[1]) : null;
  } catch (_error) {
    return null;
  }
}

// The installs a folder names: itself, the install above its tq folder, or the installs one level
// inside it (a drive holding "EVE Online - <build>" folders). -> [{ root, build }]
function clientInstalls(folder) {
  const own = [folder, path.basename(folder).toLowerCase() === "tq" ? path.dirname(folder) : null].filter(Boolean)
    .map((root) => ({ root, build: installBuild(root) })).filter((install) => install.build);
  if (own.length) return own.slice(0, 1);
  let entries = [];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch (_error) {
    return [];
  }
  return entries.map((entry) => path.join(folder, entry.name)).map((root) => ({ root, build: installBuild(root) })).filter((install) => install.build);
}

// The folder the tree's Play.bat runs its client from. -> path, or null
function launcherClientPath(treeRoot) {
  try {
    const match = /^\s*set\s+"EVEJS_CLIENT_PATH=([^"]+)"/im.exec(fs.readFileSync(path.join(treeRoot, LAUNCHER_CONFIG), "utf8"));
    return match ? match[1].trim() : null;
  } catch (_error) {
    return null;
  }
}

// The client install whose build is the one this tree's server speaks, so the BFF presents that
// build at login. From --client (an install, or a folder of installs), else the folder the tree's
// own Play.bat names. -> { root, build, source }
function chooseClient({ treeRoot, client = null }) {
  const wanted = serverClientBuild(treeRoot);
  if (!wanted) {
    throw new Error(`can't tell which client build ${treeRoot}'s server speaks: no clientBuild in its ${PROTOCOL_PROFILE.split(path.sep).join("/")}`);
  }
  const named = client ? path.resolve(String(client)) : launcherClientPath(treeRoot);
  const source = client ? "--client" : LAUNCHER_CONFIG.split(path.sep).join("/");
  if (!named) {
    throw new Error(`the web client needs an EVE client install of build ${wanted}, the one this tree's server speaks, and none is named: ` +
      `pass --client <install, or a folder holding installs>, or run this tree's Play.bat once so its launcher config names one`);
  }
  const installs = clientInstalls(named);
  const match = installs.find((install) => install.build === wanted);
  if (!match) {
    const found = installs.length ? `it holds build ${installs.map((install) => install.build).join(", ")}` : "it holds no install (no tq/start.ini)";
    throw new Error(`the web client needs an EVE client install of build ${wanted}, the one this tree's server speaks; ${source} names ${named}, and ` +
      `${found}. Pass --client <install of build ${wanted}, or a folder holding one>`);
  }
  return { root: match.root, build: match.build, source };
}

async function checkoutInfo(checkout) {
  const head = await run("git", ["rev-parse", "--short", "HEAD"], { cwd: checkout });
  const status = await run("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: checkout });
  return { commit: head.status === 0 ? head.stdout.trim() : null, dirty: status.status === 0 && status.stdout.trim() !== "" };
}

// What an image's labels say it was built from. An image this plugin didn't build says nothing.
function builtFrom(labels) {
  const commit = labels && labels[COMMIT_LABEL];
  return { commit: commit || null, dirty: Boolean(labels) && labels[DIRTY_LABEL] === "true" };
}

async function imageInfo(image) {
  const reply = await docker(["image", "inspect", "--format", "{{json .Config.Labels}}", image]);
  if (reply.status !== 0) return builtFrom(null);
  try {
    return builtFrom(JSON.parse(reply.stdout));
  } catch (_error) {
    return builtFrom(null);
  }
}

// Which checkout to test, which tree's reference data (the static tables and the SDE) it reads, and
// which client install it presents itself as.
function chooseCheckout(io, { dir, reference, client }) {
  const settings = readSettings(io);
  const checkout = path.resolve(String(dir || settings.dir || ""));
  const refTree = path.resolve(String(reference || settings.reference || io.treeRoot));
  if (!dir && !settings.dir) throw new io.CliError("which web client? `gridcheck web use <checkout> [--reference <tree with _local/sde>]`");
  if (!fs.existsSync(path.join(checkout, "src", "server.js")) || !fs.existsSync(path.join(checkout, "Dockerfile"))) {
    throw new io.CliError(`${checkout} is not a web client checkout (no src/server.js and Dockerfile)`);
  }
  if (!sdeFolderIn(refTree)) throw new io.CliError(`${refTree} has no _local/sde/*-jsonl; pass --reference with a tree that has it`);
  let install;
  try {
    install = chooseClient({ treeRoot: io.treeRoot, client: client || settings.client || null });
  } catch (error) {
    throw new io.CliError(error.message);
  }
  writeSettings(io, { ...settings, dir: checkout, reference: refTree, ...(client ? { client: path.resolve(String(client)) } : {}) });
  return { checkout, reference: refTree, sdeFolder: sdeFolderIn(refTree), client: install };
}

async function imageFor(io, checkout, { build = true, image = null } = {}) {
  if (image) return String(image);
  const tag = `gridcheck-companion:${path.basename(checkout).toLowerCase().replace(/[^a-z0-9_.-]+/g, "-")}`;
  if (!build) return tag;
  const logFile = path.join(baseDir(io), "build.log");
  fs.mkdirSync(baseDir(io), { recursive: true });
  io.print(`web: building ${tag} from ${checkout}; log in ${io.relativePath(logFile)}`);
  const { commit, dirty } = await checkoutInfo(checkout);
  const built = await docker(["build", "-t", tag, "--label", `${COMMIT_LABEL}=${commit || ""}`, "--label", `${DIRTY_LABEL}=${dirty}`, checkout],
    { timeoutMs: 1_200_000, logFile });
  if (built.status !== 0) {
    throw new io.CliError(`the web client's image didn't build: ${String(built.stderr).trim().split(/\r?\n/).slice(-6).join(" ")}`);
  }
  return tag;
}

// The mounts for the 3D client's data: its assets always, its tables where the checkout has them. Docker
// doesn't follow a Windows junction, so a linked folder is mounted as what it points to.
function clientDataMounts(io, checkout) {
  const assets = path.join(baseDir(io), "client-assets");
  fs.mkdirSync(assets, { recursive: true });
  const tables = path.join(checkout, CLIENT_TABLES);
  return ["-v", `${assets}:${ASSETS_MOUNT}`, ...(fs.existsSync(tables) ? ["-v", `${fs.realpathSync(tables)}:${TABLES_MOUNT}:ro`] : [])];
}

// Starts the BFF, replacing one a previous run left. -> { url, commit, dirty, image, checkout }
async function startWebClient(io, options = {}) {
  const ports = serverPorts(io);
  const { checkout, reference, sdeFolder, client } = chooseCheckout(io, options);
  // An image built now is the checkout. A prebuilt one is whatever it was built from, so it is read itself.
  const prebuilt = Boolean(options.image) || options.build === false;
  if (!prebuilt) refuseUnhandled(io, unhandledConnectionVars(checkout));
  const image = await imageFor(io, checkout, options);
  if (prebuilt) refuseUnhandled(io, await unhandledConnectionVarsInImage(io, image));
  const name = containerName(ports);
  const volume = volumeName(ports);
  await docker(["rm", "-f", name]);
  await docker(["volume", "rm", "-f", volume]);
  const envArgs = Object.entries(containerEnv(ports, { sdeFolder })).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
  const started = await docker(["run", "-d", "--name", name, "--label", "gridcheck-web=1",
    "--add-host", `${HOST_FROM_CONTAINER}:host-gateway`,
    "-p", `127.0.0.1:${webPort(ports)}:${CONTAINER_PORT}`,
    "-v", `${volume}:/app/data`, "-v", `${reference}:/srv/evejs:ro`, "-v", `${client.root}:${CLIENT_MOUNT}:ro`,
    ...clientDataMounts(io, checkout),
    ...envArgs, image]);
  if (started.status !== 0) throw new io.CliError(`the web client's container didn't start: ${String(started.stderr).trim()}`);
  const url = webUrl(ports);
  const deadline = Date.now() + 120_000;
  for (;;) {
    let up = false;
    try {
      const reply = await fetch(`${url}/`, { signal: AbortSignal.timeout(3_000) });
      up = reply.status < 500;
    } catch (_error) {
      up = false;
    }
    if (up) break;
    if (Date.now() > deadline) {
      const logs = await docker(["logs", "--tail", "20", name]);
      throw new io.CliError(`the web client didn't answer in 120 s:\n${logs.stdout}${logs.stderr}`);
    }
    await io.sleep(1_000);
  }
  return { url, image, checkout, client, ...(await imageInfo(image)) };
}

async function webClientStatus(io) {
  let ports;
  try {
    ports = serverPorts(io);
  } catch (_error) {
    return { up: false };
  }
  const reply = await docker(["inspect", "--format", "{{.State.Status}}", containerName(ports)]);
  return { up: reply.status === 0 && reply.stdout.trim() === "running", url: webUrl(ports), name: containerName(ports) };
}

// This tree's web client, of every tree's. run.json outlives `gridcheck down`, so no slot means this
// tree never started a server, and a web client that is running is another tree's.
function containersOfSlot(names, slot) {
  return slot === null || slot === undefined ? [] : names.filter((name) => name === containerName({ slot }));
}

// Every web client on this machine, whichever tree's.
async function ourContainers() {
  const listed = await docker(["ps", "-a", "--filter", "label=gridcheck-web=1", "--format", "{{.Names}}"]);
  return listed.status === 0 ? listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [];
}

// Stops it and throws its data away, first keeping its log and bot logs in the run's folder.
async function stopWebClient(io, { runDir = null } = {}) {
  const started = io.readRun();
  const slot = started && started.ports ? started.ports.slot : null;
  for (const name of containersOfSlot(await ourContainers(), slot)) {
    if (runDir) {
      const out = path.join(runDir, "web");
      fs.mkdirSync(out, { recursive: true });
      const logs = await docker(["logs", name]);
      fs.writeFileSync(path.join(out, "bff.log"), `${logs.stdout}${logs.stderr}`);
      await docker(["cp", `${name}:${BOT_LOGS}`, path.join(out, "bot-logs")]);
    }
    await docker(["rm", "-f", name]);
    await docker(["volume", "rm", "-f", name.replace("gridcheck-web-", "gridcheck-web-data-")]);
    io.print(`web: stopped ${name}`);
  }
}

// The bot's flight recorder for one character: [line] (empty before its first run).
async function botLog(io, characterID) {
  const ports = serverPorts(io);
  const reply = await docker(["exec", containerName(ports), "sh", "-c", `cat ${BOT_LOGS}/${Number(characterID)}.jsonl 2>/dev/null || true`], { timeoutMs: 20_000 });
  // A missing log is fine (the cat is guarded). A failure here that isn't a slow docker is a dead BFF,
  // and waiting on its log would only run out the clock.
  if (reply.status !== 0 && !(await webClientStatus(io)).up) {
    throw new io.CliError(`the web client isn't running: ${String(reply.stderr).trim()}`);
  }
  const lines = [];
  for (const text of reply.stdout.split(/\r?\n/)) {
    if (!text.trim()) continue;
    try {
      lines.push(JSON.parse(text));
    } catch (_error) {
      // A line still being written.
    }
  }
  return lines;
}

// A plugin's backend process in the container, signalled. Its process is the one whose environment
// names the plugin. The image has no kill, so node sends it.
async function signalPluginBackend(io, pluginID, signal) {
  const ports = serverPorts(io);
  const script = `const fs=require("fs");let n=0;for(const d of fs.readdirSync("/proc")){if(!/^[0-9]+$/.test(d))continue;` +
    `let e="";try{e=fs.readFileSync("/proc/"+d+"/environ","latin1")}catch{continue}` +
    `if(e.includes("EVEJS_PLUGIN_ID="+process.argv[1])&&Number(d)!==process.pid){process.kill(Number(d),process.argv[2]);n++}}console.log(n)`;
  const reply = await docker(["exec", containerName(ports), "node", "-e", script, pluginID, signal], { timeoutMs: 20_000 });
  if (reply.status !== 0) throw new io.CliError(`couldn't signal the ${pluginID} backend: ${reply.stderr.trim()}`);
  const count = Number(reply.stdout.trim()) || 0;
  if (!count) throw new io.CliError(`no running backend for plugin ${pluginID}`);
  return count;
}

module.exports = {
  HANDLED_CONNECTION_VARS,
  WEB_OFFSET,
  baseDir,
  botLog,
  builtFrom,
  chooseCheckout,
  chooseClient,
  clientDataMounts,
  clientInstalls,
  containerEnv,
  containerName,
  containersOfSlot,
  readSettings,
  run,
  serverClientBuild,
  serverPorts,
  signalPluginBackend,
  startWebClient,
  stopWebClient,
  unhandledConnectionVars,
  webClientStatus,
  webUrl,
  writeSettings,
};

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseEnv } = require("node:util");

const windowsOnly = { skip: process.platform !== "win32" && "The batch launchers use Windows PowerShell" };
const scripts = path.join(__dirname, "..", "tools", "Setup");

function fixture(t, savedPath, { serverInDocker = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "web-client-launchers-"));
  t.after(() => {
    const resolved = fs.realpathSync(root);
    assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
    assert.match(path.basename(resolved), /^web-client-launchers-/);
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const repo = path.join(root, "companion");
  const eveRoot = path.join(root, "evejs");
  const scriptDir = path.join(repo, "tools", "Setup");
  const bin = path.join(root, "bin");
  for (const dir of [scriptDir, eveRoot, bin]) fs.mkdirSync(dir, { recursive: true });
  for (const name of ["Setup-WebClient.ps1", "Start-WebClient.ps1", "WebClient-Config.ps1"]) {
    fs.copyFileSync(path.join(scripts, name), path.join(scriptDir, name));
  }
  // The real one loads the client's python27.dll (test/preparedClientData.test.js covers what it has in common with
  // the readers). This one says which folder it was given and, as the real one, leaves the build prepared.
  fs.writeFileSync(path.join(scriptDir, "Prepare-ClientData.ps1"), [
    "param([string]$ClientRoot, [switch]$NonInteractive)",
    '. (Join-Path $PSScriptRoot "WebClient-Config.ps1")',
    "$install = Get-EveClientInstallation $ClientRoot",
    'Write-Host "PREPARING $($install.Build) OF $ClientRoot"',
    '$folder = Join-Path $PSScriptRoot "..\\..\\_local\\client-tables\\$($install.Build)"',
    "New-Item -ItemType Directory -Force -Path $folder | Out-Null",
    '$manifest = "{""format"":$ClientDataFormat,""build"":""$($install.Build)""}"',
    '[System.IO.File]::WriteAllText((Join-Path $folder "manifest.json"), $manifest)',
    "exit 0",
  ].join("\r\n"));
  const token = "EVEJS_WEB_GATEWAY_TOKEN=fixture-token";
  fs.writeFileSync(path.join(eveRoot, ".env"), token + "\n");
  fs.writeFileSync(path.join(eveRoot, "compose.yaml"), "services: {}\n");
  const file = path.join(repo, ".env");
  const clientSetting = "EVEJS_CLIENT_ROOT='" + savedPath + "'";
  fs.writeFileSync(file, token + "\nEVEJS_WEB_MODE=docker\n" + clientSetting + "\n");

  const log = path.join(root, "docker.log");
  fs.writeFileSync(path.join(bin, "docker.cmd"), [
    "@echo off",
    'if "%~1"=="info" goto info',
    'if "%~1"=="ps" goto ps',
    'if "%~1"=="compose" goto compose',
    "exit /b 91",
    ":info",
    "echo linux",
    "exit /b 0",
    ":ps",
    serverInDocker ? "echo evejs-server-1" : "rem EveJS is on the host",
    "exit /b 0",
    ":compose",
    '>>"%WC_TEST_DOCKER_LOG%" echo %*',
    "exit /b 0",
    "",
  ].join("\r\n"));
  const env = { ...process.env, WC_TEST_DOCKER_LOG: log };
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === "path") ?? "Path";
  env[pathKey] = bin + path.delimiter + env[pathKey];

  function invoke(script, args, input) {
    fs.writeFileSync(log, "");
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(scriptDir, script), ...args,
    ], { cwd: root, env, input, encoding: "utf8", windowsHide: true, timeout: 20_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return { output: result.stdout, docker: fs.readFileSync(log, "utf8") };
  }

  return {
    repo,
    clientSetting,
    dotenv: () => fs.readFileSync(file, "utf8"),
    setup: (args, input, mode = "docker") => invoke("Setup-WebClient.ps1", ["-EveRoot", eveRoot, "-Mode", mode, "-NoStart", ...args], input),
    start: () => invoke("Start-WebClient.ps1", ["start"]),
  };
}

test("noninteractive Setup keeps a saved client folder that cannot be validated", windowsOnly, t => {
  const f = fixture(t, "patching/EVE Online");
  fs.mkdirSync(path.join(f.repo, "patching", "EVE Online"), { recursive: true });
  const { output, docker } = f.setup(["-NonInteractive"]);
  assert.match(output, /Keeping the saved folder for next launch/);
  assert.ok(f.dotenv().split(/\r?\n/).includes(f.clientSetting));
  assert.match(docker, /compose\.evejs-docker\.yaml/);
  assert.match(docker, / build\s*$/);
  assert.doesNotMatch(docker, /compose\.eve-client\.yaml/);
});

test("Setup's default keeps an unavailable saved root and explicit skip clears it", windowsOnly, t => {
  const f = fixture(t, "detached/EVE Online");
  const { output } = f.setup([], "\r\n");
  assert.match(output, /Keeping the saved folder for next launch/);
  assert.ok(f.dotenv().split(/\r?\n/).includes(f.clientSetting));
  const { docker } = f.setup([], "skip\r\n");
  assert.equal(parseEnv(f.dotenv()).EVEJS_CLIENT_ROOT, "");
  assert.doesNotMatch(docker, /compose\.eve-client\.yaml/);
});

test("switching to Native preserves an unavailable Docker path containing an apostrophe", windowsOnly, t => {
  const f = fixture(t, "Bob\\'s Games/EVE Online");
  fs.mkdirSync(path.join(f.repo, "node_modules"));
  const dist = path.join(f.repo, "public", "dist");
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, "index.html"), "");
  f.setup(["-NonInteractive"], undefined, "native");
  assert.equal(parseEnv(f.dotenv()).EVEJS_CLIENT_ROOT, "Bob's Games/EVE Online");
});

test("Docker Start omits a missing folder for this launch and reuses it when restored", windowsOnly, t => {
  const savedPath = "Bob's Games/EVE Online";
  const f = fixture(t, savedPath.replaceAll("'", "\\'"), { serverInDocker: false });
  const saved = f.dotenv();
  const first = f.start();
  assert.match(first.output, /Starting without the client mount/);
  assert.match(first.docker, /compose\.yaml.*up --detach/);
  assert.doesNotMatch(first.docker, /compose\.eve-client\.yaml|compose\.evejs-docker\.yaml/);
  assert.equal(f.dotenv(), saved);
  fs.mkdirSync(path.join(f.repo, savedPath), { recursive: true });
  const second = f.start();
  assert.match(second.docker, /compose\.eve-client\.yaml.*up --detach/);
  assert.equal(f.dotenv(), saved);
});

test("Docker Start prepares the client's data once for each client build, before the container", windowsOnly, t => {
  const f = fixture(t, "Games/EVE Online", { serverInDocker: false });
  const client = path.join(f.repo, "Games", "EVE Online");
  for (const folder of ["tq/bin64/staticdata", "ResFiles"]) fs.mkdirSync(path.join(client, folder), { recursive: true });
  for (const file of ["tq/resfileindex.txt", "tq/bin64/staticdata/mapObjects.db"]) fs.writeFileSync(path.join(client, file), "");
  const install = build => fs.writeFileSync(path.join(client, "tq", "start.ini"), `version=24.02\nbuild=${build}\n`);

  install(1000001);
  const first = f.start();
  assert.match(first.output, /PREPARING 1000001 OF .*Games.EVE Online/);
  assert.match(first.docker, /compose\.eve-client\.yaml.*up --detach/);
  assert.doesNotMatch(f.start().output, /PREPARING/);

  install(1000002);
  assert.match(f.start().output, /PREPARING 1000002/);
  assert.doesNotMatch(f.start().output, /PREPARING/);
});

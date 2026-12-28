# Web Companion for EveSharper

For the local Three.js setup on `FarmerThreeJSFun`, see
[Offline flight development](docs/local-flight.md). From the configured Windows checkout,
run `.\ThreeJS.cmd up` and open [the flight page](http://127.0.0.1:26500/fly).
Use `.\ThreeJS.cmd login` to show the local development credentials in your terminal.
This profile uses EveSharper's game port, XMPP, image service and public gateway on loopback.
It keeps the native client closed.

A **browser-based client for the EVE emulator** — play EVE Online through
a web page instead of the retail 3D client, by driving the **same service calls the
retail client makes** against the emulator's handlers. The supported emulator is
**EveSharper** (C#); the original Node emulator [EveJS](../eve.js) is a legacy,
dormant mode (see [Backends](#backends)).

The emulator is the game server and the sole authority. The workspace presents the game
through lists, panels, and a HUD. On `FarmerThreeJSFun`, `/fly` adds a Three.js
flight view. Both views send retail calls to the server for validation.
The flight view's Low graphics baseline and measurement procedure are documented in
[Flight graphics and performance target](docs/threejs-play-plan.md#flight-graphics-and-performance-target).

> Full scope, architecture, and per-milestone history live in
> [docs/web-client-scope-and-roadmap.md](docs/web-client-scope-and-roadmap.md) and
> [docs/afk-session-log.md](docs/afk-session-log.md).

## Backends

*As of 2026-12-10.* The backend is chosen by `EVE_BACKEND`:

| `EVE_BACKEND` | Emulator | Status |
| --- | --- | --- |
| `evesharper` (default) | EveSharper (C#) | **Supported target.** Web Companion is a first-class client of it. |
| `evejs` | EveJS (Node) | Legacy and dormant. The EveJS gateway code stays in the tree and is selected only by this setting. |

EveSharper exposes only what the retail client uses: the machoNet game port (TCP 26000,
default `127.0.0.1`) and XMPP chat (5222). It has no EveJS REST gateway (`/_evejs-web/v1` on
:26002), it checks the real account password at login, and it never creates accounts
(the EveSharper operator's tools do). In `evesharper` mode nothing on the login →
character list → select → docked path uses the gateway.

Start against EveSharper (start EveSharper first):

```bash
# Nothing needs setting: EVE_BACKEND=evesharper, EVEJS_GAME_HOST=127.0.0.1,
# EVEJS_GAME_PORT=26000 and EVEJS_PILOT_TRANSPORT=gameport are the defaults.
# Set any of them in .env (or the environment) only to change it.
npm start
```

`scripts/start-bff-evesharper.cmd` sets nothing itself (so `.env` values apply) and starts the BFF, logging to `data\bff.log`.

Start against EveJS (legacy): set `EVE_BACKEND=evejs`, start EveJS so its gateway listens
on `:26002`, then `npm start`. The rest of this README marks what applies to EveJS mode only.

**Not yet working against EveSharper:** bots and pilot-training logins, offline-pilot skill
and planet reads, the gRPC public gateway features, most GM slash commands (EveSharper has
`slash.SlashCmd` but few commands registered), and every game feature EveSharper itself has
not built (industry, contracts, missions, most corporation calls). The list of game-port
calls and which of them EveSharper implements is
[`docs/evesharper-gap-list.md`](docs/evesharper-gap-list.md), measured at EveSharper
`473fdcfc` and already partly out of date.

## Why a browser client — the vision

A retail EVE client is a heavy 3D application: one process, one machine, a lot of GPU.
This client is a **web page talking to a thin bridge**. That single change unlocks three
things the retail client can't do easily:

1. **Multibox from one browser.** Each account is just a tab. Open ten tabs, sign into
   ten accounts, and you're flying ten characters at once — no VMs, no client copies, no
   GPU. One tab ≙ one client ≙ one account.
2. **Automate with sharable, block-built bots.** Instead of third-party injectors, the
   automation is a first-class feature: build a bot from ready-made **blocks** (like
   Lego), validate it, and export it as a small JSON file you can share. See
   [The Bot Builder](#the-bot-builder).
3. **Scale to as many "players" as you want.** Because commands originate in the
   *browser*, not the server, the server just answers calls — it holds no per-client bot
   loop and does no client-side thinking. So you can spin up as many browser-driven
   characters (real or fake/NPC filler) as you have clients to run them, and the world
   fills with activity that the server still authoritatively validates. The load lives in
   the clients; the authority stays on the server.

The through-line: **the server is dumb and authoritative, the client is smart and
disposable.** Closing a tab closes that client — the server never keeps driving it.

## Architecture — the thin bridge

```
  Browser (Svelte + Vite)                 ← one tab per account; all the "thinking"
        │  fetch POST /api/bridge/*
        ▼
  Web BFF  (src/server.js, :26500)        ← relay + session holder; deny-by-default
        │  the retail {service, method} call tuple
        ▼
  Game port (machoNet, TCP 26000)         ← the retail Handle_* handlers, unchanged
        │                                   (EveJS mode: also the gateway, :26002)
        ▼
  EveSharper = the game, the sole authority ← owns all state + validation + persistence
```

- **Login and pilots go over the game port, as the retail client's do.** With EveSharper
  (`EVE_BACKEND=evesharper`, the default) `/api/login` validates the account name and
  password by logging in on the game port (TCP 26000, machoNet): a wrong password is
  refused and an unknown name is not created. The account id, the character list, the
  ownership check on select, the roster and the health check all come from the game
  port. The BFF keeps the password only in process memory, per web session (never on disk
  or in the token), to log each pilot's game-port connection in; after a BFF restart,
  players sign in again. A chosen pilot's session is one connection for each pilot, kept
  open, with the server's own pushes arriving on it.
- **EveJS mode (legacy).** With `EVE_BACKEND=evejs` the gateway on 26002 is still what the
  BFF asks about the *account* (its characters, an offline pilot's skills and queue) and
  what it used to hold every pilot through. `EVEJS_PILOT_TRANSPORT=gateway` puts every
  pilot back on the gateway; `EVEJS_PILOT_TRANSPORT_OVERRIDES="name=gateway"` does it for
  one account. The plan and where it stands:
  [`docs/game-port-transport-plan.md`](docs/game-port-transport-plan.md).
- **One socket for each pilot in a tab.** Once a pilot's session is under way, the page's
  requests for it and the server's pushes to it go on one WebSocket to the BFF
  (`/api/socket`), each request the same route it would be over HTTP. The routes and the
  event stream still stand, and are what the page falls back to when a socket cannot be
  had. To make one browser use them for everything, as it did: in its console,
  `localStorage.setItem("evejs-web-transport:v1", "http")`, and reload; `removeItem` to go
  back.
- **Bridge-only.** Every read and every mutation goes through `POST /api/bridge/*` (the
  retail call tuple, bound objects, the persistent session, flight, chat) or the
  login-gated read-only static routes (`/api/map/*`, `/api/names`, `/api/agents/find`)
  that serve EveJS's static reference export the way retail resolves names from its local
  static DB. The web process **never** touches gameplay SQLite.
- **Deny-by-default, with a large pre-wired surface.** The bridge carries an allowlist of
  `{service, method}` pairs; a call not on it is refused. The checked cross-repo manifest
  currently pins **716 allowlisted pairs**, including **351 writes** that the generic call
  seam refuses and purpose-built BFF routes must own. The older “588/588” sweep was
  complete against its curated inventory, **not against all of ClientCodeGrabber/Latest**:
  a 2026-07-27 re-audit found 15 `fleetObjectHandler` methods and two `fleetProxy` methods
  used by Latest but absent from that inventory. Treat plumbing as broad coverage, not a
  full-parity guarantee; re-audit the relevant Latest call sites when adding a feature.
- **The client is a pure reader of one store.** State lives in a framework-agnostic
  reactive store (`web/src/store/clientStore.ts`); all fetch/decode is in
  `web/src/app/flow.ts`; the Svelte components never write state, they read it.
- **Two spatial shells.** The whole UI follows one flag — *docked* vs *in space*:
  `StationShell` (station interior: services rail, ship hangar, undock) and `SpaceShell`
  (a HUD: locked-target brackets, overview, capacitor + shield/armor/hull, module rack,
  dock), with a persistent Neocom rail of the panels reachable in both states.

## The Bot Builder

Automation is built into the client, not bolted on. A bot is an **ordered list of blocks
that repeat as a whole, plus a row of "watches" checked every moment** — Lego for EVE
routines.

- **Blocks (macros)** are high-level, named actions from a catalog — `undock`,
  `travel-to-station`, `mine-at-belt`, `deliver-ore`, `refine-ore`, `find-combat-agent`,
  `request-mission` / `accept-mission` / `turn-in-mission`, `fight-the-rats`,
  `salvage-wrecks`, `warp-to-anomaly`, `restart-extractors`, and more. Each block is a
  sentence a player understands, not a script API.
- **Watches** are conditions checked continuously that interrupt the loop to respond —
  e.g. *shield below 50% → repair*, *hostiles on grid → launch drones*, *hull below 50% →
  dock and pause*. They make a bot safe without hand-coding a state machine.
- **Sharable.** A bot is a small JSON document (`web/src/bots/scriptCodec.ts`) you can
  export, hand to someone, and import — no code, no injector. Example bots ship in
  `web/src/bots/exampleBots.ts` ("Mining day", "Delivery runs").
- **Built on tested pure logic.** The catalog, validator, text/sentence rendering, and
  JSON codec are pure, unit-tested modules under `web/src/bots/`, so the builder shows you
  exactly the logic the runner will execute.

**Where it stands:** the builder (`web/src/ui/BotBuilder.svelte`) can shape, validate, and
import/export a bot today. The generic block *runner* that drives an arbitrary bot on the
live session is the next step. The purpose-built loops it generalizes already run
in-browser and server-authoritative — the autopilot (`web/src/nav/autopilotLoop.ts`),
mining bot, and mission bot — each a ~2s loop that only *sequences* atomic retail calls
and reads flight status between them, exactly as retail's `autopilot.py` does. Closing the
tab stops the bot; the server never advances it on its own.

## Run

Requires Node ≥ 22.18 (the TypeScript unit tests run natively under `node --test` via type
stripping). EveSharper must be running with its game port on `:26000` (in EveJS mode,
`EVE_BACKEND=evejs`, EveJS must be running so its gateway is listening on `:26002`).

```bash
npm install
npm run build:web   # typecheck (tsc) + Vite build into public/dist/ (git-ignored)
npm start           # the BFF on http://127.0.0.1:26500
```

Open `http://127.0.0.1:26500` and sign in with an existing **account name and its real
password**. The BFF checks them by logging in on the game port; a wrong password is
refused, and an unknown name is not created (accounts are created by the EveSharper
operator's tools). In EveJS mode, as before, any password works and unknown names are
rejected. The login screen pings the server's health check once on load and won't let you
attempt a login while the game port is not answering (EveJS mode: while EveJS is offline).

For UI iteration, use the hot-reloading dev server instead:

```bash
npm run dev:web     # Vite on :5173, proxies /api to the BFF; run `npm start` alongside it
npm test            # node --test over the JS + web/**/*.test.ts suites
```

## Setup — the easy way

On Windows, start your EveJS server as usual and double-click the setup launcher.

```text
SetupWebClient.bat
```

Setup finds your EveJS folder and detects how the server is running. (Setup, the
launcher and the Docker sections below were written for EveJS mode. For EveSharper, use
`scripts/start-bff-evesharper.cmd` or the environment in [Backends](#backends).) It asks whether
to run Web Companion directly on Windows or in Docker, then lets you select an EVE
Online installation or continue without one. Enter the folder that contains `tq` and
`ResFiles`. Setup checks `tq/start.ini`, `ResFiles`, `tq/resfileindex.txt`, and
`tq/bin64/staticdata/mapObjects.db`, then shows the detected client version and build.
Choose an installation that matches the game build served by your EveJS server.
On a repeat run, press Enter to keep the saved folder, enter a different folder, or
type `skip` to clear it. Setup keeps the saved folder when it is temporarily
unavailable, including with `-NonInteractive`. To supply it in a script, pass
`-ClientRoot "C:\Games\EVE Online"`.

Setup connects and starts Web Companion. Use the launcher afterward to reuse the
saved run mode and installation path.

If you already have a `/fly` asset cache, setup prepares its lossless Brotli
variants too. The first pass can take several minutes. To run just that step,
use `npm run compress:assets`. The first start on a client build makes the index of
the [3D assets](tools/client-extract/README.md). Each model is extracted and prepared
when it is first asked for.

After that, day to day:

```text
StartWebClient.bat          start it
StartWebClient.bat stop     stop it
StartWebClient.bat check    say exactly what is wrong if it will not connect
```

### Running without EVE Online client files

Web Companion can start and sign in without an installed EVE Online client. Client
localization, textures, and client-sourced static data are unavailable in this mode.
**Review member readiness** in the Mining Command Center (MCC) needs the system belt
catalogue from `mapObjects.db`. Without it, the review can report
`System belt catalogue is unavailable`. Run Setup again and select an installation
to make that catalogue available.

### Client data for Docker: two steps

A container reads most of the client's files where they are. It cannot read the
`.fsdbinary` tables or the lists in the client's code: only the client's own Windows
modules can. So there are two steps, on the first run and after each client update:

1. On Windows, run `PrepareClientData.bat` and select the EVE Online installation that
   your EveJS server supports. It decodes that data into `_local/client-tables/<build>`.
   It takes one to two minutes and about 170 MB. It needs no Python and no Node.js.
2. Start the container with `StartWebClient.bat`, or with the commands below and
   `compose.eve-client.yaml`.

`SetupWebClient.bat` and `StartWebClient.bat` do step 1 themselves when Docker mode is
selected and the build is not prepared yet. Run it by hand only when you start the
container with `docker compose`. Without it the container starts, its log and
`StartWebClient.bat check` name the missing build, and some windows miss data.

The output is CCP's data. It is git-ignored, and it must stay on your PC.

## Docker (optional)

Running this BFF in a container is optional — `npm start` above stays fully supported.
**This section and the compose files describe EveJS mode** (`EVE_BACKEND=evejs`): they
point the BFF at the EveJS gateway. `compose.yaml` passes `EVE_BACKEND` through, defaulting
to `evejs` (the EveJS overlay sets it); for EveSharper, set `EVE_BACKEND=evesharper` and `EVEJS_GAME_HOST`/`EVEJS_GAME_PORT` in `.env`
to an address the container can reach (`host.docker.internal` for EveSharper on the host).
Docker against EveSharper has not been verified. EveJS itself may be native or in Docker
independently, so there are four combinations in EveJS mode, and **all four work**. The
table shows the base launch commands.

| EveJS | This BFF | Command | `EVEJS_WEB_GATEWAY_TOKEN` |
| --- | --- | --- | --- |
| native | native | `npm start` | not needed |
| **Docker** | native | `npm start` | **required** |
| native | **Docker** | `docker compose up --build -d` | not needed |
| **Docker** | **Docker** | `docker compose -f compose.yaml -f compose.evejs-docker.yaml up --build -d` | **required** |

Whatever the combination, `npm run doctor` names the broken link and what to change:

```bash
npm run doctor
```

### Mount EVE Online client files

`StartWebClient.bat` adds the client-files overlay when the saved folder exists.
If the folder is missing, it warns and starts without the overlay. The saved path
is used again when the folder is restored.
For manual Compose commands, set `EVEJS_CLIENT_ROOT` in `.env` to the
absolute host path (for example, `EVEJS_CLIENT_ROOT='C:/Games/EVE Online'`). Add
`compose.eve-client.yaml` after the base file and any EveJS server overlay.

```bash
# Web Companion in Docker, EveJS on the host
docker compose -f compose.yaml -f compose.eve-client.yaml up --build -d

# Web Companion and EveJS both in Docker
docker compose -f compose.yaml -f compose.evejs-docker.yaml -f compose.eve-client.yaml up --build -d
```

The overlay mounts the folder read-only at `/srv/eve-client` and sets
`EVEJS_CLIENT_ROOT` to that path inside the container. Docker sets
`EVEJS_NATIVE_CLIENT=off` because the native Python layer requires Windows.
Web Companion reads the system belt catalogue and localization from the mounted
client. It reads Dogma from the configured SDE, including the jettison container's
capacity used by MCC. Features that require the Windows client loader remain limited
in Docker. To run without client files, omit `compose.eve-client.yaml` and use the
base commands in the table.

### Why a token, when you need one, and why the symptom is confusing

*EveJS mode only (`EVE_BACKEND=evejs`).* EveSharper has no gateway, so no token applies.

**The token is optional and setup does not create one.** EveJS's `getGatewayToken()` reads
`EVEJS_WEB_GATEWAY_TOKEN` from the *server's* process environment and treats an unset value
as "no token configured", falling back to the loopback rule below. Server and client both
on one machine — the ordinary setup — therefore needs no secret at all. This BFF sends the
header only when the value is non-empty, so an unused setting costs nothing and a token the
server has not configured is simply ignored.

The two **Docker** rows above are the exception, and the rest of this section is why.

EveJS's gateway authorizes a token-less caller **only when the peer's socket address is
`127.0.0.1`/`::1`** (`authorizeGatewayRequest` in `server/src/_secondary/express/evejsWebGateway.js`).
That is not a property of the URL you dialled — it is the address EveJS observes on the
other end of the socket, and Docker rewrites it:

| Direction | Address EveJS sees | Token-less? |
| --- | --- | --- |
| host → host | `127.0.0.1` | yes |
| host → published port of a container | `172.x.0.1` (bridge gateway) | **no** |
| container → container | `172.x.0.3` (peer container) | **no** |
| container → host via `host.docker.internal` | `127.0.0.1` (Docker Desktop) | yes |

So moving *EveJS* into Docker breaks a BFF that was working a minute ago, on the same
`http://127.0.0.1:26002/...` URL, with the port open and the process healthy. Every probe
you would reach for says "fine" and the gateway answers `401`.

The fix is one shared secret. Generate it, then put the **same** value in `.env` here and
in `eve.js/.env`, and restart both:

```bash
powershell -Command "[Convert]::ToBase64String((1..32|%{Get-Random -Max 256}))"
```

Setup will **mirror** a token the server already has into this repo's `.env`, but it will
not invent one and it never writes into `eve.js/.env` — the server's configuration is the
operator's to set, and minting a key there forced a restart of a live game server to adopt
something nobody had asked for. If you are in one of the two Docker rows, `npm run doctor`
says so and prints the command above.

The push channel (live notifications and chat) does enforce the token on a *narrower* rule
than the request routes, but it is not true that a token-less run loses live updates:
`authorizeGatewayUpgrade` scopes the token-less loopback allowance to one path,
`SESSION_EVENTS_PATH`, and that is exactly the bridge-session channel this BFF opens. The
older `EVENTS_PATH` fails closed without a token and has no WebSocket client in either
repository. So on loopback the live channel works with no secret.

### The other two Docker gotchas

- **`127.0.0.1` inside a container is the container.** `compose.yaml` therefore targets
  `host.docker.internal`, and the overlay targets `evejs-server` — the network alias
  `eve.js/compose.yaml` puts on its `server` service. Do not hand-edit these back to
  loopback. (On *native Linux* Docker, `host.docker.internal` maps to the docker0 bridge
  and cannot reach a host listener bound to `127.0.0.1` at all — there, run EveJS in Docker
  too and use the overlay.)
- **Static names come off disk, not the gateway.** Type/station/system names are read from
  the gameStore tables and the SDE. `compose.yaml` bind-mounts `EVEJS_ROOT` read-only at
  `/srv/evejs`; the overlay instead mounts EveJS's own `evejs-data` volume, which is the
  authoritative copy the running server was built from. Missing data is not fatal — reads
  degrade to empty tables and the UI shows raw ids.

Both compose files publish `127.0.0.1:26500` only, matching EveJS's own loopback-only
publishing rule. `docker compose down` stops the BFF; the `evejs-web-poc-data` volume keeps
sessions, the web-user store, the bot scripts and the icon cache across rebuilds.

## Multibox

Each browser tab holds its own per-tab session token, so **N tabs = N independent
clients**. Sign a different account into each tab and fly them side by side. The BFF holds
each tab's persistent EveJS session server-side and never drives movement for a tab that
has no browser connected — the same duplicate-login and control rules as retail apply
(a character already online elsewhere is refused with the server's own message unless
login-takeover is enabled).

## Configuration

Defaults assume both repos live side by side (e.g. under `.../GitHub/eve.js` and
`.../GitHub/evejs-web-poc`). Optional environment variables:

```text
EVE_BACKEND=evesharper         # evesharper (default) or evejs (legacy, dormant); see Backends
PORT=26500
EVEJS_SESSION_COOKIE_NAME=     # a second companion on the same host needs its own name (default evejs_web_poc)
HOST=127.0.0.1                 # 0.0.0.0 to host on a LAN/WAN (trusted-environment emulator)
EVEJS_ROOT=/path/to/eve.js     # static names and SDE; the checkout is EveJS's
EVEJS_GATEWAY_URL=http://127.0.0.1:26002/_evejs-web/v1   # EveJS mode only
EVEJS_WEB_GATEWAY_TOKEN=       # EveJS mode only; optional; only the two Docker-EveJS rows above need one
EVEJS_ICON_CACHE_DIR=/path/to/evejs-web-poc/data/icon-cache
EVEJS_CLIENT_ROOT=             # installed EVE Online folder on the host, needed for MCC readiness and other client data
EVEJS_CLIENT_LANGUAGE=en-us    # installed text resource code, for example de or fr
EVEJS_NATIVE_CLIENT=auto       # Windows game-port pilots can use the installed client's Python layer; set off for JS paths
EVEJS_PILOT_TRANSPORT=gameport # where a chosen pilot's session is held: gameport (default) or gateway (EveJS mode only)
EVEJS_PILOT_TRANSPORT_OVERRIDES= # EveJS mode only; single accounts, e.g. "alice=gateway,bob=gameport"
EVEJS_GAME_HOST=               # the game port's host; EveSharper: 127.0.0.1; EveJS mode default: the gateway's own host
EVEJS_GAME_PORT=26000          # EveSharper and EveJS both use 26000
EVEJS_HOSTED_BOT_REACH=inprocess # how hosted bots ask this BFF: inprocess (default) or loopback (HTTP, as before)
```

`npm run doctor` follows `EVE_BACKEND`. With `evejs` it checks the gateway (reachability,
authorization, readiness, push channel) and the game port the pilots use. With `evesharper`
there is no gateway, so it skips those checks and checks only the game port: a TCP
connection to `EVEJS_GAME_HOST`:`EVEJS_GAME_PORT` and the hello frame the server sends first.

On Windows, `EVEJS_NATIVE_CLIENT=auto` uses the native layer when an installation,
Python 3, and the required add-ons are available. The project ships Windows x64
add-ons in `scripts/native-prebuilt`. Visual Studio's C++ tools can build them when
needed.

Hardening is deliberately out of scope — this is a trusted-environment emulator client
(see roadmap section 6).

## Local icon cache

Item/ship icons fall back to `https://images.evetech.net`. To cache them locally (served
from `/icon-cache/...`), run the scraper:

```bash
node scripts/cache-icons.js --dry-run
node scripts/cache-icons.js --rate-limit 60/min --limit 200   # scan the gamestore
node scripts/cache-icons.js --types 34,670,11                 # specific typeIDs (e.g. overview 404s)
node scripts/cache-icons.js --source all-types --rate-limit 60/min --limit 500
```

Cached files land under the git-ignored `data/icon-cache/`; a manifest is written to
`data/icon-cache/manifest.json`. The default `gamestore` source scans the current EveJS
gamestore for the icons the app is likely to show; if the overview logs a 404 for a typeID
it didn't cover (celestials, beacons, effects), pass those IDs with `--types`.

## Repo map

```
src/                 the web BFF (Express) — routes, the bridge, session holding
  server.js            the BFF + /api/bridge/* + /api/health
web/                 the Svelte front-end
  src/app/flow.ts      all fetch/decode; the AppFlow the components call
  src/store/           the reactive client store (single source of truth)
  src/bridge/          per-call decoders (raw retail bytes → typed store events)
  src/ui/              the shells (StationShell/SpaceShell), Neocom, panels, BotBuilder
  src/nav/             the in-browser bot loops (autopilot, mining, mission) + route solver
  src/bots/            the block bot model: script, macro catalog, validator, codec, examples
scripts/cache-icons.js  the local icon scraper
tools/gridcheck-plugin/  end-to-end tests in a real browser, through Gridcheck (docs/gridcheck.md)
docs/                the scope/roadmap, wire contract, and session log
```

## Status

- **Bridge:** broad, deny-by-default coverage — 716 pairs are contract-pinned across the
  two repositories and generic browser calls cannot execute any of the 351 classified
  writes. This is **not full Latest parity**; the known fleet delta is 17 methods, and
  feature work should verify its own Latest call sequence before assuming coverage.
- **UI:** two-shell docked/in-space client with live panels, Neocom, and a health-gated,
  centered login.
- **Bots:** the block Bot Builder (shape / validate / share) plus live in-browser
  autopilot, mining, and mission loops; the generic block runner is next.

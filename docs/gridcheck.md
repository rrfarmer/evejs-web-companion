# Testing the web client with Gridcheck

[Gridcheck](https://github.com/Clogs/gridcheck) boots an EveJS server, flies characters on it and
reads the grid as a timeline. `tools/gridcheck-plugin` in this repo is a Gridcheck plugin that tests
this web client against that server, in a real browser. A scenario signs in on the page, clicks what
a player clicks, and checks both what the page shows and what the server holds. The plugin also sets
up planetary industry and ages it, so a feature that takes days of production runs in minutes.

The plugin builds the web client from a checkout you name, so a worktree of a branch under test is
enough. The server runs on its own port block, so nothing here touches a server you play on.

## Setting it up

You need:

- A **tree**: an EveJS server checkout with planetary industry and Gridcheck vendored into
  `tools/gridcheck` (see Gridcheck's README). It has to be a Gridcheck that keeps a plugin the tree
  added, which 0.3.6 does not.
- Docker, and Edge or Chrome.
- A checkout of this repo.

Below, `gridcheck` means `node tools/gridcheck/bin/gridcheck.js`, run from the root of the tree.

**1. Link the plugin into the tree.** Gridcheck loads its plugins from `tools/gridcheck/plugins/`. A
plugin it didn't install itself is the tree's: `gridcheck vendor check` leaves it out and `gridcheck
vendor update` keeps it. A link means the plugin stays current with your checkout. A copy works too.

```bash
# Windows, in cmd
mklink /J tools\gridcheck\plugins\companion <web client checkout>\tools\gridcheck-plugin
```

```bash
# Linux or macOS
ln -s <web client checkout>/tools/gridcheck-plugin tools/gridcheck/plugins/companion
```

If the tree's git tracks `tools/gridcheck`, keep the link out of its history, since its target is
particular to your machine: add `tools/gridcheck/plugins/companion` to the tree's `.git/info/exclude`.

A server that is already up has loaded its plugins, so run `gridcheck down` first.

**2. Check that it loaded.** `gridcheck status` should list `companion` under `plugins` as active. If
it is skipped, the same line says why.

**3. Point it at the web client, and run a scenario.**

```bash
gridcheck web setup                                                   # once: Playwright, in _local/gridcheck/companion/
gridcheck web use <web client checkout> --reference <tree with _local/sde> [--client <EVE client install>]
gridcheck run pi-haul
```

`web use` is remembered. It names the web client under test, and doesn't have to be the checkout the
plugin is linked from: to test a branch, name its worktree. `--reference` names the tree whose
`_local/gameStore/data` and `_local/sde` the web client reads its static data from. It is this tree
when this tree has them.

The web client logs pilots in as the client build its install says it is, and without one it says it
is the build of the SDE it ships with, which may not be the one this tree's server speaks. The server
refuses that login ("Incompatible release"). So `web up` mounts an EVE client install read-only at
`/srv/eve-client` and sets `EVEJS_CLIENT_ROOT` to it, with `EVEJS_NATIVE_CLIENT=off`: the container
reads the install's build and files, and never runs it. The install is the one this tree's `Play.bat`
names (`EVEJS_CLIENT_PATH` in `tools/ClientSETUP/scripts/EvEJSConfig.bat`), or `--client`, which names
an install or a folder holding installs (`D:/` holding `EVE Online - 3396210`, say), and is
remembered. Its build, from `tq/start.ini`, must be the `clientBuild` in the server's
`src/network/protocolProfile.js`; `web use` and `web up` refuse any other, and say which build they
need.

`gridcheck run` lists the plugin's scenarios with the rest. The report is in the run's folder under
`_local/gridcheck/runs/`, and the commit under test is in it.

## What runs where

| Piece | Where | What it does |
| --- | --- | --- |
| Web client | a container, `gridcheck-web-<slot>`, on the block's +11 port | Built from the checkout, with a volume of its own that goes when it stops. |
| Browser | a small process of its own (`tools/gridcheck-plugin/tool/browserHost.js`), on the block's +12 port | Headless Edge or Chrome through Playwright, with an empty profile. It hears every page error between commands. |
| Colony routes | the bridge, `/companion/*` (`tools/gridcheck-plugin/server.js`) | Static data, reading what a colony holds, moving stored times. |
| Building a colony | the CLI, on the held session | `planetMgr.UserUpdateNetwork`, the call a retail client makes, so the server's rules apply. |

Every connection the web client makes is set to this tree's server. The client's own defaults are the
stock ports, which on your machine may be a server people play on, so `web up` refuses a checkout
that reads a host, port or URL variable the plugin doesn't set. A prebuilt image (`--no-build`,
`--image`) is read the same way, from inside the image. Add the variable to `containerEnv` in
`tools/gridcheck-plugin/tool/webClient.js`. It also refuses a server `gridcheck up` didn't start.

## Pilots

A pilot the web client flies never gets a `gridcheck login`: since server 261018.1, one login closes
the account's other clients. So a scenario holds a session on an account of its own, follows the
pilot with `"watch": { "pilot": "<account>" }`, and talks to that pilot through the bridge
(`pilotSlash`, `gridcheck pilot <account> slash ...`).

A followed pilot may be offline. `PILOT online=true` and `online=false` say when it comes and goes,
and the watch carries on. Its session isn't a gateway session, so there is no client view and no
`DIVERGE`. `gridcheck watch --pilot <account>` does the same by hand.

## A scenario

```json
{
  "recipe": "pi-colonies",
  "watch": { "pilot": "e2epi" },
  "setup": [
    { "login": { "user": "e2eagent", "name": "Agent Observer" } },
    { "colonyAge": 8, "user": "e2epi" },
    "webUp",
    { "webLogin": "e2epi" },
    { "webClick": { "role": "button", "name": "Planetary Industry" } },
    { "webSelect": { "role": "combobox", "name": "Add" }, "option": "PI Hauler" },
    { "webClick": { "role": "button", "name": "Add", "exact": true } },
    { "webClick": { "role": "button", "name": "Refresh" } },
    { "webClick": { "role": "button", "name": "Restart 2 extractors" } },
    { "botWait": "e2epi", "timeout": 120 },
    { "colonyRead": "e2epi" }
  ],
  "until": { "any": ["COLONY extracting=1"], "from": "start", "timeout": 30, "grace": 3 },
  "expect": ["BOT what=end status=stopped", "no BOT ok=false", "no COLONY finished=1", "no WEB_ERROR what=exception"]
}
```

Name the first step's account yourself: a world recipe leaves its last pilot as the held account.

| Step | Does |
| --- | --- |
| `"webUp"`, `{ "webUp": { "build": false, "image": "<tag>" } }` | Builds the checkout's image (a rebuild with nothing changed takes seconds) and starts the web client and a signed-out browser. Fails on a checkout it can't keep to this tree's server. |
| `{ "webLogin": "<account>" }` | The page's own login form. Any password works there; a new name makes a new account. |
| `{ "webFly": "<account>", "pilot": "<name>" }` | The 3D client at `/fly`: logs in, chooses that pilot on the character selection screen, and waits until the loading screen has gone. |
| `{ "webOpen": "/path" }` | Goes to a path. Reloading the page signs every pilot back in, as it does for a player. |
| `{ "webClick": <node> }` | Clicks it, as a mouse would: a window over it blocks the click, and the error names that window. Dialogs are accepted, and recorded. |
| `{ "webFill": <node>, "value": "..." }`, `{ "webSelect": <node>, "option": "..." }`, `{ "webPress": "Enter", "node": <node> }` | Types, chooses, presses. |
| `{ "webDrag": <node>, "to": <node> }` | Drags one thing onto another with the mouse, as a player drags a module onto a slot. |
| `{ "webCalls": "industryManager.GetJobsByOwner", "last": false, "count": 1 }` | How many calls of that service method the page has asked its backend for, over HTTP or its socket: exactly `count`, or no fewer than `atLeast`. `last` counts only those whose last argument is that. `"forget": true` starts the counting again. For what a player cannot see: that a window asks once, and not for more than it shows. |
| `{ "webExpect": <node>, "text": "...", "count": 1, "hidden": true, "timeout": 15 }` | Waits until it shows (with that text in it, or that many of it, or none with `hidden`). Fails saying what it found instead. |
| `{ "webShot": "label" }` | A picture of the page, listed in the report with the client's. |
| `{ "botWait": "<account>", "timeout": 600 }` | Waits for that pilot's next bot run to end or pause, and puts its flight recorder on the timeline as `BOT` lines. |
| `{ "pluginSignal": "<plugin>", "signal": "SIGKILL" }` | Signals a web client plugin's backend process. `SIGSTOP` stops it answering. |
| `{ "pilotSlash": "/setisk 5000000", "user": "<account>" }` | A slash command on a pilot someone else holds. |
| `{ "colony": { "planetID": 40161463, "level": 5, "extract": [{ "resource": "Base Metals" }, { "resource": "Aqueous Liquids", "make": "Water" }, { "resource": "Micro Organisms", "into": "command" }] } }` | Builds a colony for the held character, through the retail call. It needs ISK and skills. In a scenario or a recipe. |
| `{ "colonyAge": 8, "user": "<account>", "planetID": 40161463 }` | As if that many days had passed. See below. |
| `{ "colonyStock": { "planetID": 40161463, "pin": "launchpad", "type": "Base Metals", "quantity": 1000 }, "user": "<account>" }` | Goods in a launchpad or a command centre. |
| `{ "colonyRead": "<account>" }` | `COLONY` lines for each of that pilot's colonies, as the server settles them now. |
| `{ "fleetForm": ["<account>"], "boss": "<account>" }` | A fleet with that boss (the held character when `boss` is left out) and an invitation to each member. A web client pilot answers it in the page: `webClick` Yes `within` the `alertdialog`. The page holds a fleet only through the call it made to join it, so the server does not join anyone itself. Everyone must be online. |
| `{ "shipHealth": { "shield": 0, "armor": 0.4 }, "user": "<account>" }` | That pilot's ship in space left at those fractions of each layer named, with the notices real damage sends, so its client and the page see it as damage taken. A hull of 0 is refused: it sets health, it never destroys a ship. A few steps two seconds apart make health fall at a known rate. |
| `{ "shipCapacitor": 0.2, "user": "<account>" }` | That pilot's capacitor in space left at that fraction of its whole, stored and told to its client as `/heal me capac=1` restores it. |
| `{ "corpFitting": { "name": "Hauler", "ship": "Bestower", "items": [["Expanded Cargohold I", 11], ["10MN Afterburner I", 19, 1]] }, "user": "<account>" }` | A fitting in that pilot's corporation library (the held character when `user` is left out), saved through `corpFittingMgr.SaveFitting` on its own session, so the pilot must be online and allowed to save one: found a corporation first with `/corpcreate`. Types go by name, or by type ID where a name is not unique; each item is `[type, flag, quantity]`, quantity 1 when left out. In a scenario or a recipe. |
| `{ "corpOffice": { "isk": 100000000 }, "user": "<account>" }` | An office for that pilot's corporation in the station it is docked in. The corporation's wallet is paid `isk` first, then `officeManager.RentOffice` runs on the pilot's own session, so the rent needs the roles and the price the server asks. In a scenario or a recipe. |
| `{ "iceLeave": 1, "user": "<account>", "timeout": 180 }` | Each chunk of the generated ice anomaly within 150 km of that pilot's ship left with that much ice, through `applyMiningDelta`, the call a mining cycle makes: the grid hears of it, a chunk left with none is removed, and the last one completes the anomaly, which then leaves the scanner. With a `timeout`, a pilot still on its way to the ice is waited for. |
| `{ "corpStock": { "division": 1, "items": [[1944, 1], ["Expanded Cargohold I", 5]] }, "user": "<account>" }` | Packaged goods owned by the corporation, put straight into that division of its office where the pilot is docked (flag 114 + division), as `colonyStock` puts goods in a pin. Types go by name or type ID. In a scenario or a recipe. |

**A node** is `{ "role": "button", "name": "Refresh" }` first, since that's what a player or a screen
reader sees. Otherwise `text`, `label`, `placeholder` or `css`, with `exact`, `index`, and `within` for
a node to look inside. Two matches are an error that lists them. `gridcheck web snapshot` prints the
page as roles and names, which is how to find one.

**Aging** moves a colony's stored times back, and the server settles the production the next time
it reads the colony. A week of extraction lands on the launchpads and the programme has run out,
with nothing restarted. The clock itself doesn't move, because the page compares a programme's end
against the server's wall clock.

| Kind | Fields |
| --- | --- |
| `WEB` | `what` (`up`), `url`, `commit`, `dirty`, `image`, `channel`. The commit under test is in the report, read from the image's labels: an image this plugin didn't build has none. |
| `WEB_ERROR` | `what`: `exception` (the page threw), `console` (an error it logged), `response` (an API call answered 5xx), `dialog`. `text`, `url`, `status`. Comes with each web step, `botWait` and `colonyRead`, so what the page does after the last of them isn't heard. |
| `COLONY` | `characterID`, `user`, `planetID`, `planetName`, `level`, `pins`, `extractors`, `extracting`, `finished`, `launchpadUnits`, `commandUnits`, `routes`. |
| `BOT` | `what`: `phase`, `issue`, `result`, `end`. `says` (the action), `why` (on an issue: the sentence the page shows for it), `phase`, `status`, `reason`, `ok`, `run`. |

Most checks happen in `setup`, so `"until": { "from": "start" }` on a last `colonyRead` is the usual
stop. A web step that fails ends the run as not completed, with what it found.

At the end of the run its `web/` folder keeps the web client's log and its bot logs, and the web
client and browser stop. `--keep-up` leaves them up to look at.

## By hand

```bash
gridcheck up --world pi-colonies
gridcheck web up
gridcheck web login e2epi
gridcheck web click --role button --name "Planetary Industry"
gridcheck web snapshot
gridcheck web expect --role tab --name Colonies
gridcheck web shot "what I see"
gridcheck web errors
gridcheck colony show e2epi
gridcheck colony age e2epi --days 8
gridcheck web bot e2epi
gridcheck down
```

An agent has the same as MCP tools, `companion_web` and `companion_colony`.

## The world

The recipe `pi-colonies` has two pilots with every skill in Amamake, docked at the Brutor Tribe Bureau:

| Account | Pilot | Colonies |
| --- | --- | --- |
| `e2epi` | PI Hauler, with an Epithal | Amamake I, Base Metals to a launchpad. Amamake IV, Aqueous Liquids through a factory making Water, to a launchpad. |
| `e2epi2` | PI Launcher, with no hauler | Amamake II, Aqueous Liquids to its command centre. |

The recipe `companion-fight` has two pilots with every skill in a Vexor, docked at the same station:

| Account | Pilot | Ship |
| --- | --- | --- |
| `e2efc` | Fleet Boss | Nothing fitted. The scenario makes it invulnerable to rats with `/invu on`. |
| `e2eflee` | Flee Pilot | A 10MN afterburner, a medium armour repairer and five Hobgoblin IIs: it tanks on armour, burns, and has drones to leave behind. |

## The PI scenarios

| Scenario | What it checks |
| --- | --- |
| `pi-restart` | A finished programme shows as needing the pilot; Restart runs a hosted bot; the server holds running programmes and the board says so. |
| `pi-haul` | Two colonies hauled: board, send up at each customs office, empty it, fly home, unload, board back. Stock shows the goods. |
| `pi-launch` | A command centre's goods launched and the container collected in space. |
| `pi-no-hauler` | A haul with no planetary hold pauses, the board says why, and Stop ends it. Checks nothing was launched: needs `fix/companion-pi-haul-boards-first`, and fails without it. |
| `pi-planner` | A plan created, done, reopened, deleted. An expansion plan proposed and kept. |
| `pi-plugin-crash` | The plugin's backend killed: the Plugins window says it restarted, and the plans it keeps are still there. Needs the web client's plugin system, which isn't on `master` yet, and fails without it. |
| `pi-add-pilot` | Adding a pilot shows its colonies with no Refresh. Needs `fix/companion-pi-added-pilot-colonies`, and fails without it, as the panel stays blank until Refresh. |

Beside them, on the same world:

| Scenario | What it checks |
| --- | --- |
| `lock-target` | A pilot undocks and locks the station from the overview, and the page shows it locked. The server tells of a made lock inside an `OnMultiEvent`, so this fails if the BFF takes `OnTarget` only on its own. |

On `companion-fight`:

| Scenario | What it checks |
| --- | --- |
| `companion-flee` | A companion in a fight, its drones out, whose armour falls about 9% a second through its flee floor, warps out at once without recalling its drones. The boss undocks, the companion follows, both are moved off the station's grid so leaving is a warp, rats are spawned, and `shipHealth` lowers the armour. Needs `fix/companion-flee-drone-wait`, and fails without it: the companion recalls its drones and waits first. |
| `companion-site-list` | A bot of one "fly to a pirate den, only Den" step, run in the page with an Angel Hidden Den and an Angel Den placed off the station's grid (`/spawnsite`), warps to the Den and never to the Hidden Den. The block reads each site's name off the scanner, so this fails if the names never reach the page, if the list is ignored, or if a name matches inside a longer one (issue 182). |
| `companion-drone-engage` | A bot of one "fight the rats" step, pasted into the Bot Builder and run in the page next to three spawned rats, sets its drones on the rat it locked and the order is confirmed. The server sends the drones' new target with its next tick, after `CmdEngage` has answered, so this fails if the page reads the drones only once straight after the order: the run pauses as unconfirmed (issue 177). |

The recipe `ship-provision` has one pilot with every skill, docked at the Brutor Tribe Bureau in an empty Vexor:

| Account | Pilot | What it holds |
| --- | --- | --- |
| `e2eprov` | Provision Pilot, founder of Gridcheck Provisioners | The corporation fitting Gridcheck Bestower (Inertial Stabilizers I and five Expanded Cargohold I in the low slots, a 10MN Afterburner I in a mid slot), and in the personal hangar a packaged Bestower and exactly those modules. The corporation rents an office there, and its division 1 holds the same hull and modules. |
| `e2eprovobs` | Provision Observer | Nothing: it holds the server session. |

On `ship-provision`:

| Scenario | What it checks |
| --- | --- |
| `ship-provision` | Ready Fit's Provision Ship from the personal hangar: the plan is reviewed and confirmed, and the page assembles the Bestower, boards it, fits all seven modules one by one and shows the fresh final review as COMPLETE. |
| `ship-provision-corp` | The same from division 1 of the corporation's office: the packaged hull is withdrawn into the personal hangar first, then assembled, boarded and fitted from the corporation's stock. |
| `uoc-training-hull-search` | Pilot Training's hull-only search for Bestower, whose market matches mix the ship with its blueprint, lists the ship and says nothing about the catalogue being unavailable. |
| `uoc-training-skill-review-confirm` | Pilot Training with Salvaging removed: the skill to level 2 is reviewed (book, price, queue additions) and confirmed in a second step, and the page says the native queue was verified with both levels queued. |

The recipe `mcc-ice` has three pilots with every skill in Osmon, a high-security system with generated ice anomalies, docked at Osmon IV - Moon 4 - Hyasyoda Corporation Mineral Reserve:

| Account | Pilot | Ship |
| --- | --- | --- |
| `e2eice1`, `e2eice2`, `e2eice3` | Ice Miner One, Two, Three | A Procurer with an Ice Harvester II. |
| `e2eiceobs` | Ice Observer | Nothing: it holds the server session. |

On `mcc-ice`:

| Scenario | What it checks |
| --- | --- |
| `mcc-ice-depletion` | A Mining Command Center operation of the three miners, made and started in the page, mines an ice anomaly; `iceLeave` leaves each chunk 1 unit, then none, so the anomaly leaves the scanner while the miners are on its grid. Nothing may need attention, Stop must end the run, and the final unloads must count as delivered. On master the last cycles, which gained no ice, are never settled: all three pilots show "Full native ice cycle is not proven; activation remains fenced." About seven minutes. |

The recipe `fly-windows` has one pilot with every skill in Amamake, docked at Amamake IV - Republic Fleet Assembly Plant, which has a factory. Its scenarios fly the 3D client at `/fly`, which is not on `master`:

| Account | Pilot | What it holds |
| --- | --- | --- |
| `e2efly` | Window Pilot, founder of Gridcheck Industries | An unfitted Vexor with two Hobgoblin I, and in the personal hangar a 150mm Railgun I, Antimatter Charge S and an original 200mm AutoCannon I blueprint with its materials. 1 ISK. The corporation has an office there, a full wallet, two finished jobs to deliver and one delivered. |
| `e2eflyobs` | Window Observer | Nothing: it holds the server session. |

On `fly-windows`:

| Scenario | What it checks |
| --- | --- |
| `fly-fit-by-drag` | A railgun dragged from the hangar onto a high slot is fitted, and ammunition dragged onto it is loaded: the slot shows the ammunition's icon, and the hangar has 40 fewer. |
| `fly-ship-bays` | Docked, the inventory lists the ship's drone bay, and the fitting window's cargo and drone bay buttons each open their own hold. |
| `fly-industry-jobs` | The corporation's finished jobs are asked for only when History is chosen. Deliver All Jobs delivers both finished jobs, and the list is read again once. |
| `fly-industry-corp-wallet` | With 1 ISK a job cannot be started from the pilot's wallet; from the corporation's it starts and is listed as running. |

They live in `tools/gridcheck-plugin/scenarios/`. To check a feature of your own, add a scenario there
with the feature, or write one in the tree's `tools/gridcheck-scenarios/`, or pass a path.

## Testing the plugin itself

```bash
node --test test/gridcheckPlugin.test.js
```

That needs no server, Docker or browser. With `GRIDCHECK_CHECKOUT=<a Gridcheck checkout>` set, it also
loads every scenario and recipe through Gridcheck's own validator, so a mistyped step is found without
booting anything. `gridcheck run <scenario> --check` does the same for one scenario in a tree.

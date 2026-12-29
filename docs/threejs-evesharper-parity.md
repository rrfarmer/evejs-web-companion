# Three.js and EveSharper functionality audit

**Scope** covers the offline `/fly` client on `FarmerThreeJSFun`, build 3724492 of the supplied Python source, the local 3720952 export and EveSharper at `792d89954`. [Start the local world](local-flight.md). The installed client and decompiled code stay outside Git. All interaction checks used the local web client and the disposable world. Some checks ran before a subsequent upstream database replacement. See the regression section for what was rechecked on the current build.

Local Pilot and Local Wing can enter space together, accept a duel, lock one another, exchange combat notifications, join a fleet, trade an item for ISK, and use a Clone Vat Bay. A single pilot can locate a gas site by probing and warp to it, fly drones and fighters, and change tactical modes. The next checks should cover sustained combat and loss, jobs that finish across sessions, and longer journeys. Menu and service counts cannot measure gameplay completion.

## How to reproduce the comparison

From the web repository in Windows PowerShell 7, with the matching service assembly built, run

```powershell
.\ThreeJS.cmd audit -ClientSource 'D:\SSDSync\EVE-RE\3724492\python'
.\ThreeJS.cmd test
```

[The indexer](../scripts/audit-flight.js) reads Python as text, checks TypeScript and Svelte, and compares RPCs with the services and source in the adjacent server checkout. Its local report is `EveSharper/_local/threejs/parity-index.json`. Regenerate it after rebuilding the server. The report includes file and line references, never the Python source.

| Source surface | Result | Interpretation |
| --- | --- | --- |
| Neocom IDs across feature variants | 48 native, 48 web, no missing routes | Some are hidden by flags, account roles or location. A route does not prove the transaction behind it works. |
| Shared session windows | 11 hosts, all mounted in flight | Includes the duel invitation and Abyssal trace prompt. There is no verified Abyssal entry service in this server build. |
| Native Open, Show and Toggle definitions | 154, with 27 lacking a matching literal | Alternate entry points, external links and internal tools all count here. |
| Browser shortcut declarations | 299, with 12 lacking a reference or rack handler | There were 41 at the first checkpoint. Referenced commands can still have missing behavior. |
| Direct native game mappings | 225, with 13 lacking a declaration | Four SpaceMouse controls plus conditional, regional and developer controls. This scan excludes dynamically created mappings. |
| Game port | 1,141 names inventoried, 18 local or web-only helpers excluded, 1,123 RPC candidates | The separate [pilot policy](../src/gamePort/callPolicy.js) combines 719 base and 437 additional entries into 1,125 distinct names. Of these, 356 have no recorded argument form. |
| Server evidence | 900 exact names, 0 alternate bindings, 171 manual-dispatch leads, 52 unresolved | Names and code strings say nothing about arguments, reply format, authorization or notifications. |
| Local textures | 915 distinct literal paths under `web/src`, all present in the supplied resource index and cache | Generated paths, decoding and rendering need separate checks. No resource data goes into the repository. |

The menu comparison uses `neocom2/btnIDs.py` and the Neocom constants, feature flags and raw data in `eve/client/script/ui/shared/neocom/neocom/`. Commands come from `eve/client/script/ui/eveCommands.py`, including `SetDefaultShortcutMappingGAME`. The web dispatchers are [PlayApp](../web/src/ui/PlayApp.svelte), [Neocom](../web/src/play/neocom.ts) and [spaceView](../web/src/play/spaceView.ts).

## UI and gameplay by workflow

**Exercised** means the named action was observed in a local browser. **Opened** means only the surface or a particular view was inspected. **Isolated** means a fixture verified a component or wire call. Unverified cases stay open even if the corresponding code exists.

| Workflow | Observed | Missing UI, limitations or next test |
| --- | --- | --- |
| Account and character creation | **Exercised** local login, selection, logout, four races, 12 bloodlines, 36 ancestries, 12 schools and name validation. **Isolated** ten-field creation with null portrait and doll. | Appearance editing, posing, lighting, four portrait slots and their commands are absent. Browser creation stopped before committing another pilot. The test pilot was provisioned by the local operator. |
| Station and fitting | **Exercised** two pilots appearing and leaving the guest list, five assembled hulls, active ship switching, independent hangar and cargo shortcuts, hold capacity and a Clone Vat Bay fitted online to the Rorqual. | Check a damaged module through paid repair, insurance payout and fitting import with missing items. Some remote character portraits resolve only to local placeholders. |
| Desktop | **Exercised** drag Log onto Notepad, tab selection by click and keyboard, group resize, minimize, restore, close one, reopen and detach. Checked Back and Forward in inventory, market, Agency and the ship tree. | Stacks apply to ordinary resizable play windows. Fixed frames, dialogs, chat, special collapse layouts and in-space panels retain separate behavior. Desktop layouts are per pilot in browser storage. |
| Navigation and camera | **Exercised** two ways to cancel an undock before departure, completed undock, orbit, tactical pan, first-person view, tracking and docking. Warped, jumped from Amarr to Bhizheba, docked at the Navy station, then returned through the gate and docked in Amarr. **Isolated** old lobby replies, signatures, delivery checks and jump distances follow the current flight location. On a ship change the session timer counted down beside the info panels. An early Ibis undock was held locally, followed by one successful request and a return to station. The FPS monitor reads actual frame timing. | Test long autopilot routes, interrupted transitions, collisions, wormholes, fleet jumps and bridge expiry. The FPS display covers only part of the native engine tools. |
| Combat | **Exercised** Confessor mode buttons, Shift shortcuts, cooldown and persistence. Both HUD layouts have controls. Duel acceptance created matching limited engagements and an undock warning. Both pilots locked and unlocked each other, kept range and saw the same four railgun shots. Two Ctrl+R reloads filled the magazine from cargo. Two linked 75mm railguns also consumed one charge each. The master activated both weapons and heat. Both clients reported the same damage. **Isolated** a lock waits for grid arrival and a lost lock cannot return when its object arrives. | Check lock loss across grid changes, sustained heat, EWAR, destruction and pod recovery. |
| Drones and fighters | **Exercised** Ibis drone launch, orbit and return after reconnect. A Hobgoblin engaged a piloted Caracal during a duel, reduced shields and returned to the bay. The client now sends aggression and focus-fire settings on undock and launch. **Server harness** confirmed drone hit messages for the pilot and target. Thanatos loads two six-fighter squadrons with six in reserve. Launch, select, stop, orbit, propulsion activation, early cancellation, cooldown and recall were exercised. | Hostile fighter abilities, area effects, loss and replenishment need targets. A missing target was rejected. No hostile fighter shots were fired. |
| Capital navigation | **Exercised** range, fuel estimates and filtering. Checked 73 destinations for a Thanatos and bridge visibility for a docked Avatar. **Isolated** jump and bridge requests. | No usable beacon was available. Verify multiplayer cynos, actual fuel settlement and range changes. The Titan stayed docked. |
| Jump clones and ship configuration | **Exercised** a quoted 900,000 ISK station installation, debit, rename, reconnect and removal. In space the Rorqual host invited a nearby pilot, who accepted the 900,000 ISK quote. Both wallets settled. The roster showed one of ten slots in use and returned to zero after confirmed removal. The bay's five-minute cycle kept running after one Deactivate request. The HUD tracked the remaining 296 seconds, ignored a repeated F1 and cleared the hold on the server stop. The host redocked. Tested a missing bay and no eligible guests. | Verify stale offers, an actual jump to another station, cooldowns and implant persistence. |
| Market and wallet | **Exercised** buying Data Sheets from NPC supply, delivery, sell and buy orders, cancellation, book refresh, transaction history and journal. A 40,000 ISK bid escrowed 40,000, charged 300 and returned the principal on cancellation. In direct trade both pilots accepted one Data Sheets item for 1 ISK. The game confirmed completion and the database reflected the ownership and balance changes. | Check repricing, partial fills, player matching, contracts, multi-buy settlement, taxes at different standings and corporate divisions. |
| Loyalty points | **Exercised** all 145 positive local CONCORD rates against the export, NPC corporation donation restrictions and opening a store with no offers. At Bhizheba the Navy store showed all 26 expected offer IDs including a 1,100 LP and 1.1 million ISK blueprint. **Isolated** alliance executor and 30-day eligibility boundaries. | A funded LP purchase, exchange and personal or corporation donations still need eligible balances and owners. The optional operator offer catalog was absent. Station owners can have different built-in catalogs. |
| Map and exploration | **Exercised** the docked F9 map, map views and bookmark lifecycle, directional contacts, eight core probes launched and recovered, result selection, ignore and restore. In Sukirah six pinpoint scans narrowed the range from 16 to 0.5 AU, raised signal from 3.4% to 100% and resolved Glass Nebula. Warp To ended within 2.5 km. Changing systems to Zarzakh closed the scanners and a delayed scan reply stayed closed. Both scanners reopened in Amarr. The test drove probe placement through the map action directly. Enaluri had 99 indexed mining points and Amarr had none. A moon menu order landed 1,302 m from the selected mining point without a visible beacon. | Verify pointer-driven placement and scaling, cone orientation, site effects, hacking, wormhole travel and returning through a bookmark. The operator placed the pilot in the test system, with no hidden site coordinates used. |
| Skills and rewards | **Exercised** 513 level V skills, 108 achievements, 15 categories, 148 titles and 173 system designations. **Opened** Agency and Opportunities. | The all-skilled pilot cannot demonstrate natural queue progression. Test training with an eligible character, claimable rewards, season selection and event timers. |
| Chat, organizations and social UI | **Exercised** local membership, corporation roster, a mail draft and a fleet invitation accepted by the second pilot. Both saw two members and then left. The second pilot created a corporation and opened Brand Manager. **Opened** contacts, channels, fleet, corporation, calendar and access groups. | Test mail delivery, shared bookmarks, executor changes, player corporation roles and shared hangars with independent pilots. Tests use only the two disposable accounts. |
| Fleet controls | **Exercised** all six formation choices, spacing and size, detach, reattach and reopen. A follower received the commander's Warp To broadcast. One commander order moved both ships in Wall formation, 4 km apart, at both zero and 20 km ranges. The follower had no fleet order menu. The Respawn tab shows the booster and the empty list supplied by EveSharper. | **Isolated** wing and squad roles, lower skill limits, scan, bookmark and moon orders, populated respawn lists and switching pilots. Verify these with more pilots, Watch List damage and active reclone points. The server currently sends an empty list on join. It also lacks the `epinstance` destination used by some solo job orders. |
| Industry, planets and structures | **Opened** industry, mining ledger, planets, mercenary dens, structure browser and jobs. | Test resource harvesting, installed jobs and output delivery, colonies, customs, compression, structure control, fitting and paint application with appropriate ownership. |
| Availability gates | **Opened** HyperNet, ship appearance and other conditional panels where the server allowed it. Bounties and Project Discovery obey local availability. | Externally backed services, account management, live offers, voting, videos, website links and telemetry stay offline. Do not substitute made-up results when a local service is absent. |

## Which commands and views are missing?

* **Twelve shortcuts lack a direct reference.** Seven are browser editing or focus commands. Test Enter, selection, clipboard and focus in custom controls. Four select a portrait slot in character creation. The last opens contextual offers, which require an offer source outside this private world.
* **Display and diagnostics** now include the fullscreen toggle, window resize on reset, Engine Tools and a local PNG of the game canvas. The browser or OS can reserve keys. The screenshot excludes HTML overlays and the desktop. Reset leaves the physical monitor unchanged. Ctrl+Tab has a Ctrl+Backquote alternative in the client.
* **Window entry points** now handle season, force fade and the corporation paint tool. The active season route needs a season and available rewards. None were supplied locally. The probe scanner, faction warfare, achievements and Agency groups also have alternate routes.
* **Other named gaps** include contextual Aura interactions, structure cargo, clone upgrade and specific achievement and faction warfare jumps. Inspect which paths are enabled in this build. Tools such as the dungeon editor, UI debugger and image cache demo are separate from everyday play.
* **Browser boundaries** include physical SpaceMouse controls and system display changes. External account, voting, support, storefront and video destinations must stay disabled under the offline rule.

## Protocol review

The browser connects only to its loopback companion. The companion handles game-port binding, public gateway reads, notifications, local image requests and chat. No server flag or RPC was added to identify a web client. Interoperability is checked per interaction. A successful login does not prove that every wire message is identical.

The 52 unresolved names in the static inventory split into these groups.

| Evidence in the browser | Count | What to check |
| --- | --- | --- |
| Adjacent literal service and method arguments | 9 | Two Abyssal entry actions, two Academy ship operations, one AIR checkpoint, two agent movement calls, the pilot's bounties, and corporation structure listing. Confirm actual flags, bindings, and service ownership before enabling them. |
| Method words without a literal pair | 16 | Project Discovery (3), Abyssal gates (2), fleet module beacons (3), bounty rankings (3), hacking actions (4) and an older skill queue label (1). Some dispatch through variables. Several have real implementations outside the reflected service class. |
| Neither | 27 | Triage policy and decoder names separately from browser actions. The name may belong to a helper, an alias or an older path. |

### Examples of false leads and real fixes

* The inventory includes `repairSvc.RepairItems`. The active shop sends `RepairItemsInStation` with payment or `RepairItemsInStructure` without it. The legacy gateway alias lives outside the local transport.
* Skill injection uses `dogmaIM.InjectSkillIntoBrain`, and queue commits use the bound skill handler. EveSharper's capital jump code dispatches several fleet beacon verbs in `Services/Ships/CapitalJumpService.Jump.cs`. The manual service-name lookup misses that delegation.
* The achievement binding targets `monolithTaskTrackerMgr`. Character creation uses the native ten-field account call. Drone damage requests send a nonempty item set. The game port reads grid substreams once and understands indexed and packed responses.
* CONCORD exchange rates come from the local NPC corporation table. Personal EverMarks recipients depend on `charMgr.GetPrivateInfoOnCorpChange`, current membership and eligible alliance executors. The former invented loyalty reads have been removed from the game-port policy.
* Direct trade and fitting checks read the local static export’s type lists. This build has 93 non-tradeable entries and 954 soulbound entries. The list for modules that cannot be unfitted is empty. Do not infer that every item is tradable from an absent list.

## What is still tied to EveJS?

| Area | Current behavior |
| --- | --- |
| Local launch | [The local profile](../src/localFlight.js) strips inherited `EVEJS_*` settings. Loopback endpoints, a dedicated session cookie, CSP and local image checks apply. The old Docker launcher is retired. No remote clients, account websites or external asset mirrors are needed. |
| Browser compatibility | [Preference migration](../web/src/app/importPreferences.ts) reads older storage keys. Current storage, events, drag types and stream frames use companion or game-port names. [The flight session](../web/src/ui/PlayApp.svelte) accepts only `game-port` and `companion` stream sources. The dashboard still accepts both older source labels. Session tokens stay scoped to browser session storage. |
| Other applications in this repository | The older dashboard, onboarding, gateway configuration, error strings, bot format and plug-in settings still include EveJS names. They are outside the offline entry point. Do not enable plug-ins, the bot runtime or automatic downloads for local flight. |
| Shared backend and tests | The alternative gateway adapter, contract data, policy fixtures, compatibility tests, archive docs and some historical filenames remain. Removing these wholesale would alter the separate dashboard and tools. Keep the flight policy independent as those paths retire. |

## Regression checks

The local flight group passed 1,511 tests after the fleet order and moon navigation changes. In one duel both clients displayed 12, 13, 24 and 28 damage with matching quality and gun names, including the first shot. The shooter displayed the kinetic and thermal icons. The magazine went from 155 to 200, fired two more rounds, then returned from 198 to 200. Cargo fell from 150 to 105 to 103. Both pilots redocked. Neither browser recorded a failed HTTP request, outside request or uncaught JavaScript error.

* [Combat damage](../web/src/bridge/combatDamage.ts) decodes shot notifications. [Presentation](../web/src/play/combatText.ts) resolves the pilot, target and weapon while preserving arrival order. Space health uses the grid updates independently. A shared list on the wire could leave the bars blank.
* With the two guns linked, the loaded amounts fell from 198 to 197 apiece. Each pilot saw 32.61824844 damage. Ctrl+R filled both to 200 and cargo fell from 146 to 140. Docked unload and reload moved 200 charges in each direction. [The game port](../src/gamePort/pilots.js) reads the actual charge sublocations for the active ship.
* The Amarr map rendered 67 icons across six types while docked. The nine customs offices were matched to planets by their live orbital data. The former synthetic identifier offset is gone. The scanner availability sweep covered 8,490 systems.
* [Engine Tools](../web/src/ui/PlayApp.svelte) reported 164 draw calls, 125,991 triangles, 216 textures and 115 geometries in one local hangar frame. These numbers vary by scene. A simulated Print Screen press and release produced one image. The remapped key and the in-window button also worked.
* The guest list applies the arrival row and retains changes made while the initial list loads. A departing peer or abandoned drone no longer requests an unnecessary refresh that could collide with a session change or reset targeting.
* The original railgun received an overload rejection despite Thermodynamics V. EveSharper’s fitting check now uses each conventional turret’s overload effect. The server journey measured a 2,340 to 1,989 ms change on both linked 125mm railguns, with constant cost and volley, and a separate 15% autocannon damage increase. Arming an idle gun in the browser left heat at zero and its 200 rounds intact.

The initial broad Node run had 13,191 passing tests, 371 failures and 56 skips. A repeat during the location changes had 13,399 passes, 272 failures and 56 skips. All failing file and test names also failed in the initial run. The location, lobby, office, market, signature and delivery cases then passed together (70 tests). The broad suite includes dashboard, gateway, plugin and fixture checks in addition to flight.

## Recheck before shipping

1. Sign in locally. Confirm no premature pilot reads, outside requests, unexpected service misses or JavaScript errors. Verify selected character, ship, station and wallet after reconnect.
2. Open independent ship, item and cargo views, board another hull, check fitting, volume, holds and window focus. Stack two ordinary windows by dropping one title bar onto the other. Switch with Ctrl+Shift+Page Up or Page Down, minimize, reopen, resize and unstack.
3. Cancel departure by command and by button. Undock, change views and tactical modes, then recall all craft before docking. Reconnect during a session change and wait for emergency warp to finish before a new order.
4. Exercise writes with a funded disposable pilot. Check both notifications and a fresh authoritative read. Close test orders and keep the pilot at the home station.
5. Rebuild the server after relevant upstream changes and rerun the audit. Keep operator credentials, the database, private resources and generated files outside the web repository.

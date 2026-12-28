# ThreeJS and EveSharper functionality audit

This audit covers the local `/fly` path on **FarmerThreeJSFun**, client build **3724492**, static export **3720952** and EveSharper **32b98763b**. [Start the local world](local-flight.md). The supplied install and Python tree stay outside Git. The reference client executable stays closed.

**What works as a loop** — sign in, select the pilot, inspect inventory, board an assembled hull, undock, change camera, change tactical mode, select the station and dock. These checks used the local world, the browser renderer and the real game connection. The audit also opens windows individually. Opening a window proves very little about completing a transaction, processing its notifications, logging out or reconnecting.

## Reproduce the source comparison

From the web repository on Windows, with the matching EveSharper build present, run

```powershell
.\ThreeJS.cmd audit -ClientSource 'D:\SSDSync\EVE-RE\3724492\python'
.\ThreeJS.cmd test
```

The first command reads the Python files as text and reflects the local service assembly. The report stays in `EveSharper/_local/threejs/parity-index.json`. Rebuild the assembly after updating the server. The [audit program](../scripts/audit-flight.js) also records matching strings in the source of the owning service for explicit dispatch. Review those locations against the actual arguments and the reply decoder.

| What is counted | First review after the flight and inventory fixes | How to use the result |
| --- | --- | --- |
| Neocom IDs across menu variants | 48 native, 48 web, 0 without a route | Inspect the contents, access checks and actions behind each route. Visibility depends on server flags, roles and location. |
| Native Open, Show and Toggle definitions | 154, of which 41 lacked a matching literal | Some have a different entry point such as the probe scanner. Some are external or developer-only. |
| Declared browser shortcuts | 299, of which 41 lacked a code reference or rack handler | A literal may be a label or a guard. Browser text editing and OS shortcuts can work without a named handler. |
| Direct native game shortcut mappings | 225, of which 13 have no web declaration | These 13 are conditional. Four require SpaceMouse hardware, two require content or elevated access, six require programmer access and one is region-specific. The count excludes dynamically constructed native handlers. |
| Game-port operation names | 1,144 distinct across policy, transport and conversion tables. 18 known bridge helpers excluded | This is a broader surface than a particular flight or even all visible windows. |
| Remaining 1,126 RPC candidates | 898 attribute matches by name, 1 mapped to a different service, 171 leads from strings in service code, 56 unresolved | The unresolved list includes cached queries, alternate calls, disabled features and true gaps. It is not a count of missing server methods. |

The 41 shortcut leads at that checkpoint were 17 general commands, eight window commands, 12 fighter commands and four portrait commands. Module, navigation, drone and combat groups had a reference for each declaration. Manual review still caught dead actions, including tracking and cargo while docked.

The menu sources are `neocom2/btnIDs.py` and `eve/client/script/ui/shared/neocom/neocom/{neocomConst,neocomConstForFeatureFlags,neocomRawData}.py`. The command source is `eve/client/script/ui/eveCommands.py`, especially `SetDefaultShortcutMappingGAME`. The browser dispatchers are [PlayApp](../web/src/ui/PlayApp.svelte), [Neocom](../web/src/play/neocom.ts) and [spaceView](../web/src/play/spaceView.ts). Source references below are relative to the supplied Python tree or to EveSharper.

## UI by workflow

“Exercised” means a specific interaction was observed on loopback. “Opened” means the panel was inspected with a single pilot, often with empty data. “Partial” and “missing” identify the next implementation or verification work. A server refusal can be the correct result.

| Workflow | Evidence | Remaining work or boundary |
| --- | --- | --- |
| Login, selection and creation | **Exercised** login, selection, logout and creation of Local Pilot. The browser now waits for an active game session before checking skills, gifts and achievement rewards. | **Partial** — creation uses a race, ancestry, gender and name form. The full appearance editor, posing, lighting, four portrait slots and their shortcuts are missing. Review the differing `CreateCharacterWithDoll` form before extending it. |
| Station, inventory and fitting | **Exercised** boarding both ways, correct 125 m³ Ibis and 400 m³ Confessor holds, independent item, ship and cargo windows, empty corporation office, role checks and denied deliveries. **Opened** assets, fitting, saved fittings, ship tree, comparison and SKINR. | Test non-empty specialized holds, split stacks, fitted modules, charges, damaged items, rigs and refits after reconnect. Flag 179 now represents the frigate escape bay. Test fitting, boarding and ejection on an eligible hull separately. |
| Flight and camera | **Exercised** two ways to cancel before departure, completed undock, overview station selection and docking. Orbit, tactical pan, first-person view, field of view, free look and tracking work. Both HUD variants have camera controls. | **Partial** — browser timing uses the pre-departure delay and last known simulation rate. A later server session-change deadline can still reject departure. Check warp transitions, jumps, restricted systems, reconnects and other aspect ratios. |
| Combat and ship control | **Exercised** Confessor mode buttons, Shift shortcuts, cooldown and persistence. **Present** overview, target bar, brackets, modules, drone commands, broadcasts, D-scan and probe UI. | **Partial** — combat under live damage, reloads, heat, grouped weapons, drone loss and recovery need loaded-ship scenarios. Fighter fitting simulation existed without a flight command panel. Capital navigation, ship clone configuration and structure-control paths need separate checks. |
| Map, travel and places | **Opened** star map, Locations and route management. **Present** bookmarks, probe and directional scanner panels. | Check bookmark and route changes after jumps. Probe scanner has a panel despite the missing literal `OpenProbeScanner`. Distinguish navigation in space from editing a map. |
| Pilot, rewards and opportunities | **Exercised** 513 trained skills in the live sheet, 108 achievements across 15 categories, 148 titles, 173 system designations, job board and Agency navigation. | Verify training queue and reward mutations with an eligible pilot. The all-skilled pilot cannot exercise normal training prerequisites. An empty event catalogue can be valid. Journal routing depends on the job-board variant. |
| Social and organization | **Exercised** local chat membership, corporation roster read, draft composition and reopening without losing edits. **Opened** contacts, channels, access groups, fleet, corporation and calendar. | Need independent pilots for invitations, roles, broadcasts, shared bookmarks, mail delivery and ownership changes. No mail was sent. A lone NPC-corporation member cannot demonstrate corporation management. |
| Trade and economy | **Opened** regional market, orders, wallet, contracts and HyperNet. Multi-buy uses a modal. | Empty orders and wallets do not prove quote arithmetic, escrow, partial fills or settlement. Check a funded local purchase, cancellation, contracts, LP and repair paths before relying on them. |
| Industry, planets and structures | **Opened** industry, planets, mercenary dens, mining ledger and structure browser. Fixed decoding of native mining rowsets. | Exercise an installed industry job, resource deposits, compression, colony edits, customs transfers and non-empty mining histories. Ownership, standings and structures matter. |
| Exploration and activities | **Opened** Theaters of War, Agency, opportunities and the closed Proving Grounds state. | Check mission acceptance and turn-in, site entry, hacking tile actions, abyssal gates, faction enlistment and outcomes. Several requested names have no direct match. |
| Utilities and account controls | **Opened** notepad, log, calculator and pointer tools. Help, Aura, settings, logoff, quit, PLEX Vault, New Eden Store and Omega have routes. | Full native diagnostic tools, OS window controls and web-account flows are outside the local gameplay loop. Keep external URLs, purchases and telemetry offline. |
| Disabled features | **Exercised** hidden Project Discovery and Bounty Office entries. The server returns `ProjectDiscovery.is_enabled() == false` and `hide_player_bounties=1`. | Leave placement, leaderboards and classification disabled. Keep kill-right targeting independent. Preserve HyperNet's own availability check. |

## Protocol and legacy dependencies

* The browser talks only to the loopback bridge. Pilot actions go through the game port, native service and bound-object calls, notifications, the authenticated HTTP/2 public gateway and XMPP. This audit added no web-client branch, special endpoint or browser identity to EveSharper.
* The local profile strips inherited `EVEJS_*` settings. Game, chat and public gateway routing independently pin loopback. The native executable, plugins, bot startup, icon downloads and external links stay disabled. [The game-port base policy](../src/gamePort/callPolicy.js) owns its 722 base names. The previous manifest's declared count was stale. The full allowed set was compared before and after extraction. Retiring the old Docker launchers did not touch their volumes.
* Shared code still contains an optional legacy gateway, compatibility tests, bot tools, default paths, documentation and the old contract. The chat adapter filename, some internal event envelopes, local storage keys such as `evejs.play.*` and `evejs.ui.*`, and browser events such as `evejs:open-bay-window` retain earlier names. These are internal identifiers. Renaming persisted keys requires a migration, and senders and listeners must change together.
* Decoders now handle the server's packed corporation and ledger rows, named skill records and virtual level updates. Ship changes evict stale object bindings. The active ship's state must come from live Dogma and inventory, including stance flag 156. The web client must not send convenience queries like `ShipGetInfo` as a substitute for a stale binding.
* The checkpoint reader obtains achievements, titles and map tags only from the local image service. It checks the expected URL and size, refuses redirects and validates checksums where the catalogue supplies one. Daily goals use paginated reads and definitions without trying to create corporation jobs.
* The conversion table still marks `charUnboundMgr.CreateCharacterWithDoll`, `dogmaIM.GetLayerDamageValuesByItems` and `repairSvc.RepairItems` as different. Check wire arguments and replies before treating any of these as equivalent. Inspect the 56 unresolved names in the local report, especially agent actions, wallet and LP history, repairs, fleet jumps, hacking and abyssal gates. Distinguish local computations from wire calls. `skillHandler` is reached through `skillMgr2.GetMySkillHandler`, and the local achievement call uses `monolithTaskTrackerMgr`.

## Regression checklist

1. Sign in with one browser on loopback. Confirm no pre-selection character calls, unexpected native fallbacks, external requests or uncaught exceptions.
2. Open the Ibis and Confessor in turn. Check active hull, skill eligibility, attributes, holds and fitting. Keep the hangar open while switching. An old hull's dedicated cargo window must close.
3. Check **Alt+G**, **Alt+N** and **Alt+C**. Assign an active-hold command in Settings. Check independent focus and close, an unavailable drone bay and missing corporation access.
4. Abort departure by button and by command. Neither path should send an undock. Complete one undock, use **Alt+1/2/3**, **C**, **Shift+C**, tactical modes, select the home station and dock again.
5. Return to the selection screen, sign in again and confirm the right hull, stance and station. Compare server logs to the browser requests. Record the exact first refused method, eligibility and reply shape before changing the server.

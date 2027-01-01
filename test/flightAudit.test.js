"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { rpcIndex, shortcutReview, browserEvidence, sessionWindows, textureIndex } = require("../scripts/audit-flight");
const { BASE_PILOT_CALLS, pilotCallSet } = require("../src/gamePort/callPolicy");
const { GAME_PORT_ONLY_CALLS } = require("../src/gamePort/retailCalls");

test("the local texture audit separates missing paths from missing files and keeps source locations", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "flight-textures-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(textureIndex(root), { available: false });
  for (const dir of ["tq", "ResFiles", "web"]) fs.mkdirSync(path.join(root, dir));
  fs.writeFileSync(path.join(root, "tq", "resfileindex.txt"), [
    "res:/ui/texture/active.png,one", "res:/ui/texture/absent.png,two",
    "res:/ui/texture/eveicon/career_icons/explorer_16px.png,one", "res:/ui/texture/eveicon/category_icons/armor_16px.png,one",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "ResFiles", "one"), "fixture");
  fs.writeFileSync(path.join(root, "web", "button.test.ts"), '"res:/UI/Texture/test.png"');
  fs.writeFileSync(path.join(root, "web", "button.svelte"), [
    '<!-- res:/ui/texture/skip.png -->',
    '<img src="/client-res/UI/Texture/active.png">',
    '<img src="/client-res/UI/Texture/unknown.png">',
    '<style>.x{background:url(/client-res/ui/texture/absent.png)}</style>',
  ].join("\n"));
  fs.writeFileSync(path.join(root, "web", "icon.ts"), 'const texture = "res:/ui/texture/ACTIVE.png";');
  assert.deepEqual(textureIndex(root, path.join(root, "web")), { available: true, distinct: 3, missing: [
    { key: "res:/ui/texture/unknown.png", sites: ["button.svelte:3"], reason: "unindexed" },
    { key: "res:/ui/texture/absent.png", sites: ["button.svelte:4"], reason: "unavailable" },
  ] });
  const checked = textureIndex(root, path.join(root, "web"), { 1: "armor", 2: "explorer", 3: "armor", 4: "drones" });
  assert.equal(checked.distinct, 3);
  assert.deepEqual(checked.shipTraits, { distinct: 3, missing: [
    { key: "res:/ui/texture/eveicon/category_icons/drones_16px.png", sites: ["StationPanel ship trait drones"], reason: "unindexed" },
  ] });
});

test("shared player prompts have a visible host on the flight page, beyond the menu routes", () => {
  const real = sessionWindows();
  assert.ok(real.shared.includes("DuelInvitations"));
  assert.ok(real.shared.includes("AbyssJumpHost"));
  assert.deepEqual(real.missingInFlight, []);
  assert.deepEqual(sessionWindows(
    "<FleetInvitation {session} inFront={active} /><DuelInvitations inFront={active}\n {session}/>",
    "<script>const a='<DuelInvitations {session} inFront={true}/>'</script>" +
    "<!-- <DuelInvitations {session} inFront={true}/> --><FleetInvitation {session} inFront={true}/>",
  ).missingInFlight, ["DuelInvitations"]);
});

test("the per-target desktop scanner needs an active session, result and window visibility", () => {
  const shared = "<ScannerWindows {session} inFront={active}/>";
  const panel = "<FlightScanResult {scan} {session} minimized={popup.minimized} />";
  assert.deepEqual(sessionWindows(shared, panel).missingInFlight, []);
  for (const absent of ["", `<!-- ${panel} -->`, panel.replace("{scan}", ""), panel.replace("{session}", ""),
    panel.replace("minimized={popup.minimized}", "minimized={true}")]) {
    assert.deepEqual(sessionWindows(shared, absent).missingInFlight, ["ScannerWindows"]);
  }
});

test("a pilot gets an independent, explicit policy, without implicit transport calls", () => {
  const calls = pilotCallSet();
  assert.equal(BASE_PILOT_CALLS.length, new Set(BASE_PILOT_CALLS).size);
  assert.deepEqual(calls, new Set([...BASE_PILOT_CALLS, ...GAME_PORT_ONLY_CALLS]));
  assert.equal(calls.has("shipStanceMgr.SetShipStance"), true);
  assert.equal(calls.has("shipStanceMgr.Unknown"), false);
  calls.clear();
  assert.equal(pilotCallSet().has("shipStanceMgr.SetShipStance"), true);
});

test("the sensor tracker supplies site IDs without exposing its internal allocator to a pilot", () => {
  const calls = pilotCallSet();
  for (const name of ["SignalTrackerRegister", "GetSystemScanMgr", "GetFullState", "RequestScans", "ConeScan"]) {
    assert.equal(calls.has("scanMgr." + name), true, name);
  }
  assert.equal(calls.has("scanMgr.GetScanTargetID"), false);
});

test("the game port excludes local client helpers and old transport aliases", () => {
  const calls = pilotCallSet();
  for (const name of [
    "account.GetJournal", "invbroker.GetItem", "invbroker.GetItems", "invbroker.ListDroneBay",
    "map.GetSolarsystemItems", "repairSvc.RepairItems", "ship.LaunchFromShip", "skillHandler.GetSkillQueue",
    "skillHandler.InjectSkillIntoBrain", "skillMgr.SaveNewQueue", "warRegistry.IsAllianceOrCorpLocal",
  ]) assert.equal(calls.has(name), false, name);
  for (const name of [
    "account.GetTransactions", "invbroker.GetSelfInvItem", "invbroker.List", "ship.LaunchDrones", "ship.Drop",
    "structureDirectory.GetStructureMapData", "repairSvc.RepairItemsInStation", "repairSvc.RepairItemsInStructure",
    "skillHandler.GetSkillQueueAndFreePoints", "skillHandler.SaveNewQueue", "dogmaIM.InjectSkillIntoBrain",
  ]) assert.equal(calls.has(name), true, name);
});

test("bound service evidence follows only a referenced method predicate", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flight-bound-"));
  const write = (name, source) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, source);
    return file;
  };
  const park = write("Park.cs", [
    "class Park {",
    "  if (Movement.Handles(method)) Move();",
    "  // if (Movement.Unused(method)) Other();",
    "}",
  ].join("\n"));
  const commands = write("Movement.cs", [
    "partial class Movement {",
    "  internal static bool Handles(string verb) => verb is",
    '    "CmdJumpToFleetModuleBeacon" or',
    '    "CmdJumpThroughFleet";',
    '  internal static bool Unused(string verb) => verb is "CmdDock";',
    '  string Other() => "CmdStargateJump";',
    "}",
  ].join("\n"));
  t.after(() => { fs.unlinkSync(park); fs.unlinkSync(commands); fs.rmdirSync(dir); });
  const report = rpcIndex([{ name: "beyonce", owner: "Park", calls: ["GetFleetLocationAndInfo"] }], dir);
  const entry = report.sourceOnly["beyonce.CmdJumpThroughFleet"];
  assert.deepEqual(entry, { wire: "beyonce.CmdJumpThroughFleet", location: "Movement.cs:4", check: "Movement.Handles", calledAt: "Park.cs:2" });
  assert.equal(report.sourceOnly["beyonce.CmdJumpToFleetModuleBeacon"].location, "Movement.cs:3");
  assert.ok(report.needsReview.includes("beyonce.CmdDock"));
  assert.ok(report.needsReview.includes("beyonce.CmdStargateJump"));
});

test("shortcut triage preserves the raw count and leaves unknown commands for review", () => {
  const rows = ["OnCtrlA", "OnShiftTab", "OpenContextualOffersWindow", "CmdStopShip", "CmdNew"].map(cmd => ({
    cmd, locked: cmd.startsWith("On"), category: "general",
  }));
  const report = shortcutReview(rows, new Set(["CmdStopShip"]));
  assert.deepEqual(report.byCategory.general, { total: 5, unreferenced: ["OnCtrlA", "OnShiftTab", "OpenContextualOffersWindow", "CmdNew"] });
  assert.deepEqual(report.shortcutReview, {
    focusedControls: ["OnCtrlA", "OnShiftTab"], outsideOfflineScope: ["OpenContextualOffersWindow"], needsReview: ["CmdNew"],
  });
});

test("the audit keeps exact matches, alternate bindings, manual leads and unresolved calls separate", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flight-audit-"));
  t.after(() => {
    fs.unlinkSync(path.join(dir, "Skills.cs"));
    fs.rmdirSync(dir);
  });
  fs.writeFileSync(path.join(dir, "Skills.cs"), [
    "partial class Skills {",
    '// "GetSkillQueueAndFreePoints"',
    'if (call.Method == "GetSkills") Read();',
    "}",
  ].join("\n"));
  const report = rpcIndex([
    { name: "skillMgr2", owner: "Skills", calls: ["GetMySkillHandler"] },
    { name: "monolithTaskTrackerMgr", owner: "Achievements", calls: ["GetCompletedAchievementsAndClientEventCount"] },
    { name: "port", aliases: ["shipStanceMgr"], calls: ["SetShipStance"] },
  ], dir);
  assert.ok(!report.withoutAttributeMatch.includes("shipStanceMgr.SetShipStance"));
  assert.ok(pilotCallSet().has("monolithTaskTrackerMgr.GetCompletedAchievementsAndClientEventCount"));
  assert.ok(!pilotCallSet().has("achievementTrackerMgr.GetCompletedAchievementsAndClientEventCount"));
  assert.ok(!report.withoutAttributeMatch.includes("monolithTaskTrackerMgr.GetCompletedAchievementsAndClientEventCount"));
  assert.deepEqual(report.sourceOnly["skillHandler.GetSkills"], { wire: "skillMgr2.GetSkills", location: "Skills.cs:3" });
  assert.ok(report.needsReview.includes("skillHandler.GetSkillQueueAndFreePoints"));
  assert.equal(report.exactNameMatches + Object.keys(report.attributedViaOtherService).length +
    Object.keys(report.sourceOnly).length + report.needsReview.length, report.compared);
  assert.equal(report.compared + report.webOnlyOrLocal.length, report.inventoried);
});

test("unresolved methods distinguish native pairs, dynamic calls and the same name on other services", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flight-source-"));
  t.after(() => {
    for (const file of ["shop.ts", "shop.test.ts", "Shop.svelte"]) fs.unlinkSync(path.join(dir, file));
    fs.rmdirSync(dir);
  });
  fs.writeFileSync(path.join(dir, "shop.test.ts"), 'ask("LPSvc", "GetAvailableOffersFromCorp")');
  fs.writeFileSync(path.join(dir, "Shop.svelte"), `<!-- ask("LPSvc", "GetAvailableOffersFromCorp") -->
<script>const method = selected ? 'ClickedOnTile' : 'QuitHackingAttempt'</script>`);
  fs.writeFileSync(path.join(dir, "shop.ts"), `/* ask("LPSvc", "GetAvailableOffersFromCorp") */
// ask("LPSvc", "GetAvailableOffersFromCorp")
await ask("LPStoreMgr", "GetAvailableOffersFromCorp")
await ask('LPSvc',
 'GetLPExchangeRates', [])`);
  const sites = browserEvidence(["LPSvc.GetAvailableOffersFromCorp", "LPSvc.GetLPExchangeRates", "hackingMgr.ClickedOnTile"], dir);
  assert.deepEqual(sites["LPSvc.GetAvailableOffersFromCorp"], { literalPair: [], methodOnly: [] });
  assert.deepEqual(sites["LPSvc.GetLPExchangeRates"], { literalPair: ["shop.ts:5"], methodOnly: [] });
  assert.deepEqual(sites["hackingMgr.ClickedOnTile"], { literalPair: [], methodOnly: ["Shop.svelte:2"] });
});

"use strict";

// The game-port transport for a selected pilot (src/gamePort/pilots.js),
// against a stand-in session. What it must match is the gateway client's
// contract: answers, the notification drain, the stream's frames, the error
// codes. test/pilotTransport.test.js covers how a call gets here at all; the
// loop log records the same functions run against the live server.

const test = require("node:test");
const assert = require("node:assert/strict");
const { GamePortPilotError, argumentsToWire, boundObjectID, createGamePortPilots } = require("../src/gamePort/pilots");
const { brokersFeeRate, brokersFeeRateInStructure } = require("../src/gamePort/brokerFee");
const { GAME_PORT_HANDLE_PREFIX, PILOT_FUNCTIONS } = require("../src/pilotTransport");
const { list } = require("../src/gamePort/retailCalls");
const { createPilotSpace } = require("../src/gamePort/pilotSpace");
const { anyAddress, buildPacket, nodeAddress, parsePacket, TYPE } = require("../src/gamePort/packets");
const { readNotification } = require("../src/gamePort/session");
const { marshalDecode, marshalEncode } = require("../src/gameProtocol/marshal");
const undockRecording = require("./fixtures/destinyUndock.json");
const { answers: recordedAnswers, notifications: recordedNotifications } = require("./helpers/destinyRecording");
const probeFlight = require("./fixtures/probeFlight.json");

const ACCOUNT = 4;
const PILOT = 140000001;
const STATION = 60003760;
const SYSTEM = 30000142;
const SHIP = 9988400103291;
const FIELDS = { userid: ACCOUNT, userName: "test" };

const keyVal = (entries) => ({ type: "object", name: Buffer.from("util.KeyVal"), args: { type: "dict", entries: entries.map(([key, value]) => [Buffer.from(key), value]) } });
const characterRow = (overrides = {}) => keyVal(Object.entries({
  characterID: PILOT, characterName: Buffer.from("Test Pilot"), stationID: STATION, solarSystemID: SYSTEM, ...overrides,
}));
/** GetCharacterSelectionData: (userDetails, trainingDetails, characterDetails, wars), as the wire decodes it. */
const selectionData = (rows = [characterRow()]) => [{ type: "list", items: [] }, [null, null], { type: "list", items: rows }, { type: "list", items: [] }];
const GODMA_TIME = 134359220000000000n;
// Numeric UpdateItem1553-1657 reads custody/type/flag/singleton before refreshing a GET-INFO row;
// RefreshItemAttributes1686-1704 reads time, wallclockTime and the explicit attribute dictionary.
const godmaInvItem = (itemID, typeID, groupID, categoryID, locationID, flagID) => ({
  type: "packedrow", header: null, columns: [], values: [],
  fields: { itemID, typeID, ownerID: PILOT, locationID, flagID, quantity: -1, groupID, categoryID, customInfo: "", singleton: 1, stacksize: 1 },
});
const godmaInfoRow = (itemID, invItem, attributes = [], activeEffects = []) => keyVal([
  ["itemID", itemID], ["invItem", invItem], ["activeEffects", { type: "dict", entries: activeEffects }],
  ["time", GODMA_TIME], ["attributes", { type: "dict", entries: attributes }], ["wallclockTime", GODMA_TIME],
]);
const shipInfo = (typeID = 588, groupID = 237, itemID = SHIP, locationID = STATION) => ({ type: "dict", entries: [[itemID,
  godmaInfoRow(itemID, godmaInvItem(itemID, typeID, groupID, 6, locationID, locationID === SYSTEM ? 0 : 4)),
]] });
// A single-row notice reaches invCache229-307 -> godma1208-1270 even before godma is primed.
// Use an ordinary personal Tritanium stack for unrelated cache/transport consumers, not a malformed DBRow.
const hangarItemChange = () => [{
  type: "packedrow", header: null, columns: [], values: [],
  fields: { itemID: 1, typeID: 34, ownerID: PILOT, locationID: STATION, flagID: 4, quantity: 1, stacksize: 1, singleton: 0, groupID: 18, categoryID: 4, customInfo: "" },
}, { type: "dict", entries: [[9, 2]] }, null];

/** What GetAllInfo answers with those rows for the ship's items: godma's priming. */
const godmaOf = (rows) => keyVal([["shipInfo", rows]]);

/** A bound object as the wire carries one: a substruct of a substream of (id, timestamp). */
const boundObject = (id) => ({ type: "substruct", value: { type: "substream", value: [Buffer.from(id), 134359051855730000n] } });

/** The error a GamePortSession raises, by code. */
const sessionError = (code, message = code, refusal = null) => Object.assign(new Error(message), { code, refusal });
const refusedBy = (key, reason = key) => sessionError("GAME_CALL_REFUSED", `refused: ${reason}`, { className: "eveexceptions.UserError", key, values: {}, reason });

/**
 * What a choosing asks by name of a pilot in an NPC corporation and no alliance, in order, after the three of the
 * choosing itself. The first test of a choosing spells the list out; the others hold a choosing to this.
 */
const CHOSEN_ASKS = [
  "standingMgr.GetNPCNPCStandings", "standingMgr.GetCharStandings",
  // seasonService._fetch_season_data (seasons/client/seasonservice.py 64 to 82, 268 to 279); behind the standings in the client's own login.
  "seasonManager.get_season_data_for_character",
  "skillMgr2.GetMySkillHandler",
  // securitySvc.Initialize (security/client/securitySvc.py 39 to 48), as its session first has a solar system; ahead of the journal in the client's own login.
  "securityMgr.get_modified_systems",
  "agentMgr.GetMyJournalDetails",
  // achievementSvc.FetchMyAchievementStatus (achievements/client/achievementSvc.py 128 to 134, 182 to 188); between the journal and the fighters in the client's own login.
  "monolithTaskTrackerMgr.GetCompletedAchievementsAndClientEventCount",
  "fighterMgr.GetFightersForShip",
  "accessGroupBookmarkMgr.GetMyActiveBookmarks",
  // The Project Discovery client service's OnCharacterSessionChanged (projectdiscovery/client/projects/covid/service.py 22 to 30); just ahead of the milestone's logon in the client's own login.
  "ProjectDiscovery.initialize_tutorial_status",
  // milestoneSvc.OnCharacterSessionChanged (milestones/client/milestoneSvc.py 20 to 23); just ahead of the injections in the client's own login.
  "milestoneMgr.ProcessCharacterLogon",
  // nonDiminishingInjection.OnCharacterSessionChanged (nonDiminishingInjectionService.py 23 to 25, 49 to 51); ahead of the settings in the client's own login.
  "nonDiminishingInjectionMgr.GetAvailableNonDiminishingInjections",
  // characterSettingsSvc._GetSettings (characterSettingsSvc.py 31 to 34), as the first of the client's services wants a setting.
  "charMgr.GetCharacterSettings",
  // crimewatchSvc.GetJumpTimers (crimewatchSvc.py 605 to 608), which its timer panel reads as it is made (crimewatchTimers.py 335, 355).
  "jumpTimers.GetTimers",
  // is_npe_enabled_for_character (operations/common/util.py 93 to 101), as the first of the client's services that mind the tutorial's operations starts.
  "operationsManager.can_character_play_the_tutorial",
  "charMgr.GetContactList", "onlineStatus.GetInitialState",
  // The stand-in's pilot is chosen in a station: its lobby's four.
  "officeManager.GetMyCorporationsOffices", "stationSvc.GetStationItemBits", "station.GetGuests", "map.GetStationInfo",
  // redeem.InitializeNeocomExtension (redeemsvc.py 37 to 46, 63 to 65), as the neocom is set up; just ahead of the pilot's applications in the client's own login.
  "userSvc.GetRedeemTokens",
  // ProjectDiscoveryClient.is_enabled (projectdiscovery/client/baseservice.py 39 to 42), for the neocom's button (btnDataNode.py 485); behind the pilot's applications in the client's own login.
  "ProjectDiscovery.is_enabled",
  "notificationMgr.GetAllNotifications", "agentMgr.GetAgents",
];
/** The lobby's four reads of a pilot chosen in a station, as a choosing sends them. */
const CHOSEN_LOBBY = ["GetMyCorporationsOffices", "GetStationItemBits", "GetGuests", "GetStationInfo"];
/**
 * What a choosing in a station sends last, by name, at the proxy node or on an object, after the corporation's
 * reads and the address book's: the lobby's four, the redeeming's tokens, the pilot's applications, whether
 * Project Discovery is enabled, and the rest.
 */
const CHOSEN_LAST = [...CHOSEN_LOBBY, "GetRedeemTokens", "GetMyApplications", "is_enabled", "GetLoginInfo", "GetAllNotifications", "GetEventList", "GetEventList", "GetAgents"];
/** The last `count` things a choosing sent before those, and those. */
const sentLast = (session, count) => session.sent.slice(-(count + CHOSEN_LAST.length));

/** The node the stand-in's corporation registries live on, and whether a call was made on one of them. */
const REGISTRY_NODE = 2;
/** The node the stand-in's crimewatch objects live on. */
const CRIMEWATCH_NODE = 3;
const onRegistry = (call) => call.objectID.startsWith(`N=${REGISTRY_NODE}:`);
/** The node the stand-in's war registries live on, and whether a call was made on one of them. */
const WAR_NODE = 4;
const onWarRegistry = (call) => call.objectID.startsWith(`N=${WAR_NODE}:`);

/**
 * A stand-in GamePortSession. `answers` maps "service.method" to a value or to
 * a function of the arguments; a function may throw. Selecting puts the
 * character on the session as the server's session change does.
 */
function fakeSession({ answers = {}, userid = ACCOUNT, loginError = null, comesOnline = true, inSpace = false, handshakeAnswer = null, corpid = 1000044, allianceid = null, serverNow = 1_700_000_000_000 } = {}) {
  const listeners = { notification: new Set(), sessionChange: new Set(), gridClock: new Set(), close: new Set(), clientCall: new Set() };
  const session = {
    attributes: {},
    calls: [],
    closed: false,
    logins: [],
    /** Each asking of the account's clone grade: what was sent with it, and how many calls by name had gone before it. */
    gradeAsks: [],
    /** Each asking of the price table, likewise. */
    priceAsks: [],
    /** Each asking of the occupation state of the system the session is in, likewise. */
    occupationAsks: [],
    /** Each asking of the bounty output of the system the session is in, likewise. */
    bountyAsks: [],
    /** Each asking of the insurgency campaigns a client may see, likewise. */
    campaignAsks: [],
    /**
     * What a client asks before a character is chosen, of itself and not of the selection screen: the cfg's two as it
     * loads (eve/common/script/sys/eveCfg.py 475 to 477, 749 to 753) and whether the AIR tutorial is enabled as the
     * global config comes (storylines/client/airnpe.py 72 to 76). Each asking, with its pair, likewise.
     */
    beforeChoosingAsks: [],
    /** The population cap's Monikers, each made as a character is entered as and asked where it may be loaded (characterSelection.py 749 to 750): what each was made with and what it carried. */
    loadSlots: [],
    async login(userName, password) {
      session.logins.push([userName, password]);
      if (loginError) throw loginError;
      // What the session answered the server's login function with (session.js).
      session.handshakeAnswer = handshakeAnswer;
      // The account a name logs in as: one for every name, or told by the name.
      const account = typeof userid === "function" ? userid(userName) : userid;
      session.attributes.userid = account;
      session.change({ userid: [null, account] });
    },
    async call(service, method, args = [], kwargs = null) {
      if (session.closed) throw sessionError("CONNECTION_CLOSED");
      const key = `${service}.${method}`;
      // The account's clone grade is asked at every login, before the character selection's calls. It is listed
      // apart (session.gradeAsks), so that `calls` and `sent` hold the selection's calls and what a test caused.
      if (key === "subscriptionMgr.GetCloneGrade") {
        session.gradeAsks.push({ args, kwargs, before: session.calls.length });
        const grade = key in answers ? answers[key] : null;
        return typeof grade === "function" ? grade(args, kwargs) : grade;
      }
      // The cfg's two askings as it loads and the AIR controller's at the global config's coming are made at every
      // login, before the character selection's calls (eveCfg.py 367, 701; airnpe.py 72 to 76). They are listed
      // apart too (session.beforeChoosingAsks): the cfg's answered with no planets and no stations, the AIR
      // controller's with yes.
      if (key === "config.GetBlackListedPlanets" || key === "config.GetOldStationData" || key === "air_npe.is_air_npe_enabled") {
        session.beforeChoosingAsks.push({ pair: key, args, kwargs, before: session.calls.length });
        const asked = key in answers ? answers[key] : key === "air_npe.is_air_npe_enabled" ? true : { type: "list", items: [] };
        return typeof asked === "function" ? asked(args, kwargs) : asked;
      }
      // The price table is asked by a thread of the client's cfg, two seconds after it loads: its place among a
      // login's calls is the clock's. It is listed apart too (session.priceAsks).
      if (key === "config.GetAverageMarketPrices") {
        session.priceAsks.push({ args, kwargs, before: session.calls.length });
        const prices = key in answers ? answers[key] : { type: "dict", entries: [] };
        return typeof prices === "function" ? prices(args, kwargs) : prices;
      }
      // The insurgency campaigns a client may see are asked at every choosing and again at a change of solar system,
      // as the client's insurgency info panel has them asked when the info panels are looked over
      // (infoPanelInsurgency.py 287 to 290, insurgencyCampaignSvc.py 92 to 98). Listed apart too
      // (session.campaignAsks), and answered with none.
      if (key === "insurgencySolarsystem.GetAllVisibleCampaigns") {
        session.campaignAsks.push({ args, kwargs, before: session.calls.length });
        const campaigns = key in answers ? answers[key] : { type: "list", items: [] };
        return typeof campaigns === "function" ? campaigns(args, kwargs) : campaigns;
      }
      // The bounty output of the system the session is in is asked at every choosing and again at every change of
      // solar system, as the client's location panel has its dynamic resource service ask it
      // (dynamicResourceSvc.py 58 to 65 and 175 to 182, infoPanelLocationInfo.py 320). It is listed apart too
      // (session.bountyAsks), and answered as Tranquility answers where the dynamic bounty system is not at work.
      if (key === "dynamicBountyMgr.GetOutputForClientSolarSystem") {
        session.bountyAsks.push({ args, kwargs, before: session.calls.length });
        const output = key in answers ? answers[key] : [1, false];
        return typeof output === "function" ? output(args, kwargs) : output;
      }
      // The occupation state of the system the session is in is asked at every choosing and again at every change
      // of solar system, as the client's location panel has its warzone service ask it (fwWarzoneSvc.py 34 to 60,
      // infoPanelLocationInfo.py 341). It is listed apart too (session.occupationAsks), and answered for the
      // system the session is in, with no state: a system in no warzone.
      if (key === "fwWarzoneSolarsystem.GetLocalOccupationState") {
        session.occupationAsks.push({ args, kwargs, before: session.calls.length });
        const state = key in answers ? answers[key] : [session.attributes.solarsystemid2 ?? null, null];
        return typeof state === "function" ? state(args, kwargs) : state;
      }
      session.calls.push({ service, method, args, kwargs });
      session.sent.push(method);
      if (key === "charUnboundMgr.SelectCharacterID" && !(key in answers)) {
        if (comesOnline) {
          const place = inSpace ? { solarsystemid: SYSTEM } : { stationid: STATION };
          const alliance = allianceid === null ? {} : { allianceid };
          Object.assign(session.attributes, { charid: BigInt(args[0]), corpid, solarsystemid2: SYSTEM, shipid: SHIP, ...alliance, ...place });
          // The server's session change for a character chosen names its corporation among the rest, and its alliance if it is in one.
          // It names the place too: a solar system for a pilot in space, as the server names it for one who logs in there, and a station for one docked.
          // And the ship: Tranquility's own change at a choosing has 'shipid': (None, the ship) among the rest.
          session.change({ charid: [null, args[0]], corpid: [null, corpid], shipid: [null, SHIP], ...(inSpace ? { solarsystemid: [null, SYSTEM] } : { stationid: [null, STATION] }), ...(allianceid === null ? {} : { allianceid: [null, allianceid] }) });
        }
        return null;
      }
      // AgentStartupService.JournalAsync also returns both lists to a pilot with no missions.
      if (key === "agentMgr.GetMyJournalDetails" && !(key in answers)) return journalWith();
      const answer = key in answers ? answers[key] : null;
      return typeof answer === "function" ? answer(args, kwargs) : answer;
    },
    /** sm.ProxySvc(service).method(...): the same call, addressed to the proxy node. */
    async proxyCall(service, method, args = [], kwargs = null) {
      if (session.closed) throw sessionError("CONNECTION_CLOSED");
      session.proxyCalls.push({ service, method, args, kwargs });
      session.sent.push(method);
      const key = `${service}.${method}`;
      const answer = key in answers ? answers[key] : null;
      return typeof answer === "function" ? answer(args, kwargs) : answer;
    },
    /**
     * A Moniker's bind: answers "N=1:<n>", counting up. The call that came with it, if one did, is answered as a
     * call on the new object is, and is listed among the bound calls with them: `carried` says how each bind went.
     * A corporation's registry lives on a node of its own and is counted apart, "N=2:<n>": every choosing binds
     * one, and the count of the rest is what a test caused.
     */
    async bind(service, params, call = null) {
      if (session.closed) throw sessionError("CONNECTION_CLOSED");
      // The population cap's Moniker is made at every choosing, for the one call it carries: where the character
      // may be loaded (characterSelection.py 749 to 750). It is listed apart (session.loadSlots, "N=5:<n>"), so that
      // the binds and the objects of the rest are what a test caused. Answered one place, as Tranquility's
      // recordings have it answered, unless a test says otherwise.
      if (service === "populationCap") {
        session.loadSlots.push({ params, carried: call === null ? null : call[0], args: call === null ? null : call[1] });
        const places = "populationCap.GetCharacterLoadSlot" in answers ? answers["populationCap.GetCharacterLoadSlot"] : { type: "dict", entries: [[30000142, "slot"]] };
        return { objectID: `N=5:${session.loadSlots.length}`, nodeID: 5, result: typeof places === "function" ? places(params, call) : places };
      }
      // Crimewatch's Monikers are made for one call each, and every choosing makes some. They are listed and
      // counted apart (session.crimewatch, "N=3:<n>"), so that the binds and the objects of the rest are what a
      // test caused. The call each carried is among `sent` with every other.
      if (service === "crimewatch") {
        session.crimewatchObjects += 1;
        const objectID = `N=${CRIMEWATCH_NODE}:${session.crimewatchObjects}`;
        const [method, args, kwargs] = call === null ? [null, null, null] : call;
        session.crimewatch.push({ objectID, params, method, args, kwargs });
        if (call === null) return { objectID, nodeID: CRIMEWATCH_NODE, result: null };
        session.sent.push(method);
        const answer = `bound:${method}` in answers ? answers[`bound:${method}`] : null;
        return { objectID, nodeID: CRIMEWATCH_NODE, result: await (typeof answer === "function" ? answer(args, kwargs, objectID) : answer) };
      }
      // The war registry's Moniker is the war service's own: bound at every choosing, and again where the pilot's
      // alliance or corporation is another's, and asked that owner's wars at each (war_cso.py 57 to 80, 98 to 106).
      // It is listed and counted apart (session.wars, "N=4:<n>"), and so is every call on one (session.warCalls,
      // in callBound), so that the binds, the objects and the bound calls of the rest are what a test caused.
      if (service === "warRegistry") {
        session.warRegistries += 1;
        const objectID = `N=${WAR_NODE}:${session.warRegistries}`;
        session.wars.push({ objectID, params, carried: call === null ? null : call[0] });
        return { objectID, nodeID: WAR_NODE, result: call === null ? null : await session.callBound(objectID, call[0], call[1], call[2]) };
      }
      session.binds.push({ service, params });
      session.carried.push(call === null ? null : call[0]);
      const answer = answers[`bind:${service}`];
      if (typeof answer === "function") return answer(params, call);
      const [nodeID, counted] = service === "corpRegistry" ? [REGISTRY_NODE, "registries"] : [1, "objects"];
      session[counted] += 1;
      const objectID = `N=${nodeID}:${session[counted]}`;
      return { objectID, nodeID, result: call === null ? null : await session.callBound(objectID, call[0], call[1], call[2]) };
    },
    /** A call on a bound object. The inventory managers hand back another bound object. */
    async callBound(objectID, method, args = [], kwargs = null) {
      if (session.closed) throw sessionError("CONNECTION_CLOSED");
      // A call on a war registry's object is listed apart (session.warCalls), and is among `sent` with every other.
      if (onWarRegistry({ objectID })) {
        session.warCalls.push({ objectID, method, args, kwargs });
        session.sent.push(method);
        const answer = `bound:${method}` in answers ? answers[`bound:${method}`] : null;
        return typeof answer === "function" ? answer(args, kwargs, objectID) : answer;
      }
      session.boundCalls.push({ objectID, method, args, kwargs });
      session.sent.push(method);
      const key = `bound:${method}`;
      if (key in answers) return typeof answers[key] === "function" ? answers[key](args, kwargs, objectID) : answers[key];
      if (method === "GetInventory" || method === "GetInventoryFromId") {
        session.objects += 1;
        const id = `N=1:${session.objects}`;
        const itemID = method === "GetInventory" ? (session.attributes.stationid ?? STATION) : args[0];
        session.inventorySelfRows.set(id, { type: "packedrow", fields: { itemID, typeID: method === "GetInventory" ? 52678 : itemID === SHIP ? 588 : 3297 } });
        return boundObject(id);
      }
      // Original invCache.List1145 lazily reads the hangar's own item after its first listing;
      // numeric containers keep their bind's ID and fetch the self row only when requested.
      if (method === "GetSelfInvItem") return session.inventorySelfRows.get(objectID) ?? { type: "packedrow", fields: { itemID: STATION, typeID: 52678 } };
      return null;
    },
    /** The server's clock as the session's last synchronising has it, in milliseconds: a test may move it on. */
    serverNowMs: serverNow,
    serverNow() { return session.serverNowMs; },
    binds: [],
    /** For each bind, in order: the method of the call it carried, or null for a bind that carried none. */
    carried: [],
    /** The nodes the session was told addresses live on: [service, bindParams, nodeID]. */
    nodes: [],
    setNodeOfAddress(service, bindParams, nodeID) { session.nodes.push([service, bindParams, nodeID]); },
    proxyCalls: [],
    boundCalls: [],
    inventorySelfRows: new Map(),
    /** The method of every call, by name, at the proxy node or on an object, in the order they were sent. */
    sent: [],
    objects: 0,
    registries: 0,
    /** The war registry's Monikers, each as it was bound: { objectID, params, carried }; and every call on one. */
    wars: [],
    warCalls: [],
    warRegistries: 0,
    /** Crimewatch's Monikers, each with the call it carried: { objectID, params, method, args, kwargs }. */
    crimewatch: [],
    crimewatchObjects: 0,
    onNotification(listener) { listeners.notification.add(listener); return () => listeners.notification.delete(listener); },
    onSessionChange(listener) { listeners.sessionChange.add(listener); return () => listeners.sessionChange.delete(listener); },
    onGridClock(listener) { listeners.gridClock.add(listener); return () => listeners.gridClock.delete(listener); },
    gridClock(event) { for (const listener of listeners.gridClock) listener(event); },
    onClose(listener) { listeners.close.add(listener); return () => listeners.close.delete(listener); },
    onClientCall(listener) { listeners.clientCall.add(listener); return () => listeners.clientCall.delete(listener); },
    clientCalls: null,
    /** The server calls one of the client's own services, as the session hands such a call on. */
    async ask(service, method, args = [], kwargs = null, timeoutSeconds = null) {
      const call = { service, method, args, kwargs, timeoutSeconds };
      const answer = await session.clientCalls(call);
      for (const listener of listeners.clientCall) listener({ ...call, answered: answer !== undefined, answer, error: null });
      return answer;
    },
    close() {
      if (session.closed) return;
      session.closed = true;
      for (const listener of listeners.close) listener(sessionError("CONNECTION_CLOSED"));
    },
    /** The server pushes a notification. */
    notify(method, args = [], service = null) {
      session.emitNotification({ service, method, idtype: service ? null : "charid", args, kwargs: null });
    },
    emitNotification(notification) {
      for (const listener of listeners.notification) listener(notification);
    },
    change(changes) {
      for (const listener of listeners.sessionChange) listener(changes, session.attributes);
    },
    /** The connection drops under the session. */
    drop() { session.close(); },
  };
  return session;
}

/** A transport with one stand-in session behind it, and that session. */
function build(sessionOptions = {}, pilotOptions = {}) {
  const made = [];
  const answers = {
    "charUnboundMgr.GetCharacterSelectionData": selectionData(),
    "charUnboundMgr.GetCharacterLockType": null,
    "dogmaIM.ShipGetInfo": shipInfo(),
    "bound:GetAllInfo": godmaOf(shipInfo(588, 237, SHIP, sessionOptions.inSpace ? SYSTEM : STATION)),
    ...(sessionOptions.answers || {}),
  };
  const pilots = createGamePortPilots({
    connect: async () => ({ transport: true }),
    createSession() {
      const session = fakeSession({ ...sessionOptions, answers });
      made.push(session);
      return session;
    },
    allowed: new Set([
      "station.GetGuests", "account.GetCashBalance", "corpRegistry.GetTitles", "dogmaIM.ShipGetInfo",
      "invbroker.GetInventory", "invbroker.GetInventoryFromId", "invbroker.MachoBindObject", "invbroker.List", "invbroker.Add", "invbroker.StackAll", "invbroker.ListByFlags", "invbroker.MultiAdd", "invbroker.GetCapacity",
      "ship.MachoBindObject", "ship.Undock", "ship.Board", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo",
      "agentMgr.MachoBindObject", "agentMgr.DoAction", "planetMgr.MachoBindObject", "charMgr.MachoBindObject",
      "reprocessingSvc.MachoBindObject", "fleetObjectHandler.MachoBindObject", "fleetObjectHandler.CreateFleet",
      "entity.MachoBindObject", "beyonce.MachoBindObject", "beyonce.CmdStop", "scanMgr.GetSystemScanMgr",
    ]),
    sleep: async () => {},
    selectSettleMs: 200,
    releaseSettleMs: 300,
    // The price table a client's cfg asks for two seconds after a login is asked for by the tests of it alone:
    // a timer of this machine's going off in a test of something else would put a call among that test's.
    averagePricesAfterMs: null,
    // The war service's thread asks for its owner's wars again twelve hours after an asking
    // (war_cso.CheckForStartOrEndOfWar): a timer that a test of something else neither waits on nor counts.
    warsAgainAfterMs: null,
    ...pilotOptions,
  });
  // Every choosing binds the corporation's registry and asks it its three. That bind and those calls are taken
  // out of the session's lists and kept as its `registryAtChoosing`, so that the lists hold what a test caused
  // and the choosing's other binds, as they did before the choosing bound a registry.
  const select = pilots.selectCharacter;
  pilots.selectCharacter = async (...given) => {
    const outcome = await select(...given);
    const session = made[made.length - 1];
    // Empties the list, puts back what is not `taken`, and answers what is.
    const take = (list, taken) => list.splice(0, list.length).reduce((aside, item, index) => { (taken(item, index) ? aside : list).push(item); return aside; }, []);
    // (Every choosing binds the war registry too, and asks it its owner's wars: the stand-in lists those apart
    // from the first, as session.wars and session.warCalls.)
    const ofRegistry = session.binds.map((bind) => bind.service === "corpRegistry");
    session.registryAtChoosing = {
      carried: take(session.carried, (method, index) => ofRegistry[index]),
      binds: take(session.binds, (bind, index) => ofRegistry[index]),
      boundCalls: take(session.boundCalls, onRegistry),
    };
    return outcome;
  };
  return { pilots, made, get session() { return made[made.length - 1]; } };
}

async function selected(sessionOptions, pilotOptions) {
  const built = build(sessionOptions, pilotOptions);
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  return { ...built, session: built.session, outcome, handle: outcome.bridgeSessionID };
}

test("fighter orders keep tube flags and squadron IDs distinct and use confirmed service calls", async () => {
  const { isBridgeWritePair, isPageWritePair } = require("../src/bridgeCallPolicy");
  const listOf = (...items) => ({ type: "list", items });
  const orders = [
    ["LoadFightersToTube", [1990000400, 159], [[159, 1990000400], [1.1, 159], [1, 158], [1, 164]]],
    ["UnloadTubeToFighterBay", [163], [[158], [164], [159, 160], ["159"]]],
    ["LaunchFightersFromTubes", [listOf(159, 161)], [[[159]], [listOf()], [listOf(164)], [listOf(159, 159)]]],
    ["RecallFightersToTubes", [listOf(1990000400)], [[[1990000400]], [listOf(false)], [listOf(1, 2, 3, 4, 5, 6)]]],
    ["CmdActivateAbilitySlots", [listOf(1990000400), 1], [[listOf(), 0], [listOf(12), -1], [listOf(12), 3], [listOf(12), 0, null]]],
    ["CmdActivateAbilitySlots", [listOf(1990000400), 0, 121], [[listOf(12), 0, 0], [listOf(12, 12), 2, 11]]],
    ["CmdActivateAbilitySlots", [listOf(1990000400), 2, [1.1, 2.5, -3.5]], [[listOf(12), 2, [1, 2]], [listOf(12), 2, [1, NaN, 2]]]],
    ["CmdDeactivateAbilitySlots", [listOf(1990000400), 2], [[listOf(12), 0, 11], [listOf(12), 0.5]]],
    ["CmdAbandonFighter", [1990000400], [[], [0], [1.2], [1, 2], [listOf(1990000400)]]],
    ["CmdScoopAbandonedFighterFromSpace", [1990000400, 158], [[1], [1, 164], [0, 155], [1, 5, 11], [1, "158"]]],
    ["CmdScoopAbandonedFighterFromSpace", [1990000400, 155], [[1, 159]]],
    ["CmdScoopAbandonedFighterFromSpace", [1990000400, 5], [[listOf(1), 5]]],
    ["ExecuteMovementCommandOnFighters", [listOf(1990000400), "ORBIT", SHIP, 1500],
      [[listOf(12), "STOP", 12], [listOf(12), "FOLLOW", SHIP, -1], [listOf(12), "GOTO_POINT", [0, 1]], [listOf(12), "unknown"]]],
  ];
  const answers = Object.fromEntries(orders.map(([method]) => ["fighterMgr." + method, true]));
  const { pilots, session, handle } = await selected({ answers }, { allowed: new Set(Object.keys(answers)) });
  for (const [method, args, invalid] of orders) {
    assert.ok(isBridgeWritePair("fighterMgr", method));
    assert.ok(isPageWritePair("fighterMgr", method));
    const call = (a, kw = null) => pilots.callMethod("fighterMgr", method, a, kw, FIELDS, handle);
    for (const bad of [[], ...invalid]) await assert.rejects(call(bad), { code: "CALL_INVALID" });
    await assert.rejects(call(args, { extra: true }), { code: "CALL_INVALID" });
    assert.equal((await call(args)).result, true);
  }
  assert.deepEqual(session.calls.filter(c => c.service === "fighterMgr"), [
    { service: "fighterMgr", method: "GetFightersForShip", args: [], kwargs: null },
    ...orders.map(([method, args]) => ({ service: "fighterMgr", method, args, kwargs: null })),
  ]);
});

test("tactical mode is a confirmed write on the active ship, by service name with two numbers", async () => {
  const pair = "shipStanceMgr.SetShipStance";
  const { isBridgeWritePair, isPageWritePair } = require("../src/bridgeCallPolicy");
  const { GAME_PORT_ONLY_CALLS } = require("../src/gamePort/retailCalls");
  assert.ok(GAME_PORT_ONLY_CALLS.includes(pair));
  assert.ok(isBridgeWritePair("shipStanceMgr", "SetShipStance"));
  assert.ok(isPageWritePair("shipStanceMgr", "SetShipStance"));
  const { pilots, session, handle } = await selected({ answers: { [pair]: 2 } }, { allowed: new Set([pair]) });
  const call = (args, kwargs = null) => pilots.callMethod("shipStanceMgr", "SetShipStance", args, kwargs, FIELDS, handle);
  for (const args of [[SHIP + 1, 1], [SHIP, 0], [SHIP, 4], [SHIP, true], [SHIP, "1"], [SHIP], [SHIP, 2, 3]]) {
    await assert.rejects(call(args), { code: "CALL_INVALID" });
  }
  await assert.rejects(call([SHIP, 1], { force: true }), { code: "CALL_INVALID" });
  assert.equal((await call([SHIP, 3])).result, 2);
  assert.deepEqual(session.calls.filter(c => c.service === "shipStanceMgr"),
    [{ service: "shipStanceMgr", method: "SetShipStance", args: [SHIP, 3], kwargs: null }]);
});

const rejects = (promise, code, message) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof GamePortPilotError, `a GamePortPilotError, not ${error && error.stack}`);
  assert.equal(error.code, code);
  if (message) assert.match(error.message, message);
  return true;
});

// ── the shape ────────────────────────────────────────────────────────────────

test("it is a transport: the pilot's nine functions, all of them", () => {
  const { pilots } = build();
  for (const name of Object.keys(PILOT_FUNCTIONS)) assert.equal(typeof pilots[name], "function", name);
});

// ── select ───────────────────────────────────────────────────────────────────

test("securityMgr's indexed rows and live notices share one character's modified security levels", async () => {
  const row = (id, value, key = id) => [key, { type: "packedrow", columns: [["solarSystemID", 3], ["security", 5], ["modifiedSecurity", 5]],
    values: [id, 0.82, value] }];
  const result = { type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CIndexedRowset" }]],
    list: [], dict: [row(30002187, 0.24), row(30003491n, 0.02), row(30000142, 0), row(30000143, -0.3), row(30000143, 1, 30000144),
      row(30000145, NaN), row(30000146, "0.2"), [30000147, null]] };
  const { pilots, session, handle } = await selected({ answers: { "securityMgr.get_modified_systems": result } });
  const read = async () => (await pilots.readFlightStatus(handle, FIELDS)).flight.modifiedSecurity;
  assert.deepEqual(await read(), [[30002187, 0.24], [30003491, 0.05], [30000142, 0], [30000143, -0.3]]);
  session.notify("OnSecurityModified", [30002187n, 0.1, 0.35]);
  session.notify("OnSecurityModified", [30000148, -0.63, 0.004]);
  session.notify("OnSecurityModified", [30003491, 0, Infinity]);
  assert.deepEqual(await read(), [[30002187, 0.35], [30003491, 0.05], [30000142, 0], [30000143, -0.3], [30000148, 0.05]]);
  assert.equal(session.calls.filter(c => c.service === "securityMgr" && c.method === "get_modified_systems").length, 1);
  const other = await selected();
  assert.equal((await other.pilots.readFlightStatus(other.handle, FIELDS)).flight.modifiedSecurity, undefined);
});

test("a security change delivered during selection takes precedence over the older startup row", async () => {
  const built = build({ answers: { "securityMgr.get_modified_systems": () => {
    built.session.notify("OnSecurityModified", [30002187, -0.3, 0.42]);
    return { type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CIndexedRowset" }]],
      list: [], dict: [[30002187, { type: "packedrow", fields: { solarSystemID: 30002187, modifiedSecurity: 0.72 } }]] };
  } } });
  const { bridgeSessionID } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { flight } = await built.pilots.readFlightStatus(bridgeSessionID, FIELDS);
  assert.deepEqual(flight.modifiedSecurity, [[30002187, 0.42]]);
});

test("select logs in as the account and makes the retail client's three calls, in order", async () => {
  const { session, outcome, pilots } = await selected();
  assert.deepEqual(session.logins, [["test", ""]]);
  assert.deepEqual(session.calls.map((call) => `${call.service}.${call.method}`), [
    "charUnboundMgr.GetCharacterSelectionData",
    "charUnboundMgr.GetCharacterLockType",
    "charUnboundMgr.SelectCharacterID",
    // The character is chosen: its standings are read, as the client's standing service reads them then.
    "standingMgr.GetNPCNPCStandings",
    "standingMgr.GetCharStandings",
    // And the season it may play, which the client's season service asks once for a character on the session
    // (seasons/client/seasonservice.py 64 to 82, 268 to 279). The stand-in answers none, and no progress is asked.
    "seasonManager.get_season_data_for_character",
    // And its skill handler is asked for, as the client's skill service asks. This stand-in answers none, so nothing is asked of one.
    "skillMgr2.GetMySkillHandler",
    // And the solar systems whose security is other than the map's, which the client's security service asks once
    // as its session first has a solar system (security/client/securitySvc.py 39 to 48).
    "securityMgr.get_modified_systems",
    // And its agents' journal, as the client's journal service asks for it.
    "agentMgr.GetMyJournalDetails",
    // And what it has completed of the client's achievements, which the client's achievement service asks once, as
    // a character comes onto its session (achievements/client/achievementSvc.py 128 to 134, 182 to 188).
    "monolithTaskTrackerMgr.GetCompletedAchievementsAndClientEventCount",
    // And the fighters of the ship it is in, as the client's ship fighter state asks at any change of the session's
    // ship: the choosing is one. In the client's own login it comes after the journal and before the bookmarks.
    "fighterMgr.GetFightersForShip",
    // And its bookmarks, with the folders it knows, as the client's bookmark service asks for them.
    "accessGroupBookmarkMgr.GetMyActiveBookmarks",
    // And whether it has done Project Discovery's tutorial, which that project's client service asks at a change of
    // the session's character (projectdiscovery/client/projects/covid/service.py 22 to 30).
    "ProjectDiscovery.initialize_tutorial_status",
    // And the logon is told to the milestone manager, as the client's milestone service tells it at every change
    // of the session's character (milestones/client/milestoneSvc.py 20 to 23).
    "milestoneMgr.ProcessCharacterLogon",
    // And how many non-diminishing skill injections it has left, which the client's service for them asks as a
    // character comes onto the session (nonDiminishingInjectionService.py 23 to 25, 49 to 51).
    "nonDiminishingInjectionMgr.GetAvailableNonDiminishingInjections",
    // And the settings the client keeps at the server for the character, which its character settings service
    // asks once, when something first wants one (characterSettingsSvc.py 31 to 34).
    "charMgr.GetCharacterSettings",
    // And its jump timers, which the client's crimewatch service asks once, by the service's name, for its timer
    // panel as that is made (crimewatchSvc.py 605 to 608, crimewatchTimers.py 335 and 355).
    "jumpTimers.GetTimers",
    // And whether it may play the tutorial, which the client asks once for a character, of the character alone
    // (operations/common/util.py 93 to 101; operations/client/util.py 12 to 13).
    "operationsManager.can_character_play_the_tutorial",
    // And its contacts and who of them is online, as the client's address book asks. (Its corporation's contacts
    // are asked of the registry, and not at all of an NPC corporation, which the stand-in pilot's is.)
    "charMgr.GetContactList",
    "onlineStatus.GetInitialState",
    // And, chosen in a station, what the client's lobby asks as it comes up: the offices its corporation rents,
    // the station's own item and its guests, and the map's stations.
    "officeManager.GetMyCorporationsOffices",
    "stationSvc.GetStationItemBits",
    "station.GetGuests",
    "map.GetStationInfo",
    // And what the account may redeem, which the client's redeem service fetches as the neocom is set up
    // (redeemsvc.py 37 to 46, 63 to 65).
    "userSvc.GetRedeemTokens",
    // And whether Project Discovery is enabled, which its client service asks once, for the neocom's button
    // (projectdiscovery/client/baseservice.py 39 to 42; btnDataNode.py 485).
    "ProjectDiscovery.is_enabled",
    // And all its notifications, as the client's notification window asks for them.
    "notificationMgr.GetAllNotifications",
    // And the table of agents, as the client's agents service asks for it. The choosing does not wait on that one.
    "agentMgr.GetAgents",
  ]);
  assert.deepEqual(session.calls.slice(3).map((call) => `${call.service}.${call.method}`), CHOSEN_ASKS);
  assert.deepEqual(session.calls[0].args, []);
  assert.deepEqual(session.calls[1].args, [PILOT]);
  assert.deepEqual(session.calls[2].args, [PILOT, null, true]);
  assert.ok(outcome.bridgeSessionID.startsWith(GAME_PORT_HANDLE_PREFIX));
  assert.equal(outcome.bridgeSessionID.length, GAME_PORT_HANDLE_PREFIX.length + 32);
  assert.equal(pilots.size, 1);
});

test("select answers as the gateway's does: the call, the session echo, and what the server pushed", async () => {
  const { outcome } = await selected();
  assert.equal(outcome.service, "charUnboundMgr");
  assert.equal(outcome.method, "SelectCharacterID");
  assert.equal(outcome.result, null);
  assert.deepEqual(outcome.session, {
    userid: ACCOUNT,
    characterID: PILOT,
    characterName: "Test Pilot",
    stationID: STATION,
    structureID: null,
    solarSystemID: SYSTEM,
    corporationID: 1000044,
    // session.allianceid, none for a corporation in none, and session.corprole as its digits, nought for no roles.
    allianceID: null,
    corpRole: "0",
    role: "0",
    raceID: null,
    warFactionID: null,
    corpAccountKey: null,
    shipID: SHIP,
  });
  // The character's session change, and not the account's from the login before it. It is the session's
  // first event, and says so: its cursor is the one its frame on the stream has.
  assert.equal(outcome.notifications.length, 1);
  const { cursor, ...change } = outcome.notifications[0];
  assert.deepEqual(change, {
    kind: "sessionchange", service: null, method: "OnSessionChanged",
    args: [{ charid: [null, PILOT], corpid: [null, 1000044], shipid: [null, SHIP], stationid: [null, STATION] }], kwargs: null,
  });
  assert.equal(cursor.sequence, 1);
  assert.equal(typeof cursor.epoch === "string" && cursor.epoch.length > 0, true);
});

test("select is refused, and the connection closed, when the server's account is not the BFF's", async () => {
  const built = build({ userid: 9 });
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /different account/);
  assert.equal(built.session.closed, true);
  assert.deepEqual(built.session.calls, [], "nothing was asked of the wrong account");
  assert.equal(built.pilots.size, 0);
});

test("select refuses a character that is not on the account, before asking for it", async () => {
  const built = build({ answers: { "charUnboundMgr.GetCharacterSelectionData": selectionData([characterRow({ characterID: 140000099 })]) } });
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "CALL_REFUSED", /not on this account/);
  assert.equal(built.session.calls.some((call) => call.method === "SelectCharacterID"), false);
  assert.equal(built.session.closed, true);
});

/**
 * Pilot options under which each pilot's ballpark ticks only when the test
 * says so, and whatever goes wrong in a park's own time is kept.
 */
function handTicked() {
  const parks = [];
  const errors = [];
  return {
    parks,
    errors,
    options: {
      createSpace(options) {
        // The park's clock moves only when the test says so: tick() moves it on a second and shows it to the park, which then takes one step.
        const made = { tick: null, stopped: false, sim: 1_000_000 };
        made.space = createPilotSpace({
          ...options,
          simTime: () => made.sim,
          startTicking: (frame) => { made.tick = () => { made.sim += 1000; frame(); }; return made; },
          stopTicking: () => { made.stopped = true; },
        });
        parks.push(made);
        return made.space;
      },
      onSpaceError: (error, what) => errors.push([what, error.message]),
    },
  };
}
const IN_SPACE = { inSpace: true, answers: { "charUnboundMgr.GetCharacterSelectionData": selectionData([characterRow({ stationID: null })]) } };
const WHOSE = { userid: ACCOUNT };
/** The first updates of a real undock, as the session hands them on. */
const recordedUpdates = recordedNotifications(undockRecording).filter((notification) => notification.method === "DoDestinyUpdate");

test("point and slash module orders keep real offsets on the named superWeaponMgr service", async () => {
  const service = "superWeaponMgr", point = "ActivateSinglePointTargetedModule", slash = "ActivateSlashModule";
  const id = 1990000401, raw = [-6402, 2.5, 0], end = [123.25, 0, -25000];
  const real = value => ({ type: "real", value });
  const answers = { ...IN_SPACE.answers, [service + "." + point]: 1, [service + "." + slash]: null };
  const { pilots, handle, session } = await selected({ ...IN_SPACE, answers },
    { ...handTicked().options, allowed: require("../src/gamePort/callPolicy").pilotCallSet() });
  const call = (method, args, kw = null) => pilots.callMethod(service, method, args, kw, FIELDS, handle);
  assert.equal((await call(point, [id, 6513, raw])).result, 1);
  assert.equal((await call(slash, [id, raw, end])).result, null);
  const invalid = [
    [point, [id, 6513, raw], { target: 42 }], [point, [id, 6513, raw, null]], [point, [0, 6513, raw]],
    [point, [id, "6513", raw]], [point, [id, 6201, raw]], [point, [id, 6513, []]],
    [point, [id, 6513, [3, 5, Infinity]]], [point, [id, 6513, { type: "list", items: raw }]],
    [slash, [id, 6201, end]], [slash, [id, raw, null]], [slash, [id, raw, end, 0]],
    [slash, [id, raw, [1, "0", -2]]], [slash, [id, raw, end], { effect: 6201 }],
  ];
  for (const [method, args, kw] of invalid) await assert.rejects(call(method, args, kw), { code: "CALL_INVALID" });
  session.attributes.shipid = null;
  await assert.rejects(call(point, [id, 6513, raw]), { code: "CALL_INVALID" });
  const offset = [real(-6402), 2.5, real(0)];
  assert.deepEqual(session.calls.filter(c => c.service === service), [
    { service, method: point, args: [id, 6513, offset], kwargs: null },
    { service, method: slash, args: [id, offset, [123.25, real(0), real(-25000)]], kwargs: null },
  ]);
});

test("fighter destination components with whole values go as reals like the fighter ability point", async () => {
  const service = "fighterMgr", method = "ExecuteMovementCommandOnFighters";
  const { pilots, handle, session } = await selected({ ...IN_SPACE, answers: { ...IN_SPACE.answers, [service + "." + method]: true } },
    { ...handTicked().options, allowed: require("../src/gamePort/callPolicy").pilotCallSet() });
  const ids = { type: "list", items: [1990000400] };
  await pilots.callMethod(service, method, [ids, "GOTO_POINT", [0, -12.5, 4625]], null, FIELDS, handle);
  assert.deepEqual(session.calls.find(c => c.service === service && c.method === method).args,
    [ids, "GOTO_POINT", [{ type: "real", value: 0 }, -12.5, { type: "real", value: 4625 }]]);
});

test("the held pocket timer follows one content ID across room changes and clears on finish or departure", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session, pilots } = built;
  const id = Buffer.from("pocket-e");
  const end = 134008860000000000n;
  const enter = index => session.notify("OnAbyssalLocationEntered", [{ type: "dict", entries: [
    [Buffer.from("content_id"), id], [Buffer.from("location_id"), index],
  ] }]);
  const timer = () => pilots.pocketTimer(WHOSE, bridgeSessionID);
  const room = () => pilots.pocketRoom(WHOSE, bridgeSessionID);
  enter(1);
  session.notify("OnAddExpiryDurationForAbyssalContent", [end]);
  assert.deepEqual(timer(), { type: "long", value: String(end) });
  assert.equal(pilots.pocketTimerType(WHOSE, bridgeSessionID), 11);
  session.notify("OnAbyssalLocationExited");
  enter(2);
  assert.deepEqual(room().entries, [["content_id", "pocket-e"], ["location_id", 2]]);
  session.notify("OnAbyssalContentFinished", [Buffer.from("old"), 11]);
  assert.deepEqual(timer(), { type: "long", value: String(end) });
  session.notify("OnAbyssalContentFinished", [id, 11]);
  assert.equal(timer(), null);
  assert.equal(room(), null);
  session.notify("OnAddExpiryDurationForVoidSpaceContent", [end]);
  assert.equal(pilots.pocketTimerType(WHOSE, bridgeSessionID), 16);
  session.change({ solarsystemid2: [34000001, SYSTEM] });
  assert.equal(timer(), null);
  assert.equal(room(), null);
});

test("a pilot left in space is selected in space and given a ballpark as the client makes one", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  assert.deepEqual([outcome.session.stationID, outcome.session.solarSystemID], [null, SYSTEM]);
  // michelle.AddBallpark: the formations are asked for, the park starts to tick, and the ballpark is bound for the system.
  const first = await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, outcome.bridgeSessionID);
  // In space there is no lobby, and none of its four reads.
  assert.deepEqual(session.calls.map((call) => `${call.service}.${call.method}`), [
    "charUnboundMgr.GetCharacterSelectionData", "charUnboundMgr.GetCharacterLockType", "charUnboundMgr.SelectCharacterID",
    ...CHOSEN_ASKS.filter((pair) => !CHOSEN_LOBBY.includes(pair.split(".")[1])), "beyonce.GetFormations",
  ]);
  assert.deepEqual(session.binds, [{ service: "beyonce", params: SYSTEM }]);
  assert.deepEqual([hand.parks.length, typeof hand.parks[0].tick, hand.parks[0].stopped], [1, "function", false]);
  // What the BFF binds is the park's own remote ballpark, the one object everything is asked of: no second bind.
  const second = await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, outcome.bridgeSessionID);
  await built.pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, outcome.bridgeSessionID, first.boundHandle);
  await built.pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, outcome.bridgeSessionID, second.boundHandle);
  assert.equal(session.binds.length, 1);
  assert.deepEqual(session.boundCalls.map((call) => [call.objectID, call.method]), [["N=1:1", "CmdStop"], ["N=1:1", "CmdStop"]]);
  assert.deepEqual(hand.errors, []);
});

test("a fleet's target tag asked of beyonce by its name is made on the ballpark's own object, as the client's menu makes it; docked, there is no ballpark and nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdFleetTagTarget", "beyonce.CmdStop"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  session.attributes.fleetid = 654500010000;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdFleetTagTarget");
  // menusvc.TagItem (2822): bp = michelle.GetRemotePark(), and bp.CmdFleetTagTarget(itemID, tag).
  const tagged = await built.pilots.callMethod("beyonce", "CmdFleetTagTarget", [9001, "A"], null, WHOSE, handle);
  assert.deepEqual([tagged.service, tagged.method, tagged.result], ["beyonce", "CmdFleetTagTarget", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdFleetTagTarget", args: [9001, "A"], kwargs: null });
  await built.pilots.callMethod("beyonce", "CmdFleetTagTarget", [9001, null], null, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdFleetTagTarget", args: [9001, null], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdFleetTagTarget"), false, "nothing was asked of the service by name");
  // The one ballpark, bound once: the object a route's handle is for is the same one.
  const { boundHandle } = await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  await built.pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, handle, boundHandle);
  assert.deepEqual([session.binds, session.boundCalls.at(-1).objectID], [[{ service: "beyonce", params: SYSTEM }], "N=1:1"]);
  assert.deepEqual(row().statuses, { same: 2 });
  // A tag that is none of the client's goes as it came, and is counted as not the client's.
  await built.pilots.callMethod("beyonce", "CmdFleetTagTarget", [9001, "primary"], null, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1).args, [9001, "primary"]);
  assert.deepEqual(row().statuses, { same: 2, differs: 1 });
  assert.deepEqual(hand.errors, []);

  // Docked: TagItem finds no park and does nothing. Asked all the same, the call is refused here and not sent.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdFleetTagTarget", [9001, "A"], null, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdFleetTagTarget"), false, "and what was not sent is not counted");
});

test("a drone order asked of entity by its name is made as the client makes it: on a Moniker of its own for the system, which binds carrying the order", async () => {
  const hand = handTicked();
  const allowed = new Set(["entity.CmdSalvage", "entity.CmdEngage", "entity.CmdReturnBay"]);
  const none = { type: "dict", entries: [] };
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:CmdSalvage": none, "bound:CmdEngage": none, "bound:CmdReturnBay": none } }, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const listOf = (...items) => ({ type: "list", items });
  const orders = () => session.binds.map((bind, at) => [bind.service, bind.params, session.carried[at]]).filter(([service]) => service === "entity");
  const sentLast = () => { const { method, args, kwargs } = session.boundCalls.at(-1); return { method, args, kwargs }; };
  const row = (pair) => built.pilots.callLedger().find((each) => each.pair === pair);
  // droneFunctions.Salvage (157 to 161): eveMoniker.GetEntityAccess().CmdSalvage(droneIDs, targetID), the target None
  // where nothing is targeted. The Moniker is made for the call and binds carrying it.
  const salvaged = await built.pilots.callMethod("entity", "CmdSalvage", [[11, 12], null], null, WHOSE, handle);
  assert.deepEqual([salvaged.service, salvaged.method, salvaged.result], ["entity", "CmdSalvage", none]);
  assert.deepEqual(orders(), [["entity", SYSTEM, "CmdSalvage"]]);
  assert.deepEqual(sentLast(), { method: "CmdSalvage", args: [listOf(11, 12), null], kwargs: null });
  // Nought for the wreck, as the BFF's route says "any", is the client's None.
  await built.pilots.callMethod("entity", "CmdSalvage", [[11], 0], null, WHOSE, handle);
  assert.deepEqual(sentLast(), { method: "CmdSalvage", args: [listOf(11), null], kwargs: null });
  // The orders the routes ask by name go the same way: 61 are recorded on Tranquility, each riding its own bind.
  await built.pilots.callMethod("entity", "CmdEngage", [[11, 12], 9001], null, WHOSE, handle);
  assert.deepEqual(sentLast(), { method: "CmdEngage", args: [listOf(11, 12), 9001], kwargs: null });
  await built.pilots.callMethod("entity", "CmdReturnBay", [[11]], null, WHOSE, handle);
  assert.deepEqual(sentLast(), { method: "CmdReturnBay", args: [listOf(11)], kwargs: null });
  assert.deepEqual(orders(), [["entity", SYSTEM, "CmdSalvage"], ["entity", SYSTEM, "CmdSalvage"], ["entity", SYSTEM, "CmdEngage"], ["entity", SYSTEM, "CmdReturnBay"]], "each on a Moniker of its own, none kept");
  assert.equal(session.calls.some((call) => call.service === "entity"), false, "nothing was asked of the service by name");
  assert.deepEqual([row("entity.CmdSalvage").statuses, row("entity.CmdEngage").statuses, row("entity.CmdReturnBay").statuses], [{ reshaped: 2 }, { reshaped: 1 }, { reshaped: 1 }]);
  assert.deepEqual(hand.errors, []);

  // Docked, the client cannot make the Moniker and orders no drone. Asked all the same, it goes by name as given.
  const docked = await selected({}, { allowed });
  await docked.pilots.callMethod("entity", "CmdSalvage", [[11], 0], null, WHOSE, docked.handle);
  const last = docked.session.calls.at(-1);
  assert.deepEqual([last.service, last.method, last.args], ["entity", "CmdSalvage", [[11], 0]]);
  assert.equal(docked.session.binds.some((bind) => bind.service === "entity"), false);
  assert.deepEqual(docked.pilots.callLedger().find((each) => each.pair === "entity.CmdSalvage").statuses, { "web-only": 1 });
});

test("a replacement park clears standing HUD effects before replaying our tether", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  const park = hand.parks[0].space.park;
  const beam = (ship, guid) => park.onEvent("OnSpecialFX",
    [ship, null, null, STATION, null, Buffer.from(guid), false, true, true, -1, null, null, 0, new Map()]);
  beam(SHIP, "effects.TetheringRepair");
  park.onBallClear();
  beam(SHIP + 1, "effects.Tethering");
  beam(SHIP, "effects.Tethering");
  const { notifications } = await built.pilots.readSpaceSnapshot(handle);
  assert.deepEqual(notifications.map(n => [n.method, n.args[5]]), [
    ["OnSpecialFX", "effects.TetheringRepair"], ["DoBallClear", undefined], ["OnSpecialFX", "effects.Tethering"],
  ]);
});

test("the park carries Breacher Pod sets and clears in order for our ship and other targets", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  const report = (...args) => hand.parks[0].space.park.onEvent("OnDotVictimUpdated", args);
  const set = (...items) => ({ type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items }]], list: [], dict: [] });
  const row = { type: "objectex2", header: [[{ type: "token", value: "dotWeapons.common.dotAppInfo.DotApplicationInfo" }],
    { type: "dict", entries: [["_attackerID", PILOT], ["_expiryTime", 134420000000000000n]] }], list: [], dict: [] };
  report(null, set());
  report(SHIP);
  report(SHIP, set());
  report(912, set(row));
  report(912, set());
  const { notifications } = await built.pilots.readSpaceSnapshot(handle);
  assert.deepEqual(notifications.map(n => [n.method, n.args[0]]), [SHIP, 912, 912].map(id => ["OnDotVictimUpdated", id]));
  const carried = notifications[1].args[1].header[1][0].items[0];
  assert.deepEqual(carried.header[1].entries[1], ["_expiryTime", { type: "long", value: "134420000000000000" }]);
  assert.deepEqual(notifications[2].args[1], set());
});

test("the space snapshot and the flight status are read from the pilot's own ballpark", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  // Before the server's state has come: in space, and nothing known of it.
  const empty = await built.pilots.readSpaceSnapshot(handle);
  assert.deepEqual([empty.space.inSpace, empty.space.entities, empty.space.ship, empty.space.shipID], [true, [], null, SHIP]);
  assert.deepEqual([(await built.pilots.readFlightStatus(handle)).flight.shipMode], [null]);

  // The server's first updates arrive, and the park ticks.
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const { space, notifications } = await built.pilots.readSpaceSnapshot(handle);
  assert.deepEqual([space.inSpace, space.solarSystemID, space.shipID, space.entities.length], [true, SYSTEM, SHIP, 76]);
  assert.deepEqual(notifications.map(({ method, args }) => [method, args]),
    [["DoBallClear", []], ["OnDbuffUpdated", [SHIP, { type: "list", items: [] }]]], "only the grid reset and the ship's buff reset reach the page, never raw grid updates");
  const own = space.entities.find((row) => row.isSelf);
  assert.deepEqual([own.itemID, own.kind, own.typeID, own.name, own.characterID, own.mode, own.maxVelocity], [SHIP, "ship", 588, "Reaper", PILOT, "GOTO", 341]);
  assert.deepEqual([space.ship.itemID, space.ship.mode, space.ship.position, space.ship.velocity], [SHIP, "GOTO", own.position, own.velocity]);
  const station = space.entities.find((row) => row.itemID === STATION);
  assert.deepEqual([station.kind, station.groupID, station.categoryID, station.isSelf], ["station", 15, 3, false]);
  assert.equal(space.sampledAtMs % 1000, 0, "the park's tick, in milliseconds");
  const { flight } = await built.pilots.readFlightStatus(handle);
  assert.deepEqual([flight.inSpace, flight.docked, flight.shipMode, flight.shipSpeedFraction, flight.solarSystemID], [true, false, "GOTO", 1, SYSTEM]);

  // The park steps itself: a tick later the ship has moved a tick's travel, and the rest of the grid has arrived.
  hand.parks[0].tick();
  hand.parks[0].tick();
  const later = (await built.pilots.readSpaceSnapshot(handle)).space;
  assert.equal(later.entities.length, 95);
  const moved = Math.hypot(later.ship.position.x - space.ship.position.x, later.ship.position.y - space.ship.position.y, later.ship.position.z - space.ship.position.z);
  assert.ok(Math.abs(moved - 2 * 341) < 1e-3, `${moved} m in two ticks`);
  assert.equal(later.sampledAtMs - space.sampledAtMs, 2000);
  // The scanner in space answers too: this ship has no launcher that godma was told of, and no probes are out.
  assert.deepEqual((await built.pilots.readScannerState(handle)).scanner, { inSpace: true, solarSystemID: SYSTEM, shipID: SHIP, maxActiveProbes: 8, launcher: null, probes: [], scanning: false });
  assert.deepEqual(hand.errors, []);
});

test("in space, in another ship, the scene's own ship is that ship: the client makes it its ballpark's ego itself, and the server sends no state for it", async () => {
  // gameui._HandleSessionChangeInSpace (620 to 630). The recording of a pilot killed to its capsule has no SetState.
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const before = (await built.pilots.readSpaceSnapshot(handle)).space;
  assert.deepEqual([before.ship.itemID, before.entities.filter((row) => row.isSelf).map((row) => row.itemID)], [SHIP, [SHIP]]);
  // Another ball of this grid, for the ship the pilot is now in.
  const other = before.entities.find((row) => !row.isSelf && row.kind === "ship") ?? before.entities.find((row) => !row.isSelf);
  const shipIs = (shipID, from) => { built.session.attributes.shipid = shipID; built.session.change({ shipid: [from, shipID] }); };
  /** What the dogma location was asked to clear: gameui 621 starts target.ClearTargets, which is its ClearTargets() (targetMgr.py 1419). */
  const cleared = () => built.session.boundCalls.filter((call) => call.method === "ClearTargets").map((call) => [call.args, call.kwargs]);
  const settle = async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  assert.deepEqual(cleared(), []);
  shipIs(other.itemID, SHIP);
  await settle();
  // The client asks its dogma location to clear every lock, with nothing sent, once. Both of Tranquility's
  // recordings of a change of ship in space have it within a third of a second of the session's change.
  assert.deepEqual(cleared(), [[[], null]]);
  assert.deepEqual(built.pilots.callLedger().find((row) => row.pair === "dogmaIM.ClearTargets").statuses, { same: 1 });
  const after = (await built.pilots.readSpaceSnapshot(handle)).space;
  assert.deepEqual([after.shipID, after.ship.itemID, after.entities.filter((row) => row.isSelf).map((row) => row.itemID)], [other.itemID, other.itemID, [other.itemID]]);
  assert.equal(after.entities.length, before.entities.length, "the same park: nothing was asked for again");
  // A ship whose ball has not come: the ego waits for it, and is the old one meanwhile, as the client's is.
  shipIs(987654321, other.itemID);
  await settle();
  assert.equal(cleared().length, 2, "at each change of ship in space, whether its ball has come or not");
  const waiting = (await built.pilots.readSpaceSnapshot(handle)).space;
  assert.deepEqual([waiting.shipID, waiting.ship.itemID, hand.parks[0].space.park.wannaBeEgo], [987654321, other.itemID, 987654321]);
  // No ship at all (the session's ship let go): nothing is changed, and nothing waited for anew.
  built.session.attributes.shipid = null;
  built.session.change({ shipid: [987654321, null] });
  await settle();
  assert.deepEqual([hand.parks[0].space.park.ego, hand.parks[0].space.park.wannaBeEgo], [other.itemID, 987654321]);
  assert.equal(cleared().length, 2, "and not for no ship");
  // A change that is not the ship's asks nothing either.
  built.session.attributes.fleetid = 77;
  built.session.change({ fleetid: [null, 77] });
  await settle();
  assert.equal(cleared().length, 2);
  assert.deepEqual(hand.errors, []);
});

test("a change of ship that comes with a change of system is the new ballpark's own state to say: the old one is told nothing", async () => {
  // gameui._HandleSessionChangeInSpace: `if 'solarsystemid' in change` is the first arm, and the ship's is its elif.
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const other = (await built.pilots.readSpaceSnapshot(handle)).space.entities.find((row) => !row.isSelf);
  const old = hand.parks[0].space.park;
  Object.assign(built.session.attributes, { shipid: other.itemID, solarsystemid: SYSTEM + 1, solarsystemid2: SYSTEM + 1 });
  built.session.change({ shipid: [SHIP, other.itemID], solarsystemid: [SYSTEM, SYSTEM + 1], solarsystemid2: [SYSTEM, SYSTEM + 1], locationid: [SYSTEM, SYSTEM + 1] });
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([old.ego, old.wannaBeEgo], [SHIP, null]);
  // Nor is the dogma location asked to clear anything: that is the same arm of gameui's as the ego's.
  assert.deepEqual(built.session.boundCalls.filter((call) => call.method === "ClearTargets"), []);
  // And the pilot has a ballpark of the new system, with a state of its own to come.
  assert.equal(hand.parks.length, 2);
  assert.deepEqual([hand.parks[1].space.park.ego, hand.parks[1].space.park.wannaBeEgo], [null, null]);
});

test("a change of ship that leaves the pilot docked in a structure is the structure's arm of gameui: no lock is cleared, and the ballpark is told nothing", async () => {
  // gameui.OnSessionChanged (466): session.structureid is not None, and it is _HandleSessionChangeInStructure.
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const other = (await built.pilots.readSpaceSnapshot(handle)).space.entities.find((row) => !row.isSelf);
  const park = hand.parks[0].space.park;
  Object.assign(built.session.attributes, { shipid: other.itemID, structureid: 1030000000001 });
  built.session.change({ shipid: [SHIP, other.itemID], structureid: [null, 1030000000001] });
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(built.session.boundCalls.filter((call) => call.method === "ClearTargets"), []);
  assert.deepEqual([park.ego, park.wannaBeEgo], [SHIP, null]);
  assert.deepEqual(hand.errors, []);
});

test("out of a structure and into another ship, with no ballpark made yet: nothing is told, and nothing fails", async () => {
  const STRUCTURE_HELD = 1030000000001;
  // (The ballpark the pilot is given once it is in space is one whose clock the test holds.)
  const hand = handTicked();
  const built = build({ answers: { "charUnboundMgr.GetCharacterSelectionData": selectionData([characterRow({ stationID: null, structureID: STRUCTURE_HELD })]) } }, hand.options);
  await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  Object.assign(built.session.attributes, { stationid: null, structureid: null, solarsystemid: SYSTEM, shipid: 77 });
  built.session.change({ shipid: [SHIP, 77], structureid: [STRUCTURE_HELD, null] });
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(built.session.boundCalls.filter((call) => call.method === "ClearTargets"), []);
  assert.deepEqual(hand.errors, []);
});

test("the ship's fighters are asked for at every change of the session's ship, from whatever ship and wherever, and at no other change", async () => {
  // shipFighterState.OnSessionChanged (72 to 74): `if 'shipid' in change: self._UpdateStateForShip()`, which is
  // fightersSvc.GetFightersForShip (99): sm.RemoteSvc('fighterMgr').GetFightersForShip(). Twelve times in
  // Tranquility's recordings: at each login and each change of ship, docked or in space.
  const settle = async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const { pilots, session } = await selected();
  const asked = () => session.calls.filter((call) => call.service === "fighterMgr").map((call) => [call.method, call.args, call.kwargs]);
  // The choosing's own.
  assert.deepEqual(asked(), [["GetFightersForShip", [], null]]);
  // Another ship, docked.
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  await settle();
  assert.deepEqual(asked(), [["GetFightersForShip", [], null], ["GetFightersForShip", [], null]]);
  // No ship at all: the client looks at nothing but that the ship is in the change.
  session.attributes.shipid = null;
  session.change({ shipid: [77, null] });
  await settle();
  assert.equal(asked().length, 3);
  // A change that is not the ship's: a fleet, and another station.
  session.attributes.fleetid = 9;
  session.change({ fleetid: [null, 9] });
  session.attributes.stationid = 60000004;
  session.change({ stationid: [STATION, 60000004], locationid: [STATION, 60000004] });
  await settle();
  assert.equal(asked().length, 3);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "fighterMgr.GetFightersForShip").statuses, { same: 3 });
});

test("in space too the ship's fighters are asked for at a change of ship, beside the clearing of the locks", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const asked = () => built.session.calls.filter((call) => call.service === "fighterMgr").length;
  assert.equal(asked(), 1);
  built.session.attributes.shipid = 77;
  built.session.change({ shipid: [SHIP, 77] });
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked(), 2);
  assert.equal(built.session.boundCalls.filter((call) => call.method === "ClearTargets").length, 1);
  assert.deepEqual(hand.errors, []);
});

test("docked, a change of ship has no ballpark to tell, and no lock to clear", async () => {
  const { session, pilots, handle } = await selected();
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(session.boundCalls.filter((call) => call.method === "ClearTargets"), []);
  assert.equal((await pilots.readFlightStatus(handle, FIELDS)).flight.shipID, 77);
});

// godma.py, Prime (2399 to 2409): GetAllInfo(primeCharacter, primeShip, primeStructure), each true for what godma
// does not hold. At a change of place or of ship it keeps the character and lets the ship go (1154 to 1170), so
// only a session's first priming asks for the character. Tranquility's recordings have (False, True, None) 144
// times, (False, True, True) 14, (True, True, None) 4 and (True, True, True) twice. The answers are a real
// server's to each form (test/fixtures/godmaPriming.json).
const primingRecording = require("./fixtures/godmaPriming.json");
const primedAs = (during) => recordedAnswers(primingRecording).find((answer) => answer.during === during && answer.value && answer.value.type === "object").value;

test("godma's priming asks for what godma does not hold: the character at a session's first, and after it the ship alone", async () => {
  let answer = primedAs("first, docked");
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => answer } });
  const asked = () => session.boundCalls.filter((call) => call.method === "GetAllInfo").map((call) => call.args);
  const shipIs = (shipID, from) => { session.attributes.shipid = shipID; session.change({ shipid: [from, shipID] }); };
  await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual(asked(), [[true, true, null]]);
  // Another ship in the same place: godma lets the ship go and keeps the character.
  shipIs(77, SHIP);
  await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual(asked(), [[true, true, null], [false, true, null]]);
  // The server's later answer in space has nothing of the character. It is held all the same, and not asked for.
  answer = primedAs("later, in space");
  shipIs(78, 77);
  await pilots.readFlightStatus(handle, FIELDS);
  shipIs(79, 78);
  await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual(asked().slice(2), [[false, true, null], [false, true, null]]);
  // Each is godma's own call, in the client's form.
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "dogmaIM.GetAllInfo").statuses, { same: 4 });
  // No ship at all: godma asks for none.
  session.attributes.shipid = null;
  session.change({ shipid: [79, null] });
  assert.equal(await pilots.shipAttribute(38, FIELDS, handle), null);
  assert.deepEqual(asked().at(-1), [false, null, null]);
});

test("at a priming after the first, what godma held of the ship the pilot was in is let go: the server is asked of it again", async () => {
  // godma.ProcessSessionChange (1154 to 1170): every inventory but the character's, before it primes.
  let answer = shipAllInfo();
  let asked = 0;
  const { pilots, session, handle } = await selected(
    { answers: { "bound:GetAllInfo": () => answer, "bound:QueryAttributeValue": () => { asked += 1; return 777; } } },
    { allowed: new Set(["dogmaIM.QueryAttributeValue", "dogmaIM.MachoBindObject"]) },
  );
  const value = async (...args) => (await pilots.callMethod("dogmaIM", "QueryAttributeValue", args, null, FIELDS, handle)).result;
  // Godma's, of the ship's module, from its first priming.
  assert.deepEqual([await value(FITTED_MODULE, 9), asked], [40, 0]);
  // Another ship, and the server's answer for it has neither the old ship nor its module.
  answer = primedAs("later, in space");
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  assert.deepEqual([await value(FITTED_MODULE, 9), await value(SHIP, 482), asked], [777, 777, 2]);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 2);
});

test("a first priming that brought no character leaves the character to be asked for at the next", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => primedAs("later, in space") } });
  const asked = () => session.boundCalls.filter((call) => call.method === "GetAllInfo").map((call) => call.args);
  await pilots.readFlightStatus(handle, FIELDS);
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual(asked(), [[true, true, null], [true, true, null]]);
});

test("docked in a structure, godma's priming asks for the structure too, at its first and at each after it", async () => {
  const STRUCTURE_IN = 1030000000001;
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => primedAs("first, docked") } });
  const asked = () => session.boundCalls.filter((call) => call.method === "GetAllInfo").map((call) => call.args);
  // Out of the station and into a structure, as the session says it: nothing has primed godma yet.
  Object.assign(session.attributes, { stationid: null, structureid: STRUCTURE_IN, solarsystemid: SYSTEM });
  session.change({ stationid: [STATION, null], structureid: [null, STRUCTURE_IN], solarsystemid: [null, SYSTEM] });
  assert.deepEqual(asked(), []);
  await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual(asked(), [[true, true, true]]);
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual(asked(), [[true, true, true], [false, true, true]]);
});

test("a docked gunner gets the structure grid without losing the berth, and releases the grid with control", async () => {
  const structure = 1990011110;
  const hand = handTicked();
  const { pilots, handle, session } = await selected({}, hand.options);
  const move = changes => {
    for (const [key, [, value]] of Object.entries(changes)) session.attributes[key] = value;
    session.change(changes);
  };
  const snapshot = async () => (await pilots.readSpaceSnapshot(handle, FIELDS)).space;
  move({ stationid: [STATION, null], structureid: [null, structure], solarsystemid: [null, SYSTEM], locationid: [STATION, SYSTEM] });
  assert.equal((await snapshot()).inSpace, false);
  assert.equal(hand.parks.length, 0);
  move({ shipid: [SHIP, structure] });
  await new Promise(resolve => setImmediate(resolve));
  const { flight } = await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual([flight.docked, flight.inSpace, flight.shipID, flight.structureID], [true, false, structure, structure]);
  const grid = await snapshot();
  assert.deepEqual([grid.inSpace, grid.shipID, grid.solarSystemID], [true, structure, SYSTEM]);
  assert.equal(hand.parks.length, 1);
  assert.equal(await pilots.readDockedStructureSnapshot(handle, FIELDS), null);
  move({ shipid: [structure, SHIP] });
  assert.deepEqual([hand.parks[0].stopped, (await snapshot()).inSpace], [true, false]);
  move({ shipid: [SHIP, SHIP + 1] });
  assert.equal(hand.parks.length, 1);
  assert.deepEqual(hand.errors, []);
});

test("boarding a FLEX structure retains the same system grid and only clears targets on ejection", async () => {
  const structure = 1990012110, hand = handTicked();
  const { pilots, session, handle } = await selected(IN_SPACE, hand.options);
  const changes = [];
  const feed = pilots.openDestinyFeed(FIELDS, handle, () => {}, place => changes.push([place.shipID, place.reset]));
  const clearCalls = () => session.boundCalls.filter(call => call.method === "ClearTargets");
  Object.assign(session.attributes, { locationid: SYSTEM, shipid: structure, structureid: structure });
  session.change({ shipid: [SHIP, structure], structureid: [null, structure] });
  await new Promise(resolve => setImmediate(resolve));
  const { flight } = await pilots.readFlightStatus(handle, FIELDS);
  assert.deepEqual([flight.docked, flight.inSpace, flight.shipID, flight.structureID], [false, true, structure, structure]);
  assert.equal(clearCalls().length, 0);
  assert.equal((await pilots.readSpaceSnapshot(handle, FIELDS)).space.inSpace, true);
  Object.assign(session.attributes, { shipid: SHIP, structureid: null });
  session.change({ shipid: [structure, SHIP], structureid: [structure, null] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(changes, [[structure, false], [SHIP, false]]);
  assert.deepEqual([hand.parks.length, hand.parks[0].stopped], [1, false]);
  assert.equal(clearCalls().length, 1);
  assert.deepEqual(hand.errors, []);
  feed.close();
});

test("a pilot docked in a structure is docked", async () => {
  const built = build({ answers: { "charUnboundMgr.GetCharacterSelectionData": selectionData([characterRow({ stationID: null, structureID: 1030000000001 })]) } });
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.ok(outcome.bridgeSessionID);
});

test("select refuses a locked character with the retail client's own reason", async () => {
  for (const [lockType, reason] of [[1, "CharacterTransferring"], [2, "CharacterOnSale"], [7, "CharacterLocked"]]) {
    const built = build({ answers: { "charUnboundMgr.GetCharacterLockType": lockType } });
    await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "CALL_REFUSED", new RegExp(`^${reason}$`));
    assert.equal(built.session.calls.some((call) => call.method === "SelectCharacterID"), false);
  }
});

test("the server's own refusal of the select passes through in its words", async () => {
  const built = build({ answers: { "charUnboundMgr.SelectCharacterID": () => { throw refusedBy("CustomInfo", "Test Pilot is already online."); } } });
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "CALL_REFUSED", /^Test Pilot is already online\.$/);
  assert.equal(built.session.closed, true);
  assert.equal(built.pilots.size, 0);
});

test("a select that brings nobody online is a failure, not a session", async () => {
  const built = build({ comesOnline: false });
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /without bringing a character online/);
  assert.equal(built.session.closed, true);
});

test("select says so when the game server cannot be reached, refuses the login, or drops the connection", async () => {
  const unreachable = createGamePortPilots({ connect: async () => { throw new Error("ECONNREFUSED"); } });
  await rejects(unreachable.selectCharacter([PILOT, null, true], null, FIELDS), "EVE_GATEWAY_UNREACHABLE");

  const refused = build({ loginError: sessionError("LOGIN_REFUSED", "The game server refused the login: banned") });
  await rejects(refused.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /^The game server refused the login: banned$/);
  assert.equal(refused.session.closed, true);
  for (const code of ["LOGON_QUEUE", "BAD_SERVER_SIGNATURE", "INCOMPATIBLE_PROTOCOL", "HANDSHAKE_INCOMPATIBLE_BUILD"]) {
    const built = build({ loginError: sessionError(code, `the session's own words for ${code}`) });
    await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", new RegExp(`own words for ${code}$`));
  }
  const slow = build({ loginError: sessionError("HANDSHAKE_TIMEOUT") });
  await rejects(slow.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "EVE_GATEWAY_TIMEOUT");

  const dropped = build({ answers: { "charUnboundMgr.GetCharacterLockType": () => { throw sessionError("CONNECTION_LOST"); } } });
  await rejects(dropped.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
});

test("select needs an account, its name and a character", async () => {
  const { pilots } = build();
  await rejects(pilots.selectCharacter([PILOT, null, true], null, { userName: "test" }), "CALL_INVALID");
  await rejects(pilots.selectCharacter([PILOT, null, true], null, { userid: ACCOUNT }), "CALL_INVALID", /account's name/);
  await rejects(pilots.selectCharacter([PILOT, null, true], null, { userid: ACCOUNT, userName: "  " }), "CALL_INVALID");
  await rejects(pilots.selectCharacter([0, null, true], null, FIELDS), "CALL_INVALID");
  await rejects(pilots.selectCharacter([], null, FIELDS), "CALL_INVALID");
});

test("the password comes from the BFF's own setting, never from the caller", async () => {
  const built = build({}, { passwordFor: (name) => `secret-for-${name}` });
  await built.pilots.selectCharacter([PILOT, null, true], null, { ...FIELDS, password: "from-the-browser" });
  assert.deepEqual(built.session.logins, [["test", "secret-for-test"]]);
});

// ── calls ────────────────────────────────────────────────────────────────────

test("a call sends the JSON arguments as they are and answers in the gateway's JSON", async () => {
  const { pilots, session, handle } = await selected({ answers: {
    "station.GetGuests": { type: "list", items: [[PILOT, 1000044, 0n, 134359051855730000n], Buffer.from("Jita")] },
  } });
  const args = [34, { type: "list", items: [1, 2] }, { type: "long", value: "134359051855730000" }, "text"];
  const outcome = await pilots.callMethod("station", "GetGuests", args, { passive: 0 }, { userid: ACCOUNT }, handle);
  assert.deepEqual(outcome, {
    service: "station",
    method: "GetGuests",
    result: { type: "list", items: [[PILOT, 1000044, 0, { type: "long", value: "134359051855730000" }], "Jita"] },
    notifications: [],
  });
  const sent = session.calls.at(-1);
  assert.deepEqual(sent.args, args);
  assert.deepEqual(sent.kwargs, { passive: 0 });
});

test("an answer of nothing is null, as the gateway prints it", async () => {
  const { pilots, handle } = await selected({ answers: { "station.GetGuests": undefined } });
  assert.equal((await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle)).result, null);
});

test("only the pairs on the allowlist are sent", async () => {
  const { pilots, session, handle } = await selected();
  const before = session.calls.length;
  await rejects(pilots.callMethod("machoNet", "GetTime", [], null, { userid: ACCOUNT }, handle), "CALL_NOT_ALLOWED", /machoNet\.GetTime is not on the web-call allowlist/);
  await rejects(pilots.callMethod("station", "getguests", [], null, { userid: ACCOUNT }, handle), "CALL_NOT_ALLOWED");
  assert.equal(session.calls.length, before);
});

test("the default pilot policy works without the retired gateway contract", async () => {
  const { BASE_PILOT_CALLS } = require("../src/gamePort/callPolicy");
  const made = [];
  const pilots = createGamePortPilots({
    connect: async () => ({}),
    createSession: () => { made.push(fakeSession({ answers: { "charUnboundMgr.GetCharacterSelectionData": selectionData() } })); return made[0]; },
    sleep: async () => {},
  });
  const { bridgeSessionID } = await pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const at = made[0].calls.length;
  const sample = BASE_PILOT_CALLS.slice(0, 40);
  for (const pair of sample) {
    const [service, method] = pair.split(".");
    await pilots.callMethod(service, method, [], null, { userid: ACCOUNT }, bridgeSessionID);
  }
  // The three of choosing a character, what a choosing asks by name, and the forty but one: the table of agents
  // is among the forty, and is not asked for twice.
  assert.equal(sample.includes("agentMgr.GetAgents"), true);
  // GetAgents is already cached from selection. Unrelated bootstrap reads
  // should not change which of these calls are sent on the connection.
  assert.deepEqual(made[0].calls.slice(at).map(call => call.service + "." + call.method),
    sample.filter(pair => pair !== "agentMgr.GetAgents"));
  await assert.rejects(pilots.callMethod("LPSvc", "GetAvailableOffersFromCorp", [], null, { userid: ACCOUNT }, bridgeSessionID), /allowlist/);
});

test("a call for someone else's session, or for no session, finds none", async () => {
  const { pilots, handle } = await selected();
  await rejects(pilots.callMethod("station", "GetGuests", [], null, { userid: 9 }, handle), "SESSION_NOT_FOUND");
  await rejects(pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, "gp:nope"), "SESSION_NOT_FOUND");
  await rejects(pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, undefined), "SESSION_NOT_FOUND");
  // Asked without saying who, as release is, the handle alone is enough.
  assert.equal((await pilots.callMethod("station", "GetGuests", [], null, {}, handle)).service, "station");
});

test("what goes wrong in a call is reported in the gateway's terms", async () => {
  const { pilots, handle } = await selected({ answers: {
    "station.GetGuests": () => { throw refusedBy("CustomNotify", "That industry job is not ready yet."); },
    "account.GetCashBalance": () => { throw sessionError("CALL_TIMEOUT", "account.GetCashBalance got no answer"); },
    // Asked by the service's name, a call of the corporation registry is made on the registry's moniker.
    "bound:GetTitles": () => { throw new Error("Cannot marshal value: object {\"bare\":1}"); },
    // eve_exception_handler.handle_exception (3396210): an ordinary
    // exception logs rather than prompting, even if its argument is a dialog key.
    "dogmaIM.ShipGetInfo": () => { throw sessionError("GAME_CALL_REFUSED", "refused: RuntimeError", { className: "exceptions.RuntimeError", key: "InfoNoCorpWithID", values: {}, reason: "InfoNoCorpWithID" }); },
    // Asked by the service's name, a dogma call is made on the dogma location (below).
    "bound:ShipGetInfo": () => { throw sessionError("GAME_CALL_REFUSED", "refused: RuntimeError", { className: "exceptions.RuntimeError", key: "InfoNoCorpWithID", values: {}, reason: "InfoNoCorpWithID" }); },
  } });
  const who = { userid: ACCOUNT };
  await rejects(pilots.callMethod("station", "GetGuests", [], null, who, handle), "CALL_REFUSED", /^That industry job is not ready yet\.$/);
  await rejects(pilots.callMethod("account", "GetCashBalance", [], null, who, handle), "EVE_GATEWAY_TIMEOUT");
  await rejects(pilots.callMethod("corpRegistry", "GetTitles", [], null, who, handle), "CALL_INVALID", /cannot be sent/);
  // A remote RuntimeError is not the client's UserError and carries no dialog.
  await assert.rejects(pilots.callMethod("dogmaIM", "ShipGetInfo", [], null, who, handle), error => {
    assert.equal(error.code, "CALL_FAILED");
    assert.match(error.message, /^dogmaIM\.ShipGetInfo failed: /);
    assert.equal(error.refusal, undefined);
    return true;
  });
  // None of those ended the session.
  assert.equal(pilots.size, 1);
  assert.equal((await rejects(pilots.callMethod("machoNet", "x", [], null, who, handle), "CALL_NOT_ALLOWED")), undefined);
});

test("the status codes are the gateway's", () => {
  const status = (code) => new GamePortPilotError(code, "x").statusCode;
  assert.deepEqual(
    ["CALL_INVALID", "CALL_NOT_ALLOWED", "CALL_FAILED", "CALL_REFUSED", "SESSION_NOT_FOUND", "SESSION_SELECT_FAILED", "EVE_GATEWAY_TIMEOUT", "PILOT_TRANSPORT_UNAVAILABLE", "ANYTHING_ELSE"].map(status),
    [400, 403, 502, 409, 404, 502, 502, 501, 502],
  );
});

test("a connection that drops under a call ends the session, and every later call finds none", async () => {
  const { pilots, session, handle } = await selected({ answers: { "station.GetGuests": () => { throw sessionError("CONNECTION_LOST"); } } });
  await rejects(pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle), "SESSION_NOT_FOUND");
  assert.equal(pilots.size, 0);
  assert.equal(session.closed, true);
  await rejects(pilots.readFlightStatus(handle, { userid: ACCOUNT }), "SESSION_NOT_FOUND");
});

test("a connection that drops on its own ends the session too", async () => {
  const { pilots, session, handle } = await selected();
  session.drop();
  assert.equal(pilots.size, 0);
  await rejects(pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle), "SESSION_NOT_FOUND");
});

// ── what the server pushes ───────────────────────────────────────────────────

test("a native wormhole cancellation stays with its held pilot after a notification drain", async () => {
  const { pilots, session, handle } = await selected();
  const other = await selected();
  assert.equal(pilots.wormholeJumpCancels(FIELDS, handle), 0);
  session.notify("OnWormholeJumpCancel");
  assert.equal(pilots.wormholeJumpCancels(FIELDS, handle), 1);
  await pilots.readFlightStatus(handle, FIELDS);
  assert.equal(pilots.wormholeJumpCancels(FIELDS, handle), 1);
  assert.equal(other.pilots.wormholeJumpCancels(FIELDS, other.handle), 0);
});

test("every answer drains what the server pushed since the last one", async () => {
  const { pilots, session, handle } = await selected();
  session.notify("OnItemsChanged", [1, 2]);
  session.notify("OnAgentMissionChange", [Buffer.from("offered"), 3008416], "agentMgr");
  const first = await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle);
  assert.deepEqual(first.notifications.map(({ cursor, ...notification }) => notification), [
    { kind: "client", service: null, method: "OnItemsChanged", idType: "charid", args: [1, 2], kwargs: null },
    { kind: "service", service: "agentMgr", method: "OnAgentMissionChange", idType: null, args: ["offered", 3008416], kwargs: null },
  ]);
  // Numbered after the session change that selecting drained.
  assert.deepEqual(first.notifications.map((notification) => notification.cursor.sequence), [2, 3]);
  assert.deepEqual((await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle)).notifications, []);
  session.change({ shipid: [SHIP, 77] });
  assert.equal((await pilots.readFlightStatus(handle, { userid: ACCOUNT })).notifications[0].method, "OnSessionChanged");
  session.notify("OnX");
  assert.equal((await pilots.readSpaceSnapshot(handle, { userid: ACCOUNT })).notifications.length, 1);
  session.notify("OnY");
  assert.equal((await pilots.readScannerState(handle, { userid: ACCOUNT })).notifications.length, 1);
});

test("what an answer drains names the stream frame it also went out in, so a reader with both can tell they are one", async () => {
  const { pilots, session, handle } = await selected();
  const frames = [];
  pilots.openSessionEventStream({ bridgeSessionID: handle, userid: ACCOUNT, onFrame: (frame) => frames.push(frame) });
  await Promise.resolve();
  session.notify("OnItemsChanged", [1, 2]);
  // What is not kept takes no number.
  session.notify("DoDestinyUpdate", [[1, 2, 3]]);
  session.notify("OnAgentMissionChange", [Buffer.from("offered"), 3008416], "agentMgr");
  const drained = (await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle)).notifications;
  const streamed = frames.filter((frame) => frame.type === "event");
  assert.deepEqual(streamed.map((frame) => frame.cursor.sequence), [2, 3]);
  assert.deepEqual(drained.map((notification) => notification.cursor), streamed.map((frame) => frame.cursor));
  // The stream's own copy is as it was: the frame carries the cursor, and the notification inside it does not.
  assert.deepEqual(streamed.map((frame) => Object.keys(frame.event.notification).includes("cursor")), [false, false]);
  assert.deepEqual(streamed.map((frame) => frame.event.notification.method), drained.map((notification) => notification.method));
  // With nobody on the stream the answer's copy is numbered all the same: a reader may attach later and be replayed to.
  const alone = await selected();
  alone.session.notify("OnItemsChanged");
  const kept = (await alone.pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, alone.handle)).notifications;
  assert.deepEqual(kept.map((notification) => notification.cursor.sequence), [2]);
});

test("destiny updates are not kept, as on the gateway", async () => {
  const { pilots, session, handle } = await selected();
  const frames = [];
  pilots.openSessionEventStream({ bridgeSessionID: handle, userid: ACCOUNT, onFrame: (frame) => frames.push(frame) });
  await Promise.resolve();
  session.notify("DoDestinyUpdate", [[1, 2, 3]]);
  session.notify("OnItemsChanged");
  assert.deepEqual((await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle)).notifications.map((n) => n.method), ["OnItemsChanged"]);
  assert.deepEqual(frames.filter((frame) => frame.type === "event").map((frame) => frame.event.notification.method), ["OnItemsChanged"]);
});

test("a backlog nobody drains stops growing", async () => {
  const { pilots, session, handle } = await selected();
  for (let index = 0; index < 5000; index += 1) session.notify("OnTick", [index]);
  const { notifications } = await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle);
  assert.equal(notifications.length, 4096);
  assert.deepEqual(notifications.at(-1).args, [4999], "the newest are the ones kept");
});

// ── the event stream ─────────────────────────────────────────────────────────

/** Open a stream and collect what it says. */
function listen(pilots, handle, cursor = null, userid = ACCOUNT) {
  const heard = { frames: [], opened: 0, closed: [] };
  heard.stream = pilots.openSessionEventStream({
    bridgeSessionID: handle, userid, cursor,
    onFrame: (frame) => heard.frames.push(frame),
    onOpen: () => { heard.opened += 1; },
    onClose: (details) => heard.closed.push(details),
  });
  return heard;
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a stream opens with a snapshot frame, then carries each notification in the gateway's envelope", async () => {
  const { pilots, session, handle } = await selected();
  const heard = listen(pilots, handle);
  assert.equal(heard.opened, 0, "nothing happens before the caller holds the stream");
  await tick();
  assert.equal(heard.opened, 1);
  assert.equal(heard.frames.length, 1);
  const [snapshot] = heard.frames;
  assert.deepEqual({ ...snapshot, cursor: { ...snapshot.cursor, epoch: "e" } }, {
    source: "game-port", apiVersion: 1, streamVersion: 1, type: "snapshot",
    cursor: { epoch: "e", sequence: 1 }, reason: "no_cursor",
  });
  assert.match(snapshot.cursor.epoch, /^[A-Za-z0-9_-]{8,}$/);

  session.notify("OnItemsChanged", [7]);
  assert.deepEqual(heard.frames[1], {
    source: "game-port", apiVersion: 1, streamVersion: 1, type: "event",
    cursor: { epoch: snapshot.cursor.epoch, sequence: 2 },
    event: { kind: "notification", notification: { kind: "client", service: null, method: "OnItemsChanged", idType: "charid", args: [7], kwargs: null } },
  });
  // The stream is liveness only: the same notification is still on the next answer.
  assert.equal((await pilots.callMethod("station", "GetGuests", [], null, { userid: ACCOUNT }, handle)).notifications.length, 1);
});

test("a stream resumed with its last cursor is replayed exactly what it missed", async () => {
  const { pilots, session, handle } = await selected();
  const first = listen(pilots, handle);
  await tick();
  session.notify("OnA");
  const cursor = first.frames.at(-1).cursor;
  first.stream.close();
  session.notify("OnB");
  session.notify("OnC");
  assert.equal(first.frames.length, 2, "a closed stream hears nothing more");

  const second = listen(pilots, handle, cursor);
  await tick();
  assert.deepEqual(second.frames.map((frame) => [frame.type, frame.event.notification.method, frame.cursor.sequence]), [
    ["event", "OnB", cursor.sequence + 1],
    ["event", "OnC", cursor.sequence + 2],
  ]);
  // Up to date: nothing to replay, and no snapshot either.
  const third = listen(pilots, handle, second.frames.at(-1).cursor);
  await tick();
  assert.deepEqual(third.frames, []);
});

test("a cursor that cannot be replayed gets a snapshot frame saying so", async () => {
  const { pilots, session, handle } = await selected();
  for (const cursor of [{ epoch: "another-process", sequence: 1 }, { epoch: null, sequence: 0 }]) {
    const heard = listen(pilots, handle, cursor);
    await tick();
    assert.deepEqual(heard.frames.map((frame) => [frame.type, frame.reason]), [["snapshot", "cursor_not_replayable"]]);
  }
  // Older than the history holds.
  const early = listen(pilots, handle);
  await tick();
  const old = early.frames[0].cursor;
  for (let index = 0; index < 300; index += 1) session.notify("OnTick", [index]);
  const late = listen(pilots, handle, old);
  await tick();
  assert.deepEqual(late.frames.map((frame) => frame.type), ["snapshot"]);
  // And one from the future of this stream.
  const ahead = listen(pilots, handle, { epoch: old.epoch, sequence: 99999 });
  await tick();
  assert.deepEqual(ahead.frames.map((frame) => frame.reason), ["cursor_not_replayable"]);
});

test("a notification that arrives while a stream is opening is not lost or reordered", async () => {
  const { pilots, session, handle } = await selected();
  const heard = listen(pilots, handle);
  session.notify("OnEarly");
  await tick();
  assert.deepEqual(heard.frames.map((frame) => frame.type), ["snapshot", "event"]);
  assert.equal(heard.frames[1].event.notification.method, "OnEarly");
});

test("a stream is told when its session ends, and one for no session is told at once", async () => {
  const { pilots, session, handle } = await selected();
  const heard = listen(pilots, handle);
  await tick();
  await pilots.releaseBridgeSession(handle, { userid: ACCOUNT });
  assert.deepEqual(heard.closed, [{ code: 0, reason: "session_released", refusalStatus: 404 }]);
  session.notify("OnAfter");
  assert.equal(heard.frames.length, 1);

  for (const [badHandle, userid] of [["gp:nope", ACCOUNT], [handle, ACCOUNT]]) {
    const none = listen(pilots, badHandle, null, userid);
    assert.deepEqual(none.closed, [], "deferred, so the caller holds the stream first");
    await tick();
    assert.deepEqual(none.closed, [{ code: 0, reason: "session not found", refusalStatus: 404 }]);
    assert.equal(none.opened, 0);
  }
  const closedFirst = pilots.openSessionEventStream({ bridgeSessionID: "gp:nope", onClose: () => assert.fail("closed by the caller first") });
  closedFirst.close();
  await tick();
});

test("someone else's account cannot listen to a session", async () => {
  const { pilots, handle } = await selected();
  const heard = listen(pilots, handle, null, 9);
  await tick();
  assert.equal(heard.opened, 0);
  assert.equal(heard.closed[0].refusalStatus, 404);
});

test("a listener that throws does not stop the others or the session", async () => {
  const { pilots, session, handle } = await selected();
  pilots.openSessionEventStream({ bridgeSessionID: handle, onFrame: () => { throw new Error("listener"); }, onOpen: () => { throw new Error("listener"); } });
  const heard = listen(pilots, handle);
  await tick();
  session.notify("OnItemsChanged");
  assert.equal(heard.frames.length, 2);
  assert.equal(pilots.size, 1);
});

// ── release ──────────────────────────────────────────────────────────────────

test("release closes the connection, and the session is gone", async () => {
  const { pilots, session, handle } = await selected();
  assert.deepEqual(await pilots.releaseBridgeSession(handle, { userid: ACCOUNT }), { released: true, characterID: PILOT });
  assert.equal(session.closed, true);
  assert.equal(pilots.size, 0);
  await rejects(pilots.releaseBridgeSession(handle, { userid: ACCOUNT }), "SESSION_NOT_FOUND");
  await rejects(pilots.releaseBridgeSession("gp:nope"), "SESSION_NOT_FOUND");
});

test("release says released only once the server has the character offline", async () => {
  const asked = [];
  let online = 3;
  const { pilots, handle } = await selected({}, { isOnline: async (accountID, characterID) => { asked.push([accountID, characterID]); online -= 1; return online > 0; } });
  assert.deepEqual(await pilots.releaseBridgeSession(handle, { userid: ACCOUNT }), { released: true, characterID: PILOT });
  assert.deepEqual(asked, [[ACCOUNT, PILOT], [ACCOUNT, PILOT], [ACCOUNT, PILOT]]);
});

test("a character the server still has in game is not reported released", async () => {
  const { pilots, session, handle } = await selected({}, { isOnline: async () => true });
  assert.deepEqual(await pilots.releaseBridgeSession(handle, { userid: ACCOUNT }), { released: false, characterID: PILOT });
  assert.equal(session.closed, true, "the connection is closed all the same");
});

test("release needs the right account when one is named", async () => {
  const { pilots, session, handle } = await selected();
  await rejects(pilots.releaseBridgeSession(handle, { userid: 9 }), "SESSION_NOT_FOUND");
  assert.equal(session.closed, false);
  assert.equal((await pilots.releaseBridgeSession(handle)).released, true);
});

test("shutdown closes every pilot's connection", async () => {
  const built = build();
  await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.equal(built.pilots.size, 2);
  built.pilots.shutdown();
  assert.equal(built.pilots.size, 0);
  assert.deepEqual(built.made.map((session) => session.closed), [true, true]);
});

// ── where the pilot is ───────────────────────────────────────────────────────

test("flight status while docked is the gateway's, with the ship's type as godma holds it", async () => {
  const { pilots, session, handle } = await selected({}, { now: () => DOGMA_T_MS });
  session.calls.length = 0;
  const { flight, notifications } = await pilots.readFlightStatus(handle, { userid: ACCOUNT });
  assert.deepEqual(flight, {
    inSpace: false, docked: true, solarSystemID: SYSTEM, stationID: STATION, structureID: null,
    shipID: SHIP, shipTypeID: 588, shipGroupID: 237, shipIsCapsule: false, shipMode: null, shipSpeedFraction: null,
    // And what the gateway does not say: the roles the session has in its corporation, which the BFF keeps for itself.
    corpRole: "0",
    corpHangarTakeMask: 0,
    sessionChange: { durationMs: 10000, remainingMs: 10000, sampledAtMs: DOGMA_T_MS, rate: 1 },
    // And the corporation the session is in now (the stand-in's), which the BFF keeps for itself too.
    corporationID: 1000044,
  });
  assert.deepEqual(notifications, []);
  // Godma is primed once for a ship in a place, as the client primes it, not once per poll; and the ship is
  // never asked about by ShipGetInfo, which the client does not send.
  await pilots.readFlightStatus(handle, { userid: ACCOUNT });
  await pilots.readFlightStatus(handle, { userid: ACCOUNT });
  assert.deepEqual(session.boundCalls.filter((call) => call.method === "GetAllInfo").map((call) => call.args), [[true, true, null]]);
  assert.deepEqual(session.calls, []);
});

test("a clock rebase retains the session delay and only elapsed simulation time consumes it", async () => {
  let now = DOGMA_T_MS;
  const { pilots, session, handle } = await selected({}, { now: () => now });
  const read = async () => (await pilots.readFlightStatus(handle)).flight.sessionChange;
  now += 2000;
  session.gridClock({ kind: "attach", master: 5, simTime: now + 300000, realTime: now, factor: 0.5 });
  assert.deepEqual(await read(), { durationMs: 10000, remainingMs: 8000, sampledAtMs: now, rate: 0.5 });
  now += 6000;
  assert.equal((await read()).remainingMs, 5000);
  session.gridClock({ kind: "detach", master: 5, realTime: now });
  now += 5000;
  assert.equal(await read(), undefined);
});

test("session changes start a pilot's simulation timer with the current delay, including zero, without restarting on reads", async () => {
  let now = DOGMA_T_MS;
  const { pilots, session, handle } = await selected({}, { now: () => now });
  const read = async () => (await pilots.readFlightStatus(handle)).flight.sessionChange;
  const setDelay = value => session.notify("OnGlobalConfigUpdated", [Buffer.from("sessionChangeDelay"), value]);
  const changeShip = () => {
    const was = session.attributes.shipid;
    session.attributes.shipid = Number(was) + 1;
    session.change({ shipid: [was, session.attributes.shipid] });
  };
  now += 2500;
  setDelay(Buffer.from("3"));
  assert.equal((await read()).remainingMs, 7500);
  changeShip();
  now += 1000;
  assert.deepEqual(await read(), { durationMs: 3000, remainingMs: 2000, sampledAtMs: now, rate: 1 });
  now += 2000;
  assert.equal(await read(), undefined);
  setDelay(0);
  changeShip();
  assert.equal(await read(), undefined);
  setDelay(-3);
  changeShip();
  assert.equal((await read()).durationMs, 10000);
  now += 10001;
  assert.equal(await read(), undefined);
});

test("a capsule is a capsule by its group, and a new ship is asked about again", async () => {
  let info = shipInfo(670, 29);
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => godmaOf(info) } });
  const capsule = (await pilots.readFlightStatus(handle)).flight;
  assert.deepEqual([capsule.shipIsCapsule, capsule.shipGroupID], [true, 29]);
  session.attributes.shipid = 555;
  info = shipInfo(603, 25, 555);
  const { flight } = await pilots.readFlightStatus(handle);
  assert.deepEqual([flight.shipID, flight.shipTypeID, flight.shipGroupID, flight.shipIsCapsule], [555, 603, 25, false]);
  // Godma primed again for the new ship; ShipGetInfo for neither.
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 2);
  assert.equal(session.calls.filter((call) => call.method === "ShipGetInfo").length, 0);
});

test("a corvette asked for by the service's name goes by that name as it came, and is judged with the hull's group as godma holds it", async () => {
  let info = shipInfo();
  const allowed = new Set(["dogmaIM.CreateNewbieShip", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo"]);
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => godmaOf(info), "dogmaIM.CreateNewbieShip": null } }, { allowed });
  const row = () => pilots.callLedger().find((each) => each.pair === "dogmaIM.CreateNewbieShip");
  const board = (shipID) => pilots.callMethod("dogmaIM", "CreateNewbieShip", [shipID, STATION], null, WHOSE, handle);
  // The pilot's flight primes godma, as the client's is primed: a Reaper, which is a corvette (group 237).
  assert.equal((await pilots.readFlightStatus(handle)).flight.shipGroupID, 237);
  await board(SHIP);
  // Sent as it came all the same, and the server answers it in its own words. Counted as none of the client's:
  // the client refuses this itself aboard a corvette (station.CreateNewbieShip, base.py 606).
  assert.deepEqual(session.calls.filter((call) => call.method === "CreateNewbieShip").map((call) => [call.service, call.args, call.kwargs]), [["dogmaIM", [SHIP, STATION], null]]);
  assert.deepEqual(row().statuses, { differs: 1 });
  // In another hull it is the client's own call.
  session.attributes.shipid = 555;
  info = shipInfo(603, 25, 555);
  assert.equal((await pilots.readFlightStatus(handle)).flight.shipGroupID, 25);
  await board(555);
  assert.deepEqual(row().statuses, { differs: 1, same: 1 });
  // sm.RemoteSvc('dogmaIM'): by the service's name, and never on the object bound for the pilot's dogma.
  assert.equal(session.boundCalls.some((call) => call.method === "CreateNewbieShip"), false);
});

test("a ship the server will not describe is reported unknown, never guessed, and asked about next time", async () => {
  let fails = true;
  const { pilots, handle } = await selected({ answers: { "bound:GetAllInfo": () => { if (fails) throw sessionError("CALL_TIMEOUT"); return godmaOf(shipInfo()); } } });
  const { flight } = await pilots.readFlightStatus(handle);
  assert.deepEqual([flight.docked, flight.shipID, flight.shipTypeID, flight.shipGroupID, flight.shipIsCapsule], [true, SHIP, null, null, null]);
  fails = false;
  assert.equal((await pilots.readFlightStatus(handle)).flight.shipTypeID, 588);
});

test("flight status for a lost connection finds no session", async () => {
  const { pilots, handle } = await selected({ answers: { "bound:GetAllInfo": () => { throw sessionError("CONNECTION_LOST"); } } });
  await rejects(pilots.readFlightStatus(handle), "SESSION_NOT_FOUND");
  assert.equal(pilots.size, 0);
});

test("docked, the space snapshot and the scanner are the gateway's docked answers", async () => {
  const { pilots, handle } = await selected({}, { now: () => 1234 });
  // And one thing the gateway's has not: the pace of the pilot's own clock.
  assert.deepEqual((await pilots.readSpaceSnapshot(handle, { userid: ACCOUNT })).space, {
    inSpace: false, solarSystemID: SYSTEM, shipID: SHIP, sampledAtMs: 1234, entities: [], ship: null, timeDilation: 1,
  });
  assert.deepEqual((await pilots.readScannerState(handle, { userid: ACCOUNT })).scanner, {
    inSpace: false, solarSystemID: SYSTEM, shipID: SHIP, maxActiveProbes: 0, launcher: null, probes: [], scanning: false,
  });
});

/** A GetAllInfo answer holding the pilot's ship: 50 of 125 capacitor at the moment T. */
const DOGMA_T = GODMA_TIME;
const DOGMA_T_MS = 1791448400000;
const FITTED_MODULE = SHIP + 1;
const shipAllInfo = (charge = 50, locationID = STATION) => keyVal([["shipInfo", { type: "dict", entries: [
  [BigInt(SHIP), godmaInfoRow(BigInt(SHIP), godmaInvItem(SHIP, 588, 237, 6, locationID, locationID === SYSTEM ? 0 : 4), [[18, charge], [482, 125], [55, 62500], [263, 175], [265, 150], [9, 151]])],
  [BigInt(FITTED_MODULE), godmaInfoRow(BigInt(FITTED_MODULE), godmaInvItem(FITTED_MODULE, 21857, 46, 7, SHIP, 19), [[9, 40]])],
] }]]);

test("the ship's capacitor and capacities are dogma's, loaded once for a ship in a place as godma loads them", async () => {
  const hand = handTicked();
  let clockMs = DOGMA_T_MS;
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": shipAllInfo(50, SYSTEM) } }, { ...hand.options, now: () => clockMs, effectCategory: (effectID) => (effectID === 6731 ? 1 : null) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const { session } = built;
  const asked = () => session.boundCalls.filter((call) => call.method === "GetAllInfo");

  const first = (await built.pilots.readSpaceSnapshot(handle)).space;
  assert.deepEqual([first.ship.capacitorRatio, first.ship.shieldCapacity, first.ship.armorCapacity, first.ship.hullCapacity], [0.4, 175, 150, 151].map((value, index) => (index === 0 ? first.ship.capacitorRatio : value)));
  assert.ok(Math.abs(first.ship.capacitorRatio - 0.4) < 1e-12);
  assert.equal(first.entities.find((row) => row.isSelf).capacitorRatio, first.ship.capacitorRatio);
  // The dogma location bound for where the pilot is, and asked as godma's Prime asks: a character, a ship, no structure.
  assert.deepEqual(session.binds.find((bind) => bind.service === "dogmaIM"), { service: "dogmaIM", params: [SYSTEM, 5] });
  assert.deepEqual(asked().map((call) => [call.objectID, call.args]), [["N=1:2", [true, true, null]]]);
  assert.deepEqual(built.pilots.callLedger().find((row) => row.pair === "dogmaIM.GetAllInfo").statuses, { same: 1 });

  // Ten seconds on, nothing asked again: the capacitor has recharged by itself.
  clockMs += 10000;
  const later = (await built.pilots.readSpaceSnapshot(handle)).space;
  assert.equal(asked().length, 1);
  // A recharge time of 62.5 s is a tau of 12.5 s: godma's curve from 0.4, ten seconds on.
  assert.ok(Math.abs(later.ship.capacitorRatio - (1 + (Math.sqrt(0.4) - 1) * Math.exp(-10000 / 12500)) ** 2) < 1e-12, `${later.ship.capacitorRatio} after ten seconds`);
  // The server reports a change: it is taken from the notification, still without asking.
  session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, BigInt(SHIP), 18, DOGMA_T + 100000000n, 100, 50, DOGMA_T + 100000000n]] }]);
  assert.ok(Math.abs((await built.pilots.readSpaceSnapshot(handle)).space.ship.capacitorRatio - 0.8) < 1e-12);
  // And the dogma messages that ride with a ballpark update reach the same place.
  session.notify("DoDestinyUpdate", [{ type: "list", items: [[hand.parks[0].space.park.currentTime, [Buffer.from("OnSpecialFX"), []]]] }, false,
    { type: "list", items: [[["OnModuleAttributeChange", PILOT, BigInt(SHIP), 18, DOGMA_T + 100000000n, 25, 100, DOGMA_T + 100000000n], DOGMA_T + 100000000n]] }]);
  assert.ok(Math.abs((await built.pilots.readSpaceSnapshot(handle)).space.ship.capacitorRatio - 0.2) < 1e-12);
  assert.equal(asked().length, 1);

  // A module starts, by the server's word, and is in the snapshot as running; it stops, and is not.
  assert.deepEqual((await built.pilots.readSpaceSnapshot(handle)).space.ship.activeModuleIDs, []);
  const effect = (active) => [BigInt(FITTED_MODULE), 6731, DOGMA_T, active, active, [BigInt(FITTED_MODULE), PILOT, BigInt(SHIP), null, null, [], 6731, null], DOGMA_T, 10000, 1000, null];
  session.notify("OnGodmaShipEffect", effect(1));
  assert.deepEqual((await built.pilots.readSpaceSnapshot(handle)).space.ship.activeModuleIDs, [FITTED_MODULE]);
  session.notify("OnGodmaShipEffect", effect(0));
  assert.deepEqual((await built.pilots.readSpaceSnapshot(handle)).space.ship.activeModuleIDs, []);
  assert.equal(asked().length, 1);

  // Another ship: what was loaded was the old one's, so it is asked for again.
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  await built.pilots.readSpaceSnapshot(handle);
  assert.equal(asked().length, 2);
  assert.deepEqual(hand.errors, []);
});

test("if dogma cannot be asked, the snapshot still answers and the readings say unknown", async () => {
  const hand = handTicked();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": () => { throw new Error("not now"); } } }, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const { space } = await built.pilots.readSpaceSnapshot(handle);
  assert.deepEqual([space.entities.length, space.ship.capacitorRatio, space.ship.shieldCapacity, space.ship.mode], [76, null, null, "GOTO"]);
  // It is tried again the next time, not given up on.
  await built.pilots.readSpaceSnapshot(handle);
  assert.equal(built.session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 2);
  // A connection lost in the asking is the session ending.
  const other = handTicked();
  const gone = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": () => { throw sessionError("CONNECTION_LOST"); } } }, other.options);
  const lost = await gone.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await gone.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, lost.bridgeSessionID);
  for (const update of recordedUpdates.slice(0, 5)) gone.session.notify("DoDestinyUpdate", update.args);
  other.parks[0].tick();
  await rejects(gone.pilots.readSpaceSnapshot(lost.bridgeSessionID), "SESSION_NOT_FOUND");
  assert.deepEqual([gone.session.closed, other.parks[0].stopped], [true, true]);
});

test("undocking is sent; reaching space makes the ballpark, docking lets it go, and another system gets another", async () => {
  const hand = handTicked();
  const { pilots, session, handle } = await selected({}, hand.options);
  const ship = await pilots.bindObject("ship", "MachoBindObject", [[STATION, 15]], null, WHOSE, handle);
  await pilots.callBoundMethod("ship", "Undock", [SHIP, false], null, WHOSE, handle, ship.boundHandle);
  // With the client's keyword: its online modules by slot, of which this ship's dogma names none. Godma's dogma
  // location was bound first, then PrimeLocation registers the passive ship guard (godma.py 2380 to 2397);
  // the ship's moniker binds with the undock itself.
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:4", method: "Undock", args: [SHIP, false], kwargs: { onlineModules: { type: "dict", entries: [] } } });
  assert.deepEqual([session.binds.map((bind) => bind.service), session.carried], [["dogmaIM", "invbroker", "ship"], ["GetAllInfo", "GetInventoryFromId", "Undock"]]);
  assert.equal(hand.parks.length, 0, "docked: no ballpark");

  // The session reaches space.
  delete session.attributes.stationid;
  session.attributes.solarsystemid = SYSTEM;
  session.change({ stationid: [STATION, null], solarsystemid: [null, SYSTEM], locationid: [STATION, SYSTEM] });
  await pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  assert.deepEqual([hand.parks.length, hand.parks[0].space.solarSystemID, session.binds.at(-1)], [1, SYSTEM, { service: "beyonce", params: SYSTEM }]);
  const { flight } = await pilots.readFlightStatus(handle);
  assert.deepEqual([flight.inSpace, flight.docked, flight.stationID, flight.solarSystemID], [true, false, null, SYSTEM]);
  // A change that is not about where the pilot is leaves the ballpark alone.
  session.change({ shipid: [SHIP, 77] });
  assert.deepEqual([hand.parks.length, hand.parks[0].stopped], [1, false]);

  // A gate jump: a new system, so the old ballpark goes and a new one is made and bound.
  const NEXT = 30000144;
  Object.assign(session.attributes, { solarsystemid: NEXT, solarsystemid2: NEXT });
  session.change({ solarsystemid: [SYSTEM, NEXT], solarsystemid2: [SYSTEM, NEXT], locationid: [SYSTEM, NEXT] });
  await pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  assert.deepEqual([hand.parks.length, hand.parks[0].stopped, hand.parks[1].space.solarSystemID, session.binds.at(-1)], [2, true, NEXT, { service: "beyonce", params: NEXT }]);
  // An update that comes for the old park after it was let go is not applied to anything.
  assert.equal(hand.parks[0].space.feed({ method: "DoDestinyUpdate", args: recordedUpdates[2].args }), false);

  // Docking: the ballpark is let go, and the snapshot says docked.
  session.attributes.stationid = 60000004;
  delete session.attributes.solarsystemid;
  session.change({ stationid: [null, 60000004], solarsystemid: [NEXT, null], locationid: [NEXT, 60000004] });
  assert.deepEqual([hand.parks.length, hand.parks[1].stopped], [2, true]);
  const { space } = await pilots.readSpaceSnapshot(handle);
  assert.deepEqual([space.inSpace, space.entities, space.ship], [false, [], null]);
  assert.deepEqual(hand.errors, []);
});

test("a pilot's ballpark ends with its session, and what goes wrong in the park's own time is reported, not thrown", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, hand.options);
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  // An update the park cannot read at all.
  built.session.notify("DoDestinyUpdate", [{ type: "list", items: [[7, null]] }, false]);
  assert.deepEqual(hand.errors.map(([what]) => what), ["DoDestinyUpdate"]);
  await built.pilots.releaseBridgeSession(handle, WHOSE);
  assert.equal(hand.parks[0].stopped, true);
});

// ── bound objects ────────────────────────────────────────────────────────────

const WHO = { userid: ACCOUNT };

test("inventory filters and fleet broadcasts have distinct native shared-setting payloads and link keys", async () => {
  const service = "sharedSettingsMgr";
  const store = "StoreSettingLinkAndGetID";
  const get = "GetStoredSharedSetting";
  const hash = "ae".repeat(20);
  const filter = ["On", 1, [[7, 3, "no"]]];
  const nativeKey = keyVal([["hashvalue", hash], ["sqID", 5], ["settingTypeID", 2]]);
  const yaml = "- [filter, ['On', 1, [[7, 3, 'no']]]]\n";
  const { pilots, session, handle } = await selected({ answers: {
    [`${service}.${store}`]: nativeKey,
    [`${service}.${get}`]: yaml,
  } }, { allowed: new Set([`${service}.${store}`, `${service}.${get}`]) });
  const call = (method, args) => pilots.callMethod(service, method, args, null, WHO, handle);
  assert.deepEqual((await call(store, [2, filter])).result, {
    type: "object", name: "util.KeyVal", args: { type: "dict", entries: [["hashvalue", hash], ["sqID", 5], ["settingTypeID", 2]] },
  });
  assert.equal((await call(get, [[hash, 5, 2]])).result, yaml);
  await rejects(call(store, [3, filter]), "CALL_INVALID", /shared item filter/);
  await rejects(call(get, [[hash, 5, 4]]), "CALL_INVALID", /shared item filter/);
  await rejects(call(store, [3, [[23, true, null], [23, false, null]]]), "CALL_INVALID", /fleet broadcast/);
  await rejects(call(store, [3, [[23, true, [1, 0, -1]]]]), "CALL_INVALID", /fleet broadcast/);
  await call(store, [3, [[23, true, [0.1, 0.2, 0.3]], ["ShowOwnBroadcasts", false, null]]]);
  await call(get, [[hash, 5, 3]]);
  const calls = session.calls.filter(call => call.service === service);
  assert.deepEqual(calls.map(call => call.args), [
    [2, { type: "dict", entries: [["filter", { type: "tuple", items: [
      { type: "wstring", value: "On" }, 1, { type: "list", items: [
        { type: "list", items: [7, 3, { type: "wstring", value: "no" }] },
      ] },
    ] }]] }],
    [{ type: "tuple", items: [hash, 5, 2] }],
    [3, { type: "dict", entries: [["broadcastSettings", { type: "list", items: [
      { type: "tuple", items: [23, true, { type: "tuple", items: [0.1, 0.2, 0.3] }] },
      { type: "tuple", items: ["ShowOwnBroadcasts", false, null] },
    ] }]] }],
    [{ type: "tuple", items: [hash, 5, 3] }],
  ]);
});
const STRUCTURE = 1030000000001;

test("the hangar is bound as invCache binds it: the station's manager, then GetInventory(containerHangar, None)", async () => {
  const { pilots, session, handle } = await selected();
  const bound = await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  assert.deepEqual(session.binds, [{ service: "invbroker", params: [STATION, 15] }]);
  assert.deepEqual(session.boundCalls, [{ objectID: "N=1:1", method: "GetInventory", args: [10004, null], kwargs: null }]);
  assert.deepEqual({ ...bound, boundHandle: "h" }, { boundHandle: "h", service: "invbroker", method: "GetInventory", notifications: [] });
  assert.match(bound.boundHandle, /^[A-Za-z0-9_-]{32}$/);

  // A call on the handle goes to the inventory the manager handed back, not to the manager.
  await pilots.callBoundMethod("invbroker", "StackAll", [4], null, WHO, handle, bound.boundHandle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:2", method: "StackAll", args: [4], kwargs: null });

  // GetInventory501-531 keeps the hangar guard itself, so a repeated lookup asks neither guard nor manager again.
  await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  assert.equal(session.binds.length, 1);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetInventory").length, 1);
});

test("in a structure the hangars are the structure's own inventory, bound as godma has bound it: GetInventoryFromId(structureID, 1), from the manager for where the pilot is", async () => {
  // invControllers.StructureItemHangar and StructureShipHangar (1796 to 1822): their container is
  // invCache.GetInventoryFromId(session.structureid), which godma binds passively as the pilot docks
  // (godma.PrimeLocation, 2394). Every recording of a client docked in a structure has, bound to the system,
  // ('GetInventoryFromId', (structureID, 1), {}), and no GetInventory for its hangars.
  const { pilots, session, handle } = await selected();
  delete session.attributes.stationid;
  Object.assign(session.attributes, { structureid: STRUCTURE, solarsystemid: SYSTEM });
  const bound = await pilots.bindObject("invbroker", "GetInventory", [STRUCTURE], null, WHO, handle);
  assert.deepEqual(session.binds, [{ service: "invbroker", params: [SYSTEM, 5] }]);
  assert.deepEqual(session.boundCalls, [{ objectID: "N=1:1", method: "GetInventoryFromId", args: [STRUCTURE, 1], kwargs: null }]);
  // A call on the handle goes to the structure's inventory, which the manager handed back.
  await pilots.callBoundMethod("invbroker", "StackAll", [4], null, WHO, handle, bound.boundHandle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:2", method: "StackAll", args: [4], kwargs: null });
  // The ship's own inventory is from the same manager, which is bound the once (invCache.inventorymgr).
  await pilots.bindObject("invbroker", "GetInventoryFromId", [SHIP], { passive: 0 }, WHO, handle);
  assert.deepEqual([session.binds.length, session.boundCalls.at(-1)], [1, { objectID: "N=1:1", method: "GetInventoryFromId", args: [SHIP, 0], kwargs: null }]);
  // A structure the pilot is not docked in is no hangar of its.
  await rejects(pilots.bindObject("invbroker", "GetInventory", [STRUCTURE + 1], null, WHO, handle), "CALL_REFUSED", /not docked there/);
  assert.equal(session.boundCalls.some((call) => call.method === "GetInventory"), false);
});

test("a hangar somewhere the pilot is not docked is refused before anything is sent", async () => {
  const { pilots, session, handle } = await selected();
  await rejects(pilots.bindObject("invbroker", "GetInventory", [60000004], null, WHO, handle), "CALL_REFUSED", /not docked there/);
  await rejects(pilots.bindObject("invbroker", "GetInventory", [], null, WHO, handle), "CALL_REFUSED");
  assert.deepEqual([session.binds, session.boundCalls], [[], []]);
});

test("an item's inventory is GetInventoryFromId(itemID, passive), both positional, on the manager for where the pilot is", async () => {
  const { pilots, session, handle } = await selected();
  await pilots.bindObject("invbroker", "GetInventoryFromId", [SHIP], { passive: 0 }, WHO, handle);
  await pilots.bindObject("invbroker", "GetInventoryFromId", [77], { passive: 1 }, WHO, handle);
  await pilots.bindObject("invbroker", "GetInventoryFromId", [78], null, WHO, handle);
  assert.deepEqual(session.binds, [{ service: "invbroker", params: [STATION, 15] }]);
  assert.deepEqual(session.boundCalls.map((call) => [call.method, call.args, call.kwargs]), [
    ["GetInventoryFromId", [SHIP, 0], null],
    ["GetInventoryFromId", [77, 1], null],
    ["GetInventoryFromId", [78, 0], null],
  ]);
});

test("the two inventory managers are two monikers, as invCache keeps them", async () => {
  const { pilots, session, handle } = await selected();
  await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  await pilots.bindObject("invbroker", "GetInventoryFromId", [SHIP], { passive: 0 }, WHO, handle);
  assert.deepEqual(session.binds, [{ service: "invbroker", params: [STATION, 15] }, { service: "invbroker", params: [STATION, 15] }]);
  assert.deepEqual(session.boundCalls.map((call) => call.objectID), ["N=1:1", "N=1:3"]);
});

/** Every service a test binds, with something to ask of what it binds. */
const ASKABLE = { allowed: new Set(["ship", "invbroker", "dogmaIM", "agentMgr", "planetMgr", "charMgr", "reprocessingSvc", "fleetObjectHandler", "entity", "beyonce"].flatMap((service) => [`${service}.MachoBindObject`, `${service}.Ask`])) };

test("a service's object is bound with what the retail client's moniker for it carries", async () => {
  const docked = await selected(undefined, ASKABLE);
  // A moniker binds when it is first called: each is made and asked one thing.
  const bind = async (service, args) => {
    const { boundHandle } = await docked.pilots.bindObject(service, "MachoBindObject", args, null, WHO, docked.handle);
    await docked.pilots.callBoundMethod(service, "Ask", [], null, WHO, docked.handle, boundHandle);
  };
  // Bound for where the pilot is, whatever the BFF passed.
  await bind("ship", [[STATION, 15]]);
  await bind("invbroker", [[STRUCTURE, 15]]);
  await bind("dogmaIM", []);
  // Bound for what they are asked for.
  await bind("agentMgr", [3008416]);
  await bind("planetMgr", [40176368]);
  await bind("charMgr", [[PILOT, 10002]]);
  await bind("reprocessingSvc", [STATION]);
  // A fleet by its ID alone, not the one-tuple the BFF wraps it in; none is None, as session.fleetid is.
  await bind("fleetObjectHandler", [[1099511627776]]);
  await bind("fleetObjectHandler", []);
  assert.deepEqual(docked.session.binds, [
    { service: "ship", params: [STATION, 15] },
    { service: "invbroker", params: [STATION, 15] },
    { service: "dogmaIM", params: [STATION, 15] },
    { service: "agentMgr", params: 3008416 },
    { service: "planetMgr", params: 40176368 },
    { service: "charMgr", params: [PILOT, 10002] },
    { service: "reprocessingSvc", params: STATION },
    { service: "fleetObjectHandler", params: 1099511627776 },
    { service: "fleetObjectHandler", params: null },
  ]);

  docked.session.attributes.fleetid = 1099511627777;
  await bind("fleetObjectHandler", []);
  assert.equal(docked.session.binds.at(-1).params, 1099511627777);
});

test("what only exists in space has no moniker while docked, and its own once there", async () => {
  const { pilots, session, handle } = await selected(undefined, ASKABLE);
  await rejects(pilots.bindObject("entity", "MachoBindObject", [], null, WHO, handle), "BOUND_NO_OBJECT", /entity\.MachoBindObject did not return a bound object/);
  await rejects(pilots.bindObject("beyonce", "MachoBindObject", [[SYSTEM, 5]], null, WHO, handle), "BOUND_NO_OBJECT");
  assert.deepEqual(session.binds, []);

  delete session.attributes.stationid;
  session.attributes.solarsystemid = SYSTEM;
  // Each binds when it is first called, by what it was made with.
  for (const [service, args] of [["entity", []], ["beyonce", [[SYSTEM, 5]]], ["ship", [[STATION, 15]]]]) {
    const { boundHandle } = await pilots.bindObject(service, "MachoBindObject", args, null, WHO, handle);
    assert.equal(session.binds.some((bind) => bind.service === service), false, `${service}: nothing is sent for the making of it`);
    await pilots.callBoundMethod(service, "Ask", [], null, WHO, handle, boundHandle);
  }
  assert.deepEqual(session.binds, [
    { service: "entity", params: SYSTEM },
    { service: "beyonce", params: SYSTEM },
    { service: "ship", params: [SYSTEM, 5] },
  ]);
});

test("a service's own method that answers with a bound object is called, and the object kept", async () => {
  const { pilots, session, handle } = await selected({ answers: {
    "fleetObjectHandler.CreateFleet": () => boundObject("N=1:900"),
    "scanMgr.GetSystemScanMgr": () => null,
  } });
  const bound = await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
  assert.deepEqual(session.calls.at(-1), { service: "fleetObjectHandler", method: "CreateFleet", args: [], kwargs: null });
  assert.deepEqual(session.binds, []);
  await pilots.callBoundMethod("fleetObjectHandler", "CreateFleet", [], null, WHO, handle, bound.boundHandle);
  assert.equal(session.boundCalls.at(-1).objectID, "N=1:900");
  await rejects(pilots.bindObject("scanMgr", "GetSystemScanMgr", [], null, WHO, handle), "BOUND_NO_OBJECT", /scanMgr\.GetSystemScanMgr/);
});

test("character setting writes update the buffered keys in the single session read", async () => {
  const key = "inventoryFilters";
  const settings = keyVal([
    [key, { type: "wstring", value: "original" }],
    ["anotherSetting", { type: "wstring", value: "kept" }],
  ]);
  settings.name = Buffer.from("utillib.KeyVal");
  const methods = ["GetCharacterSettings", "SaveCharacterSetting", "DeleteCharacterSetting"];
  const { pilots, session, handle } = await selected({
    answers: { "charMgr.GetCharacterSettings": settings },
  }, { allowed: new Set(methods.map(method => `charMgr.${method}`)) });
  const call = (method, args = []) => pilots.callMethod("charMgr", method, args, null, WHO, handle);
  const entries = async () => (await call("GetCharacterSettings")).result.args.entries;
  const pair = (key, value) => [key, { type: "wstring", value }];

  assert.deepEqual(await entries(), [pair(key, "original"), pair("anotherSetting", "kept")]);
  await call("SaveCharacterSetting", [key, "Épreuve"]);
  assert.deepEqual(await entries(), [pair(key, "Épreuve"), pair("anotherSetting", "kept")]);
  await call("DeleteCharacterSetting", [key]);
  assert.deepEqual(await entries(), [pair("anotherSetting", "kept")]);
  await call("SaveCharacterSetting", [key, "new"]);
  assert.deepEqual(await entries(), [pair("anotherSetting", "kept"), pair(key, "new")]);
  assert.equal(session.calls.filter(call => call.method === "GetCharacterSettings").length, 1);
});

test("a call on a bound object sends the arguments, answers in the gateway's JSON and drains the backlog", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:Add": () => ({ type: "list", items: [[SHIP, 134359051855730000n], Buffer.from("Reaper")] }) } });
  const { boundHandle } = await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  session.notify("OnItemsChanged");
  const args = [4, { type: "long", value: "5" }, { type: "Buffer", data: [1, 2] }];
  const outcome = await pilots.callBoundMethod("invbroker", "Add", args, { flag: 5 }, WHO, handle, boundHandle);
  assert.deepEqual(outcome.result, { type: "list", items: [[SHIP, { type: "long", value: "134359051855730000" }], "Reaper"] });
  assert.deepEqual([outcome.service, outcome.method, outcome.notifications.length], ["invbroker", "Add", 1]);
  assert.deepEqual(session.boundCalls.at(-1).args, [4, { type: "long", value: "5" }, Buffer.from([1, 2])]);
  assert.deepEqual(session.boundCalls.at(-1).kwargs, { flag: 5 });
});

test("a call goes out as the retail client sends it, on a service and on a bound object alike", async () => {
  const { pilots, session, handle } = await selected({}, { allowed: new Set(["invbroker.GetInventory", "invbroker.List", "invbroker.ListByFlags", "invbroker.MultiAdd", "invbroker.GetCapacity", "invbroker.Add", "station.GetGuests"]) });
  const { boundHandle } = await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  const sent = async (method, args, kwargs = null) => {
    await pilots.callBoundMethod("invbroker", method, args, kwargs, WHO, handle, boundHandle);
    const { args: sentArgs, kwargs: sentKwargs } = session.boundCalls.findLast(call => call.method === method);
    return [sentArgs, sentKwargs];
  };
  // invCache.py: self.moniker.List(flag=flag), self.moniker.ListByFlags(flags=[...]), self.moniker.MultiAdd(list(...), sourceID, **kw)
  assert.deepEqual(await sent("List", [4]), [[], { flag: 4 }]);
  assert.deepEqual(await sent("List", []), [[], { flag: null }]);
  assert.deepEqual(await sent("ListByFlags", [[11, 12]]), [[], { flags: { type: "list", items: [11, 12] } }]);
  assert.deepEqual(await sent("MultiAdd", [[100, 101], STATION], { flag: 5 }), [[{ type: "list", items: [100, 101] }, STATION], { flag: 5 }]);
  // A call the client never makes, and one nobody has checked, go out as the BFF spelt them.
  assert.deepEqual(await sent("GetCapacity", [5]), [[5], null]);
  await pilots.callMethod("station", "GetGuests", [], null, WHO, handle);
  assert.deepEqual(session.calls.at(-1).args, []);
});

test("a service's call is reshaped by the same registry as a bound object's", async () => {
  const asked = [];
  const { pilots, session, handle } = await selected({}, {
    shape(service, method, args, kwargs) {
      asked.push([service, method, args, kwargs]);
      return service === "station"
        ? { args: [{ type: "list", items: args }], kwargs: { where: 1 }, status: "reshaped", source: "x.py:1", note: null }
        : { args, kwargs, status: "unchecked", source: null, note: null };
    },
  });
  await pilots.callMethod("station", "GetGuests", [7, 8], null, WHO, handle);
  assert.deepEqual(session.calls.at(-1), { service: "station", method: "GetGuests", args: [{ type: "list", items: [7, 8] }], kwargs: { where: 1 } });
  assert.deepEqual(asked.at(-1), ["station", "GetGuests", [7, 8], null]);
  // Once here, and once at the choosing, whose asking of the guests the same registry shaped.
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "station.GetGuests").statuses, { reshaped: 2 });
});

test("the transport keeps a tally of what it called and how each compared with the retail client", async () => {
  // One pair nobody has read against the client is on this allowlist, so that every kind of status is tallied.
  const { pilots, handle } = await selected({}, { allowed: new Set(["invbroker.GetInventory", "invbroker.MachoBindObject", "invbroker.GetCapacity", "invbroker.List", "invbroker.Add", "station.GetGuests", "someService.SomeMethod"]) });
  const { boundHandle } = await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  // Three times, which is once more than a choosing asks anything.
  for (let time = 0; time < 3; time += 1) await pilots.callBoundMethod("invbroker", "GetCapacity", [4], null, WHO, handle, boundHandle);
  await pilots.callBoundMethod("invbroker", "List", [4], null, WHO, handle, boundHandle);
  await pilots.callBoundMethod("invbroker", "Add", [1, STATION], { flag: 5 }, WHO, handle, boundHandle);
  await pilots.callMethod("station", "GetGuests", [], null, WHO, handle);
  await pilots.callMethod("someService", "SomeMethod", [], null, WHO, handle);
  await rejects(pilots.callMethod("machoNet", "GetTime", [], null, WHO, handle), "CALL_NOT_ALLOWED");
  const tally = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, row.statuses]));
  assert.deepEqual(tally, {
    "invbroker.GetCapacity": { "web-only": 3 },
    "air_npe.is_air_npe_enabled": { same: 1 },
    "config.GetBlackListedPlanets": { same: 1 },
    "config.GetOldStationData": { same: 1 },
    "populationCap.GetCharacterLoadSlot": { same: 1 },
    // The account's clone grade, asked as it logs in.
    "subscriptionMgr.GetCloneGrade": { same: 1 },
    "charUnboundMgr.GetCharacterLockType": { same: 1 },
    "charUnboundMgr.GetCharacterSelectionData": { same: 1 },
    "charUnboundMgr.SelectCharacterID": { same: 1 },
    "standingMgr.GetNPCNPCStandings": { same: 1 },
    "standingMgr.GetCharStandings": { same: 1 },
    // The season the character may play, asked once at the choosing (seasons/client/seasonservice.py 269).
    "seasonManager.get_season_data_for_character": { same: 1 },
    // Asked for and not answered by this stand-in: nothing was asked of a handler, and nothing of one is tallied.
    "skillMgr2.GetMySkillHandler": { same: 1 },
    // The solar systems whose security is other than the map's, asked once at the choosing (security/client/securitySvc.py 41).
    "securityMgr.get_modified_systems": { same: 1 },
    "agentMgr.GetMyJournalDetails": { same: 1 },
    // What the character has completed of the client's achievements, asked once at the choosing (achievements/client/achievementSvc.py 129).
    "monolithTaskTrackerMgr.GetCompletedAchievementsAndClientEventCount": { same: 1 },
    "fighterMgr.GetFightersForShip": { same: 1 },
    "accessGroupBookmarkMgr.GetMyActiveBookmarks": { same: 1 },
    // The character's settings, asked once at the choosing (characterSettingsSvc.py 33).
    "charMgr.GetCharacterSettings": { same: 1 },
    // How many non-diminishing injections the character has left, asked at the choosing (nonDiminishingInjectionService.py 50).
    "nonDiminishingInjectionMgr.GetAvailableNonDiminishingInjections": { same: 1 },
    // The logon told to the milestone manager at the choosing (milestones/client/milestoneSvc.py 22).
    "milestoneMgr.ProcessCharacterLogon": { same: 1 },
    // The pilot's jump timers, asked once at the choosing as the client's crimewatch service asks them (crimewatchSvc.py 607).
    "jumpTimers.GetTimers": { same: 1 },
    // Whether the character may play the tutorial, asked once at the choosing (operations/common/util.py 99).
    "operationsManager.can_character_play_the_tutorial": { same: 1 },
    // The wars of the pilot's corporation, asked of the war registry's moniker at the choosing (war_cso.py 103).
    "warRegistry.GetWars": { same: 1 },
    // The occupation state of the system the pilot is in, asked at the choosing as the client's location panel has it asked (fwWarzoneSvc.py 52).
    "fwWarzoneSolarsystem.GetLocalOccupationState": { same: 1 },
    // And the system's bounty output, in the same drawing of the panel (dynamicResourceSvc.py 64).
    "dynamicBountyMgr.GetOutputForClientSolarSystem": { same: 1 },
    // And the insurgency campaigns a client may see, as the info panels are looked over (insurgencyCampaignSvc.py 93).
    "insurgencySolarsystem.GetAllVisibleCampaigns": { same: 1 },
    "agentMgr.GetAgents": { same: 1 },
    "notificationMgr.GetAllNotifications": { same: 1 },
    "contractProxy.GetLoginInfo": { same: 1 },
    "calendarProxy.GetEventList": { same: 2 },
    "charMgr.GetContactList": { same: 1 },
    "onlineStatus.GetInitialState": { same: 1 },
    "corpRegistry.GetAggressionSettings": { same: 1 },
    "corpRegistry.GetEveOwners": { same: 1 },
    "corpRegistry.GetMyApplications": { same: 1 },
    "invbroker.Add": { differs: 1 },
    "invbroker.GetInventory": { reshaped: 1 },
    "invbroker.List": { reshaped: 1 },
    // Original List1145 -> itemID property -> _SetItemData966-975, once for this cold hangar.
    "invbroker.GetSelfInvItem": { same: 1 },
    // Crimewatch's states and the pilot's security status, at the choosing.
    "crimewatch.GetClientStates": { same: 1 },
    "crimewatch.GetMySecurityStatus": { same: 1 },
    // The lobby's four at the choosing. This stand-in answers no guests, which is nothing to keep: asked again here.
    "officeManager.GetMyCorporationsOffices": { same: 1 },
    "stationSvc.GetStationItemBits": { same: 1 },
    "station.GetGuests": { same: 2 },
    "map.GetStationInfo": { same: 1 },
    // What the account may redeem, fetched as the neocom is set up at the choosing (redeemsvc.py 64).
    "userSvc.GetRedeemTokens": { same: 1 },
    // Whether the character has done Project Discovery's tutorial, asked at the choosing (projectdiscovery/client/projects/covid/service.py 25).
    "ProjectDiscovery.initialize_tutorial_status": { same: 1 },
    // And whether Project Discovery is enabled, asked once as the neocom is set up (projectdiscovery/client/baseservice.py 41).
    "ProjectDiscovery.is_enabled": { same: 1 },
    "someService.SomeMethod": { unchecked: 1 },
  });
  assert.equal(pilots.callLedger()[0].pair, "invbroker.GetCapacity", "most called first");
});

test("a bound call needs a handle of this session, for this service, and a method on the allowlist", async () => {
  const one = await selected();
  const other = await selected();
  const { boundHandle } = await one.pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, one.handle);
  const sent = one.session.boundCalls.length;
  await rejects(one.pilots.callBoundMethod("invbroker", "List", [], null, WHO, one.handle, "not-a-handle"), "BOUND_HANDLE_NOT_FOUND", /Unknown bound-object handle/);
  await rejects(one.pilots.callBoundMethod("invbroker", "List", [], null, WHO, one.handle, undefined), "BOUND_HANDLE_NOT_FOUND");
  await rejects(one.pilots.callBoundMethod("ship", "Board", [], null, WHO, one.handle, boundHandle), "BOUND_HANDLE_NOT_FOUND", /does not belong to the requested service/);
  await rejects(one.pilots.callBoundMethod("invbroker", "TrashItems", [], null, WHO, one.handle, boundHandle), "CALL_NOT_ALLOWED");
  await rejects(one.pilots.callBoundMethod("invbroker", "List", [], null, { userid: 9 }, one.handle, boundHandle), "SESSION_NOT_FOUND");
  // Another pilot's session does not know this one's handle.
  await rejects(other.pilots.callBoundMethod("invbroker", "List", [], null, WHO, other.handle, boundHandle), "BOUND_HANDLE_NOT_FOUND");
  assert.equal(one.session.boundCalls.length, sent);
  assert.equal(other.session.boundCalls.length, 0);
});

test("a bind that is not on the allowlist is not made", async () => {
  const { pilots, session, handle } = await selected();
  await rejects(pilots.bindObject("corpRegistry", "MachoBindObject", [98000001], null, WHO, handle), "CALL_NOT_ALLOWED");
  assert.deepEqual(session.binds, []);
});


test("when the pilot moves, what was bound for the old place is forgotten, and the rest is kept", async () => {
  const { pilots, session, handle } = await selected();
  const hangar = (await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle)).boundHandle;
  const ship = (await pilots.bindObject("ship", "MachoBindObject", [[STATION, 15]], null, WHO, handle)).boundHandle;
  const agent = (await pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, handle)).boundHandle;
  // Something that is not about where the pilot is changes nothing.
  session.change({ shipid: [SHIP, 77] });
  await pilots.callBoundMethod("invbroker", "List", [], null, WHO, handle, hangar);

  session.attributes.stationid = 60000004;
  session.change({ stationid: [STATION, 60000004], locationid: [STATION, 60000004] });
  await rejects(pilots.callBoundMethod("invbroker", "List", [], null, WHO, handle, hangar), "BOUND_HANDLE_NOT_FOUND");
  await rejects(pilots.callBoundMethod("ship", "Board", [1], null, WHO, handle, ship), "BOUND_HANDLE_NOT_FOUND");
  await pilots.callBoundMethod("agentMgr", "DoAction", [], null, WHO, handle, agent);

  // Bound again, it is the new place's manager, bound afresh.
  const binds = session.binds.length;
  await pilots.bindObject("invbroker", "GetInventory", [60000004], null, WHO, handle);
  assert.deepEqual(session.binds.slice(binds), [{ service: "invbroker", params: [60000004, 15] }]);
});

test("when the server says a bound object is gone, its handle is forgotten, as the client forgets the object", async () => {
  // machoNet.OnMachoObjectDisconnect(objectID, clientID, refID) -> session.UnregisterMachoObject(objectID, refID)
  const { pilots, session, handle } = await selected();
  const hangar = (await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle)).boundHandle;
  const agent = (await pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, handle)).boundHandle;
  await pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, handle, agent);
  // The hangar is "N=1:2" (the manager that made it is "N=1:1"); the agent's object, bound by that call, is "N=1:3".
  session.notify("OnMachoObjectDisconnect", [Buffer.from("N=1:3"), 1065450, null]);
  await rejects(pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, handle, agent), "BOUND_HANDLE_NOT_FOUND");
  await pilots.callBoundMethod("invbroker", "StackAll", [4], null, WHO, handle, hangar);

  // The inventory manager going takes nothing else with it. GetInventory's retained hangar guard is still held
  // (invCache.py 501 to 531); an existing guard needs no call on the replacement manager.
  session.notify("OnMachoObjectDisconnect", [Buffer.from("N=1:1"), 1065450, null]);
  await pilots.callBoundMethod("invbroker", "StackAll", [4], null, WHO, handle, hangar);
  const binds = session.binds.length;
  await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  assert.equal(session.binds.length, binds, "the retained hangar guard is reused");

  // The notice still reaches the browser, as on the gateway, and an object nobody holds is no trouble.
  session.notify("OnMachoObjectDisconnect", [Buffer.from("N=9:9"), 1065450, null]);
  const { notifications } = await pilots.callMethod("station", "GetGuests", [], null, WHO, handle);
  // (The two before it went out on the answers above, which drained them.)
  assert.deepEqual(notifications.map((n) => [n.method, n.args[0]]), [["OnMachoObjectDisconnect", "N=9:9"]]);
});

test("a bind's failures are the gateway's: no object, a refusal, a lost session", async () => {
  // (A moniker's own, which come when it is first called, are in "a moniker whose bind finds no object".)
  const nowhere = await selected({ answers: { "bind:invbroker": () => { throw sessionError("RESOLVE_FAILED", "invbroker could not say where its object lives."); } } });
  await rejects(nowhere.pilots.bindObject("invbroker", "GetInventoryFromId", [5], null, WHO, nowhere.handle), "BOUND_NO_OBJECT");
  const empty = await selected({ answers: { "bound:GetInventoryFromId": () => null } });
  await rejects(empty.pilots.bindObject("invbroker", "GetInventoryFromId", [5], null, WHO, empty.handle), "BOUND_NO_OBJECT");

  const refused = await selected({ answers: { "bound:GetInventoryFromId": () => { throw refusedBy("FakeItemNotFound"); } } });
  await rejects(refused.pilots.bindObject("invbroker", "GetInventoryFromId", [5], null, WHO, refused.handle), "CALL_REFUSED", /^FakeItemNotFound$/);
  // A failed bind leaves no handle behind, and the manager it did bind is still the manager.
  assert.equal(refused.session.binds.length, 1);

  const lost = await selected({ answers: { "bind:invbroker": () => { throw sessionError("CONNECTION_LOST"); } } });
  await rejects(lost.pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, lost.handle), "SESSION_NOT_FOUND");
  assert.equal(lost.pilots.size, 0);

  const failing = await selected({ answers: { "bound:List": () => { throw refusedBy("CustomNotify", "That container is locked."); } } });
  const { boundHandle } = await failing.pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, failing.handle);
  await rejects(failing.pilots.callBoundMethod("invbroker", "List", [], null, WHO, failing.handle, boundHandle), "CALL_REFUSED", /^That container is locked\.$/);
});

test("a bound object is found wherever an answer carries it", () => {
  assert.equal(boundObjectID(boundObject("N=65450:12")), "N=65450:12");
  // The (object, result) pair a bind answers with, and one nested in a list.
  assert.equal(boundObjectID([boundObject("N=1:2"), null]), "N=1:2");
  assert.equal(boundObjectID({ type: "list", items: [1, [boundObject("N=1:3")]] }), "N=1:3");
  // A substruct given without its substream, and an ID that is already text.
  assert.equal(boundObjectID({ type: "substruct", value: ["N=1:4", 0n] }), "N=1:4");
  // The first one found is the one.
  assert.equal(boundObjectID([boundObject("N=1:5"), boundObject("N=1:6")]), "N=1:5");
  for (const nothing of [null, undefined, 7, "N=1:2", Buffer.from("N=1:2"), [], { type: "list", items: [] }, { type: "substruct", value: { type: "substream", value: [Buffer.from("not an object"), 0n] } }]) {
    assert.equal(boundObjectID(nothing), null);
  }
});

// ── arguments ────────────────────────────────────────────────────────────────

test("JSON arguments become what the client's marshaller takes, and nothing else changes", () => {
  assert.deepEqual(argumentsToWire([1, "a", null, true, 1.5]), [1, "a", null, true, 1.5]);
  const long = { type: "long", value: "134359051855730000" };
  assert.equal(argumentsToWire(long), long);
  assert.deepEqual(argumentsToWire({ type: "Buffer", data: [1, 2, 255] }), Buffer.from([1, 2, 255]));
  assert.deepEqual(argumentsToWire({ type: "bytes", value: { type: "Buffer", data: [9] } }), Buffer.from([9]));
  assert.deepEqual(
    argumentsToWire({ type: "list", items: [{ type: "Buffer", data: [1] }, [{ type: "Buffer", data: [2] }]] }),
    { type: "list", items: [Buffer.from([1]), [Buffer.from([2])]] },
  );
  assert.deepEqual(
    argumentsToWire({ type: "dict", entries: [["k", { type: "Buffer", data: [3] }]] }),
    { type: "dict", entries: [["k", Buffer.from([3])]] },
  );
  assert.deepEqual(
    argumentsToWire({ type: "object", name: "util.KeyVal", args: { type: "dict", entries: [["b", { type: "Buffer", data: [4] }]] } }),
    { type: "object", name: "util.KeyVal", args: { type: "dict", entries: [["b", Buffer.from([4])]] } },
  );
  const wide = { type: "wstring", value: "Jita" };
  assert.equal(argumentsToWire(wide), wide);
  // A bare object is not a marshal value. It is left for the encoder to refuse by name.
  const bare = { kicked: [] };
  assert.equal(argumentsToWire(bare), bare);
});

// ── what the server asks the client ──────────────────────────────────────────

test("with nobody watching the pilot, the server's question before a mission is quit is answered Yes, and a cache it wants forgotten is None", async () => {
  const told = [];
  const { pilots, made } = build({}, { onClientCall: (call, characterID) => told.push([characterID, call.service, call.method, call.answered, call.answer]) });
  await pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const session = made[0];

  assert.equal(await session.ask("agents", "YesNo", [["UI/Agents/StandardMission/QuitMissionTitle", {}], ["UI/Agents/StandardMission/QuitMissionMessage", {}], 3008416, 4802, "AgtQuitMission"]), true);
  assert.equal(await session.ask("objectCaching", "InvalidateCachedMethodCall", ["charFittingMgr", "GetFittings", PILOT]), null);
  assert.equal(await session.ask("objectCaching", "InvalidateCachedMethodCalls", [[]]), null);
  // A box nobody is there to see is dismissed, as its Cancel button would: not OK, and no number.
  assert.deepEqual(await session.ask("agents", "SingleChoiceBox", ["title", "body", { type: "list", items: ["a", "b"] }]), [false, "radioboxOption1Selected"]);
  assert.equal(await session.ask("agents", "GetQuantity", []), null);
  // The customs question is left unanswered: the server decides for itself when a player is not there.
  assert.equal(await session.ask("XmppChat", "AskYesNoQuestion", ["ChtCustomsConfiscationConfirmation2", { type: "dict", entries: [] }]), undefined);
  // And what this client has no such service for stays unanswered.
  assert.equal(await session.ask("agents", "RemoteNamePopup", ["caption", "label", 1]), undefined);

  assert.deepEqual(told, [
    [PILOT, "agents", "YesNo", true, true],
    [PILOT, "objectCaching", "InvalidateCachedMethodCall", true, null],
    [PILOT, "objectCaching", "InvalidateCachedMethodCalls", true, null],
    [PILOT, "agents", "SingleChoiceBox", true, [false, "radioboxOption1Selected"]],
    [PILOT, "agents", "GetQuantity", true, null],
    [PILOT, "XmppChat", "AskYesNoQuestion", false, undefined],
    [PILOT, "agents", "RemoteNamePopup", false, undefined],
  ]);
});

test("who answers the server's questions can be put in from outside, and is told whose pilot is asked", async () => {
  const asked = [];
  const { pilots, made } = build({}, { answerClientCall: (call, characterID) => { asked.push([characterID, call.method]); return false; } });
  await pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.equal(await made[0].ask("agents", "YesNo", []), false);
  assert.deepEqual(asked, [[PILOT, "YesNo"]]);
});

// ── the server's questions, put to the user ──────────────────────────────────

const DECLINE_QUESTION = [
  ["UI/Agents/StandardMission/DeclineMissionTitle", { type: "dict", entries: [] }],
  ["UI/Agents/StandardMission/DeclineMessage", { type: "dict", entries: [["when", 134359400000000000n]] }],
  3008416,
  4802,
  "AgtDeclineMission",
];

/** A selected pilot with a browser on its stream: the frames it is sent, and timers that fire only when told to. */
async function watched(pilotOptions = {}) {
  const pending = new Map();
  let sequence = 0;
  const timers = {
    setTimeout: (action, delay) => { sequence += 1; pending.set(sequence, { action, delay }); return sequence; },
    clearTimeout: (id) => pending.delete(id),
  };
  const built = build({}, { timers, ...pilotOptions });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const frames = [];
  const stream = built.pilots.openSessionEventStream({ bridgeSessionID: handle, userid: ACCOUNT, onFrame: (frame) => frames.push(frame) });
  await tick();
  frames.length = 0;
  const events = () => frames.filter((frame) => frame.type === "event").map((frame) => frame.event);
  return { ...built, handle, stream, frames, events, timers: pending };
}

test("with a browser on the pilot's stream, the server's question goes to it, and the user's answer goes back to the server", async () => {
  for (const answer of [false, true]) {
    const { pilots, session, handle, events } = await watched({ now: () => 1_000_000, questionWaitMs: 110_000 });
    let settled;
    const asking = session.ask("agents", "YesNo", DECLINE_QUESTION).then((value) => { settled = value; });
    await tick();
    assert.equal(settled, undefined, "the server is kept waiting until the user has answered");

    const [asked] = events();
    assert.equal(asked.kind, "question");
    const { id, ...question } = asked.question;
    assert.match(id, /^[\w-]{12}$/);
    assert.deepEqual(question, {
      service: "agents",
      method: "YesNo",
      kind: "yesNo",
      title: { label: "UI/Agents/StandardMission/DeclineMissionTitle", parameters: { type: "dict", entries: [] }, text: null },
      body: { label: "UI/Agents/StandardMission/DeclineMessage", parameters: { type: "dict", entries: [["when", { type: "long", value: "134359400000000000" }]] }, text: null },
      agentID: 3008416,
      contentID: 4802,
      suppressID: "AgtDeclineMission",
      askedAtMs: 1_000_000,
      expiresAtMs: 1_110_000,
    });

    assert.deepEqual(await pilots.answerClientQuestion(handle, id, answer, FIELDS), { answered: true, questionID: id });
    await asking;
    assert.equal(settled, answer);
    assert.deepEqual(events().slice(1), [{ kind: "question-closed", id, reason: "answered" }]);
    // Answered once: it is no longer open.
    await rejects(pilots.answerClientQuestion(handle, id, true, FIELDS), "QUESTION_NOT_FOUND", /no longer open/);
  }
});

test("a question takes plain text as well as a label, and is never mixed in with the notifications", async () => {
  const { pilots, session, handle, events } = await watched();
  const asking = session.ask("agents", "YesNo", ["Cancel research?", Buffer.from("You will lose the points."), 3008416]);
  await tick();
  const { question } = events()[0];
  assert.deepEqual(question.title, { label: null, parameters: null, text: "Cancel research?" });
  assert.deepEqual(question.body, { label: null, parameters: null, text: "You will lose the points." });
  assert.equal(question.contentID, null);
  assert.equal(question.suppressID, null);
  // What a call returns beside its answer is the server's notifications, and a question is not one.
  const called = await pilots.callMethod("station", "GetGuests", [], null, FIELDS, handle);
  assert.deepEqual(called.notifications, []);
  await pilots.answerClientQuestion(handle, question.id, true, FIELDS);
  assert.equal(await asking, true);
});

test("an answer the question cannot take is refused, the question stays open, and only the pilot's own account answers it", async () => {
  const { pilots, session, handle, events } = await watched();
  let settled;
  const asking = session.ask("agents", "YesNo", DECLINE_QUESTION).then((value) => { settled = value; });
  await tick();
  const { id } = events()[0].question;
  for (const wrong of ["yes", 1, null, undefined, {}]) {
    await rejects(pilots.answerClientQuestion(handle, id, wrong, FIELDS), "CALL_INVALID", /not an answer/);
  }
  await rejects(pilots.answerClientQuestion(handle, id, true, { userid: ACCOUNT + 1 }), "SESSION_NOT_FOUND");
  await rejects(pilots.answerClientQuestion(handle, "", true, FIELDS), "QUESTION_NOT_FOUND");
  await tick();
  assert.equal(settled, undefined, "still open");
  await pilots.answerClientQuestion(handle, id, true, FIELDS);
  await asking;
  assert.equal(settled, true);
});

test("a question the user leaves unanswered closes as No when its time is up, as closing the window does", async () => {
  const { pilots, session, handle, events, timers } = await watched({ questionWaitMs: 110_000 });
  let settled;
  const asking = session.ask("agents", "YesNo", DECLINE_QUESTION).then((value) => { settled = value; });
  await tick();
  const { id } = events()[0].question;
  assert.deepEqual([...timers.values()].map((timer) => timer.delay), [110_000]);
  [...timers.values()][0].action();
  await asking;
  assert.equal(settled, false);
  assert.deepEqual(events().slice(1), [{ kind: "question-closed", id, reason: "expired" }]);
  await rejects(pilots.answerClientQuestion(handle, id, true, FIELDS), "QUESTION_NOT_FOUND");
});

test("an answered question's clock is stopped, and two questions are two", async () => {
  const { pilots, session, handle, events, timers } = await watched();
  const first = session.ask("agents", "YesNo", DECLINE_QUESTION);
  const second = session.ask("agents", "YesNo", DECLINE_QUESTION);
  await tick();
  const ids = events().map((event) => event.question.id);
  assert.equal(new Set(ids).size, 2);
  assert.equal(timers.size, 2);
  const clocks = [...timers.values()];
  await pilots.answerClientQuestion(handle, ids[1], true, FIELDS);
  assert.equal(await second, true);
  assert.equal(timers.size, 1, "the answered question's timer is gone, the other's is running");
  await pilots.answerClientQuestion(handle, ids[0], false, FIELDS);
  assert.equal(await first, false);
  assert.equal(timers.size, 0);
  // A clock that fires late, after its question was answered, closes nothing a second time.
  const before = events().length;
  for (const clock of clocks) clock.action();
  assert.equal(events().length, before);
});

test("once the browser has gone, the next question is answered as with nobody watching; one already open stays open", async () => {
  const { pilots, session, handle, stream, events } = await watched();
  let settled;
  const open = session.ask("agents", "YesNo", DECLINE_QUESTION).then((value) => { settled = value; });
  await tick();
  const { id } = events()[0].question;
  stream.close();
  assert.equal(await session.ask("agents", "YesNo", DECLINE_QUESTION), true);
  await tick();
  assert.equal(settled, undefined);
  await pilots.answerClientQuestion(handle, id, false, FIELDS);
  await open;
  assert.equal(settled, false);
});

test("when the pilot's session ends, its open questions close unanswered", async () => {
  const { pilots, session, handle, events, timers } = await watched();
  let settled;
  const asking = session.ask("agents", "YesNo", DECLINE_QUESTION).then((value) => { settled = value; });
  await tick();
  const { id } = events()[0].question;
  await pilots.releaseBridgeSession(handle, FIELDS);
  await asking;
  assert.equal(settled, false);
  assert.equal(timers.size, 0);
  await rejects(pilots.answerClientQuestion(handle, id, true, FIELDS), "SESSION_NOT_FOUND");
});

// ── a research agent's boxes, and the customs question ───────────────────────
//
// The arguments are the ones eve.js sends: researchRuntime.buildFieldChoicePrompt and buildDatacorePrompt through
// researchDialogue.js, and customsInspectionPresentation.buildConfiscationDialogArguments.

const label = (path, entries = []) => [path, { type: "dict", entries }];
const FIELD_CHOICE = [
  label("UI/Agents/Research/SelectResearchTypeTitle"),
  label("UI/Agents/Research/SelectResearchTypeMessage"),
  { type: "list", items: [11433, 11442, 11529].map((skillID) => label("UI/Agents/Research/SkillListing", [["skillID", skillID], ["skillLevel", 2]])) },
  3009373,
];
const DATACORE_KEYWORDS = {
  type: "dict",
  // A keyword's name comes off the wire as bytes.
  entries: [
    ["maxvalue", 12], ["minvalue", 1], ["setvalue", 12],
    ["caption", label("UI/Agents/Research/Datacores")],
    ["label", label("UI/Agents/Research/DatacorePrice", [["datacoreTypeID", 20424], ["rpAmount", 100], ["iskAmount", 10000]])],
    ["digits", 0],
  ].map(([name, value]) => [Buffer.from(name), value]),
};
// The contraband is (UE_LIST, a LIST of (UE_TYPEIDANDQUANTITY, typeID, quantity), separator): the client's
// FormatConvert reads a tuple there as one more typed value, so only a list of entries can be worded.
const CUSTOMS_QUESTION = [
  "ChtCustomsConfiscationConfirmation2",
  { type: "dict", entries: [["contraband", [103, { type: "list", items: [[24, 3721, 10]] }, "<br>"]], ["empire", [2, 500001]]] },
];

test("a research agent's choice of field goes to the user, and comes back as the radio button the client would name", async () => {
  const cases = [
    [{ confirmed: true, index: 1 }, [true, "radioboxOption2Selected"]],
    [{ confirmed: true, index: 0 }, [true, "radioboxOption1Selected"]],
    // Cancel keeps the button that was selected, as the client's box does.
    [{ confirmed: false, index: 2 }, [false, "radioboxOption3Selected"]],
  ];
  for (const [answer, wire] of cases) {
    const { pilots, session, handle, events } = await watched();
    const asking = session.ask("agents", "SingleChoiceBox", FIELD_CHOICE);
    await tick();
    const { question } = events()[0];
    assert.equal(question.kind, "choice");
    assert.equal(question.method, "SingleChoiceBox");
    assert.equal(question.title.label, "UI/Agents/Research/SelectResearchTypeTitle");
    assert.equal(question.body.label, "UI/Agents/Research/SelectResearchTypeMessage");
    assert.equal(question.agentID, 3009373);
    assert.deepEqual(question.choices, [11433, 11442, 11529].map((skillID) => ({
      label: "UI/Agents/Research/SkillListing",
      parameters: { type: "dict", entries: [["skillID", skillID], ["skillLevel", 2]] },
      text: null,
    })));
    for (const wrong of [true, null, { confirmed: true }, { confirmed: true, index: 3 }, { confirmed: true, index: -1 }, { confirmed: true, index: 1.5 }, { confirmed: "yes", index: 1 }]) {
      await rejects(pilots.answerClientQuestion(handle, question.id, wrong, FIELDS), "CALL_INVALID");
    }
    await pilots.answerClientQuestion(handle, question.id, answer, FIELDS);
    assert.deepEqual(await asking, wire);
  }
});

test("a choice nobody makes is dismissed when its time is up: the first button, and not OK", async () => {
  const { session, events, timers } = await watched();
  const asking = session.ask("agents", "SingleChoiceBox", FIELD_CHOICE);
  await tick();
  assert.equal(events()[0].question.kind, "choice");
  [...timers.values()][0].action();
  assert.deepEqual(await asking, [false, "radioboxOption1Selected"]);
});

test("how many datacores goes to the user as a number box with the server's limits, and comes back as the number or None", async () => {
  for (const [answer, wire] of [[5, 5], [1, 1], [12, 12], [null, null]]) {
    const { pilots, session, handle, events } = await watched();
    const asking = session.ask("agents", "GetQuantity", [], DATACORE_KEYWORDS);
    await tick();
    const { question } = events()[0];
    assert.equal(question.kind, "quantity");
    assert.equal(question.method, "GetQuantity");
    assert.deepEqual(question.quantity, { min: 1, max: 12, initial: 12, digits: 0 });
    assert.equal(question.title.label, "UI/Agents/Research/Datacores");
    assert.deepEqual(question.body, {
      label: "UI/Agents/Research/DatacorePrice",
      parameters: { type: "dict", entries: [["datacoreTypeID", 20424], ["rpAmount", 100], ["iskAmount", 10000]] },
      text: null,
    });
    // What the client's own field would not have let through: below, above, a fraction where whole numbers are asked.
    for (const wrong of [0, 13, 2.5, "5", true, undefined, { qty: 5 }, Number.NaN]) {
      await rejects(pilots.answerClientQuestion(handle, question.id, wrong, FIELDS), "CALL_INVALID");
    }
    await pilots.answerClientQuestion(handle, question.id, answer, FIELDS);
    assert.equal(await asking, wire);
  }
});

test("a number box takes a fraction when the server asks for digits, has no ceiling when none is given, and lapses as None", async () => {
  const { pilots, session, handle, events, timers } = await watched();
  const loose = { type: "dict", entries: [["digits", 2]] };
  const asking = session.ask("agents", "GetQuantity", [], loose);
  await tick();
  const { question } = events()[0];
  assert.deepEqual(question.quantity, { min: 0, max: null, initial: null, digits: 2 });
  assert.deepEqual(question.title, { label: null, parameters: null, text: null });
  await rejects(pilots.answerClientQuestion(handle, question.id, -1, FIELDS), "CALL_INVALID");
  await pilots.answerClientQuestion(handle, question.id, 1234567.25, FIELDS);
  assert.equal(await asking, 1234567.25);

  const second = session.ask("agents", "GetQuantity", [], DATACORE_KEYWORDS);
  await tick();
  [...timers.values()][0].action();
  assert.equal(await second, null);
});

test("the customs question goes to the user for as long as the server will wait, and no longer", async () => {
  for (const [answer, wire] of [[true, true], [false, false]]) {
    const { pilots, session, handle, events, timers } = await watched({ now: () => 5_000_000, questionWaitMs: 110_000 });
    const asking = session.ask("XmppChat", "AskYesNoQuestion", CUSTOMS_QUESTION, { type: "dict", entries: [["machoVersion", 1]] }, 30);
    await tick();
    const { id, ...question } = events()[0].question;
    assert.deepEqual(question, {
      service: "XmppChat",
      method: "AskYesNoQuestion",
      kind: "yesNo",
      // The dialog by its name, for its title and for its body, each with the dialog's parameters. The
      // name is the body's label too, for a page that has no client's words.
      title: {
        label: null,
        dialog: "ChtCustomsConfiscationConfirmation2",
        part: "title",
        parameters: { type: "dict", entries: [["contraband", [103, { type: "list", items: [[24, 3721, 10]] }, "<br>"]], ["empire", [2, 500001]]] },
        text: null,
      },
      body: {
        label: "ChtCustomsConfiscationConfirmation2",
        dialog: "ChtCustomsConfiscationConfirmation2",
        part: "body",
        parameters: { type: "dict", entries: [["contraband", [103, { type: "list", items: [[24, 3721, 10]] }, "<br>"]], ["empire", [2, 500001]]] },
        text: null,
      },
      agentID: null,
      contentID: null,
      suppressID: null,
      askedAtMs: 5_000_000,
      // The server's thirty seconds, not this client's hundred and ten.
      expiresAtMs: 5_030_000,
    });
    assert.deepEqual([...timers.values()].map((timer) => timer.delay), [30_000]);
    await rejects(pilots.answerClientQuestion(handle, id, "yes", FIELDS), "CALL_INVALID");
    await pilots.answerClientQuestion(handle, id, answer, FIELDS);
    assert.equal(await asking, wire);
  }
});

test("a customs question nobody answers in time is left unanswered, for the server to decide as it does for an absent player", async () => {
  const told = [];
  const { session, events, timers } = await watched({ onClientCall: (call) => told.push([call.method, call.answered, call.answer]) });
  const asking = session.ask("XmppChat", "AskYesNoQuestion", CUSTOMS_QUESTION, null, 30);
  await tick();
  const { id } = events()[0].question;
  [...timers.values()][0].action();
  assert.equal(await asking, undefined);
  assert.deepEqual(events().slice(1), [{ kind: "question-closed", id, reason: "expired" }]);
  assert.deepEqual(told, [["AskYesNoQuestion", false, undefined]]);
});

test("a question the server will wait a day for still lapses in this client's own time", async () => {
  const { session, timers } = await watched({ questionWaitMs: 110_000 });
  session.ask("agents", "YesNo", DECLINE_QUESTION, null, 86400);
  session.ask("agents", "YesNo", DECLINE_QUESTION, null, 0);
  session.ask("agents", "YesNo", DECLINE_QUESTION, null, null);
  await tick();
  assert.deepEqual([...timers.values()].map((timer) => timer.delay), [110_000, 110_000, 110_000]);
});

// ── a refusal, by name ───────────────────────────────────────────────────────

test("native UserError keeps its message key and dict for the client's dialog", async () => {
  // eveexceptions.UserError.__guid__ and eve_exception_handler._IsUserError:
  // the wire guid and package name identify the same native UserError class.
  for (const className of ["exceptions.UserError", "eveexceptions.UserError"]) {
    const values = { type: "dict", entries: [["contraband", [103, [[24, 3721, 10]], "<br>"]]] };
    const { pilots } = build({ answers: { "bound:Undock": () => { throw sessionError("GAME_CALL_REFUSED", "refused", { className, key: "ShipContrabandWarningUndock", values, reason: "ShipContrabandWarningUndock" }); } } });
    const { bridgeSessionID: handle } = await pilots.selectCharacter([PILOT, null, true], null, FIELDS);
    await assert.rejects(pilots.callMethod("ship", "Undock", [SHIP, false], null, FIELDS, handle), (error) => {
      assert.equal(error.code, "CALL_REFUSED");
      assert.equal(error.message, "ShipContrabandWarningUndock");
      assert.deepEqual(error.refusal, { key: "ShipContrabandWarningUndock", values });
      return true;
    });
  }
});

// ── the scanner in space ─────────────────────────────────────────────────────
//
// What the gateway's scanner state says, made as the retail client's scan
// service knows it: the probes from what the server has told this session, the
// launcher from godma. The answers and the notifications are a real server's
// (test/fixtures/probeFlight.json): this same pilot and ship, a Core Probe
// Launcher I with eight probes in it, four launched, a scan, the four recalled.

const probeAnswer = (step) => recordedAnswers(probeFlight).find((answer) => answer.during === step && answer.value && answer.value.type === "object").value;
const probeNotes = (step) => recordedNotifications(probeFlight).filter((notification) => notification.during === step);
const PROBE_TYPE = 30013;
const scannerStatics = {
  typeAttribute: (typeID, attributeID) => (typeID === PROBE_TYPE ? { 1370: 0.25, 1373: 2 }[attributeID] ?? null : null),
  typeGroup: (typeID) => ({ [PROBE_TYPE]: 479, 30488: 479, 2488: 100 })[typeID] ?? null,
};
async function scanning(pilotOptions = {}, getAllInfo = () => probeAnswer("GetAllInfo in space")) {
  const hand = handTicked();
  const built = build(
    { ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": getAllInfo, "scanMgr.GetSystemScanMgr": boundObject("N=1:77") } },
    { ...hand.options, ...scannerStatics, ...pilotOptions },
  );
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const feed = (step) => probeNotes(step).forEach((notification) => built.session.notify(notification.method, notification.args));
  const scanner = async () => (await built.pilots.readScannerState(handle, WHOSE)).scanner;
  return { ...built, session: built.session, handle, feed, scanner };
}

test("in space the scanner is the launcher godma shows and the probes the server has told of", async () => {
  const { session, feed, scanner } = await scanning();
  const LAUNCHER = { moduleID: probeFlight.moduleID, typeID: 17938, online: true, chargeTypeID: PROBE_TYPE };
  // Eight loaded, none out: all eight could go.
  assert.deepEqual(await scanner(), {
    inSpace: true, solarSystemID: SYSTEM, shipID: SHIP, maxActiveProbes: 8,
    launcher: { ...LAUNCHER, loadedCount: 8, launchCount: 8 },
    probes: [],
    // scanSvc.IsScanning: no scan has been asked for.
    scanning: false,
  });
  // godma is primed once for the ship in this place, as for the ship's panel.
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
  assert.deepEqual(session.boundCalls.find((call) => call.method === "GetAllInfo").args, [true, true, null]);

  // Four launched: the server's own notifications say so, and that four are left in the launcher.
  feed("launch");
  const out = await scanner();
  assert.deepEqual(out.launcher, { ...LAUNCHER, loadedCount: 4, launchCount: 4 });
  assert.deepEqual(out.probes.map((probe) => probe.probeID), probeFlight.probeIDs);
  assert.deepEqual(out.probes[0], {
    probeID: 990000000001,
    typeID: PROBE_TYPE,
    pos: [-107303380589.52992, -18744981743.58154, 436488992639.86847],
    destination: [-107303380589.52992, -18744981743.58154, 436488992639.86847],
    scanRange: 2393565931200,
    rangeStep: 7,
    rangeSteps: [0.25, 0.5, 1, 2, 4, 8, 16, 32].map(au => au * 149597870700),
    state: 1,
    expiry: "134359490166880000",
  });
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1, "and godma is not asked again");
  // What is read is plain JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
});

test("the launcher's count to launch never passes the eight probes a pilot may have out", async () => {
  // Eight loaded and four out: four more. Three loaded and four out: three. Eight out: none.
  const { session, feed, scanner } = await scanning();
  await scanner();
  feed("launch");
  // Each change later than the last: an older one would be dropped as stale.
  let stamp = 134359450900000000n;
  const quantity = (value) => {
    stamp += 10000000n;
    session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, [BigInt(SHIP), 27, PROBE_TYPE], 805, stamp, value, null, stamp]] }]);
  };
  quantity(8);
  assert.deepEqual([(await scanner()).launcher.loadedCount, (await scanner()).launcher.launchCount], [8, 4]);
  quantity(3);
  assert.deepEqual([(await scanner()).launcher.loadedCount, (await scanner()).launcher.launchCount], [3, 3]);
  for (const probeID of [21, 22, 23, 24, 25, 26]) session.notify("OnNewProbe", [keyVal([["probeID", BigInt(probeID)], ["typeID", PROBE_TYPE], ["pos", [1, 2, 3]], ["expiry", 1n]])]);
  const full = await scanner();
  assert.deepEqual([full.probes.length, full.launcher.launchCount], [8, 0], "ten told of, eight shown");
  // A probe the server sent with no step and no range has the client's: the seventh step of its type, sixteen AU.
  assert.deepEqual([full.probes[4].probeID, full.probes[4].rangeStep, full.probes[4].scanRange], [21, 7, 16 * 149597870700]);
  // Told to go somewhere, a probe is bound for there and still where it was.
  session.notify("OnProbesIdle", [[keyVal([["probeID", 21n], ["pos", [9, 9, 9]], ["destination", [4, 5, 6]]])]]);
  const sent = (await scanner()).probes[4];
  assert.deepEqual([sent.pos, sent.destination], [[1, 2, 3], [4, 5, 6]]);
  // The last probe gone from the launcher: still a launcher, with nothing in it.
  quantity(0);
  assert.deepEqual((await scanner()).launcher, { moduleID: probeFlight.moduleID, typeID: 17938, online: true, chargeTypeID: null, loadedCount: 0, launchCount: 0 });
});

test("a launcher holding something that is not a scan probe has nothing to launch, and a ship with no launcher has none", async () => {
  const other = await scanning({ typeGroup: () => 100 });
  assert.deepEqual((await other.scanner()).launcher, { moduleID: probeFlight.moduleID, typeID: 17938, online: true, chargeTypeID: null, loadedCount: 0, launchCount: 0 });
  // The ship of the earlier tests: one module, no launcher.
  const bare = await scanning({}, () => shipAllInfo(50, SYSTEM));
  assert.deepEqual(await bare.scanner(), { inSpace: true, solarSystemID: SYSTEM, shipID: SHIP, maxActiveProbes: 8, launcher: null, probes: [], scanning: false });
  // godma could not be asked: no launcher is known, and the probes the server told of are still there.
  const unasked = await scanning({}, () => { throw new Error("not now"); });
  unasked.feed("launch");
  const state = await unasked.scanner();
  assert.deepEqual([state.launcher, state.probes.length], [null, 4]);
});

test("what the scan service does after its own calls is done here: probes moving after a scan or a recall, gone when destroyed", async () => {
  const { pilots, session, handle, feed, scanner } = await scanning({ allowed: new Set(["scanMgr.GetSystemScanMgr", "scanMgr.RequestScans", "scanMgr.RecoverProbes", "scanMgr.DestroyProbe", "scanMgr.ConeScan", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo", "beyonce.MachoBindObject"]) });
  feed("launch");
  const states = async () => (await scanner()).probes.map((probe) => probe.state);
  const [first, second, third, fourth] = probeFlight.probeIDs;
  const { boundHandle } = await pilots.bindObject("scanMgr", "GetSystemScanMgr", [], null, WHOSE, handle);
  const ask = (method, args, answer = null) => {
    session.boundAnswer = answer;
    return pilots.callBoundMethod("scanMgr", method, args, null, WHOSE, handle, boundHandle);
  };

  // RequestScans with the probes as the BFF's route sends them, keyed by ID: those are moving.
  const [left, right] = (await scanner()).probes;
  await ask("RequestScans", [{ [String(first)]: left, [String(second)]: right }]);
  const sent = session.boundCalls.find(call => call.method === "RequestScans").args[0];
  assert.equal(sent.type, "dict");
  assert.deepEqual(sent.entries.map(([id, probe]) => [id, probe.name]), [[first, "utillib.KeyVal"], [second, "utillib.KeyVal"]]);
  const fields = new Map(sent.entries[0][1].args.entries);
  assert.equal(fields.get("rangeStep"), 7);
  assert.deepEqual(fields.get("destination"), left.destination);
  assert.deepEqual(await states(), [2, 2, 1, 1]);
  // ... and as a dict, as the client sends them.
  await ask("RequestScans", [{ type: "dict", entries: [[BigInt(third), keyVal([["probeID", BigInt(third)]])]] }]);
  assert.deepEqual(await states(), [2, 2, 2, 1]);
  // The server's word that the scan is over makes them idle again.
  feed("scanning");
  assert.deepEqual(await states(), [1, 1, 1, 1]);
  // A scan with no probes at all (the ship's own scanner) moves nothing.
  await ask("RequestScans", [null]);
  await ask("ConeScan", [1, 2, 3, 4, 5]);
  assert.deepEqual(await states(), [1, 1, 1, 1]);
  assert.deepEqual(session.boundCalls.filter((call) => call.objectID === "N=1:77").map((call) => call.method), ["RequestScans", "RequestScans", "RequestScans", "ConeScan"]);
});

test("only an accepted bound QA order changes the probe countdown on the simulation clock", async () => {
  let refuse = true;
  const hand = handTicked();
  const built = build(
    { ...IN_SPACE, answers: {
      ...IN_SPACE.answers,
      "bound:GetAllInfo": () => probeAnswer("GetAllInfo in space"),
      "scanMgr.GetSystemScanMgr": boundObject("N=1:77"),
      "bound:QAOverrideProbeExpiry": () => {
        if (refuse) throw sessionError("GAME_CALL_REFUSED", "InsufficientPrivileges");
        return null;
      },
    } },
    { ...hand.options, ...scannerStatics, now: () => DOGMA_T_MS, allowed: new Set([
      "scanMgr.GetSystemScanMgr", "scanMgr.QAOverrideProbeExpiry", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo",
    ]) },
  );
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  probeNotes("launch").forEach((event) => built.session.notify(event.method, event.args));
  const expiries = async () => (await built.pilots.readScannerState(handle, WHOSE)).scanner.probes.map(probe => BigInt(probe.expiry));
  const { boundHandle } = await built.pilots.bindObject("scanMgr", "GetSystemScanMgr", [], null, WHOSE, handle);
  const change = ms => built.pilots.callBoundMethod("scanMgr", "QAOverrideProbeExpiry", [ms], null, WHOSE, handle, boundHandle);
  const before = await expiries();
  assert.equal(before.length, 4);
  await assert.rejects(change(30_000), { code: "CALL_FAILED", message: /InsufficientPrivileges/ });
  assert.deepEqual(await expiries(), before);
  refuse = false;
  await change(30_000);
  const after = await expiries();
  assert.notDeepEqual(after, before);
  assert.equal(new Set(after).size, 1);
  await change(7_200_000);
  assert.deepEqual(await expiries(), after.map(ticks => ticks + 7_170_000n * 10_000n));
  assert.deepEqual(built.session.boundCalls.filter(call => call.method === "QAOverrideProbeExpiry").map(call => call.args),
    [[30_000], [30_000], [7_200_000]]);
});

test("a recall moves the probes the server answers with, and a destroyed probe is dropped", async () => {
  const [first, second, third, fourth] = probeFlight.probeIDs;
  const answers = { RecoverProbes: { type: "list", items: [BigInt(first), BigInt(third)] }, DestroyProbe: null };
  const hand = handTicked();
  const built = build(
    { ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": () => probeAnswer("GetAllInfo in space"), "scanMgr.GetSystemScanMgr": boundObject("N=1:77"), "bound:RecoverProbes": answers.RecoverProbes, "bound:DestroyProbe": null } },
    { ...hand.options, ...scannerStatics, allowed: new Set(["scanMgr.GetSystemScanMgr", "scanMgr.RecoverProbes", "scanMgr.DestroyProbe", "scanMgr.SetActivityState", "scanMgr.SetProbeDestination", "scanMgr.SetProbeRangeStep", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo"]) },
  );
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  probeNotes("launch").forEach((notification) => built.session.notify(notification.method, notification.args));
  // The probes the scanner shows: the ones that are not inactive.
  const probes = async () => (await built.pilots.readScannerState(handle, WHOSE)).scanner.probes.map((probe) => [probe.probeID, probe.state]);
  const { boundHandle } = await built.pilots.bindObject("scanMgr", "GetSystemScanMgr", [], null, WHOSE, handle);
  // All four asked for; the server agrees to two.
  const recalled = await built.pilots.callBoundMethod("scanMgr", "RecoverProbes", [probeFlight.probeIDs], null, WHOSE, handle, boundHandle);
  assert.deepEqual(recalled.result, { type: "list", items: [first, third] });
  assert.deepEqual(await probes(), [[first, 2], [second, 1], [third, 2], [fourth, 1]]);
  // Switched off, sent somewhere, told to look less far: the scanner's own list says so at once.
  await built.pilots.callBoundMethod("scanMgr", "SetActivityState", [[second, first], false], null, WHOSE, handle, boundHandle);
  assert.deepEqual(await probes(), [[first, 2], [third, 2], [fourth, 1]], "only the idle one is switched off, and an inactive probe is not shown");
  await built.pilots.callBoundMethod("scanMgr", "SetActivityState", [[second], true], null, WHOSE, handle, boundHandle);
  assert.deepEqual(await probes(), [[first, 2], [second, 1], [third, 2], [fourth, 1]]);
  await built.pilots.callBoundMethod("scanMgr", "SetProbeDestination", [fourth, [7, 8, 9]], null, WHOSE, handle, boundHandle);
  await built.pilots.callBoundMethod("scanMgr", "SetProbeRangeStep", [fourth, 2], null, WHOSE, handle, boundHandle);
  const moved = (await built.pilots.readScannerState(handle, WHOSE)).scanner.probes.find((probe) => probe.probeID === fourth);
  assert.deepEqual([moved.destination, moved.rangeStep, moved.scanRange], [[7, 8, 9], 2, 0.5 * 149597870700]);
  // They went out as the client sends them: the IDs in a list.
  assert.deepEqual(built.session.boundCalls.filter((call) => call.method === "SetActivityState").map((call) => call.args), [[{ type: "list", items: [second, first] }, false], [{ type: "list", items: [second] }, true]]);
  assert.deepEqual(built.session.boundCalls.find((call) => call.method === "RecoverProbes").args, [{ type: "list", items: probeFlight.probeIDs }]);
  // An idle probe destroyed is gone at once; a moving one stays until the server takes it away.
  await built.pilots.callBoundMethod("scanMgr", "DestroyProbe", [second], null, WHOSE, handle, boundHandle);
  await built.pilots.callBoundMethod("scanMgr", "DestroyProbe", [first], null, WHOSE, handle, boundHandle);
  assert.deepEqual(await probes(), [[first, 2], [third, 2], [fourth, 1]]);
  built.session.notify("OnRemoveProbe", [BigInt(first)]);
  assert.deepEqual(await probes(), [[third, 2], [fourth, 1]]);
});

test("the flight's calls and the scanner's read are the client's: on the ballpark's object and the scan manager's, and the formations by name", async () => {
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.GetFormations", "beyonce.CmdWarpToStuff", "beyonce.CmdWarpToStuffAutopilot", "beyonce.CmdDock", "scanMgr.GetSystemScanMgr", "scanMgr.GetFullState"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "scanMgr.GetSystemScanMgr": boundObject("N=1:77"), "bound:GetFullState": { type: "list", items: ["sites"] } } }, { ...handTicked().options, allowed });
  const handle = (await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS)).bridgeSessionID;
  const { pilots, session } = built;
  const park = await pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  // The formations, which michelle asks for by name as it makes its park: the park's own asking is the client's call, and is counted.
  assert.deepEqual([session.calls.filter((call) => call.method === "GetFormations"), ledgerOf(pilots, "beyonce.GetFormations")], [[{ service: "beyonce", method: "GetFormations", args: [], kwargs: null }], [{ same: 1 }, "eve/client/script/remote/michelle.py:324"]]);
  // The menu's warp, the autopilot's and the dock, each on the ballpark's object with what the client sends.
  const fly = (method, args, kwargs = null) => pilots.callBoundMethod("beyonce", method, args, kwargs, WHOSE, handle, park.boundHandle);
  await fly("CmdWarpToStuff", ["item", 40000001], { minRange: 0 });
  await fly("CmdWarpToStuffAutopilot", [50000001]);
  await fly("CmdDock", [60000004, SHIP]);
  assert.deepEqual(session.boundCalls.slice(-3).map((call) => [call.method, call.args, call.kwargs]), [
    ["CmdWarpToStuff", ["item", 40000001], { minRange: 0 }], ["CmdWarpToStuffAutopilot", [50000001], null], ["CmdDock", [60000004, SHIP], null],
  ]);
  assert.deepEqual(["CmdWarpToStuff", "CmdWarpToStuffAutopilot", "CmdDock"].map((method) => ledgerOf(pilots, `beyonce.${method}`)), [
    [{ same: 1 }, "eve/client/script/remote/michelle.py:737"],
    [{ same: 1 }, "eve/client/script/parklife/autopilot.py:465"],
    [{ same: 1 }, "eve/client/script/ui/services/menuSvcExtras/movementFunctions.py:517"],
  ]);
  // sensorSuiteService: scanSvc.GetScanMan().GetFullState(), on the object GetSystemScanMgr() answered.
  const scanManager = await pilots.bindObject("scanMgr", "GetSystemScanMgr", [], null, WHOSE, handle);
  const sites = await pilots.callBoundMethod("scanMgr", "GetFullState", [], null, WHOSE, handle, scanManager.boundHandle);
  assert.deepEqual([sites.result, session.boundCalls.at(-1), ledgerOf(pilots, "scanMgr.GetFullState")], [
    { type: "list", items: ["sites"] }, { objectID: "N=1:77", method: "GetFullState", args: [], kwargs: null }, [{ same: 1 }, "eve/client/script/parklife/sensorSuiteService.py:718"],
  ]);
  // Asked of the service by its name it reaches the server so, and the ledger says that is not the client's call.
  await pilots.callMethod("scanMgr", "GetFullState", [], null, WHOSE, handle);
  assert.deepEqual([session.calls.at(-1), ledgerOf(pilots, "scanMgr.GetFullState")[0]], [{ service: "scanMgr", method: "GetFullState", args: [], kwargs: null }, { same: 1, differs: 1 }]);
});

test("another system, another ship or a structure, and the scanner knows of no probes; other changes leave them", async () => {
  for (const [changes, left] of [
    [{ solarsystemid: [SYSTEM, 30000144] }, 0],
    [{ shipid: [SHIP, SHIP + 5] }, 0],
    [{ structureid: [null, 1030000000001] }, 0],
    [{ corpid: [1000044, 98000001] }, 4],
    [{ solarsystemid2: [SYSTEM, SYSTEM] }, 4],
  ]) {
    const { session, feed, scanner } = await scanning();
    feed("launch");
    assert.equal((await scanner()).probes.length, 4);
    session.change(changes);
    // Read from the scanner itself: a snapshot after a move would ask godma about the new place.
    const state = await scanner().catch(() => null);
    assert.equal(state ? state.probes.length : 0, left, JSON.stringify(changes));
  }
});

test("docked, the scanner is the docked answer whatever probes were out", async () => {
  const { pilots, handle } = await selected({}, { now: () => 1234, ...scannerStatics });
  assert.deepEqual((await pilots.readScannerState(handle, WHOSE)).scanner, { inSpace: false, solarSystemID: SYSTEM, shipID: SHIP, maxActiveProbes: 0, launcher: null, probes: [], scanning: false });
});

// ── weapon banks and module damage, through the snapshot ─────────────────────

test("the snapshot's weapon banks and module damage are dogma's, and the banks follow the client's own grouping calls", async () => {
  // The ship of the capacitor test, with what GetAllInfo says of its state: one bank, and a damaged module.
  const allInfo = shipAllInfo(50, SYSTEM);
  const fields = allInfo.args.entries;
  fields.push([Buffer.from("activeShipID"), BigInt(SHIP)]);
  fields.push([Buffer.from("shipState"), [{ type: "dict", entries: [] }, { type: "dict", entries: [] }, { type: "dict", entries: [[BigInt(FITTED_MODULE), { type: "list", items: [BigInt(SHIP + 2)] }]] }, { type: "dict", entries: [] }]]);
  const moduleRow = fields.find(([name]) => name.toString() === "shipInfo")[1].entries[1][1].args.entries;
  moduleRow.find(([name]) => name.toString() === "invItem")[1] = godmaInvItem(FITTED_MODULE, 3636, 53, 7, SHIP, 27);
  moduleRow.find(([name]) => name.toString() === "attributes")[1].entries.push([3, 10]);

  const hand = handTicked();
  const answers = { ...IN_SPACE.answers, "bound:GetAllInfo": allInfo, "bound:LinkWeapons": { type: "dict", entries: [[BigInt(FITTED_MODULE), { type: "list", items: [BigInt(SHIP + 2), BigInt(SHIP + 3)] }]] }, "bound:UnlinkModule": BigInt(SHIP + 3), "bound:UnlinkAllModules": null, "bound:LinkAllWeapons": { type: "dict", entries: [[BigInt(SHIP + 2), [BigInt(SHIP + 3)]]] } };
  const allowed = new Set(["beyonce.MachoBindObject", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo", "dogmaIM.LinkWeapons", "dogmaIM.UnlinkModule", "dogmaIM.UnlinkAllModules", "dogmaIM.LinkAllWeapons", "dogmaIM.Activate"]);
  const built = build({ ...IN_SPACE, answers }, { ...hand.options, now: () => DOGMA_T_MS, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const ship = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship;

  // A module with 10 of its 40 hit points gone, and one bank.
  assert.deepEqual([(await ship()).moduleDamage, (await ship()).weaponBanks], [{ [FITTED_MODULE]: 0.25 }, { [FITTED_MODULE]: [SHIP + 2] }]);
  const { boundHandle } = await built.pilots.bindObject("dogmaIM", "MachoBindObject", [], null, WHOSE, handle);
  const ask = (method, args) => built.pilots.callBoundMethod("dogmaIM", method, args, null, WHOSE, handle, boundHandle);
  // The answer to a link is the ship's banks, anew.
  await ask("LinkWeapons", [SHIP, FITTED_MODULE, SHIP + 3]);
  assert.deepEqual((await ship()).weaponBanks, { [FITTED_MODULE]: [SHIP + 2, SHIP + 3] });
  // The answer to an unlink is the slave that came out.
  await ask("UnlinkModule", [SHIP, FITTED_MODULE]);
  assert.deepEqual((await ship()).weaponBanks, { [FITTED_MODULE]: [SHIP + 2] });
  await ask("UnlinkAllModules", [SHIP]);
  assert.deepEqual((await ship()).weaponBanks, {});
  await ask("LinkAllWeapons", [SHIP]);
  assert.deepEqual((await ship()).weaponBanks, { [SHIP + 2]: [SHIP + 3] });
  // Any other call on the dogma location leaves the banks alone, and the server's own word changes them.
  await ask("Activate", [FITTED_MODULE, "x", null, 1]);
  await ask("Activate", [SHIP, "x", null, 1]);
  assert.deepEqual((await ship()).weaponBanks, { [SHIP + 2]: [SHIP + 3] });
  built.session.notify("OnWeaponBanksChanged", [BigInt(SHIP), { type: "dict", entries: [] }]);
  assert.deepEqual((await ship()).weaponBanks, {});
  // This ship's row names no heat capacities: nothing is known of its racks.
  assert.equal((await ship()).rackHeat, null);
  // The module's damage follows the server's changes: burnt out is 1.
  built.session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, BigInt(FITTED_MODULE), 3, DOGMA_T + 10000000n, 40, 10, DOGMA_T + 10000000n]] }]);
  assert.deepEqual((await ship()).moduleDamage, { [FITTED_MODULE]: 1 });
});

test("the banks follow a grouping asked of the service by its name too, as the page asks it: the client sets them from the answer itself", async () => {
  // clientDogmaLocation.LinkAllWeapons and UnlinkAllWeapons (793 to 803): once the server has answered, the
  // client's own banks are the answer (OnWeaponBanksChanged(shipID, info)), and none (OnWeaponBanksChanged(shipID, {})).
  const allInfo = shipAllInfo(50, SYSTEM);
  const fields = allInfo.args.entries;
  fields.push([Buffer.from("activeShipID"), BigInt(SHIP)]);
  fields.push([Buffer.from("shipState"), [{ type: "dict", entries: [] }, { type: "dict", entries: [] }, { type: "dict", entries: [[BigInt(FITTED_MODULE), { type: "list", items: [BigInt(SHIP + 2)] }]] }, { type: "dict", entries: [] }]]);
  const hand = handTicked();
  let refused = false;
  const refusing = (answer) => () => { if (refused) throw Object.assign(new Error("CustomNotify"), { code: "CALL_REFUSED" }); return answer; };
  const answers = { ...IN_SPACE.answers, "bound:GetAllInfo": allInfo, "bound:UnlinkAllModules": refusing({ type: "dict", entries: [] }), "bound:LinkAllWeapons": refusing({ type: "dict", entries: [[BigInt(SHIP + 2), [BigInt(SHIP + 3)]]] }) };
  const allowed = new Set(["beyonce.MachoBindObject", "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo", "dogmaIM.UnlinkAllModules", "dogmaIM.LinkAllWeapons", "dogmaIM.StopOverload"]);
  const built = build({ ...IN_SPACE, answers }, { ...hand.options, now: () => DOGMA_T_MS, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const banks = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship.weaponBanks;
  const ask = (method, args) => built.pilots.callMethod("dogmaIM", method, args, null, WHOSE, handle);

  assert.deepEqual(await banks(), { [FITTED_MODULE]: [SHIP + 2] });
  await ask("UnlinkAllModules", [SHIP]);
  assert.deepEqual(await banks(), {});
  await ask("LinkAllWeapons", [SHIP]);
  assert.deepEqual(await banks(), { [SHIP + 2]: [SHIP + 3] });
  // A refusal changes nothing the client has: its banks are set after the answer, and there was none.
  refused = true;
  await assert.rejects(ask("UnlinkAllModules", [SHIP]));
  assert.deepEqual(await banks(), { [SHIP + 2]: [SHIP + 3] });
  refused = false;
  // Another call of the dogma location asked by name leaves them alone.
  await ask("StopOverload", [FITTED_MODULE, 3001]);
  assert.deepEqual(await banks(), { [SHIP + 2]: [SHIP + 3] });
  await ask("UnlinkAllModules", [SHIP]);
  assert.deepEqual(await banks(), {});
});

// ── rack heat, through the snapshot ──────────────────────────────────────────

test("the snapshot's rack heat is dogma's: the server's word for a rack, and the client's reckoning from there", async () => {
  // The ship of the capacitor test with its racks' capacities and rates, and its module one that heats.
  const allInfo = shipAllInfo(50, SYSTEM);
  const [shipRow, moduleRow] = allInfo.args.entries.find(([name]) => name.toString() === "shipInfo")[1].entries.map(([, row]) => row.args.entries);
  shipRow.find(([name]) => name.toString() === "attributes")[1].entries.push([1178, 100], [1199, 100], [1200, 100], [1179, 0.01], [1196, 0.01], [1198, 0.01], [1224, 1]);
  moduleRow.find(([name]) => name.toString() === "attributes")[1].entries.push([1180, 0.04]);

  const hand = handTicked();
  let clockMs = DOGMA_T_MS;
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": allInfo } }, { ...hand.options, now: () => clockMs });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const heat = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship.rackHeat;
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

  assert.deepEqual(await heat(), { high: 0, mid: 0, low: 0 });
  // The server says the mid rack is at 50 of its 100: that, and a minute on what the client's formula makes of it.
  built.session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, BigInt(SHIP), 1176, DOGMA_T, 50, 0, DOGMA_T]] }]);
  assert.deepEqual(await heat(), { high: 0, mid: 0.5, low: 0 });
  clockMs += 60000;
  close((await heat()).mid, 0.27440581804701324);
  // The server says the module is heating the high rack: a second on, the client's number for 0.04 from cold.
  built.session.notify("OnHeatAdded", [1175, BigInt(FITTED_MODULE)]);
  clockMs += 1000;
  close((await heat()).high, 0.039210560847676845);
  built.session.notify("OnHeatRemoved", [1175, BigInt(FITTED_MODULE)]);
  clockMs += 60000;
  close((await heat()).high, 0.039210560847676845 * Math.exp(-0.6));
  assert.equal(built.session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1, "all of it without asking again");
});

// ── the warp, through the snapshot ───────────────────────────────────────────

test("a warp ordered at a thing is remembered as the client remembers its own order, and the snapshot says where the warp is aimed", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdWarpToStuff", "beyonce.CmdWarpToStuffAutopilot", "beyonce.CmdStop"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { boundHandle } = await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  const ego = park.ballpark.ball(park.ego);
  const off = (ball) => Math.hypot(ball.newPos.x - ego.newPos.x, ball.newPos.y - ego.newPos.y, ball.newPos.z - ego.newPos.z);
  // Two things on the recorded grid a long way off, in different directions.
  const distant = [...park.ballpark.balls.values()].filter((ball) => !ball.isFree && park.slimItems.has(ball.id) && off(ball) > 1e10);
  const there = distant[0];
  const elsewhere = distant.find((ball) => {
    const cosine = ((ball.newPos.x - ego.newPos.x) * (there.newPos.x - ego.newPos.x) + (ball.newPos.y - ego.newPos.y) * (there.newPos.y - ego.newPos.y) + (ball.newPos.z - ego.newPos.z) * (there.newPos.z - ego.newPos.z)) / (off(ball) * off(there));
    return cosine < 0.9;
  });
  assert.ok(there && elsewhere, "the recorded grid has two far things in different directions");
  const warp = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship.warp;
  const order = (method, args, kwargs = null) => built.pilots.callBoundMethod("beyonce", method, args, kwargs, WHOSE, handle, boundHandle);

  // Flying, not warping: nothing is said of a warp.
  assert.equal(await warp(), null);
  // The pilot's own order, then the server's: a WarpTo for the ship, at the thing.
  await order("CmdWarpToStuff", ["item", there.id], { minRange: 0 });
  const receiveWarp = () => {
    built.session.notify("DoDestinyUpdate", [{ type: "list", items: [[park.currentTime, [Buffer.from("WarpTo"), [BigInt(park.ego), there.newPos.x, there.newPos.y, there.newPos.z, 20000, 3000]]]] }, false]);
    hand.parks[0].tick();
  };
  receiveWarp();
  const aimed = { preparing: true, effectStamp: -2, point: { ...there.newPos }, destinationID: there.id, destinationName: null, actualPoint: { ...there.newPos } };
  assert.deepEqual(await warp(), aimed);
  // A pending order cannot retarget the current WarpTo. A new WarpTo checks its own direction.
  await order("CmdWarpToStuffAutopilot", [elsewhere.id]);
  assert.deepEqual(await warp(), aimed);
  receiveWarp();
  assert.deepEqual(await warp(), { ...aimed, preparing: false, effectStamp: park.ballpark.ball(park.ego).effectStamp, destinationID: null, actualPoint: null });
  await order("CmdWarpToStuffAutopilot", [there.id]);
  receiveWarp();
  assert.equal((await warp()).destinationID, there.id);
  // A warp to something that is no thing in space (a bookmark) forgets the thing, whatever number the bookmark has.
  await order("CmdWarpToStuff", ["bookmark", there.id], { minRange: 0 });
  receiveWarp();
  assert.equal((await warp()).destinationID, null);
  // Another movement order leaves what was remembered alone.
  await order("CmdWarpToStuff", ["item", there.id], { minRange: 0 });
  await order("CmdStop", []);
  receiveWarp();
  assert.equal((await warp()).destinationID, there.id);
  assert.deepEqual(hand.errors, []);
});

// ── what was last aligned to, through the snapshot ───────────────────────────

test("an align is remembered as the client's menu remembers it, until the ship is steered by hand or seen doing something else", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdAlignTo", "beyonce.CmdGotoDirection", "beyonce.CmdStop", "beyonce.CmdOrbit"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { boundHandle } = await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  const ship = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship;
  const order = (method, args, kwargs = null) => built.pilots.callBoundMethod("beyonce", method, args, kwargs, WHOSE, handle, boundHandle);
  const server = (name, args) => {
    built.session.notify("DoDestinyUpdate", [{ type: "list", items: [[park.currentTime, [Buffer.from(name), [BigInt(park.ego), ...args]]]] }, false]);
    hand.parks[0].tick();
  };

  // Just undocked, flying straight out: aligned to nothing.
  assert.deepEqual([(await ship()).mode, (await ship()).alignTarget], ["GOTO", null]);
  // The pilot's own order names a thing: it is kept, and said while the ship flies a course.
  await order("CmdAlignTo", [], { dstID: 40009089, bookmarkID: null });
  assert.deepEqual((await ship()).alignTarget, { itemID: 40009089, bookmark: false });
  // A bookmark instead.
  await order("CmdAlignTo", [], { dstID: null, bookmarkID: 777 });
  assert.deepEqual((await ship()).alignTarget, { itemID: null, bookmark: true });
  // A bookmark has no thing behind it, whatever else the order carries.
  await order("CmdAlignTo", [], { dstID: 40009089, bookmarkID: 777 });
  assert.deepEqual((await ship()).alignTarget, { itemID: null, bookmark: true });
  // An order that names neither keeps nothing.
  await order("CmdAlignTo", [], { dstID: null, bookmarkID: null });
  assert.equal((await ship()).alignTarget, null);
  await order("CmdAlignTo", [], null);
  assert.equal((await ship()).alignTarget, null);
  // It is kept for as long as the ship flies a course, however long that is.
  await order("CmdAlignTo", [], { dstID: 40009089, bookmarkID: null });
  for (let tick = 0; tick < 6; tick += 1) hand.parks[0].tick();
  assert.deepEqual([(await ship()).mode, (await ship()).alignTarget], ["GOTO", { itemID: 40009089, bookmark: false }]);
  // Steered by hand: forgotten.
  await order("CmdGotoDirection", [1, 0, 0]);
  assert.equal((await ship()).alignTarget, null);

  // Ordered from a standstill: the ship is still stopped for a tick or two, and that is not held against it.
  server("Stop", []);
  assert.equal((await ship()).mode, "STOP");
  await order("CmdAlignTo", [], { dstID: 40009089, bookmarkID: null });
  assert.equal((await ship()).alignTarget, null, "not said of a ship that is not yet flying the course");
  server("GotoDirection", [0, 1, 0]);
  assert.deepEqual([(await ship()).mode, (await ship()).alignTarget], ["GOTO", { itemID: 40009089, bookmark: false }]);
  // Seen stopped for longer than that: forgotten, and flying a course again does not bring it back.
  server("Stop", []);
  hand.parks[0].tick();
  hand.parks[0].tick();
  hand.parks[0].tick();
  assert.equal((await ship()).alignTarget, null);
  server("GotoDirection", [0, 0, 1]);
  assert.deepEqual([(await ship()).mode, (await ship()).alignTarget], ["GOTO", null]);
  assert.deepEqual(hand.errors, []);
});

// ── the pilot's clock ────────────────────────────────────────────────────────

/** A pilot in space on the real clock of the test, its park shown that clock when the test says: frames[0]() is one frame. */
async function clockedPilot(sessionOptions = {}) {
  const allInfo = shipAllInfo(50, SYSTEM);
  const [shipRow] = allInfo.args.entries.find(([name]) => name.toString() === "shipInfo")[1].entries.map(([, row]) => row.args.entries);
  shipRow.find(([name]) => name.toString() === "attributes")[1].entries.push([1178, 100], [1199, 100], [1200, 100], [1179, 0.01], [1196, 0.01], [1198, 0.01], [1224, 1]);
  const state = { now: DOGMA_T_MS, frames: [], spaces: [], errors: [] };
  const built = build({ ...IN_SPACE, ...sessionOptions, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": allInfo } }, {
    createSpace(options) {
      const space = createPilotSpace({ ...options, startTicking: (frame) => { state.frames.push(frame); return "timer"; }, stopTicking: () => {} });
      state.spaces.push(space);
      return space;
    },
    onSpaceError: (error, what) => state.errors.push([what, error.message]),
    now: () => state.now,
  });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  /** Real time goes by, a frame every 50 ms; how many steps the park took. */
  const run = (ms) => {
    const before = state.spaces[0].park.currentTime;
    for (let gone = 0; gone < ms; gone += 50) {
      state.now += 50;
      state.frames[0]();
    }
    return state.spaces[0].park.currentTime - before;
  };
  const snapshot = async () => (await built.pilots.readSpaceSnapshot(handle)).space;
  return { built, state, handle, run, snapshot, park: () => state.spaces[0].park };
}
/** The answer of a session that was sent the login function we know (session.js). */
const HANDLER_ANSWER = "TIDI_HANDLER:OK\nPORTRAIT_UPLOAD_HANDLER:OK\nSKILL_EXTRACTOR_ACCESS_TOKEN:OK\n";

test("a pilot's clock is the client's: slowed by the server's notice, and its park, its dogma and its snapshot go by it", async () => {
  const { built, state, run, snapshot, park } = await clockedPilot({ handshakeAnswer: HANDLER_ANSWER });
  const stamp = recordedUpdates[2].args[0].items[0][0];
  // The park's first frame came when it started; a second of frames later the state is applied and the park has stepped.
  assert.equal(run(950), 0);
  assert.equal(park().validState, false);
  // In space with nothing in the park yet, the snapshot still says the pace, and that it has no state (blind, not empty).
  assert.deepEqual(((space) => [space.inSpace, space.ship, space.timeDilation, space.stateValid])(await snapshot()), [true, null, 1, false]);
  run(50);
  assert.deepEqual([park().validState, park().currentTime], [true, stamp + 1]);
  assert.deepEqual(((space) => [space.timeDilation, "stateValid" in space])(await snapshot()), [1, false]);

  // The server slows the system to half pace. The client's clock changes pace two real seconds on.
  built.session.notify("OnSetTimeDilation", [0.5, 0.5, 0]);
  assert.equal(run(2000), 2);
  assert.equal((await snapshot()).timeDilation, 1);
  // From then a step takes two real seconds, and the pilot is shown the pace.
  assert.equal(run(1950), 0);
  assert.equal(run(50), 1);
  assert.equal(run(4000), 2);
  assert.equal((await snapshot()).timeDilation, 0.5);

  // Dogma measures in the same clock: a rack at half its heat, a real minute on, has cooled for thirty seconds.
  const simNow = BigInt(Math.trunc(DOGMA_T_MS + 3000 + 3000)) ;
  const filetime = (simNow + 11644473600000n) * 10000n;
  built.session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, BigInt(SHIP), 1176, filetime, 50, 0, filetime]] }]);
  assert.equal((await snapshot()).ship.rackHeat.mid, 0.5);
  state.now += 60_000;
  const cooled = (await snapshot()).ship.rackHeat.mid;
  assert.ok(Math.abs(cooled - 0.5 * Math.exp(-0.3)) < 1e-9, `${cooled} is not ${0.5 * Math.exp(-0.3)}`);

  // Lifted: full pace again two seconds on.
  built.session.notify("OnSetTimeDilation", [1, 1, 100000000]);
  state.frames[0]();
  run(2050);
  assert.equal((await snapshot()).timeDilation, 1);
  assert.equal(run(2000), 2);
  assert.deepEqual(state.errors, []);
});

test("the park's clock is the pilot's: a rebase moves the park, and a pilot never given the handler keeps the real clock", async () => {
  const { built, run, snapshot, park } = await clockedPilot();
  run(1000);
  assert.equal(park().validState, true);
  // The notice goes unheard: a step a second, and nothing to show.
  built.session.notify("OnSetTimeDilation", [0.5, 0.5, 0]);
  assert.equal(run(6000), 6);
  assert.equal((await snapshot()).timeDilation, 1);
  // A rebase is the park's whoever the pilot is: half a second on, and the next step is half a second later.
  built.session.notify("DoSimClockRebase", [[134359220000000000n, 134359220005000000n]]);
  assert.equal(run(1000), 0);
  assert.equal(run(500), 1);
  // Docked or in space, the snapshot says the pace.
  const docked = build({}, { now: () => DOGMA_T_MS });
  const { bridgeSessionID: handle } = await docked.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.deepEqual(((space) => [space.inSpace, space.timeDilation])((await docked.pilots.readSpaceSnapshot(handle)).space), [false, 1]);
});

test("between two ticks a pilot's snapshot moves: the ship is where the client draws it at each reading", async () => {
  const { state, run, snapshot, park } = await clockedPilot();
  run(3000);
  assert.equal(park().validState, true);
  const tick = park().currentTime;
  const places = [];
  for (let reads = 0; reads < 4; reads += 1) {
    const space = await snapshot();
    places.push({ position: space.ship.position, speed: Math.hypot(space.ship.velocity.x, space.ship.velocity.y, space.ship.velocity.z), sampledAtMs: space.sampledAtMs });
    state.now += 200;
  }
  // No step was taken in those 600 ms, and the ship moved 200 ms of travel between each reading and the next.
  assert.equal(park().currentTime, tick);
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  for (let reads = 1; reads < 4; reads += 1) {
    assert.ok(Math.abs(far(places[reads].position, places[reads - 1].position) - 341 * 0.2) < 1e-3, `${far(places[reads].position, places[reads - 1].position)} m`);
    assert.ok(Math.abs(places[reads].speed - 341) < 1e-6);
    assert.equal(places[reads].sampledAtMs, tick * 1000);
  }
  // The first reading was taken at the step: where the ship was a tick before the park's place for it.
  const ball = park().ballpark.ball(SHIP);
  assert.deepEqual(places[0].position, { x: ball.oldPos.x, y: ball.oldPos.y, z: ball.oldPos.z });
});

// ── calls the client makes on a moniker ──────────────────────────────────────

/** The ship of the capacitor test with its module online in the first medium slot, and what godma is told a module is. */
function fittedAllInfo({ online = true, locationID = STATION } = {}) {
  const allInfo = shipAllInfo(50, locationID);
  const moduleRow = allInfo.args.entries.find(([name]) => name.toString() === "shipInfo")[1].entries[1][1].args.entries;
  // An active effect, as godma.RefreshItemEffects reads one: the effect's ID, then its environment; whether it runs is in the sixth place.
  const line = [BigInt(FITTED_MODULE), PILOT, BigInt(SHIP), null, null, [], 16, DOGMA_T, 0, 0];
  if (online) moduleRow.find(([name]) => name.toString() === "activeEffects")[1].entries.push([16, line]);
  return allInfo;
}
/** The static data's effects for the two module types these tests fit: an afterburner, and a made-up module with two effects to switch on. */
const TYPE_EFFECTS = {
  21857: [
    { effectID: 13, name: "medPower", effectCategoryID: 0, durationAttributeID: null },
    { effectID: 16, name: "online", effectCategoryID: 1, durationAttributeID: null },
    { effectID: 3175, name: "overloadSelfSpeedBonus", effectCategoryID: 5, durationAttributeID: null },
    { effectID: 6731, name: "moduleBonusAfterburner", effectCategoryID: 1, durationAttributeID: 73 },
  ],
};
const MODULE_PAIRS = new Set(["ship.MachoBindObject", "ship.Undock", "dogmaIM.Activate", "dogmaIM.Deactivate"]);
const moduleOptions = (more = {}) => ({ typeEffects: (typeID) => TYPE_EFFECTS[typeID] ?? [], typeAttribute: () => null, allowed: MODULE_PAIRS, ...more });

test("two held GamePort pilots resolve their fitted module against the current login catalog", async t => {
  const { createEffectiveCatalog } = require("../src/effectiveCatalog");
  const { createStaticData } = require("../src/staticData");
  const { pilotTypeLookups } = require("../src/gamePort/pilots");
  const { GamePortSession } = require("../src/gamePort/session");
  const { loginProgram, marshal } = require("./helpers/catalogLogin");
  const catalog = createEffectiveCatalog();
  const data = createStaticData(catalog);
  const moduleID = 2100000921, effectID = 2100000998;
  const wrapped = name => loginProgram({
    additions: {
      itemTypes: [{ typeID: moduleID, groupID: 46, categoryID: 7, name: "Fixture module", published: true }],
      typeDogma: { [moduleID]: { typeID: moduleID, attributes: {}, effects: [effectID], defaultEffectID: effectID } },
    },
    effects: { [effectID]: { effectID, name, effectCategoryID: 1 } },
  });
  const allInfo = fittedAllInfo({ locationID: SYSTEM });
  const [, moduleRow] = allInfo.args.entries[0][1].entries;
  moduleRow[1].args.entries.find(([key]) => key.toString() === "invItem")[1].fields.typeID = moduleID;
  const fields = [FIELDS, { userid: ACCOUNT + 1, userName: "other" }];
  const built = build({ ...IN_SPACE, userid: name => name === "other" ? ACCOUNT + 1 : ACCOUNT,
    answers: { ...IN_SPACE.answers, "bound:GetAllInfo": allInfo, "charUnboundMgr.GetCharacterSelectionData":
      selectionData([characterRow(), characterRow({ characterID: PILOT + 1 })]) },
  }, { ...handTicked().options, ...pilotTypeLookups(() => data), allowed: MODULE_PAIRS });
  t.after(() => built.pilots.shutdown());

  const handles = [];
  for (const [i, program] of [wrapped("fixtureCycle"), marshal("ordinary_login()")].entries()) {
    new GamePortSession({ transport: {}, onLoginProgram: catalog.observeLogin })._runHandshakeFunction(program);
    const selected = await built.pilots.selectCharacter([PILOT + i, null, true], null, fields[i]);
    handles.push(selected.bridgeSessionID);
  }
  assert.equal(built.pilots.size, 2);
  async function checkEffect(name) {
    for (const [i, handle] of handles.entries()) {
      await built.pilots.callMethod("dogmaIM", "Deactivate", [FITTED_MODULE, ""], null, fields[i], handle);
      assert.deepEqual(built.made[i].boundCalls.findLast(call => call.method === "Deactivate").args, [FITTED_MODULE, name]);
    }
  }
  await checkEffect("fixtureCycle");
  new GamePortSession({ transport: {}, onLoginProgram: catalog.observeLogin })._runHandshakeFunction(wrapped("updatedCycle"));
  await checkEffect("updatedCycle");
});

test("undock is made as the client makes it: on the ship object bound for the station, with the online modules by slot", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": fittedAllInfo() } }, moduleOptions());
  // The BFF's route asks the service by name, with an empty list.
  await pilots.callMethod("ship", "Undock", [SHIP, false], { onlineModules: [] }, FIELDS, handle);
  assert.equal(session.calls.some((call) => call.service === "ship"), false, "nothing was asked of the service by name");
  // godma PrimeLocation registers the passive ship inventory after its rows (godma.py 2380 to 2397),
  // before the ship's moniker carries Undock. Registration does not List or fetch its self row.
  assert.deepEqual(session.binds, [{ service: "dogmaIM", params: [STATION, 15] }, { service: "invbroker", params: [STATION, 15] }, { service: "ship", params: [STATION, 15] }]);
  assert.deepEqual(session.boundCalls.filter((call) => call.method !== "GetAvailableTurretSlots").map((call) => [call.objectID, call.method]), [["N=1:1", "GetAllInfo"], ["N=1:2", "GetInventoryFromId"], ["N=1:4", "Undock"]]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:4", method: "Undock", args: [SHIP, false], kwargs: { onlineModules: { type: "dict", entries: [[19, FITTED_MODULE]] } } });
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "ship.Undock").statuses, { reshaped: 1 });

  // Asked again (the contraband question answered, say): while the pilot is docked in a station gameui makes the ship's
  // moniker anew each time, so the ship is bound again, carrying the call. Godma's dogma location is kept, and not primed again.
  await pilots.callMethod("ship", "Undock", [SHIP, true], { onlineModules: [] }, FIELDS, handle);
  assert.deepEqual([session.binds.length, session.binds.at(-1), session.carried], [4, { service: "ship", params: [STATION, 15] }, ["GetAllInfo", "GetInventoryFromId", "Undock", "Undock"]]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:5", method: "Undock", args: [SHIP, true], kwargs: { onlineModules: { type: "dict", entries: [[19, FITTED_MODULE]] } } });
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
});

test("a module whose online effect is not running is not among the online modules, and with no dogma the tally says the call differs", async () => {
  const offline = await selected({ answers: { "bound:GetAllInfo": fittedAllInfo({ online: false }) } }, moduleOptions());
  await offline.pilots.callMethod("ship", "Undock", [SHIP, false], { onlineModules: [] }, FIELDS, offline.handle);
  assert.deepEqual(offline.session.boundCalls.at(-1).kwargs, { onlineModules: { type: "dict", entries: [] } });
  assert.deepEqual(offline.pilots.callLedger().find((row) => row.pair === "ship.Undock").statuses, { reshaped: 1 });
  // Dogma cannot be asked: the undock is still sent, on the moniker, and counted as not the client's.
  const blind = await selected({ answers: { "bound:GetAllInfo": () => { throw sessionError("GAME_CALL_FAILED", "no"); } } }, moduleOptions());
  await blind.pilots.callMethod("ship", "Undock", [SHIP, false], { onlineModules: [] }, FIELDS, blind.handle);
  assert.deepEqual(blind.session.boundCalls.at(-1), { objectID: "N=1:2", method: "Undock", args: [SHIP, false], kwargs: { onlineModules: { type: "dict", entries: [] } } });
  const row = blind.pilots.callLedger().find((each) => each.pair === "ship.Undock");
  assert.deepEqual(row.statuses, { differs: 1 });
  assert.match(row.note, /online modules by slot/);
});

test("a module is overloaded and cooled as the client does it: on the dogma location, with the module's own overload effect", async () => {
  const hand = handTicked();
  const allowed = new Set([...MODULE_PAIRS, "dogmaIM.Overload", "dogmaIM.StopOverload"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": fittedAllInfo({ locationID: SYSTEM }) } }, { ...hand.options, ...moduleOptions({ allowed }) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const made = () => session.boundCalls.findLast((call) => call.method === "Overload" || call.method === "StopOverload");
  const row = (pair) => built.pilots.callLedger().find((each) => each.pair === pair);
  // godma.py 2075: GetDogmaLM().Overload(itemID, effectID). Asked by the service's name, and made on godma's own dogma location.
  await built.pilots.callMethod("dogmaIM", "Overload", [FITTED_MODULE, 3175], null, WHOSE, handle);
  assert.equal(session.calls.some((call) => call.service === "dogmaIM" && call.method === "Overload"), false, "nothing was asked of the service by name");
  const location = session.boundCalls.find((call) => call.method === "GetAllInfo").objectID;
  assert.deepEqual(made(), { objectID: location, method: "Overload", args: [FITTED_MODULE, 3175], kwargs: null });
  // (Asked by name and made on the moniker is counted as reshaped, with the client's arguments or not.)
  assert.deepEqual(row("dogmaIM.Overload").statuses, { reshaped: 1 });
  // 2120: StopOverload, the same two.
  await built.pilots.callMethod("dogmaIM", "StopOverload", [FITTED_MODULE, 3175], null, WHOSE, handle);
  assert.deepEqual(made(), { objectID: location, method: "StopOverload", args: [FITTED_MODULE, 3175], kwargs: null });
  assert.deepEqual(row("dogmaIM.StopOverload").statuses, { reshaped: 1 });
  // The BFF's route names no effect: it is given the module's own, as the client's button finds it.
  await built.pilots.callMethod("dogmaIM", "Overload", [FITTED_MODULE, 0], null, WHOSE, handle);
  assert.deepEqual(made().args, [FITTED_MODULE, 3175]);
  assert.deepEqual(row("dogmaIM.Overload").statuses, { reshaped: 2 });
  // Another of the module's effects is not its overload effect: it goes as it came, and is counted as not the client's.
  await built.pilots.callMethod("dogmaIM", "StopOverload", [FITTED_MODULE, 6731], null, WHOSE, handle);
  assert.deepEqual(made().args, [FITTED_MODULE, 6731]);
  assert.deepEqual(row("dogmaIM.StopOverload").statuses, { reshaped: 1, differs: 1 });
  assert.match(row("dogmaIM.StopOverload").note, /overload effect/);
  // A module godma does not know: no effect of its own to name or to hold the call to.
  await built.pilots.callMethod("dogmaIM", "Overload", [FITTED_MODULE + 1, 3175], null, WHOSE, handle);
  assert.deepEqual(made().args, [FITTED_MODULE + 1, 3175]);
  assert.deepEqual(row("dogmaIM.Overload").statuses, { reshaped: 2, differs: 1 });
  // One dogma location for all of it, godma's own.
  assert.equal(session.binds.filter((bind) => bind.service === "dogmaIM").length, 1);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
});

test("a module's repair is begun and ended as godma does both: on the dogma location, the module alone", async () => {
  const hand = handTicked();
  const allowed = new Set([...MODULE_PAIRS, "dogmaIM.InitiateModuleRepair", "dogmaIM.StopModuleRepair"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": fittedAllInfo({ locationID: SYSTEM }), "bound:InitiateModuleRepair": true, "bound:StopModuleRepair": true } }, { ...hand.options, ...moduleOptions({ allowed }) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const made = () => session.boundCalls.findLast((call) => call.method.endsWith("ModuleRepair"));
  const row = (pair) => built.pilots.callLedger().find((each) => each.pair === pair);
  // godma.py 2227 and 2261, asked by the service's name and made on godma's own dogma location.
  const begun = await built.pilots.callMethod("dogmaIM", "InitiateModuleRepair", [FITTED_MODULE], null, WHOSE, handle);
  assert.equal(begun.result, true);
  const location = session.boundCalls.find((call) => call.method === "GetAllInfo")?.objectID ?? session.boundCalls[0].objectID;
  assert.deepEqual(made(), { objectID: location, method: "InitiateModuleRepair", args: [FITTED_MODULE], kwargs: null });
  await built.pilots.callMethod("dogmaIM", "StopModuleRepair", [FITTED_MODULE], null, WHOSE, handle);
  assert.deepEqual(made(), { objectID: location, method: "StopModuleRepair", args: [FITTED_MODULE], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "dogmaIM" && call.method.endsWith("ModuleRepair")), false, "nothing was asked of the service by name");
  // (Asked by name and made on the moniker is counted as reshaped.) A call that is not the client's goes as it came.
  assert.deepEqual([row("dogmaIM.InitiateModuleRepair").statuses, row("dogmaIM.StopModuleRepair").statuses], [{ reshaped: 1 }, { reshaped: 1 }]);
  await built.pilots.callMethod("dogmaIM", "InitiateModuleRepair", [FITTED_MODULE, 1], null, WHOSE, handle);
  assert.deepEqual(made().args, [FITTED_MODULE, 1]);
  assert.deepEqual(row("dogmaIM.InitiateModuleRepair").statuses, { reshaped: 1, differs: 1 });
  assert.match(row("dogmaIM.InitiateModuleRepair").note, /one module/);
  // One dogma location for all of it.
  assert.equal(session.binds.filter((bind) => bind.service === "dogmaIM").length, 1);
});

test("ammunition is loaded and unloaded as the client does both: on the dogma location, the modules and the charges as lists, naming the ship the session is flying", async () => {
  const hand = handTicked();
  const allowed = new Set([...MODULE_PAIRS, "dogmaIM.LoadAmmo", "dogmaIM.UnloadAmmo"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": fittedAllInfo({ locationID: SYSTEM }), "bound:LoadAmmo": null, "bound:UnloadAmmo": null } }, { ...hand.options, ...moduleOptions({ allowed }) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const made = () => session.boundCalls.findLast((call) => call.method === "LoadAmmo" || call.method === "UnloadAmmo");
  const row = (pair) => built.pilots.callLedger().find((each) => each.pair === pair);
  const [CHARGES, MORE_CHARGES, OTHER_MODULE, OTHER_SHIP] = [SHIP + 7, SHIP + 8, SHIP + 2, SHIP + 50];
  const listOf = (...items) => ({ type: "list", items });
  // clientDogmaLocation.py 991: one module by its ID, the charges a list, and the ship as where they lie. Asked by
  // the service's name, as the page asks, and made on the dogma location.
  await built.pilots.callMethod("dogmaIM", "LoadAmmo", [SHIP, FITTED_MODULE, [CHARGES], SHIP], null, WHOSE, handle);
  const location = made().objectID;
  assert.deepEqual(made(), { objectID: location, method: "LoadAmmo", args: [SHIP, FITTED_MODULE, listOf(CHARGES), SHIP], kwargs: null });
  // 996: several modules, as a list.
  await built.pilots.callMethod("dogmaIM", "LoadAmmo", [SHIP, [FITTED_MODULE, OTHER_MODULE], [CHARGES, MORE_CHARGES], SHIP], null, WHOSE, handle);
  assert.deepEqual(made(), { objectID: location, method: "LoadAmmo", args: [SHIP, listOf(FITTED_MODULE, OTHER_MODULE), listOf(CHARGES, MORE_CHARGES), SHIP], kwargs: null });
  // 1140: the modules a list, and the place a tuple, which is what an array is on the wire.
  await built.pilots.callMethod("dogmaIM", "UnloadAmmo", [SHIP, [FITTED_MODULE], [SHIP, PILOT, 5]], null, WHOSE, handle);
  assert.deepEqual(made(), { objectID: location, method: "UnloadAmmo", args: [SHIP, listOf(FITTED_MODULE), [SHIP, PILOT, 5]], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "dogmaIM" && (call.method === "LoadAmmo" || call.method === "UnloadAmmo")), false, "nothing was asked of the service by name");
  assert.deepEqual([row("dogmaIM.LoadAmmo").statuses, row("dogmaIM.UnloadAmmo").statuses], [{ reshaped: 2 }, { reshaped: 1 }]);
  // Another ship than the one the session is flying: it goes shaped as it came, and is counted as not the client's.
  await built.pilots.callMethod("dogmaIM", "LoadAmmo", [OTHER_SHIP, FITTED_MODULE, [CHARGES], OTHER_SHIP], null, WHOSE, handle);
  assert.deepEqual(made().args, [OTHER_SHIP, FITTED_MODULE, listOf(CHARGES), OTHER_SHIP]);
  await built.pilots.callMethod("dogmaIM", "UnloadAmmo", [OTHER_SHIP, [FITTED_MODULE], [OTHER_SHIP, PILOT, 5]], null, WHOSE, handle);
  assert.deepEqual(made().args, [OTHER_SHIP, listOf(FITTED_MODULE), [OTHER_SHIP, PILOT, 5]]);
  assert.deepEqual([row("dogmaIM.LoadAmmo").statuses, row("dogmaIM.UnloadAmmo").statuses], [{ reshaped: 2, differs: 1 }, { reshaped: 1, differs: 1 }]);
  assert.match(row("dogmaIM.LoadAmmo").note, /ship its session is flying/);
  assert.match(row("dogmaIM.UnloadAmmo").note, /ship its session is flying/);
  assert.equal(session.binds.filter((bind) => bind.service === "dogmaIM").length, 1);
});

test("the weapons are linked and unlinked as the client does both: on the dogma location, naming the ship the session is flying", async () => {
  const hand = handTicked();
  const allowed = new Set([...MODULE_PAIRS, "dogmaIM.LinkAllWeapons", "dogmaIM.UnlinkAllModules"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": fittedAllInfo({ locationID: SYSTEM }), "bound:LinkAllWeapons": { type: "dict", entries: [] }, "bound:UnlinkAllModules": null } }, { ...hand.options, ...moduleOptions({ allowed }) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const made = () => session.boundCalls.findLast((call) => call.method === "LinkAllWeapons" || call.method === "UnlinkAllModules");
  const row = (pair) => built.pilots.callLedger().find((each) => each.pair === pair);
  // clientDogmaLocation.py 800 and 794, asked by the service's name and made on the dogma location.
  await built.pilots.callMethod("dogmaIM", "LinkAllWeapons", [SHIP], null, WHOSE, handle);
  const location = made().objectID;
  assert.deepEqual(made(), { objectID: location, method: "LinkAllWeapons", args: [SHIP], kwargs: null });
  await built.pilots.callMethod("dogmaIM", "UnlinkAllModules", [SHIP], null, WHOSE, handle);
  assert.deepEqual(made(), { objectID: location, method: "UnlinkAllModules", args: [SHIP], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "dogmaIM" && (call.method === "LinkAllWeapons" || call.method === "UnlinkAllModules")), false, "nothing was asked of the service by name");
  assert.deepEqual([row("dogmaIM.LinkAllWeapons").statuses, row("dogmaIM.UnlinkAllModules").statuses], [{ reshaped: 1 }, { reshaped: 1 }]);
  // Another ship than the one the session is flying: it goes as it came, and is counted as not the client's.
  await built.pilots.callMethod("dogmaIM", "UnlinkAllModules", [SHIP + 1], null, WHOSE, handle);
  assert.deepEqual(made().args, [SHIP + 1]);
  assert.deepEqual(row("dogmaIM.UnlinkAllModules").statuses, { reshaped: 1, differs: 1 });
  assert.match(row("dogmaIM.UnlinkAllModules").note, /ship its session is flying/);
  assert.equal(session.binds.filter((bind) => bind.service === "dogmaIM").length, 1);
});

test("a module is switched on and off as the client does it: on the dogma location bound for where the pilot is, its effect named", async () => {
  const hand = handTicked();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": fittedAllInfo({ locationID: SYSTEM }) } }, { ...hand.options, ...moduleOptions() });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const binds = () => session.binds.filter((bind) => bind.service === "dogmaIM");
  // The last switching on or off: godma asks for the targets beside it, in its own time.
  const switched = () => session.boundCalls.findLast((call) => call.method === "Activate" || call.method === "Deactivate");
  // The BFF's route: by the service's name, no effect named, -1 for "go on".
  await built.pilots.callMethod("dogmaIM", "Activate", [FITTED_MODULE, "", null, -1], null, WHOSE, handle);
  assert.equal(session.calls.some((call) => call.service === "dogmaIM" && call.method === "Activate"), false);
  assert.deepEqual(binds(), [{ service: "dogmaIM", params: [SYSTEM, 5] }]);
  const location = session.boundCalls.find((call) => call.method === "GetAllInfo").objectID;
  assert.deepEqual(switched(), { objectID: location, method: "Activate", args: [FITTED_MODULE, "moduleBonusAfterburner", null, 1000], kwargs: null });
  // With a count of the caller's. An afterburner is aimed at nothing: the target that came with it is not sent.
  await built.pilots.callMethod("dogmaIM", "Activate", [FITTED_MODULE, "moduleBonusAfterburner", 4242, 0], null, WHOSE, handle);
  assert.deepEqual(switched().args, [FITTED_MODULE, "moduleBonusAfterburner", null, 0]);
  await built.pilots.callMethod("dogmaIM", "Deactivate", [FITTED_MODULE, ""], null, WHOSE, handle);
  assert.deepEqual(switched(), { objectID: location, method: "Deactivate", args: [FITTED_MODULE, "moduleBonusAfterburner"], kwargs: null });
  // One dogma location for all of it, godma's own.
  assert.equal(binds().length, 1);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
  // A module godma was never told of: sent as it came, and counted as not the client's.
  await built.pilots.callMethod("dogmaIM", "Activate", [FITTED_MODULE + 50, "", null, -1], null, WHOSE, handle);
  assert.deepEqual(switched().args, [FITTED_MODULE + 50, "", null, -1]);
  const tally = Object.fromEntries(built.pilots.callLedger().map((row) => [row.pair, row.statuses]));
  assert.deepEqual([tally["dogmaIM.Activate"], tally["dogmaIM.Deactivate"]], [{ reshaped: 2, differs: 1 }, { reshaped: 1 }]);

  // The pilot is somewhere else: the dogma location is bound again for there.
  session.attributes.solarsystemid = SYSTEM + 1;
  session.attributes.solarsystemid2 = SYSTEM + 1;
  session.change({ solarsystemid: [SYSTEM, SYSTEM + 1], solarsystemid2: [SYSTEM, SYSTEM + 1] });
  await built.pilots.callMethod("dogmaIM", "Deactivate", [FITTED_MODULE, "moduleBonusAfterburner"], null, WHOSE, handle);
  assert.deepEqual(binds().at(-1), { service: "dogmaIM", params: [SYSTEM + 1, 5] });
  assert.equal(binds().length, 2);
});

test("which effect a module is switched on by, and whether it repeats, are the module button's rules on the static data", async () => {
  const effects = {
    ...TYPE_EFFECTS,
    // Two effects a pilot could switch on: the client tells them apart by a flag the static data here lacks.
    7001: [{ effectID: 10, name: "targetAttack", effectCategoryID: 2, durationAttributeID: 51 }, { effectID: 101, name: "useMissiles", effectCategoryID: 1, durationAttributeID: 51 }],
    // A target effect with no duration, and a module that forbids repeating.
    7002: [{ effectID: 55, name: "oneShot", effectCategoryID: 2, durationAttributeID: null }],
    7003: [{ effectID: 101, name: "useMissiles", effectCategoryID: 1, durationAttributeID: 51 }],
    7004: [{ effectID: 16, name: "online", effectCategoryID: 1, durationAttributeID: null }, { effectID: 12, name: "hiPower", effectCategoryID: 0, durationAttributeID: null }],
    // A missile, whose own effect is the one aimed at a target.
    7005: [{ effectID: 9, name: "missileLaunching", effectCategoryID: 2, durationAttributeID: null }],
  };
  const fits = async (typeID, more = {}, loaded = null) => {
    const allInfo = fittedAllInfo({ locationID: SYSTEM });
    const shipInfo = allInfo.args.entries.find(([name]) => name.toString() === "shipInfo")[1];
    shipInfo.entries[1][1].args.entries.find(([name]) => name.toString() === "invItem")[1].fields.typeID = typeID;
    // A charge in the module, as GetAllInfo lists one: keyed by (ship, flag, type), its quantity an attribute.
    if (loaded !== null) {
      const id = [BigInt(SHIP), 19, loaded];
      shipInfo.entries.push([id, keyVal([["itemID", id], ["time", DOGMA_T], ["attributes", { type: "dict", entries: [[805, 20]] }], ["activeEffects", { type: "dict", entries: [] }]])]);
    }
    const hand = handTicked();
    const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": allInfo } }, { ...hand.options, typeEffects: (id) => effects[id] ?? [], typeAttribute: () => null, allowed: MODULE_PAIRS, ...more });
    const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
    return async (args) => {
      await built.pilots.callMethod("dogmaIM", "Activate", args, null, WHOSE, handle);
      return built.session.boundCalls.findLast((call) => call.method === "Activate").args;
    };
  };
  assert.deepEqual(await (await fits(21857))([FITTED_MODULE, "", null, -1]), [FITTED_MODULE, "moduleBonusAfterburner", null, 1000]);
  // Two candidates: unnamed. Named by the caller, it repeats by its own duration.
  assert.deepEqual(await (await fits(7001))([FITTED_MODULE, "", null, -1]), [FITTED_MODULE, "", null, -1]);
  assert.deepEqual(await (await fits(7001))([FITTED_MODULE, "useMissiles", null, -1]), [FITTED_MODULE, "useMissiles", null, 1000]);
  // No duration: once. Its effect is aimed at a target, and the target goes with it.
  assert.deepEqual(await (await fits(7002))([FITTED_MODULE, "", 9, -1]), [FITTED_MODULE, "oneShot", 9, 0]);
  // An effect that is not aimed at one is sent none, named by the caller or not: the client's button fills a target in for a target effect alone.
  assert.deepEqual(await (await fits(21857))([FITTED_MODULE, "", 9, -1]), [FITTED_MODULE, "moduleBonusAfterburner", null, 1000]);
  // A launcher's useMissiles is an activation effect, but the button asks the charge loaded (GetRelevantEffect): a missile is aimed, and keeps the target.
  assert.deepEqual(await (await fits(7003, {}, 7005))([FITTED_MODULE, "useMissiles", 9, 0]), [FITTED_MODULE, "useMissiles", 9, 0]);
  assert.deepEqual(await (await fits(7003, {}, 7005))([FITTED_MODULE, "", 9, -1]), [FITTED_MODULE, "useMissiles", 9, 1000]);
  // A charge whose default effect is not aimed: none. An empty launcher the client would not fire at all: the target goes as it came.
  assert.deepEqual(await (await fits(7003, {}, 21857))([FITTED_MODULE, "useMissiles", 9, 0]), [FITTED_MODULE, "useMissiles", null, 0]);
  assert.deepEqual(await (await fits(7003))([FITTED_MODULE, "useMissiles", 9, 0]), [FITTED_MODULE, "useMissiles", 9, 0]);
  // Where the effect is not known, or is not one of the type's, the target goes as it came.
  assert.deepEqual(await (await fits(7001))([FITTED_MODULE, "", 9, -1]), [FITTED_MODULE, "", 9, -1]);
  assert.deepEqual(await (await fits(21857))([FITTED_MODULE, "somethingElse", 9, 0]), [FITTED_MODULE, "somethingElse", 9, 0]);
  // The module forbids repeating (attribute 1014): once, though the effect has a duration.
  const asked = [];
  const launcher = await fits(7003, { typeAttribute: (typeID, attributeID) => { asked.push([typeID, attributeID]); return 1; } });
  assert.deepEqual(await launcher([FITTED_MODULE, "", null, -1]), [FITTED_MODULE, "useMissiles", null, 0]);
  assert.deepEqual(asked.at(-1), [7003, 1014]);
  // Nothing to switch on: online is not it, and nor is a passive effect.
  assert.deepEqual(await (await fits(7004))([FITTED_MODULE, "", null, -1]), [FITTED_MODULE, "", null, -1]);
  // An effect that is not one of the type's: whether it repeats is not known.
  assert.deepEqual(await (await fits(21857))([FITTED_MODULE, "somethingElse", null, -1]), [FITTED_MODULE, "somethingElse", null, -1]);
});

test("a call on a handle the BFF bound itself is shaped with what the pilot knows as well", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": fittedAllInfo() } }, moduleOptions());
  const ship = await pilots.bindObject("ship", "MachoBindObject", [[STATION, 15]], null, WHOSE, handle);
  await pilots.callBoundMethod("ship", "Undock", [SHIP, false], null, WHOSE, handle, ship.boundHandle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:4", method: "Undock", args: [SHIP, false], kwargs: { onlineModules: { type: "dict", entries: [[19, FITTED_MODULE]] } } });
});

test("whatever is asked of ship or dogmaIM by name is made on the moniker, read against the client or not", async () => {
  const allowed = new Set(["dogmaIM.ItemGetInfo", "dogmaIM.AddTarget", "dogmaIM.OverloadRack", "dogmaIM.CreateNewbieShip", "ship.LeaveShip", "ship.GetShipConfiguration", "ship.LaunchDrones", "ship.GetShipFittingInfo", "station.GetGuests"]);
  const { pilots, session, handle } = await selected({ answers: { "bound:ItemGetInfo": { type: "list", items: [9001] } } }, { allowed });
  const made = () => session.boundCalls.at(-1);
  const chosen = session.calls.length;
  const byName = () => session.calls.slice(chosen).filter((call) => call.method !== "ShipGetInfo").map((call) => `${call.service}.${call.method}`);

  // A read, with the server's answer handed back as any call's is.
  const targets = await pilots.callMethod("dogmaIM", "ItemGetInfo", [SHIP], null, FIELDS, handle);
  assert.deepEqual([targets.service, targets.method, targets.result], ["dogmaIM", "ItemGetInfo", { type: "list", items: [9001] }]);
  assert.deepEqual(session.binds, [{ service: "dogmaIM", params: [STATION, 15] }]);
  assert.deepEqual(made(), { objectID: "N=1:1", method: "ItemGetInfo", args: [SHIP], kwargs: null });
  await pilots.callMethod("dogmaIM", "AddTarget", [9001], null, FIELDS, handle);
  assert.deepEqual(made(), { objectID: "N=1:1", method: "AddTarget", args: [9001], kwargs: null });
  // One nobody has read against the client: still on the moniker, with its arguments as the BFF spelt them.
  await pilots.callMethod("dogmaIM", "OverloadRack", [7], null, FIELDS, handle);
  assert.deepEqual(made(), { objectID: "N=1:1", method: "OverloadRack", args: [7], kwargs: null });
  // The ship's: its own moniker, made anew for each call while the pilot is docked in a station, and what the pilot knows filled in.
  await pilots.callMethod("ship", "GetShipConfiguration", [], null, FIELDS, handle);
  assert.deepEqual(session.binds.at(-1), { service: "ship", params: [STATION, 15] });
  assert.deepEqual(made(), { objectID: "N=1:2", method: "GetShipConfiguration", args: [SHIP], kwargs: null });
  await pilots.callMethod("ship", "LaunchDrones", [[[11, 1]], PILOT, false], null, FIELDS, handle);
  assert.deepEqual(made(), { objectID: "N=1:3", method: "LaunchDrones", args: [{ type: "list", items: [[11, 1]] }, null, false], kwargs: null });
  await pilots.callMethod("ship", "LeaveShip", [SHIP], null, FIELDS, handle);
  assert.deepEqual(made(), { objectID: "N=1:4", method: "LeaveShip", args: [SHIP], kwargs: null });
  assert.deepEqual(session.binds.map((bind) => bind.service), ["dogmaIM", "ship", "ship", "ship"], "one object for the dogma location, and one for each call of the ship's");
  assert.deepEqual(byName(), [], "nothing of either was asked by the service's name");

  // The few the client asks by name are asked by name; so is everything of every other service.
  await pilots.callMethod("dogmaIM", "CreateNewbieShip", [SHIP, STATION], null, FIELDS, handle);
  await pilots.callMethod("ship", "GetShipFittingInfo", [77], null, FIELDS, handle);
  await pilots.callMethod("station", "GetGuests", [], null, FIELDS, handle);
  assert.deepEqual(byName(), ["dogmaIM.CreateNewbieShip", "ship.GetShipFittingInfo", "station.GetGuests"]);

  // The tally: asked by name and made on the moniker is not the client's call as the BFF spelt it, even with the client's arguments.
  // The corvette's is the client's as it stands: by name, the pilot's own ship and where it is docked. Godma has
  // not been primed here, so the hull's group is not known, and the call is judged by the rest.
  const tally = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, row.statuses]));
  assert.deepEqual(
    [tally["dogmaIM.ItemGetInfo"], tally["dogmaIM.AddTarget"], tally["dogmaIM.OverloadRack"], tally["ship.GetShipConfiguration"], tally["ship.LaunchDrones"], tally["ship.LeaveShip"], tally["dogmaIM.CreateNewbieShip"]],
    [{ reshaped: 1 }, { reshaped: 1 }, { reshaped: 1 }, { reshaped: 1 }, { reshaped: 1 }, { reshaped: 1 }, { same: 1 }],
  );
});

test("a call on a handle the BFF bound itself, with the client's arguments, is counted as the client's call", async () => {
  const allowed = new Set(["dogmaIM.MachoBindObject", "dogmaIM.GetTargets"]);
  const { pilots, session, handle } = await selected({}, { allowed });
  const bound = await pilots.bindObject("dogmaIM", "MachoBindObject", [[STATION, 15]], null, WHOSE, handle);
  await pilots.callBoundMethod("dogmaIM", "GetTargets", [], null, WHOSE, handle, bound.boundHandle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "GetTargets", args: [], kwargs: null });
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "dogmaIM.GetTargets").statuses, { same: 1 });
});

// ── the account's own calls, with no character chosen ───────────────────────

const ACCOUNT_PAIRS = ["charUnboundMgr.GetCharCreationInfo", "charUnboundMgr.ValidateNameEx", "charUnboundMgr.CreateCharacterWithDoll", "charUnboundMgr.SelectCharacterID"];

/** Timers that fire only when told to: `live` are the ones set and neither cleared nor fired. */
function handTimers() {
  const set = [];
  return {
    set,
    get live() { return set.filter((timer) => !timer.cleared && !timer.fired); },
    setTimeout(action, delay) { const timer = { action, delay, cleared: false, fired: false }; set.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    fire(timer) { timer.fired = true; timer.action(); },
  };
}

/** A transport that may make the account's calls, with its timers in hand. */
function accountBuild(sessionOptions = {}, pilotOptions = {}) {
  const timers = handTimers();
  const built = build(sessionOptions, { allowed: new Set(["dogmaIM.ShipGetInfo", "station.GetGuests", ...ACCOUNT_PAIRS]), timers, ...pilotOptions });
  return { ...built, timers, get session() { return built.session; } };
}
const creationInfo = (pilots, fields = FIELDS) => pilots.accountCall("charUnboundMgr", "GetCharCreationInfo", [], null, fields);

test("a roster of IDs is named once on the account connection and survives selection", async () => {
  const roster = selectionData([
    keyVal([["characterID", PILOT], ["stationID", STATION], ["solarSystemID", SYSTEM]]),
    characterRow({ characterID: PILOT + 1 }),
    keyVal([["characterID", PILOT + 2]]),
  ]);
  roster[0].items.push(keyVal([["userID", ACCOUNT]]));
  const { pilots, made } = accountBuild({ answers: {
    "charUnboundMgr.GetCharacterSelectionData": roster,
    "config.GetMultiOwnersEx": [
      ["typeID", "ownerID", "ownerName"],
      [[1373, PILOT, Buffer.from("Local Pilot")], [1375, PILOT + 1, "Another Name"]],
    ],
  } }, { allowed: new Set([...ACCOUNT_PAIRS, "charUnboundMgr.GetCharacterSelectionData"]) });
  const read = () => pilots.accountCall("charUnboundMgr", "GetCharacterSelectionData", [], null, FIELDS);
  const { result } = await read();
  const [named, kept, missing] = result[2].items.map(row => Object.fromEntries(row.args.entries));
  assert.equal(Object.fromEntries(result[0].items[0].args.entries).userName, FIELDS.userName);
  assert.equal(named.characterName, "Local Pilot");
  assert.equal(named.typeID, 1373);
  assert.equal(kept.characterName, "Test Pilot");
  assert.equal(missing.characterName, undefined);
  assert.deepEqual(made[0].calls.at(-1), { service: "config", method: "GetMultiOwnersEx",
    args: [{ type: "list", items: [PILOT, PILOT + 2] }], kwargs: null });
  await pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.deepEqual((await read()).result, result);
  assert.equal(made.length, 1);
  assert.equal(made[0].calls.filter(call => call.method === "GetCharacterSelectionData").length, 1);
  assert.deepEqual(made[0].calls.filter(call => call.method === "GetCompletedAchievementsAndClientEventCount")
    .map(call => call.service), ["monolithTaskTrackerMgr"]);
});

test("activating and saving a resculpt both retire the selected pilot's roster cache", async () => {
  let state = 0, gender = 1;
  const selection = "charUnboundMgr.GetCharacterSelectionData";
  const activate = "userSvc.ActivateCharacterReSculpt";
  const update = "paperDollServer.UpdateExistingCharacterFull";
  const answers = {
    [selection]: () => selectionData([characterRow({ paperdollState: state, gender })]),
    [activate]: () => { state = 1; return null; },
    [update]: () => { state = 0; gender = 0; return null; },
  };
  const { pilots, session, handle } = await selected({ answers }, { allowed: new Set([selection, activate, update]) });
  const read = async () => {
    const { result } = await pilots.callMethod("charUnboundMgr", "GetCharacterSelectionData", [], null, FIELDS, handle);
    const row = Object.fromEntries(result[2].items[0].args.entries);
    return [row.paperdollState, row.gender, row.characterName];
  };
  assert.deepEqual(await read(), [0, 1, "Test Pilot"]);
  await pilots.callMethod("userSvc", "ActivateCharacterReSculpt", [100], null, FIELDS, handle);
  assert.deepEqual(await read(), [1, 1, "Test Pilot"]);
  await pilots.callMethod("paperDollServer", "UpdateExistingCharacterFull", [PILOT, {}, {}, true], { flush: true }, FIELDS, handle);
  assert.deepEqual(await read(), [0, 0, "Test Pilot"]);
  assert.deepEqual(await read(), [0, 0, "Test Pilot"]);
  assert.equal(session.calls.filter(c => c.method === "GetCharacterSelectionData").length, 3);
});

test("an account's own call logs in as the account and asks, with no character chosen", async () => {
  const info = { type: "dict", entries: [[Buffer.from("races"), { type: "list", items: [] }]] };
  const { pilots, made, timers } = accountBuild({ answers: { "charUnboundMgr.GetCharCreationInfo": info } });
  const outcome = await creationInfo(pilots);

  assert.equal(made.length, 1);
  const [session] = made;
  assert.deepEqual(session.logins, [["test", ""]]);
  // Nothing of the selection screen is asked: the call and no other.
  assert.deepEqual(session.calls, [{ service: "charUnboundMgr", method: "GetCharCreationInfo", args: [], kwargs: null }]);
  // The answer in the gateway's own form, with nothing pushed, since nobody is listening on this connection.
  assert.deepEqual(outcome, {
    service: "charUnboundMgr",
    method: "GetCharCreationInfo",
    result: { type: "dict", entries: [["races", { type: "list", items: [] }]] },
    notifications: [],
  });
  assert.equal(pilots.size, 0, "no pilot is held for it");
  // The connection waits a little for the next thing asked, and is closed when nothing comes.
  assert.equal(session.closed, false);
  assert.deepEqual(timers.live.map((timer) => timer.delay), [5000]);
  timers.fire(timers.live[0]);
  assert.equal(session.closed, true);
  assert.equal(timers.live.length, 0);
});

test("how long the account's connection waits is the transport's to be told", async () => {
  const { pilots, timers } = accountBuild({}, { accountIdleMs: 1234 });
  await creationInfo(pilots);
  assert.deepEqual(timers.live.map((timer) => timer.delay), [1234]);
});

test("what is asked for an account in one go is asked on one connection, as the client's screen is one", async () => {
  const { pilots, made, timers } = accountBuild({ answers: { "charUnboundMgr.ValidateNameEx": 1, "charUnboundMgr.CreateCharacterWithDoll": 140000042 } });
  await creationInfo(pilots);
  const [afterFirst] = timers.live;
  await pilots.accountCall("charUnboundMgr", "ValidateNameEx", ["Zaphod Beeblebrox"], null, FIELDS);
  await pilots.accountCall("charUnboundMgr", "CreateCharacterWithDoll", ["Zaphod Beeblebrox", 2, 1, 8, null, null, 0], null, FIELDS);

  assert.equal(made.length, 1, "one connection");
  assert.deepEqual(made[0].logins, [["test", ""]], "one login");
  assert.deepEqual(made[0].calls.map((call) => call.method), ["GetCharCreationInfo", "ValidateNameEx", "CreateCharacterWithDoll"]);
  // Each call puts the hanging up off: the wait is from the last of them.
  assert.equal(afterFirst.cleared, true);
  assert.equal(timers.set.length, 3);
  assert.equal(timers.live.length, 1);
  assert.equal(made[0].closed, false);
  timers.fire(timers.live[0]);
  assert.equal(made[0].closed, true);

  // Asked again after that: a new connection, logged in again.
  await creationInfo(pilots);
  assert.equal(made.length, 2);
  assert.deepEqual(made[1].logins, [["test", ""]]);
  assert.equal(made[1].closed, false);
});

test("calls made at once share the one login, and the connection is not closed under one of them", async () => {
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  const { pilots, made, timers } = accountBuild({ answers: { "charUnboundMgr.ValidateNameEx": () => waiting, "charUnboundMgr.GetCharCreationInfo": "info" } });
  const slow = pilots.accountCall("charUnboundMgr", "ValidateNameEx", ["A Name"], null, FIELDS);
  const quick = await creationInfo(pilots);
  assert.equal(quick.result, "info");
  assert.equal(made.length, 1);
  assert.equal(made[0].logins.length, 1);
  // One call is still out: nothing is counting down to hang up on it.
  assert.equal(timers.live.length, 0);
  release(1);
  assert.equal((await slow).result, 1);
  assert.equal(timers.live.length, 1);
  assert.equal(made[0].closed, false);
});

test("the selection screen's image server and corporation logos come on the account's connection, with no character chosen", async () => {
  const tickers = [
    { type: "list", items: ["corporationID", "tickerName", "shape1", "shape2", "shape3", "color1", "color2", "color3"].map((column) => Buffer.from(column)) },
    { type: "list", items: [{ type: "list", items: [98000001, Buffer.from("TEST"), 415, null, 560, 674, null, 671] }] },
  ];
  const { pilots, made, timers } = accountBuild({ answers: { "config.GetMultiCorpTickerNamesEx": tickers } });
  // An NPC corporation's logo is the client's own, and is not asked of the server.
  const pictures = await pilots.selectionPictures([98000001, 1000044, 98000002, 98000001], FIELDS);
  assert.deepEqual(made[0].calls, [{ service: "config", method: "GetMultiCorpTickerNamesEx", args: [{ type: "list", items: [98000001, 98000002] }], kwargs: null }]);
  assert.deepEqual([...pictures.corpLogos], [[98000001, { shapes: [415, null, 560], colors: [674, null, 671] }], [98000002, null]]);
  assert.equal(pictures.imageServer, null, "the login named none");
  assert.equal(pilots.size, 0);

  // The login's own global config names the image server. With no player corporation nothing is asked.
  made[0].loginResponse = { type: "dict", entries: [[Buffer.from("config_vals"), { type: "dict", entries: [[Buffer.from("imageserverurl"), Buffer.from("http://images.test/")]] }]] };
  assert.deepEqual(await pilots.selectionPictures([1000044], FIELDS), { imageServer: "http://images.test/", corpLogos: new Map() });
  assert.equal(made.length, 1, "one connection");
  assert.equal(made[0].calls.length, 1);
  assert.equal(timers.live.length, 1, "which closes when nothing more is asked");
});

test("an account's own call is sent as the retail client sends it, and counted", async () => {
  const { pilots, session: _unused, made } = accountBuild({ answers: { "charUnboundMgr.ValidateNameEx": 1, "charUnboundMgr.CreateCharacterWithDoll": 140000042 } });
  // The client's second argument: how many names it has checked before this one.
  assert.equal((await pilots.accountCall("charUnboundMgr", "ValidateNameEx", ["Zaphod Beeblebrox"], null, FIELDS)).result, 1);
  assert.deepEqual(made[0].calls[0].args, [{ type: "wstring", value: "Zaphod Beeblebrox" }, 0]);
  // What the registry cannot make the client's goes as it was given, bridge JSON turned to what the wire takes.
  const created = await pilots.accountCall("charUnboundMgr", "CreateCharacterWithDoll", ["Zaphod Beeblebrox", 2, 1, 8, { type: "Buffer", data: [1, 2] }, null, 0], { flag: 1 }, FIELDS);
  assert.equal(created.result, 140000042);
  assert.deepEqual(made[0].calls[1].args, [{ type: "wstring", value: "Zaphod Beeblebrox" }, 2, 1, 8, Buffer.from([1, 2]), null, 0]);
  assert.deepEqual(made[0].calls[1].kwargs, { flag: 1 });
  const tally = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, row.statuses]));
  assert.deepEqual(tally["charUnboundMgr.ValidateNameEx"], { reshaped: 1 });
  assert.deepEqual(tally["charUnboundMgr.CreateCharacterWithDoll"], { differs: 1 });
});

test("an answer of nothing is null, as the gateway says it", async () => {
  const { pilots } = accountBuild({ answers: { "charUnboundMgr.GetCharCreationInfo": () => undefined } });
  assert.equal((await creationInfo(pilots)).result, null);
});

test("each account has its own connection", async () => {
  const { pilots, made, timers } = accountBuild({ userid: (userName) => (userName === "test" ? ACCOUNT : 5) });
  await creationInfo(pilots);
  await creationInfo(pilots, { userid: 5, userName: "test2" });
  await creationInfo(pilots);
  assert.deepEqual(made.map((session) => session.logins), [[["test", ""]], [["test2", ""]]]);
  assert.deepEqual(made.map((session) => session.calls.length), [2, 1]);
  // Hanging up on one leaves the other.
  assert.equal(timers.live.length, 2);
  timers.fire(timers.live[0]);
  assert.deepEqual(made.map((session) => session.closed).sort(), [false, true]);
});

// One connection for each account: a login closes every other session of its user (sessionMgr.CloseUserSessions,
// carbon/common/script/sys/sessions.py 764), so a second connection beside the pilot would close the pilot.
test("an account's own call is asked on the connection of its pilot, and makes no second", async () => {
  const { pilots, made } = accountBuild();
  const { bridgeSessionID: handle } = await pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await creationInfo(pilots);
  assert.equal(made.length, 1, "the pilot's connection, not a second");
  assert.equal(made[0].calls.some((call) => call.method === "GetCharCreationInfo"), true);
  assert.equal(made[0].closed, false);
  assert.equal(pilots.size, 1);
  // The pilot's session still answers.
  await pilots.callMethod("station", "GetGuests", [], null, FIELDS, handle);
});

test("an account's own call needs to know whose it is, before anything is connected", async () => {
  let connects = 0;
  const { pilots, made } = accountBuild({}, { connect: async () => { connects += 1; return {}; } });
  await rejects(creationInfo(pilots, { userName: "test" }), "CALL_INVALID", /userid/);
  await rejects(creationInfo(pilots, { userid: 0, userName: "test" }), "CALL_INVALID", /userid/);
  await rejects(creationInfo(pilots, { userid: ACCOUNT }), "CALL_INVALID", /name/);
  await rejects(creationInfo(pilots, { userid: ACCOUNT, userName: "   " }), "CALL_INVALID", /name/);
  await rejects(pilots.accountCall("charUnboundMgr", "GetCharCreationInfo", [], null, undefined), "CALL_INVALID");
  await rejects(creationInfo(pilots, null), "CALL_INVALID");
  assert.equal(connects, 0);
  assert.equal(made.length, 0);
});

test("the account's name is logged in as it stands, without the space around it", async () => {
  const { pilots, made } = accountBuild();
  await creationInfo(pilots, { userid: ACCOUNT, userName: "  test " });
  assert.deepEqual(made[0].logins, [["test", ""]]);
});

test("an account's own call is held to the allowlist, and never chooses a character", async () => {
  let connects = 0;
  const { pilots, made } = accountBuild({}, { connect: async () => { connects += 1; return {}; } });
  await rejects(pilots.accountCall("charUnboundMgr", "DeleteCharacter", [PILOT], null, FIELDS), "CALL_NOT_ALLOWED", /allowlist/);
  // On the allowlist, for the selection that keeps its session. Here it would bring a character online on a connection nobody keeps.
  await rejects(pilots.accountCall("charUnboundMgr", "SelectCharacterID", [PILOT, null, true], null, FIELDS), "CALL_NOT_ALLOWED", /selecting/);
  assert.equal(connects, 0);
  assert.equal(made.length, 0);
});

test("a name that logs in as another account is not asked on that account's behalf", async () => {
  const { pilots, made, timers } = accountBuild({ userid: 99 });
  await rejects(creationInfo(pilots), "CALL_REFUSED", /different account/);
  assert.deepEqual(made[0].calls, []);
  assert.equal(made[0].closed, true);
  assert.equal(timers.live.length, 0, "and nothing is left counting down");
  // Not kept for the next call either: it is tried afresh.
  await rejects(creationInfo(pilots), "CALL_REFUSED", /different account/);
  assert.equal(made.length, 2);
});

test("the server saying no to the account is an answer: the connection stays", async () => {
  const { pilots, made, timers } = accountBuild({
    answers: { "charUnboundMgr.CreateCharacterWithDoll": () => { throw refusedBy("CharNameInvalid", "That name is taken."); }, "charUnboundMgr.GetCharCreationInfo": "info" },
  });
  await assert.rejects(pilots.accountCall("charUnboundMgr", "CreateCharacterWithDoll", ["Taken"], null, FIELDS), (error) => {
    assert.equal(error.code, "CALL_REFUSED");
    assert.equal(error.message, "That name is taken.");
    assert.deepEqual(error.refusal, { key: "CharNameInvalid", values: {} });
    return true;
  });
  assert.equal(made[0].closed, false);
  assert.equal(timers.live.length, 1);
  assert.equal((await creationInfo(pilots)).result, "info");
  assert.equal(made.length, 1, "the next thing is asked on the same connection");
});

test("an account's own call fails as a call fails, and a connection that failed is not asked again", async () => {
  const unreachable = createGamePortPilots({ connect: async () => { throw new Error("ECONNREFUSED"); }, allowed: new Set(ACCOUNT_PAIRS), timers: handTimers() });
  await rejects(creationInfo(unreachable), "EVE_GATEWAY_UNREACHABLE");
  await rejects(creationInfo(unreachable), "EVE_GATEWAY_UNREACHABLE");

  // The login refused: what the session said, as a failed call.
  const refusedLogin = accountBuild({ loginError: sessionError("LOGIN_REFUSED", "The server refused the login.") });
  await rejects(creationInfo(refusedLogin.pilots), "CALL_FAILED", /GetCharCreationInfo failed: The server refused the login\./);
  assert.equal(refusedLogin.session.closed, true);
  assert.equal(refusedLogin.timers.live.length, 0);

  // The connection goes while the call is out. No session was handed out, so none is reported lost.
  const lost = { now: true };
  const dropped = accountBuild({ answers: { "charUnboundMgr.GetCharCreationInfo": () => { if (lost.now) throw sessionError("CONNECTION_LOST"); return "info"; } } });
  await rejects(creationInfo(dropped.pilots), "CALL_FAILED", /closed the connection/);
  assert.equal(dropped.made[0].closed, true);
  assert.equal(dropped.timers.live.length, 0);
  lost.now = false;
  assert.equal((await creationInfo(dropped.pilots)).result, "info");
  assert.equal(dropped.made.length, 2, "the next call opens another");

  // No answer in time: what state the connection is in nobody knows, so it is not kept.
  const slow = accountBuild({ answers: { "charUnboundMgr.GetCharCreationInfo": () => { throw sessionError("CALL_TIMEOUT"); } } });
  await rejects(creationInfo(slow.pilots), "EVE_GATEWAY_TIMEOUT");
  assert.equal(slow.session.closed, true);
});

test("the server hanging up on a waiting account connection is not found out by the next call", async () => {
  const { pilots, made, timers } = accountBuild({ answers: { "charUnboundMgr.GetCharCreationInfo": "info" } });
  await creationInfo(pilots);
  made[0].drop();
  assert.equal(timers.live.length, 0, "nothing is left counting down to close what is closed");
  assert.equal((await creationInfo(pilots)).result, "info");
  assert.equal(made.length, 2);
  assert.equal(made[1].closed, false);
  // An old connection going does not take the new one with it.
  made[0].close();
  assert.equal((await creationInfo(pilots)).result, "info");
  assert.equal(made.length, 2);
});

test("shutting the transport down hangs up on the accounts too", async () => {
  const { pilots, made, timers } = accountBuild();
  await creationInfo(pilots);
  pilots.shutdown();
  assert.equal(made[0].closed, true);
  assert.equal(timers.live.length, 0);
});

test("a call failing late on a connection already given up does not cost the account its new one", async () => {
  let failLate;
  const late = new Promise((resolve, reject) => { failLate = reject; });
  const state = { lost: true };
  const { pilots, made } = accountBuild({
    answers: {
      "charUnboundMgr.ValidateNameEx": () => late,
      "charUnboundMgr.GetCharCreationInfo": () => {
        if (!state.lost) return "info";
        state.lost = false;
        throw sessionError("CONNECTION_LOST");
      },
    },
  });
  // Two calls out on the first connection. One loses it at once; the other hears later.
  const second = pilots.accountCall("charUnboundMgr", "ValidateNameEx", ["A Name"], null, FIELDS);
  second.catch(() => {});
  await rejects(creationInfo(pilots), "CALL_FAILED", /closed the connection/);
  assert.equal((await creationInfo(pilots)).result, "info");
  assert.equal(made.length, 2, "a second connection");
  failLate(sessionError("CONNECTION_CLOSED"));
  await rejects(second, "CALL_FAILED", /closed the connection/);
  assert.equal(made[1].closed, false);
  assert.equal((await creationInfo(pilots)).result, "info");
  assert.equal(made.length, 2, "still the second connection");
});

test("a connection waiting to be closed does not keep the process alive", async () => {
  const let_go = [];
  const timers = {
    setTimeout(action, delay) { const timer = { action, delay, unref() { let_go.push(timer); return timer; } }; return timer; },
    clearTimeout() {},
  };
  const { pilots } = accountBuild({}, { timers });
  await creationInfo(pilots);
  assert.deepEqual(let_go.map((timer) => timer.delay), [5000]);
});

// ── saved fittings ──────────────────────────────────────────────────────────

test("saved fittings are asked with the owner the pilot's own client would name", async () => {
  const pairs = ["charFittingMgr.GetFittings", "corpFittingMgr.GetFittings", "allianceFittingMgr.GetFittings"];
  const { pilots, session, handle } = await selected({}, { allowed: new Set(["dogmaIM.ShipGetInfo", ...pairs]) });
  for (const pair of pairs) await pilots.callMethod(pair.split(".")[0], "GetFittings", [], null, FIELDS, handle);
  const asked = () => session.calls.filter((call) => call.method === "GetFittings").map((call) => [call.service, call.args]);
  // The character and its corporation from the session; no alliance, so that one goes as the BFF sent it.
  assert.deepEqual(asked(), [["charFittingMgr", [PILOT]], ["corpFittingMgr", [1000044]], ["allianceFittingMgr", []]]);
  session.attributes.allianceid = 99000001;
  await pilots.callMethod("allianceFittingMgr", "GetFittings", [], null, FIELDS, handle);
  assert.deepEqual(asked().at(-1), ["allianceFittingMgr", [99000001]]);
  const tally = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, row.statuses]));
  assert.deepEqual(tally["charFittingMgr.GetFittings"], { reshaped: 1 });
  assert.deepEqual(tally["corpFittingMgr.GetFittings"], { reshaped: 1 });
  assert.deepEqual(tally["allianceFittingMgr.GetFittings"], { differs: 1, reshaped: 1 });
});

// ── the corporation registry ─────────────────────────────────────────────────

const REGISTRY_PAIRS = { allowed: new Set(["corpRegistry.GetCorporation", "corpRegistry.GetShareholders", "ship.LeaveShip", "account.GetTransactions"]) };

test("the corporation registry is asked on its moniker, bound for the pilot's corporation, as the client's corp service binds it", async () => {
  const { pilots, session, handle } = await selected({}, REGISTRY_PAIRS);
  session.calls.length = 0;
  await pilots.callMethod("corpRegistry", "GetCorporation", [], null, FIELDS, handle);
  await pilots.callMethod("corpRegistry", "GetShareholders", [98000001], null, FIELDS, handle);
  // Moniker('corpRegistry', session.corpid): bound once, as the character was chosen, and both calls made on what it bound.
  assert.deepEqual([session.registryAtChoosing.binds, session.binds], [[{ service: "corpRegistry", params: 1000044 }], []]);
  const registry = session.registryAtChoosing.boundCalls[0].objectID;
  assert.deepEqual(session.boundCalls.map((call) => [call.objectID, call.method, call.args, call.kwargs]), [
    [registry, "GetCorporation", [], null],
    [registry, "GetShareholders", [98000001], null],
  ]);
  // Nothing was asked of the service by its name.
  assert.deepEqual(session.calls.filter((call) => call.service === "corpRegistry"), []);
  // Asked by name and made on the moniker: the ledger says the call was not the BFF's as it stood.
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "corpRegistry.GetCorporation").statuses, { same: 1 });
});

test("the registry's moniker is the corporation's: kept when the pilot moves, bound again when the corporation changes", async () => {
  const { pilots, session, handle } = await selected({}, REGISTRY_PAIRS);
  const ask = () => pilots.callMethod("corpRegistry", "GetCorporation", [], null, FIELDS, handle);
  await ask();
  // A ship's moniker is for the place (and, docked in a station, for the one call); the registry's is neither. (Another station, so the pilot stays docked.)
  const leave = () => pilots.callMethod("ship", "LeaveShip", [SHIP], null, FIELDS, handle);
  await leave();
  await leave();
  session.attributes.stationid = 60000004;
  session.change({ stationid: [STATION, 60000004] });
  await leave();
  await ask();
  // The registry was bound as the character was chosen, and not again.
  assert.deepEqual(session.registryAtChoosing.binds, [{ service: "corpRegistry", params: 1000044 }]);
  assert.deepEqual(session.binds.map((bind) => [bind.service, bind.params]), [["ship", [STATION, 15]], ["ship", [STATION, 15]], ["ship", [60000004, 15]]]);
  // Another corporation: another registry, bound once by whatever is asked of it first.
  session.attributes.corpid = 98000001;
  session.change({ corpid: [1000044, 98000001] });
  await ask();
  await settled();
  assert.deepEqual(session.binds.filter((bind) => bind.service === "corpRegistry"), [{ service: "corpRegistry", params: 98000001 }]);
  const objects = session.boundCalls.filter((call) => call.method === "GetCorporation").map((call) => call.objectID);
  assert.deepEqual([objects[0], objects[1]], [session.registryAtChoosing.boundCalls[0].objectID, objects[0]]);
  assert.notEqual(objects[1], objects[2]);
});

// What the client's services ask of the registry as their character is chosen, in the order of a recorded login.
const REGISTRY_READS = ["GetAggressionSettings", "GetEveOwners", "GetMyApplications"];
const REGISTRY_KEPT_PAIRS = { allowed: new Set([...REGISTRY_PAIRS.allowed, ...REGISTRY_READS.map((method) => `corpRegistry.${method}`), "corpRegistry.RegisterNewAggressionSettings", "someService.GetAggressionSettings"]) };
/** A corporation's aggression settings and a pilot's applications in the server's form, with a made-up number to tell one answer from another. */
const aggressionOf = (enableAfter) => ({ type: "object", name: "crimewatch.corp_aggression.settings.AggressionSettings", args: { type: "dict", entries: [["_enableAfter", enableAfter], ["_disableAfter", null]] } });
// bco_applications70-95: corporationID -> list of application DBRows, not a
// list of scalars. These are the DBRow fields exposed by the native decoder;
// applicationText is Unicode (recorded acceptance, DBTYPE_WSTR130).
const applicationsOf = (applicationID) => ({ type: "dict", entries: [[98000001, { type: "list", items: [{ type: "packedrow", header: null, columns: [], values: [], fields: { applicationID, corporationID: 98000001, characterID: PILOT, applicationText: { type: "wstring", value: "" }, status: 0 } }] }]] });
/** A registry that answers the settings and the applications with the count of times each was asked. */
function registryAnswers(more = {}) {
  const times = {};
  const counted = (method, answer) => () => answer(times[method] = (times[method] || 0) + 1);
  return { "bound:GetAggressionSettings": counted("GetAggressionSettings", aggressionOf), "bound:GetMyApplications": counted("GetMyApplications", applicationsOf), "bound:GetEveOwners": { type: "list", items: [] }, ...more };
}
const registryRead = async (pilots, handle, method, who = FIELDS) => (await pilots.callMethod("corpRegistry", method, [], null, who, handle)).result;
/** What was asked of a registry after the choosing. */
const registryCalls = (session) => session.boundCalls.filter(onRegistry).map((call) => call.method);

test("a character chosen has its corporation's registry bound, and asked what the client's services ask of it then", async () => {
  const { pilots, session } = await selected({}, REGISTRY_KEPT_PAIRS);
  const { binds, carried, boundCalls } = session.registryAtChoosing;
  // Moniker('corpRegistry', session.corpid), bound for its own sake; then the three on what it bound, each with nothing.
  assert.deepEqual([binds, carried], [[{ service: "corpRegistry", params: 1000044 }], [null]]);
  assert.deepEqual(boundCalls, REGISTRY_READS.map((method) => ({ objectID: "N=2:1", method, args: [], kwargs: null })));
  // The address book's come between the members' names and the applications, as in a recorded login. The
  // choosing waits for all of them, and not for the table of agents, which is asked for behind them.
  assert.deepEqual(sentLast(session, 4), ["GetAggressionSettings", "GetEveOwners", "GetContactList", "GetInitialState", ...CHOSEN_LAST]);
  // Nothing was asked of the service by its name, and each is in the ledger as the client's own call.
  assert.deepEqual(session.calls.filter((call) => call.service === "corpRegistry"), []);
  assert.deepEqual(REGISTRY_READS.map((method) => ledgerOf(pilots, `corpRegistry.${method}`)), [
    [{ same: 1 }, "eve/client/script/ui/services/crimewatchSvc.py:615"],
    [{ same: 1 }, "eve/client/script/ui/services/corporation/bco_members.py:136"],
    [{ same: 1 }, "eve/client/script/ui/services/corporation/bco_applications.py:72"],
  ]);
});

test("the corporation's aggression settings and personal applications are retained; explicit member owner reads still ask", async () => {
  const { pilots, session, handle } = await selected({ answers: registryAnswers() }, REGISTRY_KEPT_PAIRS);
  // Read at the choosing: answered as the server answered then, with nothing asked and nothing more in the ledger.
  assert.deepEqual([await registryRead(pilots, handle, "GetAggressionSettings"), await registryRead(pilots, handle, "GetAggressionSettings")], [aggressionOf(1), aggressionOf(1)]);
  assert.deepEqual([registryCalls(session), session.binds, ledgerOf(pilots, "corpRegistry.GetAggressionSettings")[0]], [[], [], { same: 1 }]);
  // bco_members keeps IDs from the login reply (110-151), separately from raw owner rows.
  // An explicit GetEveOwners RPC still asks the server; the new corporationMemberIDs seam reads retained IDs.
  await registryRead(pilots, handle, "GetEveOwners");
  await registryRead(pilots, handle, "GetEveOwners");
  assert.deepEqual([registryCalls(session), session.binds, ledgerOf(pilots, "corpRegistry.GetEveOwners")[0]], [["GetEveOwners", "GetEveOwners"], [], { same: 1, reshaped: 2 }]);
  assert.deepEqual(session.boundCalls.map((call) => call.objectID), ["N=2:1", "N=2:1"]);
  // bco_applications.py22-95 retains the personal dictionary until charid changes;
  // OnCorporationApplicationChanged replaces its native rows, even across corpid.
  assert.deepEqual([await registryRead(pilots, handle, "GetMyApplications"), await registryRead(pilots, handle, "GetMyApplications")], [applicationsOf(1), applicationsOf(1)]);
  assert.deepEqual([registryCalls(session).slice(2), ledgerOf(pilots, "corpRegistry.GetMyApplications")[0]], [[], { same: 1 }]);
  // A read of the same name on another service is that service's own, asked and noted as any call is.
  await pilots.callMethod("someService", "GetAggressionSettings", [], null, FIELDS, handle);
  assert.deepEqual([session.calls.at(-1).service, ledgerOf(pilots, "someService.GetAggressionSettings")[0]], ["someService", { unchecked: 1 }]);
  // Another account's session reads nothing.
  await assert.rejects(pilots.callMethod("corpRegistry", "GetAggressionSettings", [], null, { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("the server's word of the corporation's aggression settings is what is kept, and a director's own change is not", async () => {
  const { pilots, session, handle } = await selected({ answers: registryAnswers({ "bound:RegisterNewAggressionSettings": aggressionOf(90) }) }, REGISTRY_KEPT_PAIRS);
  // crimewatchSvc.OnCorpAggressionSettingsChange(aggressionSettings): they are what the server says.
  session.notify("OnCorpAggressionSettingsChange", [aggressionOf(77)]);
  assert.deepEqual(await registryRead(pilots, handle, "GetAggressionSettings"), aggressionOf(77));
  // Another notice of the corporation's changes nothing kept.
  session.notify("OnCorporationChanged", [aggressionOf(78)]);
  session.notify("OnCorporationApplicationChanged", [98000001, PILOT, 5, null]);
  assert.deepEqual([await registryRead(pilots, handle, "GetAggressionSettings"), registryCalls(session)], [aggressionOf(77), []]);
  // corp_ui_home's button, RegisterNewAggressionSettings(bool), on the registry: what it answers is for the window
  // that asked. What crimewatchSvc keeps changes by the server's notice, and not by the call.
  const pressed = await pilots.callMethod("corpRegistry", "RegisterNewAggressionSettings", [true], null, FIELDS, handle);
  assert.deepEqual([pressed.result, session.boundCalls.at(-1)], [aggressionOf(90), { objectID: "N=2:1", method: "RegisterNewAggressionSettings", args: [true], kwargs: null }]);
  assert.deepEqual(ledgerOf(pilots, "corpRegistry.RegisterNewAggressionSettings"), [{ reshaped: 1 }, "eve/client/script/ui/shared/neocom/corporation/corp_ui_home.py:634"]);
  assert.deepEqual(await registryRead(pilots, handle, "GetAggressionSettings"), aggressionOf(77));
  // A notice that says nothing leaves nothing kept: the settings are asked for when they are next wanted, and kept.
  session.notify("OnCorpAggressionSettingsChange", null);
  assert.deepEqual([await registryRead(pilots, handle, "GetAggressionSettings"), await registryRead(pilots, handle, "GetAggressionSettings")], [aggressionOf(2), aggressionOf(2)]);
  assert.deepEqual([registryCalls(session), ledgerOf(pilots, "corpRegistry.GetAggressionSettings")[0]], [["RegisterNewAggressionSettings", "GetAggressionSettings"], { same: 2 }]);
});

test("in another corporation its registry is bound and asked its settings and its members' names, and not the pilot's applications", async () => {
  const { pilots, session, handle } = await selected({ answers: registryAnswers() }, REGISTRY_KEPT_PAIRS);
  // crimewatchSvc.ProcessSessionChange and bco_members.OnSessionChanged: at once, with nothing having asked.
  session.attributes.corpid = 98000001;
  session.change({ corpid: [1000044, 98000001] });
  await settled();
  assert.deepEqual([session.binds, session.carried], [[{ service: "corpRegistry", params: 98000001 }], [null]]);
  assert.deepEqual(session.boundCalls.map((call) => [call.objectID, call.method, call.args]), [["N=2:2", "GetAggressionSettings", []], ["N=2:2", "GetEveOwners", []]]);
  // The settings kept are the new corporation's.
  assert.deepEqual(await registryRead(pilots, handle, "GetAggressionSettings"), aggressionOf(2));
  assert.deepEqual([session.boundCalls.length, ledgerOf(pilots, "corpRegistry.GetAggressionSettings")[0], ledgerOf(pilots, "corpRegistry.GetMyApplications")[0]], [2, { same: 2 }, { same: 1 }]);
  // A read that comes while the new corporation's are being made waits for theirs, and asks nothing itself.
  session.attributes.corpid = 98000002;
  session.change({ corpid: [98000001, 98000002] });
  assert.deepEqual(await registryRead(pilots, handle, "GetAggressionSettings"), aggressionOf(3));
  await settled();
  assert.deepEqual(session.boundCalls.slice(2).map((call) => [call.objectID, call.method]), [["N=2:3", "GetAggressionSettings"], ["N=2:3", "GetEveOwners"]]);
  // The session's corporation gone, as a session winding down has it: nothing is bound, and nothing asked.
  session.attributes.corpid = null;
  session.change({ corpid: [98000002, null] });
  await settled();
  assert.deepEqual([session.binds.length, session.boundCalls.length], [2, 4]);
});

test("the settings that cannot be read at the choosing are asked for when they are wanted, and the choosing is none the worse", async () => {
  let refuse = true;
  const { pilots, session, handle, outcome } = await selected({ answers: registryAnswers({ "bound:GetAggressionSettings": () => { if (refuse) throw refusedBy("NotNow"); return aggressionOf(5); } }) }, REGISTRY_KEPT_PAIRS);
  // Each fails for itself: the two after it were asked.
  assert.deepEqual([outcome.session.characterID, session.registryAtChoosing.boundCalls.map((call) => call.method)], [PILOT, REGISTRY_READS]);
  // What was not read is asked for when it is wanted, a refusal then is the caller's, and an answer is kept.
  await rejects(registryRead(pilots, handle, "GetAggressionSettings"), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual([await registryRead(pilots, handle, "GetAggressionSettings"), await registryRead(pilots, handle, "GetAggressionSettings")], [aggressionOf(5), aggressionOf(5)]);
  assert.deepEqual(registryCalls(session), ["GetAggressionSettings", "GetAggressionSettings"]);
  // In another corporation whose settings cannot be read, the last corporation's are not answered for its own.
  refuse = true;
  session.attributes.corpid = 98000001;
  session.change({ corpid: [1000044, 98000001] });
  await settled();
  await rejects(registryRead(pilots, handle, "GetAggressionSettings"), "CALL_REFUSED");
  // Two at once that find none kept ask once.
  let first = true;
  const lost = await selected({ answers: registryAnswers({ "bound:GetAggressionSettings": () => { if (first) { first = false; throw refusedBy("NotNow"); } return aggressionOf(9); } }) }, REGISTRY_KEPT_PAIRS);
  const [one, two] = await Promise.all([registryRead(lost.pilots, lost.handle, "GetAggressionSettings"), registryRead(lost.pilots, lost.handle, "GetAggressionSettings")]);
  assert.deepEqual([one, two, registryCalls(lost.session)], [aggressionOf(9), aggressionOf(9), ["GetAggressionSettings"]]);
  // A registry that cannot be bound: each of the three tries it for itself, as each of the client's services would, and the choosing stands.
  const unbound = await selected({ answers: { "bind:corpRegistry": () => { throw sessionError("RESOLVE_FAILED", "corpRegistry could not say where its object lives."); } } }, REGISTRY_KEPT_PAIRS);
  assert.deepEqual([unbound.outcome.session.characterID, unbound.session.registryAtChoosing.binds.length, unbound.session.registryAtChoosing.boundCalls], [PILOT, 3, []]);
  // A connection lost in the middle of them is the choosing lost, as one lost anywhere in it is: no session is handed out.
  const built = build({ answers: { "bound:GetEveOwners": () => { built.session.drop(); throw sessionError("CONNECTION_CLOSED"); } } }, REGISTRY_KEPT_PAIRS);
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
  assert.deepEqual([built.session.boundCalls.filter(onRegistry).map((call) => call.method), built.pilots.size], [["GetAggressionSettings", "GetEveOwners"], 0]);
});

// ── the address book ─────────────────────────────────────────────────────────

const ADDRESS_BOOK_PAIRS = { allowed: new Set(["charMgr.GetContactList", "onlineStatus.GetInitialState", "onlineStatus.GetOnlineStatus", "onlineStatus.Prime", "corpRegistry.GetCorporateContacts", "station.GetGuests"]) };
const byNameOf = (session, ...services) => session.calls.filter((call) => services.includes(call.service)).map((call) => [`${call.service}.${call.method}`, call.args, call.kwargs]);

// addressbookService.GetContacts issues these reads in parallel. The registry
// already has a binding so it may arrive before the character's cached read.
function assertAddressBookReads(session, alliance = false) {
  const group = ["GetContactList", "GetCorporateContacts", "GetInitialState"];
  if (alliance) group.push("GetAllianceContacts");
  const sent = sentLast(session, group.length + 2);
  assert.deepEqual(sent.slice(0, 2), ["GetAggressionSettings", "GetEveOwners"]);
  assert.deepEqual(sent.slice(2, 2 + group.length).sort(), group.sort());
  assert.deepEqual(sent.slice(2 + group.length), CHOSEN_LAST);
}

function corporateContactReads(session) {
  return [...session.registryAtChoosing.boundCalls, ...session.boundCalls].filter(call => call.method === "GetCorporateContacts");
}

test("a character chosen has its contacts, its corporation's and who of them is online asked for as the client's address book asks", async () => {
  // In a player's corporation: the pilot's own by name, the corporation's of its registry, the online state by name.
  const { pilots, session } = await selected({ corpid: 98000001 }, ADDRESS_BOOK_PAIRS);
  assert.deepEqual(byNameOf(session, "charMgr", "onlineStatus"), [["charMgr.GetCharacterSettings", [], null], ["charMgr.GetContactList", [], null], ["onlineStatus.GetInitialState", [], null]]);
  // The corporation's, on the object the registry was bound to as the character was chosen, with nothing.
  assert.deepEqual([session.registryAtChoosing.binds.length, session.registryAtChoosing.boundCalls.map((call) => [call.objectID, call.method, call.args, call.kwargs])], [1, [
    ["N=2:1", "GetAggressionSettings", [], null], ["N=2:1", "GetEveOwners", [], null], ["N=2:1", "GetCorporateContacts", [], null], ["N=2:1", "GetMyApplications", [], null],
  ]]);
  assertAddressBookReads(session);
  // Each is in the ledger as the client's own call.
  assert.deepEqual(["charMgr.GetContactList", "corpRegistry.GetCorporateContacts", "onlineStatus.GetInitialState"].map((pair) => ledgerOf(pilots, pair)), [
    [{ same: 1 }, "eve/client/script/ui/shared/neocom/addressBook/addressbookService.py:207"],
    [{ same: 1 }, "eve/client/script/ui/services/corporation/base_corporation.py:993"],
    [{ same: 1 }, "eve/client/script/ui/shared/comtool/onlineStatus.py:79"],
  ]);

  // In an NPC corporation, as the stand-in pilot is by default, the corporation's are none and are not asked for.
  const npc = await selected({}, ADDRESS_BOOK_PAIRS);
  assert.deepEqual([byNameOf(npc.session, "charMgr", "onlineStatus").map(([pair]) => pair), npc.session.registryAtChoosing.boundCalls.map((call) => call.method)], [
    ["charMgr.GetCharacterSettings", "charMgr.GetContactList", "onlineStatus.GetInitialState"], REGISTRY_READS,
  ]);
  assert.equal(ledgerOf(npc.pilots, "corpRegistry.GetCorporateContacts"), null);
});

test("the pilot's own contacts, the corporation's and the watched contacts' online state are kept as the client keeps them, and the client's own name for its priming is no call of the client's", async () => {
  let asked = 0;
  const { pilots, session, handle } = await selected({ corpid: 98000001, answers: { "charMgr.GetContactList": () => { asked += 1; return { type: "list", items: [asked] }; } } }, ADDRESS_BOOK_PAIRS);
  const read = async (service, method, args = []) => (await pilots.callMethod(service, method, args, null, FIELDS, handle)).result;
  // Asked at the choosing and kept (addressbookService.py GetContacts, 193 to 250): each read is answered from it.
  assert.deepEqual([await read("charMgr", "GetContactList"), await read("charMgr", "GetContactList"), ledgerOf(pilots, "charMgr.GetContactList")[0]], [{ type: "list", items: [1] }, { type: "list", items: [1] }, { same: 1 }]);
  // The watched contacts' online state is kept too (onlineStatus.py Prime, 74 to 82): the read asks nothing more.
  await read("onlineStatus", "GetInitialState");
  // The corporation's contacts are kept too (addressbookService.GetContacts, 237 to 240): the read asks
  // nothing more than the choosing asked. Organization notices amend that dict (157 to 191, checked below).
  await read("corpRegistry", "GetCorporateContacts");
  const corporateAsked = corporateContactReads(session);
  assert.deepEqual([ledgerOf(pilots, "onlineStatus.GetInitialState")[0], ledgerOf(pilots, "corpRegistry.GetCorporateContacts")[0], corporateAsked.length], [{ same: 1 }, { same: 1 }, 1]);
  // onlineStatus.GetOnlineStatus(charID) is the client's, for a character its kept state does not have.
  await read("onlineStatus", "GetOnlineStatus", [PILOT + 1]);
  assert.deepEqual([session.calls.at(-1), ledgerOf(pilots, "onlineStatus.GetOnlineStatus")], [{ service: "onlineStatus", method: "GetOnlineStatus", args: [PILOT + 1], kwargs: null }, [{ same: 1 }, "eve/client/script/ui/shared/comtool/onlineStatus.py:56"]]);
  // Prime is the client's own service's method, and never a call of its: asked of the server it is the web's alone.
  await read("onlineStatus", "Prime");
  assert.deepEqual(ledgerOf(pilots, "onlineStatus.Prime"), [{ "web-only": 1 }, "eve/client/script/ui/shared/comtool/onlineStatus.py:74"]);
});

test("corporation contact notices and label deletion amend the held dict, preserving standings and long label bits independently", async () => {
  // addressbookService.OnOrganizationContactsUpdated, 157 to 191: a level-only tuple preserves labels;
  // a mask tuple preserves an existing standing; both None delete; a new owner carries both values.
  const mask = 1n << 60n;
  const { pilots, session, handle } = await selected({ corpid: 98000001, answers: {
    "bound:GetCorporateContacts": () => ({ type: "dict", entries: [[PILOT, keyVal([
      ["contactID", PILOT], ["relationshipID", 5], ["inWatchlist", 0], ["labelMask", mask],
    ])]] }),
  } }, { allowed: new Set([...ADDRESS_BOOK_PAIRS.allowed, "corpRegistry.DeleteLabel"]) });
  const read = async () => (await pilots.callMethod("corpRegistry", "GetCorporateContacts", [], null, FIELDS, handle)).result;
  session.notify("OnOrganizationContactsUpdated", [98000001, [[PILOT, 2.5, null], [PILOT + 1, -1.5, 3n]]]);
  let rows = (await read()).entries;
  const field = (row, name) => row.args.entries.find(([key]) => key === name)[1];
  assert.deepEqual(rows.map(([id, row]) => [id, field(row, "relationshipID"), field(row, "labelMask")]), [
    [PILOT, 2.5, { type: "long", value: mask.toString() }], [PILOT + 1, -1.5, 3],
  ]);
  session.notify("OnOrganizationContactsUpdated", [98000001, [[PILOT, 10, 2n], [PILOT + 1, null, null]]]);
  // The existing contact's level stays 2.5 even with a non-None level beside its new mask (187 to 190).
  rows = (await read()).entries;
  assert.deepEqual(rows.map(([id, row]) => [id, field(row, "relationshipID"), field(row, "labelMask")]), [[PILOT, 2.5, 2]]);
  session.notify("OnOrganizationContactsUpdated", [98000002, [[PILOT, null, null]]]);
  assert.deepEqual((await read()).entries, rows);
  // DeleteContactLabel, 1072-1084: deleting a label removes its bit from every contact without another contacts read.
  await pilots.callMethod("corpRegistry", "DeleteLabel", [2], null, FIELDS, handle);
  assert.equal(field((await read()).entries[0][1], "labelMask"), 0);
  assert.equal(corporateContactReads(session).length, 1);
});

test("each of the address book's reads fails for itself, and the choosing is none the worse", async () => {
  // The pilot's own refused: the corporation's and the online state are asked all the same, and what follows them.
  const refused = await selected({ corpid: 98000001, answers: { "charMgr.GetContactList": () => { throw refusedBy("NotNow"); } } }, ADDRESS_BOOK_PAIRS);
  assert.equal(refused.outcome.session.characterID, PILOT);
  assertAddressBookReads(refused.session);
  // The corporation's refused, and the online state.
  const others = await selected({ corpid: 98000001, answers: { "bound:GetCorporateContacts": () => { throw refusedBy("NotNow"); }, "onlineStatus.GetInitialState": () => { throw refusedBy("NotNow"); } } }, ADDRESS_BOOK_PAIRS);
  assert.deepEqual([others.outcome.session.characterID, sentLast(others.session, 0)], [PILOT, CHOSEN_LAST]);
  // So does the asking for the applications that follows them.
  const unapplied = await selected({ answers: { "bound:GetMyApplications": () => { throw refusedBy("NotNow"); } } }, ADDRESS_BOOK_PAIRS);
  assert.deepEqual([unapplied.outcome.session.characterID, sentLast(unapplied.session, 0)], [PILOT, CHOSEN_LAST]);
  // The choosing waits for the address book's answers: the applications are not asked for, nor a session handed out, before them.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const waiting = build({ answers: { "charMgr.GetContactList": () => gate } }, ADDRESS_BOOK_PAIRS);
  let chosen = false;
  const choosing = waiting.pilots.selectCharacter([PILOT, null, true], null, FIELDS).then(() => { chosen = true; });
  await settled();
  assert.deepEqual([chosen, waiting.session.sent.at(-1)], [false, "GetInitialState"]);
  release(null);
  await choosing;
  assert.deepEqual([chosen, sentLast(waiting.session, 0)], [true, CHOSEN_LAST]);
  // A connection lost under them is the choosing lost, as one lost anywhere in it is: no session is handed out.
  const built = build({ answers: { "onlineStatus.GetInitialState": () => { built.session.drop(); throw sessionError("CONNECTION_CLOSED"); } } }, ADDRESS_BOOK_PAIRS);
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
  assert.deepEqual([built.session.sent.at(-1), built.pilots.size], ["GetInitialState", 0]);
});

// ── the notifications ────────────────────────────────────────────────────────

const NOTIFICATION_READS = ["GetAllNotifications", "GetUnprocessed", "GetByGroupID"];
/** notificationSvc's own marking and deleting, each with what the BFF's route for it sends. */
const NOTIFICATION_WRITES = [["MarkGroupAsProcessed", [3]], ["MarkAllAsProcessed", []], ["MarkAsProcessed", [[88]]], ["DeleteGroupNotifications", [3]], ["DeleteAllNotifications", []], ["DeleteNotifications", [[88]]]];
const NOTIFICATION_PAIRS = { allowed: new Set([...NOTIFICATION_READS, ...NOTIFICATION_WRITES.map(([method]) => method), "LogNotificationInteraction"].map((method) => `notificationMgr.${method}`).concat("someService.GetUnprocessed", "station.GetGuests")) };
/** A notification manager that answers each read with its name and the count of times that read was asked. */
function notificationAnswers(more = {}) {
  const times = {};
  const counted = (method) => () => ({ type: "list", items: [method, times[method] = (times[method] || 0) + 1] });
  return { ...Object.fromEntries(NOTIFICATION_READS.map((method) => [`notificationMgr.${method}`, counted(method)])), ...more };
}
const notified = (session) => session.calls.filter((call) => call.service === "notificationMgr").map((call) => [call.method, call.args, call.kwargs]);
const answered = (method, time) => ({ type: "list", items: [method, time] });

test("a character chosen has all its notifications asked for as the client's notification window asks, and the service's three lists are kept", async () => {
  const { pilots, session, handle } = await selected({ answers: notificationAnswers() }, NOTIFICATION_PAIRS);
  const read = async (method, args = [], kwargs = null) => (await pilots.callMethod("notificationMgr", method, args, kwargs, FIELDS, handle)).result;
  // notificationUI._NotificationProvider: GetAllNotifications(fromID=0), a keyword, by name, as the client's own call.
  assert.deepEqual([notified(session), ledgerOf(pilots, "notificationMgr.GetAllNotifications")], [
    [["GetAllNotifications", [], { fromID: 0 }]], [{ same: 1 }, "eve/client/script/ui/services/mail/notificationSvc.py:93"],
  ]);
  // notificationSvc.allNotifications: read again, however the BFF spells it, it is what was answered then, with nothing asked.
  assert.deepEqual([await read("GetAllNotifications", [0]), await read("GetAllNotifications", [], { fromID: 0 }), await read("GetAllNotifications")], [answered("GetAllNotifications", 1), answered("GetAllNotifications", 1), answered("GetAllNotifications", 1)]);
  assert.deepEqual([notified(session).length, ledgerOf(pilots, "notificationMgr.GetAllNotifications")[0]], [1, { same: 1 }]);
  // From a later one they are another list, which nothing keeps: asked each time, by the keyword.
  assert.deepEqual([await read("GetAllNotifications", [7]), await read("GetAllNotifications", [7])], [answered("GetAllNotifications", 2), answered("GetAllNotifications", 3)]);
  assert.deepEqual([notified(session).slice(1), ledgerOf(pilots, "notificationMgr.GetAllNotifications")[0]], [[["GetAllNotifications", [], { fromID: 7 }], ["GetAllNotifications", [], { fromID: 7 }]], { same: 1, reshaped: 2 }]);
  // notificationSvc.unreadNotifications and notifications[groupID]: asked for when first wanted, and kept, a group at a time.
  assert.deepEqual([await read("GetUnprocessed"), await read("GetUnprocessed")], [answered("GetUnprocessed", 1), answered("GetUnprocessed", 1)]);
  assert.deepEqual([await read("GetByGroupID", [3]), await read("GetByGroupID", [3]), await read("GetByGroupID", [4]), await read("GetByGroupID", [3])], [answered("GetByGroupID", 1), answered("GetByGroupID", 1), answered("GetByGroupID", 2), answered("GetByGroupID", 1)]);
  assert.deepEqual([notified(session).slice(3), ledgerOf(pilots, "notificationMgr.GetUnprocessed")[0], ledgerOf(pilots, "notificationMgr.GetByGroupID")[0]], [
    [["GetUnprocessed", [], null], ["GetByGroupID", [3], null], ["GetByGroupID", [4], null]], { same: 1 }, { same: 2 },
  ]);
  // Two at once that find nothing kept ask once.
  assert.deepEqual(await Promise.all([read("GetByGroupID", [9]), read("GetByGroupID", [9])]), [answered("GetByGroupID", 3), answered("GetByGroupID", 3)]);
  // A read of the same name on another service is that service's own; another account's session reads nothing.
  await pilots.callMethod("someService", "GetUnprocessed", [], null, FIELDS, handle);
  assert.deepEqual([session.calls.at(-1).service, ledgerOf(pilots, "someService.GetUnprocessed")[0]], ["someService", { unchecked: 1 }]);
  await assert.rejects(pilots.callMethod("notificationMgr", "GetUnprocessed", [], null, { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("what is kept of the notifications is forgotten at the server's word of a change and at the pilot's own marking or deleting", async () => {
  let refuse = false;
  const { pilots, session, handle } = await selected({ answers: notificationAnswers({ "notificationMgr.DeleteNotifications": () => { if (refuse) throw refusedBy("NotNow"); return null; } }) }, NOTIFICATION_PAIRS);
  const read = async (method, args = []) => (await pilots.callMethod("notificationMgr", method, args, null, FIELDS, handle)).result.items[1];
  const all = () => Promise.all([read("GetAllNotifications", [0]), read("GetUnprocessed"), read("GetByGroupID", [3])]);
  assert.deepEqual(await all(), [1, 1, 1]);
  // A notice that is none of the notification service's leaves them kept.
  session.notify("OnNotificationSomethingElse", [1]);
  assert.deepEqual(await all(), [1, 1, 1]);
  // notificationSvc's three notices: each forgets all three lists, which are asked for when next wanted and kept again.
  let asked = 1;
  for (const notice of ["OnNotificationReceived", "OnNotificationDeleted", "OnNotificationUndeleted"]) {
    session.notify(notice, [[88]]);
    asked += 1;
    assert.deepEqual([await all(), await all()], [[asked, asked, asked], [asked, asked, asked]], notice);
  }
  // The pilot's own marking and deleting, each of the six: after it, done or refused. What only logs a look at one changes nothing.
  for (const [write, args] of NOTIFICATION_WRITES) {
    await pilots.callMethod("notificationMgr", write, args, null, FIELDS, handle);
    asked += 1;
    assert.deepEqual([await all(), await all()], [[asked, asked, asked], [asked, asked, asked]], write);
  }
  await pilots.callMethod("notificationMgr", "LogNotificationInteraction", [12], null, FIELDS, handle);
  assert.deepEqual(await all(), [asked, asked, asked]);
  refuse = true;
  await rejects(pilots.callMethod("notificationMgr", "DeleteNotifications", [[88]], null, FIELDS, handle), "CALL_REFUSED");
  assert.deepEqual(await all(), [asked + 1, asked + 1, asked + 1]);

  // An answer on its way when the lists are forgotten may be from before what forgot them: it is handed on, and not kept.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held = false;
  const late = await selected({ answers: notificationAnswers({ "notificationMgr.GetUnprocessed": () => (held ? { type: "list", items: ["GetUnprocessed", "then"] } : gate) }) }, NOTIFICATION_PAIRS);
  const unread = () => late.pilots.callMethod("notificationMgr", "GetUnprocessed", [], null, FIELDS, late.handle).then((answer) => answer.result.items[1]);
  const first = unread();
  await settled();
  late.session.notify("OnNotificationReceived", [89]);
  held = true;
  release({ type: "list", items: ["GetUnprocessed", "before"] });
  assert.deepEqual([await first, await unread(), await unread()], ["before", "then", "then"]);
  assert.equal(notified(late.session).filter(([method]) => method === "GetUnprocessed").length, 2);
});

test("the notifications that cannot be read at the choosing are asked for when they are wanted, and the choosing is none the worse", async () => {
  let refuse = true;
  const { pilots, session, handle, outcome } = await selected({ answers: { "notificationMgr.GetAllNotifications": () => { if (refuse) throw refusedBy("NotNow"); return answered("GetAllNotifications", "now"); } } }, NOTIFICATION_PAIRS);
  const read = async () => (await pilots.callMethod("notificationMgr", "GetAllNotifications", [0], null, FIELDS, handle)).result;
  assert.deepEqual([outcome.session.characterID, sentLast(session, 0)], [PILOT, CHOSEN_LAST]);
  // A refusal then is the caller's, and leaves nothing kept; an answer is kept.
  await rejects(read(), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual([await read(), await read(), notified(session).length], [answered("GetAllNotifications", "now"), answered("GetAllNotifications", "now"), 3]);
  // A connection lost under it is the choosing lost, as one lost anywhere in it is: no session is handed out.
  const built = build({ answers: { "notificationMgr.GetAllNotifications": () => { built.session.drop(); throw sessionError("CONNECTION_CLOSED"); } } }, NOTIFICATION_PAIRS);
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
  assert.deepEqual([built.session.sent.at(-1), built.pilots.size], ["GetAllNotifications", 0]);
});

// ── the names of owners ──────────────────────────────────────────────────────

const [A_CORPORATION, AN_ALLIANCE, A_CHARACTER] = [98000001, 99000001, PILOT + 1];
const OWNERS_KNOWN = { [A_CORPORATION]: ["Made-up Industries", 2], [AN_ALLIANCE]: ["Made-up", 16159], [A_CHARACTER]: ["Someone Else", 1380] };
/**
 * A config service that answers GetMultiOwnersEx in the form this server's answer comes off the wire in: the
 * columns, the last of them a raw string, and a row for each owner it knows, each name a raw string.
 */
function ownerAnswers(more = {}) {
  return {
    "config.GetMultiOwnersEx": ([asked]) => [
      ["ownerID", "ownerName", "typeID", "gender", Buffer.from("ownerNameID")],
      asked.items.filter((ownerID) => ownerID in OWNERS_KNOWN).map((ownerID) => [ownerID, Buffer.from(OWNERS_KNOWN[ownerID][0]), OWNERS_KNOWN[ownerID][1], 0, null]),
    ],
    ...more,
  };
}
const ownersAsked = (session) => session.calls.filter((call) => call.service === "config").map((call) => [call.method, call.args, call.kwargs]);

test("owners are named as the client's cfg.eveowners names them: those not known asked for together, once, and kept", async () => {
  const { pilots, session, handle } = await selected({ answers: ownerAnswers() }, { allowed: new Set(["station.GetGuests"]) });
  // Nothing is asked until a name is wanted, and nothing for no one.
  assert.deepEqual([ownersAsked(session), [...(await pilots.ownersNamed([], WHO, handle))]], [[], []]);
  // cfg.eveowners.Prime: config.GetMultiOwnersEx(a list of the IDs), by name. The transport's own call: no route's pair.
  const first = await pilots.ownersNamed([A_CORPORATION, AN_ALLIANCE], WHO, handle);
  assert.deepEqual([...first], [[A_CORPORATION, { name: "Made-up Industries", typeID: 2 }], [AN_ALLIANCE, { name: "Made-up", typeID: 16159 }]]);
  assert.deepEqual(ownersAsked(session), [["GetMultiOwnersEx", [{ type: "list", items: [A_CORPORATION, AN_ALLIANCE] }], null]]);
  // The display-name helper filters to positive IDs. Native Recordset.Get also
  // permits zero/negative int(key) (carbon cfg.py630-645, compiled Get);
  // its dedicated caller passes nativeKeys=true instead of this UI filter.
  const second = await pilots.ownersNamed([AN_ALLIANCE, A_CHARACTER, A_CORPORATION, A_CHARACTER, 0, null, "nobody"], WHO, handle);
  assert.deepEqual([...second], [[AN_ALLIANCE, { name: "Made-up", typeID: 16159 }], [A_CHARACTER, { name: "Someone Else", typeID: 1380 }], [A_CORPORATION, { name: "Made-up Industries", typeID: 2 }]]);
  assert.deepEqual(ownersAsked(session).slice(1), [["GetMultiOwnersEx", [{ type: "list", items: [A_CHARACTER] }], null]]);
  // One the server has no row for is no owner, and is not asked about again (the Recordset's knownLuzers).
  assert.deepEqual([[...(await pilots.ownersNamed([77, A_CORPORATION], WHO, handle))], [...(await pilots.ownersNamed([77], WHO, handle))]], [[[77, null], [A_CORPORATION, { name: "Made-up Industries", typeID: 2 }]], [[77, null]]]);
  assert.deepEqual(ownersAsked(session).slice(2), [["GetMultiOwnersEx", [{ type: "list", items: [77] }], null]]);
  // Two askings at once of one not known ask once.
  const [one, two] = await Promise.all([pilots.ownersNamed([78], WHO, handle), pilots.ownersNamed([78], WHO, handle)]);
  assert.deepEqual([[...one], [...two], ownersAsked(session).length], [[[78, null]], [[78, null]], 4]);
  // Each asking is in the ledger as the client's own call.
  assert.deepEqual(ledgerOf(pilots, "config.GetMultiOwnersEx"), [{ same: 4 }, "carbon/common/script/sys/cfg.py:579"]);
  // Another account's session is told nothing.
  await assert.rejects(pilots.ownersNamed([A_CORPORATION], { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("an asking for owners' names that fails fails for who asked, keeps nothing, and the next asks again", async () => {
  let refuse = true;
  const rows = { type: "list", items: [{ type: "list", items: [A_CORPORATION, "Made-up Industries", 2, 0, null] }, { type: "list", items: [79, null, 0, 0, null] }] };
  const { pilots, session, handle } = await selected({ answers: { "config.GetMultiOwnersEx": () => { if (refuse) throw refusedBy("NotNow"); return [{ type: "list", items: ["ownerID", "ownerName", "typeID", "gender", "ownerNameID"] }, rows]; } } }, { allowed: new Set(["station.GetGuests"]) });
  await rejects(pilots.ownersNamed([A_CORPORATION, 79], WHO, handle), "CALL_REFUSED");
  refuse = false;
  // Answered as lists, and with a plain string for a name, as any call's answer may be; a row with no name and no type is kept as that.
  assert.deepEqual([...(await pilots.ownersNamed([A_CORPORATION, 79], WHO, handle))], [[A_CORPORATION, { name: "Made-up Industries", typeID: 2 }], [79, { name: null, typeID: 0 }]]);
  assert.deepEqual([ownersAsked(session).length, [...(await pilots.ownersNamed([79], WHO, handle))], ownersAsked(session).length], [2, [[79, { name: null, typeID: 0 }]], 2]);
});

// ── the calendar's months, and the contracts' login figures ──────────────────

/** The client's calendar's own writes that change an event, each with something to send; and two that change none. */
const CALENDAR_WRITES = ["CreatePersonalEvent", "CreateCorporationEvent", "CreateAllianceEvent", "EditPersonalEvent", "EditCorporationEvent", "EditAllianceEvent", "DeleteEvent"];
const CALENDAR_PAIRS = { allowed: new Set(["calendarProxy.GetEventList", "contractProxy.GetLoginInfo", "notificationMgr.GetAllNotifications", "calendarMgr.SendEventResponse", "calendarMgr.UpdateEventParticipants", ...CALENDAR_WRITES.map((method) => `calendarMgr.${method}`), "someService.GetEventList", "someService.DeleteEvent", "station.GetGuests"]) };
/** A calendar that answers a month's events with the month, the year, and the count of times that month was asked for. */
function calendarAnswers(more = {}) {
  const times = {};
  return { "calendarProxy.GetEventList": ([month, year]) => ({ type: "list", items: [month, year, times[`${year}-${month}`] = (times[`${year}-${month}`] || 0) + 1] }), ...more };
}
const atTheProxy = (session) => session.proxyCalls.map((call) => [`${call.service}.${call.method}`, call.args, call.kwargs]);
/** The stand-in's clock is in November 2023 unless a test says. */
const [NOVEMBER, DECEMBER] = [[11, 2023], [12, 2023]];

test("Calendar replies are read again when a removed pilot is invited back", async () => {
  const pair = "calendarMgr.GetResponsesForCharacter";
  let status = 0;
  let asks = 0;
  const { pilots, session, handle } = await selected({
    answers: calendarAnswers({ [pair]: () => { ++asks; return { type: "list", items: [status] }; } }),
  }, { allowed: new Set([...CALENDAR_PAIRS.allowed, pair]) });
  const read = async () => (await pilots.callMethod("calendarMgr", "GetResponsesForCharacter", [], null, FIELDS, handle)).result.items[0];
  assert.deepEqual([await read(), await read()], [0, 0]);
  const before = asks;
  status = 3;
  session.notify("OnNewCalendarEvent", [7, PILOT]);
  assert.equal(await read(), 3);
  assert.equal(asks, before + 1);
});

test("a character chosen has what of its contracts wants attention asked for, and this month's events and the next's, which are kept", async () => {
  const { pilots, session, handle } = await selected({ answers: calendarAnswers({ "contractProxy.GetLoginInfo": () => ({ type: "list", items: ["figures"] }) }) }, CALENDAR_PAIRS);
  const month = async (monthAndYear) => (await pilots.callMethod("calendarProxy", "GetEventList", monthAndYear, null, FIELDS, handle)).result.items;
  // contracts.NeocomBlink and calendar.GetEventsNextXMonths: each at the client's proxy node, the months by the server's clock.
  assert.deepEqual(atTheProxy(session), [["contractProxy.GetLoginInfo", [], null], ["calendarProxy.GetEventList", NOVEMBER, null], ["calendarProxy.GetEventList", DECEMBER, null]]);
  assert.deepEqual([ledgerOf(pilots, "contractProxy.GetLoginInfo"), ledgerOf(pilots, "calendarProxy.GetEventList")], [
    [{ same: 1 }, "eve/client/script/ui/shared/neocom/contracts/contracts.py:191"], [{ same: 2 }, "eve/client/script/ui/services/eveCalendarsvc.py:239"],
  ]);
  // calendar.events[(month, year)]: a month read again is what was answered then, with nothing asked.
  assert.deepEqual([await month(NOVEMBER), await month(DECEMBER), await month(NOVEMBER)], [[11, 2023, 1], [12, 2023, 1], [11, 2023, 1]]);
  assert.deepEqual([session.proxyCalls.length, ledgerOf(pilots, "calendarProxy.GetEventList")[0]], [3, { same: 2 }]);
  // Another month is asked for when it is first wanted, and kept. The same month of another year is another month.
  assert.deepEqual([await month([1, 2024]), await month([1, 2024]), await month([11, 2024])], [[1, 2024, 1], [1, 2024, 1], [11, 2024, 1]]);
  assert.deepEqual([atTheProxy(session).slice(3), ledgerOf(pilots, "calendarProxy.GetEventList")[0]], [[["calendarProxy.GetEventList", [1, 2024], null], ["calendarProxy.GetEventList", [11, 2024], null]], { same: 4 }]);
  // The page consumes the figures already fetched by NeocomBlink at character selection.
  const login = await pilots.callMethod("contractProxy", "GetLoginInfo", [], null, FIELDS, handle);
  assert.deepEqual([login.result, session.proxyCalls.length, ledgerOf(pilots, "contractProxy.GetLoginInfo")[0]],
    [{ type: "list", items: ["figures"] }, 5, { same: 1 }]);
  // A read of the same name on another service is that service's own.
  await pilots.callMethod("someService", "GetEventList", NOVEMBER, null, FIELDS, handle);
  assert.deepEqual([session.calls.at(-1).service, ledgerOf(pilots, "someService.GetEventList")[0]], ["someService", { unchecked: 1 }]);

  // In December the month after is January of the next year.
  const december = await selected({ serverNow: Date.UTC(2026, 11, 15, 12), answers: calendarAnswers() }, CALENDAR_PAIRS);
  assert.deepEqual(atTheProxy(december.session).slice(1), [["calendarProxy.GetEventList", [12, 2026], null], ["calendarProxy.GetEventList", [1, 2027], null]]);
});

test("the months of events kept are forgotten when an event is made, changed or taken away, and in another corporation or alliance", async () => {
  let refuse = false;
  const { pilots, session, handle } = await selected({ ...IN_AN_ALLIANCE, answers: calendarAnswers({ "calendarMgr.DeleteEvent": () => { if (refuse) throw refusedBy("NotNow"); return null; } }) }, CALENDAR_PAIRS);
  const read = async (monthAndYear) => (await pilots.callMethod("calendarProxy", "GetEventList", monthAndYear, null, FIELDS, handle)).result.items[2];
  const both = () => Promise.all([read(NOVEMBER), read(DECEMBER)]);
  assert.deepEqual(await both(), [1, 1]);
  let asked = 1;
  const forgets = async (what, change) => {
    await change();
    asked += 1;
    assert.deepEqual([await both(), await both()], [[asked, asked], [asked, asked]], what);
  };
  const keeps = async (what, change) => {
    await change();
    assert.deepEqual(await both(), [asked, asked], what);
  };
  // The server's word of an event: calendar.OnNewCalendarEvent, OnEditCalendarEvent, OnRemoveCalendarEvent.
  for (const notice of ["OnNewCalendarEvent", "OnEditCalendarEvent", "OnRemoveCalendarEvent"]) await forgets(notice, () => session.notify(notice, [7, PILOT]));
  // A notice of something else, the notifications' among them, leaves the months kept.
  await keeps("another notice", () => { session.notify("OnNotificationReceived", [1]); session.notify("OnCalendarSomethingElse", [1]); });
  // The pilot's own making, changing and deleting of an event, each of the client's seven, done or refused.
  for (const write of CALENDAR_WRITES) await forgets(write, () => pilots.callMethod("calendarMgr", write, [7], null, FIELDS, handle));
  refuse = true;
  await forgets("a deleting refused", () => rejects(pilots.callMethod("calendarMgr", "DeleteEvent", [7], null, FIELDS, handle), "CALL_REFUSED"));
  // An answer to an invitation and a change of who is invited change no event; nor does another service's write of the name.
  await keeps("an answer to an invitation", () => pilots.callMethod("calendarMgr", "SendEventResponse", [7, PILOT, 1], null, FIELDS, handle));
  await keeps("who is invited", () => pilots.callMethod("calendarMgr", "UpdateEventParticipants", [7, [], []], null, FIELDS, handle));
  await keeps("another service's", () => pilots.callMethod("someService", "DeleteEvent", [7], null, FIELDS, handle));
  // calendar.OnSessionChanged: in another corporation, or another alliance, the events are other events.
  await forgets("another corporation", async () => { session.attributes.corpid = 98000002; session.change({ corpid: [98000001, 98000002] }); await settled(); });
  await forgets("another alliance", async () => { session.attributes.allianceid = ALLIANCE + 1; session.change({ allianceid: [ALLIANCE, ALLIANCE + 1] }); await settled(); });
  // Another station is neither.
  await keeps("another station", async () => { session.attributes.stationid = 60000004; session.change({ stationid: [STATION, 60000004] }); await settled(); });
  // What forgets the months leaves the notifications kept, and what forgets those leaves the months.
  const notifications = () => session.calls.filter((call) => call.service === "notificationMgr").length;
  const allOfThem = () => pilots.callMethod("notificationMgr", "GetAllNotifications", [0], null, FIELDS, handle);
  await allOfThem();
  const before = notifications();
  session.notify("OnNewCalendarEvent", [8, PILOT]);
  await allOfThem();
  assert.equal(notifications(), before);
});

test("the calendar's months and the contracts' figures that cannot be read at the choosing leave it none the worse", async () => {
  // The contracts' figures refused, and this month's events: the next month's are asked for all the same.
  let refuse = true;
  const { pilots, session, handle, outcome } = await selected({ answers: calendarAnswers({
    "contractProxy.GetLoginInfo": () => { throw refusedBy("NotNow"); },
    "calendarProxy.GetEventList": ([month, year]) => { if (refuse && month === 11) throw refusedBy("NotNow"); return { type: "list", items: [month, year, "answered"] }; },
  }) }, CALENDAR_PAIRS);
  assert.deepEqual([outcome.session.characterID, sentLast(session, 0)], [PILOT, CHOSEN_LAST]);
  // What was not read is asked for when it is wanted: a refusal then is the caller's, and an answer is kept.
  const november = () => pilots.callMethod("calendarProxy", "GetEventList", NOVEMBER, null, FIELDS, handle).then((answer) => answer.result.items);
  await rejects(november(), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual([await november(), await november(), session.proxyCalls.filter((call) => call.method === "GetEventList").map((call) => call.args[0])], [[11, 2023, "answered"], [11, 2023, "answered"], [11, 12, 11, 11]]);
  // A connection lost under them is the choosing lost, as one lost anywhere in it is: no session is handed out.
  const built = build({ answers: { "calendarProxy.GetEventList": () => { built.session.drop(); throw sessionError("CONNECTION_CLOSED"); } } }, CALENDAR_PAIRS);
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
  assert.deepEqual([built.session.sent.at(-1), built.pilots.size], ["GetEventList", 0]);
});

// ── the alliance's registry ──────────────────────────────────────────────────

const ALLIANCE = 99000001;
const IN_AN_ALLIANCE = { corpid: 98000001, allianceid: ALLIANCE };
const ALLIANCE_PAIRS = { allowed: new Set(["allianceRegistry.GetAllianceContacts", "allianceRegistry.GetRelationships", "allianceRegistry.GetAlliance", "allianceRegistry.GetRankedAlliances", "allianceRegistry.SetRelationship", "ship.LeaveShip", "station.GetGuests"]) };
const ofTheAlliance = (list) => list.filter((bind) => bind.service === "allianceRegistry");

test("a pilot in an alliance has the alliance's moniker made and bound, and its contacts asked for beside the address book's others", async () => {
  const { pilots, session } = await selected(IN_AN_ALLIANCE, ALLIANCE_PAIRS);
  // Moniker('allianceRegistry', (session.allianceid, 1)), bound for its own sake (all_cso.GetMoniker), and then asked.
  assert.deepEqual([session.binds, session.carried], [[{ service: "allianceRegistry", params: [ALLIANCE, 1] }], [null]]);
  assert.deepEqual(session.boundCalls, [{ objectID: "N=1:1", method: "GetAllianceContacts", args: [], kwargs: null }]);
  assertAddressBookReads(session, true);
  assert.deepEqual([session.calls.filter((call) => call.service === "allianceRegistry"), ledgerOf(pilots, "allianceRegistry.GetAllianceContacts")], [[], [{ same: 1 }, "eve/client/script/ui/services/alliances/all_cso.py:243"]]);

  // A pilot in no alliance has no such moniker: nothing of the alliance's is bound or asked.
  const out = await selected({ corpid: 98000001 }, ALLIANCE_PAIRS);
  assert.deepEqual([out.session.binds, out.session.boundCalls, ledgerOf(out.pilots, "allianceRegistry.GetAllianceContacts")], [[], [], null]);

  // A registry that cannot be bound, or contacts refused: the choosing stands, and the rest are asked.
  const unbound = await selected({ ...IN_AN_ALLIANCE, answers: { "bind:allianceRegistry": () => { throw sessionError("RESOLVE_FAILED", "allianceRegistry could not say where its object lives."); } } }, ALLIANCE_PAIRS);
  assert.deepEqual([unbound.outcome.session.characterID, unbound.session.binds.length, sentLast(unbound.session, 1)], [PILOT, 1, ["GetInitialState", ...CHOSEN_LAST]]);
  const refused = await selected({ ...IN_AN_ALLIANCE, answers: { "bound:GetAllianceContacts": () => { throw refusedBy("NotNow"); } } }, ALLIANCE_PAIRS);
  assert.deepEqual([refused.outcome.session.characterID, sentLast(refused.session, 1)], [PILOT, ["GetAllianceContacts", ...CHOSEN_LAST]]);
});

test("what the BFF asks of the alliance's registry is made on the moniker, or by name where the client asks by name", async () => {
  const { pilots, session, handle } = await selected({ ...IN_AN_ALLIANCE, answers: { "bound:GetRelationships": { type: "dict", entries: [[99000002, 5]] }, "allianceRegistry.GetRankedAlliances": { type: "list", items: [1] } } }, ALLIANCE_PAIRS);
  const ask = async (method, args = []) => (await pilots.callMethod("allianceRegistry", method, args, null, FIELDS, handle)).result;
  const byName = () => session.calls.filter((call) => call.service === "allianceRegistry").map((call) => [call.method, call.args]);
  // On what was bound as the character was chosen: no other bind, and nothing by the service's name.
  assert.deepEqual(await ask("GetRelationships"), { type: "dict", entries: [[99000002, 5]] });
  assert.deepEqual([session.boundCalls.at(-1), session.binds.length, byName(), ledgerOf(pilots, "allianceRegistry.GetRelationships")], [
    { objectID: "N=1:1", method: "GetRelationships", args: [], kwargs: null }, 1, [], [{ reshaped: 1 }, "eve/client/script/ui/services/alliances/all_cso_relationships.py:25"],
  ]);
  // A pair nobody has read against the client goes to the moniker too, as it was given.
  await ask("SetRelationship", [5, 99000002]);
  assert.deepEqual([session.boundCalls.at(-1), ledgerOf(pilots, "allianceRegistry.SetRelationship")[0]], [{ objectID: "N=1:1", method: "SetRelationship", args: [5, 99000002], kwargs: null }, { unchecked: 1 }]);
  // all_cso_alliance.py 43-53 keeps the alliance's own record: ask once on
  // the moniker, with nothing, however the page named the alliance.
  const beforeAlliance = session.boundCalls.length;
  await ask("GetAlliance");
  await ask("GetAlliance", [ALLIANCE]);
  assert.deepEqual([session.boundCalls.slice(beforeAlliance), ledgerOf(pilots, "allianceRegistry.GetAlliance")[0]], [
    [{ objectID: "N=1:1", method: "GetAlliance", args: [], kwargs: null }], { same: 1 },
  ]);
  // Another alliance's, and the ranking of them all, by name.
  await ask("GetAlliance", [ALLIANCE + 1]);
  assert.deepEqual(await ask("GetRankedAlliances", [100]), { type: "list", items: [1] });
  assert.deepEqual([byName(), ledgerOf(pilots, "allianceRegistry.GetAlliance")[0], ledgerOf(pilots, "allianceRegistry.GetRankedAlliances")[0], session.binds.length], [
    [["GetAlliance", [ALLIANCE + 1]], ["GetRankedAlliances", [100]]], { same: 2 }, { same: 1 }, 1,
  ]);
});

test("the alliance's moniker is the alliance's: kept when the pilot moves, made and bound again in another alliance, and none in none", async () => {
  const { pilots, session, handle } = await selected(IN_AN_ALLIANCE, ALLIANCE_PAIRS);
  const ask = () => pilots.callMethod("allianceRegistry", "GetRelationships", [], null, FIELDS, handle);
  // Another station: the ship's moniker is for the place, the alliance's is not.
  session.attributes.stationid = 60000004;
  session.change({ stationid: [STATION, 60000004] });
  await ask();
  assert.deepEqual([ofTheAlliance(session.binds).length, session.boundCalls.at(-1).objectID], [1, "N=1:1"]);
  // all_cso.OnSessionChanged: in another alliance its moniker is made and bound at once, with no call. What is asked
  // while it binds waits for the object, and binds nothing itself.
  session.attributes.allianceid = ALLIANCE + 1;
  session.change({ allianceid: [ALLIANCE, ALLIANCE + 1] });
  await ask();
  await settled();
  assert.deepEqual([ofTheAlliance(session.binds), session.carried, session.boundCalls.at(-1)], [
    [{ service: "allianceRegistry", params: [ALLIANCE, 1] }, { service: "allianceRegistry", params: [ALLIANCE + 1, 1] }], [null, null],
    { objectID: "N=1:2", method: "GetRelationships", args: [], kwargs: null },
  ]);
  // A change of the session that is not the alliance's leaves it as it is.
  session.attributes.corpid = 98000002;
  session.change({ corpid: [98000001, 98000002] });
  await settled();
  await ask();
  assert.deepEqual([ofTheAlliance(session.binds).length, session.boundCalls.at(-1).objectID], [2, "N=1:2"]);
  // Out of any alliance: nothing is bound. The client would ask nothing; what the BFF asks goes by name, the web's alone.
  session.attributes.allianceid = null;
  session.change({ allianceid: [ALLIANCE + 1, null] });
  await settled();
  const bound = session.boundCalls.length;
  await ask();
  assert.deepEqual([ofTheAlliance(session.binds).length, session.boundCalls.length - bound, session.calls.at(-1), ledgerOf(pilots, "allianceRegistry.GetRelationships")], [
    2, 0, { service: "allianceRegistry", method: "GetRelationships", args: [], kwargs: null }, [{ reshaped: 3, "web-only": 1 }, "eve/client/script/ui/services/alliances/all_cso_relationships.py:25"],
  ]);
  // In an alliance again, with a bind that fails: the next thing asked binds for itself.
  let fails = true;
  const failing = await selected({ ...IN_AN_ALLIANCE, answers: { "bind:allianceRegistry": (params) => { if (fails) throw sessionError("RESOLVE_FAILED", "no"); return { objectID: "N=1:70", nodeID: 1, result: null }; } } }, ALLIANCE_PAIRS);
  failing.session.attributes.allianceid = ALLIANCE + 1;
  failing.session.change({ allianceid: [ALLIANCE, ALLIANCE + 1] });
  await settled();
  fails = false;
  await failing.pilots.callMethod("allianceRegistry", "GetRelationships", [], null, FIELDS, failing.handle);
  assert.deepEqual([ofTheAlliance(failing.session.binds).map((bind) => bind.params), failing.session.boundCalls.at(-1).objectID], [[[ALLIANCE, 1], [ALLIANCE + 1, 1], [ALLIANCE + 1, 1]], "N=1:70"]);
});

test("the wallet's transactions go out with a bool for whose they are, however the BFF said it", async () => {
  const { pilots, session, handle } = await selected({}, REGISTRY_PAIRS);
  session.calls.length = 0;
  await pilots.callMethod("account", "GetTransactions", [1000, null, null, 0], null, FIELDS, handle);
  await pilots.callMethod("account", "GetTransactions", [1000, null, null, false], null, FIELDS, handle);
  assert.deepEqual(session.calls.filter((call) => call.method === "GetTransactions").map((call) => call.args), [[1000, null, null, false], [1000, null, null, false]]);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "account.GetTransactions").statuses, { reshaped: 1, same: 1 });
});

test("a service the client reaches through its proxy is called at the proxy node, and any other by its name alone", async () => {
  const pairs = { allowed: new Set(["contractProxy.GetLoginInfo", "contractProxy.SearchContracts", "marketProxy.GetCharOrders", "account.GetCashBalance", "calendarMgr.GetResponsesForCharacter", "calendarProxy.GetEventList"]) };
  const { pilots, session, handle } = await selected({ answers: { "contractProxy.GetLoginInfo": 41, "account.GetCashBalance": 42 } }, pairs);
  assert.deepEqual(session.proxyCalls.filter(call => call.service === "contractProxy").map(call => call.method), ["GetLoginInfo"]);
  session.calls.length = 0;
  session.proxyCalls.length = 0;
  const viaProxy = await pilots.callMethod("contractProxy", "GetLoginInfo", [], null, FIELDS, handle);
  await pilots.callMethod("marketProxy", "GetCharOrders", [], null, FIELDS, handle);
  const byName = await pilots.callMethod("account", "GetCashBalance", [0], null, FIELDS, handle);
  await pilots.callMethod("calendarMgr", "GetResponsesForCharacter", [], null, FIELDS, handle);
  await pilots.callMethod("calendarProxy", "GetEventList", [10, 2026], null, FIELDS, handle);
  await pilots.callMethod("contractProxy", "SearchContracts", [], { contractType: 3, availability: 0, startNum: 0 }, FIELDS, handle);
  const named = (calls) => calls.map((call) => `${call.service}.${call.method}`);
  assert.deepEqual(named(session.proxyCalls), ["marketProxy.GetCharOrders", "calendarProxy.GetEventList", "contractProxy.SearchContracts"]);
  assert.deepEqual(named(session.calls), ["account.GetCashBalance", "calendarMgr.GetResponsesForCharacter"]);
  // The answer comes back the same either way, and the arguments go as they were shaped.
  assert.deepEqual([viaProxy.result, byName.result], [41, 42]);
  assert.deepEqual(session.proxyCalls[1].args, [10, 2026]);
  assert.equal(Object.keys(session.proxyCalls[2].kwargs).length, 26);
  // The login response came from the selection read, counted once.
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "contractProxy.GetLoginInfo").statuses, { same: 1 });
});

test("the account's own connection addresses a call the same way: the proxy's services at the proxy node", async () => {
  const { pilots, made } = accountBuild({ answers: { "search.QuickQuery": 7 } }, { allowed: new Set(["search.QuickQuery", "charUnboundMgr.GetCharCreationInfo"]) });
  const found = await pilots.accountCall("search", "QuickQuery", ["zaph", [2]], null, FIELDS);
  await creationInfo(pilots);
  assert.equal(found.result, 7);
  assert.deepEqual(made[0].proxyCalls.map((call) => [call.service, call.method, call.args]), [["search", "QuickQuery", [{ type: "wstring", value: "zaph" }, { type: "list", items: [2] }]]]);
  assert.deepEqual(made[0].calls.map((call) => call.method), ["GetCharCreationInfo"]);
});

// ── a ship's attribute, as godma holds it ────────────────────────────────────

const holdsAllInfo = () => keyVal([["shipInfo", { type: "dict", entries: [
  [BigInt(SHIP), godmaInfoRow(BigInt(SHIP), godmaInvItem(SHIP, 588, 237, 6, STATION, 4), [[38, 3900], [283, 25], [1556, 0]])],
] }]]);

test("a ship's attribute is godma's: held from the one GetAllInfo, and never asked for by itself", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": holdsAllInfo() } });
  session.calls.length = 0;
  assert.equal(await pilots.shipAttribute(38, FIELDS, handle), 3900);
  assert.equal(await pilots.shipAttribute(283, FIELDS, handle), 25);
  // Nought is a value; an attribute the ship has not is not known.
  assert.equal(await pilots.shipAttribute(1556, FIELDS, handle), 0);
  assert.equal(await pilots.shipAttribute(1557, FIELDS, handle), null);
  // Godma primed once; its passive inventory registration does not ask for another dogma value.
  assert.deepEqual(session.boundCalls.filter((call) => call.method === "GetAllInfo").map((call) => call.args), [[true, true, null]]);
  assert.deepEqual(session.calls, []);
  // A session is its account's own.
  await rejects(pilots.shipAttribute(38, { userid: 9 }, handle), "SESSION_NOT_FOUND");
  await rejects(pilots.shipAttribute(38, FIELDS, "gp:nope"), "SESSION_NOT_FOUND");
});

test("with dogma not answering, a ship's attribute is not known", async () => {
  const { pilots, handle } = await selected({ answers: { "bound:GetAllInfo": () => { throw new Error("not now"); } } });
  assert.equal(await pilots.shipAttribute(38, FIELDS, handle), null);
});

test("concurrent flight, hull and hold reads share the prime without reading module effects", async () => {
  const moduleID = BigInt(FITTED_MODULE);
  const effectID = 6731;
  const active = [moduleID, PILOT, BigInt(SHIP), null, null, [], effectID, GODMA_TIME, 10000, 1];
  const holds = [[1556, 55000], [1557, 0], [3136, 1200], [38, 500]];
  const info = godmaOf({ type: "dict", entries: [
    [BigInt(SHIP), godmaInfoRow(BigInt(SHIP), godmaInvItem(SHIP, 588, 237, 6, STATION, 4), holds)],
    [moduleID, godmaInfoRow(moduleID, godmaInvItem(FITTED_MODULE, 21857, 46, 7, SHIP, 19), [], [[effectID, active]])],
  ] });
  let categoryReads = 0;
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": info } }, {
    effectCategory() { categoryReads++; return 1; },
  });
  for (let pass = 0; pass < 2; pass++) {
    const [status, hull, ...capacities] = await Promise.all([
      pilots.readFlightStatus(handle, FIELDS), pilots.ship(FIELDS, handle),
      ...[1556, 1557, 3136, 3227, 38].map(id => pilots.shipAttribute(id, FIELDS, handle)),
    ]);
    assert.equal(status.flight.shipID, SHIP);
    assert.deepEqual(hull, { shipID: SHIP, typeID: 588 });
    assert.deepEqual(capacities, [55000, 0, 1200, null, 500]);
  }
  assert.equal(session.boundCalls.filter(call => call.method === "GetAllInfo").length, 1);
  assert.equal(categoryReads, 0);
});

test("the pilot's ship and its type are what the session and godma already hold", async () => {
  const typed = keyVal([["shipInfo", { type: "dict", entries: [
    [BigInt(SHIP), godmaInfoRow(BigInt(SHIP), godmaInvItem(SHIP, 77002, 901, 6, STATION, 4), [[38, 3900]])],
  ] }]]);
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": typed } });
  session.calls.length = 0;
  assert.deepEqual(await pilots.ship(FIELDS, handle), { shipID: SHIP, typeID: 77002 });
  assert.deepEqual(await pilots.ship(FIELDS, handle), { shipID: SHIP, typeID: 77002 });
  // Godma primed once, and nothing asked of the server for it.
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
  assert.deepEqual(session.calls, []);
  await rejects(pilots.ship({ userid: 9 }, handle), "SESSION_NOT_FOUND");
  // With godma not answering, the ship is still the session's; its type is not known.
  const dark = await selected({ answers: { "bound:GetAllInfo": () => { throw new Error("not now"); } } });
  assert.deepEqual(await dark.pilots.ship(FIELDS, dark.handle), { shipID: SHIP, typeID: null });
});

test("the pilot's ship reads selected Dogma attributes together and preserves zero and missing values", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": holdsAllInfo() } });
  session.calls.length = 0;
  await pilots.ship(FIELDS, handle);
  const attributeIDs = [38, 1556, 1557];
  assert.deepEqual(pilots.shipAttributes(SHIP, attributeIDs, FIELDS, handle),
    new Map([[38, 3900], [1556, 0], [1557, null]]));
  assert.equal(pilots.shipAttributes(SHIP + 1, attributeIDs, FIELDS, handle), null);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
  assert.deepEqual(session.calls, []);
});

// ── the ship's own dogma, as godma holds it ──────────────────────────────────

const EFFECT_OF_BEING_ONLINE = 16;
const ownShipAllInfo = () => keyVal([["shipInfo", { type: "dict", entries: [
  [BigInt(SHIP + 3), godmaInfoRow(BigInt(SHIP + 3), godmaInvItem(SHIP + 3, 3003, 53, 7, SHIP, 29), [[50, 7]])],
  [BigInt(SHIP), godmaInfoRow(BigInt(SHIP), godmaInvItem(SHIP, 588, 237, 6, STATION, 4), [[48, 130], [11, 40], [38, 120]])],
  // Two modules fitted in the ship: one online, one not.
  [BigInt(SHIP + 1), godmaInfoRow(BigInt(SHIP + 1), godmaInvItem(SHIP + 1, 3001, 53, 7, SHIP, 27), [[50, 12]], [[EFFECT_OF_BEING_ONLINE, [SHIP + 1, EFFECT_OF_BEING_ONLINE, null, null, null, null, null, DOGMA_T, -1, 0]]])],
  [BigInt(SHIP + 2), godmaInfoRow(BigInt(SHIP + 2), godmaInvItem(SHIP + 2, 3002, 53, 7, SHIP, 28), [[50, 9]])],
] }]]);

test("the ship's own dogma entry is the row godma was primed with, its attributes as godma holds them now, and the modules that are online", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo() } });
  session.calls.length = 0;
  const own = await pilots.shipInfo(FIELDS, handle);
  assert.equal(own.shipID, SHIP);
  // The server's own row for the ship: the fields ShipGetInfo answers, as the page reads them.
  const fields = new Map(own.row.args.entries);
  assert.deepEqual([own.row.name, [...fields.keys()]], ["util.KeyVal", ["itemID", "invItem", "activeEffects", "time", "attributes", "wallclockTime"]]);
  assert.equal(fields.get("invItem").fields.typeID, 588);
  assert.deepEqual(fields.get("attributes"), { type: "dict", entries: [[48, 130], [11, 40], [38, 120]] });
  // Which modules are online is godma's too: the one with the online effect on it.
  assert.deepEqual(own.online, [SHIP + 1]);
  // A change the server tells of is in the entry the next time it is read: nothing is asked again.
  session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, BigInt(SHIP), 48, DOGMA_T + 10000000n, 150, 130, DOGMA_T + 10000000n]] }]);
  const later = await pilots.shipInfo(FIELDS, handle);
  assert.deepEqual(new Map(later.row.args.entries).get("attributes"), { type: "dict", entries: [[48, 150], [11, 40], [38, 120]] });
  assert.deepEqual([session.calls, session.boundCalls.filter((call) => call.method === "GetAllInfo").length], [[], 1]);
  // A session is its account's own.
  await rejects(pilots.shipInfo({ userid: 9 }, handle), "SESSION_NOT_FOUND");
});

// A module fitted while the ship is held is told of by its inventory row (OnItemsChanged). The client's godma asks
// the server what dogma has of it, ItemGetInfo(itemID), and holds the answer (godma.UpdateItem); its dogma location
// then fits it and puts it online itself where its type can be (clientDogmaLocation._OnlineModuleIfApplicable,
// OnlineModule). Recorded on Tranquility in that order, both calls on the dogma location godma was primed from.

const CAN_BE_ONLINE = 3009;
const fittedNow = (itemID, { typeID = CAN_BE_ONLINE, flagID = 30, locationID = SHIP, categoryID = 7, groupID = 53, change = [[3, STATION], [4, 4]] } = {}) => [
  { type: "list", items: [{ type: "packedrow", header: null, columns: [], fields: { itemID, typeID, ownerID: PILOT, locationID, flagID, quantity: -1, groupID, categoryID, customInfo: "", stacksize: 1, singleton: 1 }, values: [] }] },
  { type: "dict", entries: change },
  null,
];
/** What the server answers ItemGetInfo with: the item's row, as GetAllInfo lists one. */
const itemRow = (itemID, online = false) => godmaInfoRow(BigInt(itemID), godmaInvItem(itemID, CAN_BE_ONLINE, 53, 7, SHIP, 30), [[50, 7]],
  online ? [[EFFECT_OF_BEING_ONLINE, [itemID, EFFECT_OF_BEING_ONLINE, null, null, null, null, null, DOGMA_T, -1, 0]]] : []);
const onlineByType = { typeEffects: (typeID) => (typeID === CAN_BE_ONLINE ? [{ effectID: 11 }, { effectID: EFFECT_OF_BEING_ONLINE }] : [{ effectID: 11 }]) };
/** The calls the client makes of its own accord after an item change, in the order they were made. */
const ownCalls = (session) => session.boundCalls.filter((call) => call.method === "ItemGetInfo" || call.method === "SetModuleOnline").map((call) => [call.method, call.args]);
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("a module fitted while the ship is held is asked about and then put online, by the client itself and in that order", async () => {
  // As the server has each: not online when it is asked about, as on Tranquility, unless the test says so.
  const serverHasOnline = new Set([SHIP + 10]);
  const { pilots, session, handle } = await selected({ answers: {
    "bound:GetAllInfo": ownShipAllInfo(),
    "bound:ItemGetInfo": ([itemID]) => itemRow(Number(itemID), serverHasOnline.has(Number(itemID))),
  } }, onlineByType);
  assert.deepEqual((await pilots.shipInfo(FIELDS, handle)).online, [SHIP + 1]);
  session.calls.length = 0;
  session.notify("OnItemsChanged", fittedNow(SHIP + 9));
  assert.deepEqual((await pilots.shipInfo(FIELDS, handle)).online, [SHIP + 1, SHIP + 9]);
  // ItemGetInfo(the module), then SetModuleOnline(the ship the module is in, the module): both on the dogma location
  // godma was primed from, and nothing else asked.
  assert.deepEqual(ownCalls(session), [["ItemGetInfo", [SHIP + 9]], ["SetModuleOnline", [SHIP, SHIP + 9]]]);
  const primedFrom = session.boundCalls.find((call) => call.method === "GetAllInfo").objectID;
  assert.deepEqual(session.boundCalls.filter((call) => call.method === "ItemGetInfo" || call.method === "SetModuleOnline").map((call) => [call.objectID, call.kwargs]), [[primedFrom, null], [primedFrom, null]]);
  assert.deepEqual([session.calls, session.boundCalls.filter((call) => call.method === "GetAllInfo").length], [[], 1]);
  const noted = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, row.statuses]));
  assert.deepEqual([noted["dogmaIM.ItemGetInfo"], noted["dogmaIM.SetModuleOnline"]], [{ same: 1 }, { same: 1 }]);
  // A module whose type cannot be online is asked about and no more. What the server answers of it is what is held:
  // here that its online effect is running.
  session.notify("OnItemsChanged", fittedNow(SHIP + 10, { typeID: 3010, flagID: 31 }));
  assert.deepEqual((await pilots.shipInfo(FIELDS, handle)).online, [SHIP + 1, SHIP + 9, SHIP + 10]);
  assert.deepEqual(ownCalls(session).slice(2), [["ItemGetInfo", [SHIP + 10]]]);
  // One godma holds already that moves to another slot is asked about again, and is not fitted anew.
  serverHasOnline.add(SHIP + 9);
  // Same-ship slot moves carry their old flag, without pretending the item came from the station.
  session.notify("OnItemsChanged", fittedNow(SHIP + 9, { flagID: 32, change: [[4, 30]] }));
  session.notify("OnItemsChanged", fittedNow(SHIP + 2, { flagID: 33, change: [[4, 28]] }));
  assert.deepEqual((await pilots.shipInfo(FIELDS, handle)).online, [SHIP + 1, SHIP + 9, SHIP + 10]);
  assert.deepEqual(ownCalls(session).slice(3), [["ItemGetInfo", [SHIP + 9]], ["ItemGetInfo", [SHIP + 2]]]);
  // A drone put in the drone bay is not asked about, and its type has no being online to it.
  session.notify("OnItemsChanged", fittedNow(SHIP + 11, { typeID: 2488, flagID: 87, categoryID: 18, groupID: 100 }));
  await pilots.shipInfo(FIELDS, handle);
  assert.equal(ownCalls(session).length, 5);
});

test("a server that has the module online already says so, and it is online; refused for any other reason, or not answered, it is not online after all", async () => {
  const outcome = async (answer) => {
    const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo(), "bound:ItemGetInfo": ([itemID]) => itemRow(Number(itemID)), "bound:SetModuleOnline": answer } }, onlineByType);
    await pilots.shipInfo(FIELDS, handle);
    session.notify("OnItemsChanged", fittedNow(SHIP + 9));
    return [(await pilots.shipInfo(FIELDS, handle)).online, ownCalls(session).map(([method]) => method)];
  };
  const both = ["ItemGetInfo", "SetModuleOnline"];
  assert.deepEqual(await outcome(() => { throw refusedBy("EffectAlreadyActive2"); }), [[SHIP + 1, SHIP + 9], both]);
  assert.deepEqual(await outcome(() => { throw refusedBy("NotEnoughCpu"); }), [[SHIP + 1], both]);
  assert.deepEqual(await outcome(() => { throw new Error("no answer"); }), [[SHIP + 1], both]);
});

test("a module the server would not say anything of is put online all the same", async () => {
  const outcome = async (answer) => {
    const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo(), "bound:ItemGetInfo": answer } }, onlineByType);
    await pilots.shipInfo(FIELDS, handle);
    session.notify("OnItemsChanged", fittedNow(SHIP + 9));
    return [(await pilots.shipInfo(FIELDS, handle)).online, ownCalls(session).map(([method]) => method)];
  };
  assert.deepEqual(await outcome(() => { throw new Error("no answer"); }), [[SHIP + 1, SHIP + 9], ["ItemGetInfo", "SetModuleOnline"]]);
  assert.deepEqual(await outcome(null), [[SHIP + 1, SHIP + 9], ["ItemGetInfo", "SetModuleOnline"]]);
});

test("different modules fitted at once can refresh independently, and a read of the ship waits for both", async () => {
  let answer;
  const waiting = new Promise((resolve) => { answer = resolve; });
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo(), "bound:ItemGetInfo": ([itemID]) => itemRow(Number(itemID)), "bound:SetModuleOnline": () => waiting } }, onlineByType);
  await pilots.shipInfo(FIELDS, handle);
  session.notify("OnItemsChanged", [{ type: "list", items: [...fittedNow(SHIP + 9)[0].items, ...fittedNow(SHIP + 8, { flagID: 31 })[0].items] }, { type: "dict", entries: [[3, STATION], [4, 4]] }, null]);
  await settled();
  // invCache229-307 locks by itemID across cache/godma/IM, not across different modules.
  // Original cdxrefreshorderagent1-locks executes the same-item waiter and independent other-item continuation.
  assert.deepEqual([SHIP + 9, SHIP + 8].map((itemID) => ownCalls(session).filter(([, args]) => args.at(-1) === itemID)), [
    [["ItemGetInfo", [SHIP + 9]], ["SetModuleOnline", [SHIP, SHIP + 9]]],
    [["ItemGetInfo", [SHIP + 8]], ["SetModuleOnline", [SHIP, SHIP + 8]]],
  ]);
  const reading = pilots.shipInfo(FIELDS, handle);
  answer(null);
  assert.deepEqual((await reading).online.sort((a, b) => a - b), [SHIP + 1, SHIP + 8, SHIP + 9]);
});

// A collector without --expose-gc on the command line: the test runner starts each file in a process of its own and
// does not pass that flag on, so a test that waits for global.gc never runs under `npm test`.
const collectGarbage = () => {
  require("node:v8").setFlagsFromString("--expose-gc");
  return require("node:vm").runInNewContext("gc");
};

test("completed inventory notices are collectible while another item is waiting for its RPC", { timeout: 5000 }, async (t) => {
  const gc = collectGarbage();
  const waiting = Promise.withResolvers();
  const requested = Promise.withResolvers();
  const moduleID = SHIP + 9;
  const { pilots, session, handle } = await selected({ answers: {
    "bound:GetAllInfo": ownShipAllInfo(),
    "bound:ItemGetInfo": ([itemID]) => {
      assert.equal(Number(itemID), moduleID);
      requested.resolve();
      return waiting.promise;
    },
  } }, onlineByType);
  t.after(() => pilots.shutdown());
  await pilots.shipInfo(FIELDS, handle);
  session.notify("OnItemsChanged", fittedNow(moduleID));
  await requested.promise;
  let readDone = false;
  const reading = pilots.shipInfo(FIELDS, handle).then(result => {
    readDone = true;
    return result;
  });

  const references = Array.from({ length: 4 }, () => {
    // Decoded afresh each time, so each notice is objects of its own for the references to watch.
    const notice = recordedNotifications(primingRecording).find(each => each.method === "OnItemsChanged");
    session.notify(notice.method, notice.args, notice.service);
    return [new WeakRef(notice.args[0].items[0]), new WeakRef(notice.args[1])];
  }).flat();
  try {
    for (let turn = 0; turn < 4; turn++) {
      await settled();
      gc();
    }
    assert.equal(readDone, false, "shipInfo still waits for the in-flight module refresh");
    assert.ok(references.every(ref => ref.deref() === undefined), "completed rows or change dicts are still retained");
  } finally {
    waiting.resolve(itemRow(moduleID, true));
    await reading;
  }
  assert.ok((await reading).online.includes(moduleID));
});

test("the undock hands over the modules that are online once the one just fitted has been answered for", async () => {
  let answer;
  const waiting = new Promise((resolve) => { answer = resolve; });
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo(), "bound:ItemGetInfo": () => waiting } }, onlineByType);
  await pilots.shipInfo(FIELDS, handle);
  session.notify("OnItemsChanged", fittedNow(SHIP + 9));
  const undocking = pilots.callMethod("ship", "Undock", [SHIP, false], { onlineModules: [] }, FIELDS, handle);
  await settled();
  assert.equal(session.boundCalls.some((call) => call.method === "Undock"), false);
  answer(itemRow(SHIP + 9));
  await undocking;
  assert.deepEqual(session.boundCalls.find((call) => call.method === "Undock").kwargs, { onlineModules: { type: "dict", entries: [[27, SHIP + 1], [30, SHIP + 9]] } });
});

test("a retained old ship can demand an item refresh, but its newly fitted module is not put online", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo() } }, onlineByType);
  await pilots.shipInfo(FIELDS, handle);
  // No ProcessSessionChange is supplied here: godma still has the old registered guard until the next prime.
  // OnItemChange1208-1270/UpdateItem1553-1657 demands refresh from that guard independently of IM's current ship.
  session.attributes.shipid = 555;
  session.notify("OnItemsChanged", fittedNow(SHIP + 9));
  await settled();
  assert.deepEqual(ownCalls(session), [["ItemGetInfo", [SHIP + 9]]]);
});

// ── how a Moniker the client keeps is bound ──────────────────────────────────
//
// moniker.py: a call that finds its Moniker unbound goes with the bind, MachoBindObject(params, (method, args,
// keywords)), and the ones after it to the object that bound. Recorded on Tranquility at login for the dogma
// location (GetAllInfo), invCache's two managers (GetInventoryFromId, GetInventory) and the skill handler; the
// corporation's registry is bound with no call (base_corporation.GetCorpRegistry: Bind()), and was recorded so.

test("a call that finds its Moniker unbound goes with the bind, and the calls after it to the object", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": ownShipAllInfo(), "bound:ItemGetInfo": ([itemID]) => itemRow(Number(itemID)) } }, onlineByType);
  // The achievements service's independent hardpoint read is outside this moniker sequence.
  const monikerCalls = () => session.boundCalls.filter((call) => call.method !== "GetAvailableTurretSlots");
  assert.deepEqual([session.binds, session.carried], [[], []]);
  // godma's dogma location: the first thing asked of it is GetAllInfo, and its bind carries that.
  await pilots.shipInfo(FIELDS, handle);
  // PrimeLocation updates the ship's rows, then retains GetInventoryFromId(ship,1) (godma.py 2380 to 2397).
  assert.deepEqual([session.binds, session.carried], [[{ service: "dogmaIM", params: [STATION, 15] }, { service: "invbroker", params: [STATION, 15] }], ["GetAllInfo", "GetInventoryFromId"]]);
  assert.deepEqual(monikerCalls().map((call) => [call.objectID, call.method, call.args, call.kwargs]), [["N=1:1", "GetAllInfo", [true, true, null], null], ["N=1:2", "GetInventoryFromId", [SHIP, 1], null]]);
  // Bound now: what is asked of it next goes to the object, and nothing is bound.
  session.notify("OnItemsChanged", fittedNow(SHIP + 9));
  await pilots.shipInfo(FIELDS, handle);
  assert.deepEqual([session.binds.length, monikerCalls().slice(2).map((call) => [call.objectID, call.method])], [2, [["N=1:1", "ItemGetInfo"], ["N=1:1", "SetModuleOnline"]]]);
  // invCache's two managers; numeric (itemID,None) and hangar guards are retained (invCache.py 501 to 562).
  // The ship's passive guard is reused even when the later caller supplies passive=0; the hangar is reused too.
  await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  await pilots.bindObject("invbroker", "GetInventoryFromId", [SHIP], { passive: 0 }, WHO, handle);
  await pilots.bindObject("invbroker", "GetInventoryFromId", [77], { passive: 1 }, WHO, handle);
  await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle);
  assert.deepEqual(session.carried, ["GetAllInfo", "GetInventoryFromId", "GetInventory"]);
  assert.deepEqual(monikerCalls().slice(4).map((call) => [call.method, call.args]), [["GetInventory", [10004, null]], ["GetInventoryFromId", [77, 1]]]);
  // A named call on a service's moniker: the ship's is bound by the undock, with its keyword.
  await pilots.callMethod("ship", "Undock", [SHIP, false], { onlineModules: [] }, FIELDS, handle);
  assert.deepEqual([session.carried.at(-1), session.binds.at(-1)], ["Undock", { service: "ship", params: [STATION, 15] }]);
  assert.deepEqual(session.boundCalls.at(-1).kwargs, { onlineModules: { type: "dict", entries: [[27, SHIP + 1], [30, SHIP + 9]] } });
});

test("the corporation's registry is bound for its own sake, with no call, and then asked", async () => {
  const { pilots, session, handle } = await selected(undefined, REGISTRY_PAIRS);
  await pilots.callMethod("corpRegistry", "GetCorporation", [], null, FIELDS, handle);
  await pilots.callMethod("corpRegistry", "GetShareholders", [98000001], null, FIELDS, handle);
  // The bind was the choosing's, and carried none of what the choosing went on to ask.
  assert.deepEqual([session.registryAtChoosing.binds, session.registryAtChoosing.carried, session.registryAtChoosing.boundCalls[0].method], [[{ service: "corpRegistry", params: 1000044 }], [null], "GetAggressionSettings"]);
  assert.deepEqual([session.binds, session.carried], [[], []]);
  assert.deepEqual(session.boundCalls.map((call) => [call.objectID, call.method, call.args]), [["N=2:1", "GetCorporation", []], ["N=2:1", "GetShareholders", [98000001]]]);
});

test("a Moniker binds once at a time: a call that finds it binding waits for the object; after a bind that failed, the next call binds for itself", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const waiting = await selected({ answers: {
    "bind:dogmaIM": async (params, call) => { await gate; return { objectID: "N=1:90", nodeID: 1, result: `with the bind: ${call[0]}` }; },
    "bound:GetCharacterBaseAttributes": "on the object",
    "bound:GetDroneDamageStates": "on the object too",
  } }, { allowed: new Set(["dogmaIM.GetCharacterBaseAttributes", "dogmaIM.GetDroneDamageStates"]), shape: (service, method, args, kwargs) => ({ args, kwargs, status: "same", source: null, note: null, moniker: true, proxy: false }) });
  const ask = (method) => waiting.pilots.callMethod("dogmaIM", method, [], null, FIELDS, waiting.handle).then((answer) => answer.result);
  const [first, second, third] = [ask("GetCharacterBaseAttributes"), ask("GetDroneDamageStates"), ask("GetCharacterBaseAttributes")];
  await settled();
  assert.deepEqual([waiting.session.binds.length, waiting.session.carried, waiting.session.boundCalls], [1, ["GetCharacterBaseAttributes"], []]);
  release();
  assert.deepEqual(await Promise.all([first, second, third]), ["with the bind: GetCharacterBaseAttributes", "on the object too", "on the object"]);
  assert.deepEqual([waiting.session.binds.length, waiting.session.boundCalls.map((call) => [call.objectID, call.method])], [1, [["N=1:90", "GetDroneDamageStates"], ["N=1:90", "GetCharacterBaseAttributes"]]]);

  // The call that came with a bind is refused: nothing was bound, and the next call goes with a bind of its own.
  let binds = 0;
  const refusing = await selected({ answers: {
    "bind:dogmaIM": async (params, call) => { binds += 1; if (binds === 1) throw refusedBy("NotNow"); return { objectID: "N=1:91", nodeID: 1, result: `bound by ${call[0]}` }; },
  } }, { allowed: new Set(["dogmaIM.GetCharacterBaseAttributes", "dogmaIM.GetDroneDamageStates"]), shape: (service, method, args, kwargs) => ({ args, kwargs, status: "same", source: null, note: null, moniker: true, proxy: false }) });
  const again = (method) => refusing.pilots.callMethod("dogmaIM", method, [], null, FIELDS, refusing.handle).then((answer) => answer.result);
  // Two at once: the one that waited on the failed bind binds for itself.
  const [refused, after] = [again("GetCharacterBaseAttributes"), again("GetDroneDamageStates")];
  await rejects(refused, "CALL_REFUSED");
  assert.deepEqual([await after, refusing.session.carried], ["bound by GetDroneDamageStates", ["GetCharacterBaseAttributes", "GetDroneDamageStates"]]);
});

// ── the monikers the client makes afresh ─────────────────────────────────────
//
// Not every Moniker is kept. crimewatchSvc makes one for each call (eveMoniker.CharGetCrimewatchLocation().X()),
// and gameui.GetShipAccess makes a new ship's one each time while the session has a station, keeping one otherwise
// for as long as the system, the ship and the character are the same. A Moniker made for one call binds carrying
// it. Recorded on Tranquility at login: crimewatch bound twice and ship twice, each bind with its call and nothing
// asked of any of the four objects after; and in this server's log of a retail client, crimewatch bound four times.

const CRIME_PAIRS = { allowed: new Set(["crimewatch.GetClientStates", "crimewatch.GetMySecurityStatus", "crimewatch.SetSafetyLevel", "crimewatch.GetSecurityStatusTransactions", "ship.LeaveShip", "ship.LaunchDrones", "ship.GetShipConfiguration", "ship.Undock", "corpRegistry.GetCorporation"]) };
/** A pilot left in space, with a park that moves only when a test says so. */
async function selectedInSpace(pilotOptions) {
  const built = build(IN_SPACE, { ...handTicked().options, ...pilotOptions });
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  return { ...built, handle: outcome.bridgeSessionID };
}

test("native duel invitations use the pilot policy and a fresh crimewatch binding on each side", async () => {
  const { pilots, session, handle } = await selectedInSpace({ allowed: undefined });
  const challenger = PILOT + 1;
  const expiry = 134359490166880001n;
  await pilots.callMethod("crimewatch", "StartDuelChallenge", [challenger], null, FIELDS, handle);
  await pilots.callMethod("crimewatch", "RespondToDuelChallenge", [challenger, expiry, false], null, FIELDS, handle);
  const calls = session.crimewatch.filter(call => call.method.endsWith("DuelChallenge"));
  assert.deepEqual(calls.map(({ method, args, kwargs }) => [method, args, kwargs]), [
    ["StartDuelChallenge", [challenger], null],
    ["RespondToDuelChallenge", [challenger, expiry, false], null],
  ]);
  assert.notEqual(calls[0].objectID, calls[1].objectID);
  assert.deepEqual(calls.map(call => call.params), [[SYSTEM, 5], [SYSTEM, 5]]);
});

test("every call of crimewatch is on a Moniker of its own: bound for the one call, carrying it, and never by name", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetClientStates": "states", "bound:GetMySecurityStatus": 0.5 } }, CRIME_PAIRS);
  const ofCrimewatch = () => session.crimewatch.map((made) => [made.objectID, made.method, made.args, made.kwargs]);
  // The choosing asked the client's states and the pilot's security status, each on a Moniker of its own.
  assert.deepEqual(ofCrimewatch(), [["N=3:1", "GetClientStates", [], null], ["N=3:2", "GetMySecurityStatus", [], null]]);
  session.calls.length = 0;
  // A write, and a read the service does not keep: each on another Moniker, bound for the one call and carrying it.
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [1], null, FIELDS, handle);
  await pilots.callMethod("crimewatch", "GetSecurityStatusTransactions", [], null, FIELDS, handle);
  await pilots.callMethod("crimewatch", "GetSecurityStatusTransactions", [], null, FIELDS, handle);
  // Five Monikers, each for where the pilot is, and one call on each.
  assert.deepEqual(session.crimewatch.map((made) => made.params), Array(5).fill([STATION, 15]));
  assert.deepEqual(ofCrimewatch().slice(2), [["N=3:3", "SetSafetyLevel", [1], null], ["N=3:4", "GetSecurityStatusTransactions", [], null], ["N=3:5", "GetSecurityStatusTransactions", [], null]]);
  // Nothing was asked of the service by its name, and nothing of an object bound for anything else.
  assert.deepEqual([session.calls, session.boundCalls.filter((call) => /Safety|Security|ClientStates/.test(call.method))], [[], []]);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "crimewatch.GetSecurityStatusTransactions").statuses, { reshaped: 2 });
  // In space it is the solar system's.
  const flying = await selectedInSpace(CRIME_PAIRS);
  assert.deepEqual(flying.session.crimewatch[0].params, [SYSTEM, 5]);
});

test("the repair shop's calls are each on a Moniker made for the one call: bound for where the pilot is docked, carrying the call, and never by name", async () => {
  // repair.GetRemoteRepairMgr (base_repairshop.py 45 to 60): a new Moniker('repairSvc', (the dockable place, the
  // place, the place's group)) at each use, and the call on it. In a station the place is the station, thrice told.
  const REPAIR_PAIRS = { allowed: new Set(["repairSvc.GetRepairQuotes", "repairSvc.RepairItemsInStation", "repairSvc.RepairItemsInStructure"]) };
  const quotes = { type: "dict", entries: [] };
  const { pilots, session, handle } = await selected({ answers: { "bound:GetRepairQuotes": quotes } }, REPAIR_PAIRS);
  session.calls.length = 0;
  const before = session.binds.length;
  const ofTheShop = () => session.boundCalls.filter((call) => /Repair/.test(call.method)).map((call) => [call.method, call.args, call.kwargs]);
  const quoted = await pilots.callMethod("repairSvc", "GetRepairQuotes", [[SHIP, 77]], null, FIELDS, handle);
  assert.deepEqual([quoted.service, quoted.method, quoted.result], ["repairSvc", "GetRepairQuotes", quotes]);
  await pilots.callMethod("repairSvc", "RepairItemsInStation", [[SHIP, 77], 1500], null, FIELDS, handle);
  assert.deepEqual(session.binds.slice(before), Array(2).fill({ service: "repairSvc", params: [STATION, STATION, 15] }));
  assert.deepEqual(session.carried.slice(before), ["GetRepairQuotes", "RepairItemsInStation"]);
  // The items' IDs as a list, as the client's are; and the payment a float, as the client's is, whole or not.
  assert.deepEqual(ofTheShop(), [
    ["GetRepairQuotes", [{ type: "list", items: [SHIP, 77] }], null],
    ["RepairItemsInStation", [{ type: "list", items: [SHIP, 77] }, { type: "real", value: 1500 }], null],
  ]);
  assert.deepEqual(session.calls, [], "nothing was asked of the service by its name");
  const tally = () => Object.fromEntries(pilots.callLedger().filter((row) => row.pair.startsWith("repairSvc.")).map((row) => [row.pair, row.statuses]));
  assert.deepEqual(tally(), { "repairSvc.GetRepairQuotes": { reshaped: 1 }, "repairSvc.RepairItemsInStation": { reshaped: 1 } });

  // In a structure: the structure, the solar system and the system's group, and the structure's own repair (50 to 55, 69).
  Object.assign(session.attributes, { stationid: null, structureid: 1052851966475n });
  session.change({ stationid: [STATION, null], structureid: [null, 1052851966475n] });
  await pilots.callMethod("repairSvc", "RepairItemsInStructure", [[SHIP]], null, FIELDS, handle);
  assert.deepEqual(session.binds.at(-1), { service: "repairSvc", params: [1052851966475, SYSTEM, 5] });
  assert.deepEqual([session.carried.at(-1), ofTheShop().at(-1)], ["RepairItemsInStructure", ["RepairItemsInStructure", [{ type: "list", items: [SHIP] }], null]]);
  // The station's repair asked there is not the client's: it goes as it came, and is counted so.
  await pilots.callMethod("repairSvc", "RepairItemsInStation", [[SHIP], 10], null, FIELDS, handle);
  assert.deepEqual([ofTheShop().at(-1), tally()["repairSvc.RepairItemsInStation"]], [["RepairItemsInStation", [[SHIP], 10], null], { reshaped: 1, differs: 1 }]);
});

test("in space the client has no repair shop to ask: a call of it goes by the service's name, and is counted as none of the client's", async () => {
  // GetRemoteRepairMgr raises with neither a station nor a structure (56).
  const flying = await selectedInSpace({ allowed: new Set(["repairSvc.GetRepairQuotes"]) });
  flying.session.calls.length = 0;
  await flying.pilots.callMethod("repairSvc", "GetRepairQuotes", [[SHIP]], null, WHOSE, flying.handle);
  assert.deepEqual(flying.session.calls.map((call) => [call.service, call.method]), [["repairSvc", "GetRepairQuotes"]]);
  assert.equal(flying.session.binds.some((bind) => bind.service === "repairSvc"), false);
  assert.deepEqual(flying.pilots.callLedger().find((row) => row.pair === "repairSvc.GetRepairQuotes").statuses, { "web-only": 1 });
});

test("the ship's Moniker is made anew for each call while the pilot is docked in a station", async () => {
  const { pilots, session, handle } = await selected(undefined, CRIME_PAIRS);
  await pilots.callMethod("ship", "LeaveShip", [SHIP], null, FIELDS, handle);
  await pilots.callMethod("ship", "LeaveShip", [SHIP], null, FIELDS, handle);
  await pilots.callMethod("ship", "GetShipConfiguration", [], null, FIELDS, handle);
  assert.deepEqual(session.binds, Array(3).fill({ service: "ship", params: [STATION, 15] }));
  assert.deepEqual(session.carried, ["LeaveShip", "LeaveShip", "GetShipConfiguration"]);
  assert.deepEqual(session.boundCalls.map((call) => [call.objectID, call.method, call.args]), [["N=1:1", "LeaveShip", [SHIP]], ["N=1:2", "LeaveShip", [SHIP]], ["N=1:3", "GetShipConfiguration", [SHIP]]]);
});

test("in space the ship's Moniker is kept while the ship is the same, and shipConfigSvc's own call still makes its own", async () => {
  const { pilots, session, handle } = await selectedInSpace(CRIME_PAIRS);
  const ships = () => session.binds.filter((bind) => bind.service === "ship").length;
  const drones = () => pilots.callMethod("ship", "LaunchDrones", [[[11, 1]], PILOT, false], null, FIELDS, handle);
  await drones();
  await drones();
  // Bound by the first, which it carried; the second went to the object.
  assert.deepEqual([ships(), session.binds.find((bind) => bind.service === "ship"), session.carried.filter((method) => method === "LaunchDrones").length], [1, { service: "ship", params: [SYSTEM, 5] }, 1]);
  const kept = session.boundCalls.filter((call) => call.method === "LaunchDrones").map((call) => call.objectID);
  assert.deepEqual([kept.length, kept[0] === kept[1]], [2, true]);
  // The configuration read makes a moniker of its own, and leaves the kept one as it is.
  await pilots.callMethod("ship", "GetShipConfiguration", [], null, FIELDS, handle);
  await drones();
  assert.deepEqual([ships(), session.carried.at(-1), session.boundCalls.at(-1).objectID === kept[0]], [2, "GetShipConfiguration", true]);
  // A change of the session that is neither the ship nor the place leaves it kept.
  session.attributes.fleetid = 77;
  session.change({ fleetid: [null, 77] });
  await drones();
  assert.deepEqual([ships(), session.boundCalls.at(-1).objectID === kept[0]], [2, true]);
  // Another ship: gameui lets its moniker go, and the next call makes and binds a new one. The other monikers the
  // client keeps are not the ship's, and stay: the corporation's registry is not bound again.
  await pilots.callMethod("corpRegistry", "GetCorporation", [], null, FIELDS, handle);
  const registries = () => session.registryAtChoosing.binds.length + session.binds.filter((bind) => bind.service === "corpRegistry").length;
  session.attributes.shipid = SHIP + 500;
  session.change({ shipid: [SHIP, SHIP + 500] });
  await drones();
  await drones();
  await pilots.callMethod("corpRegistry", "GetCorporation", [], null, FIELDS, handle);
  assert.deepEqual([ships(), registries(), session.boundCalls.filter((call) => call.method === "LaunchDrones").at(-1).objectID === kept[0]], [3, 1, false]);
  // The server lets that object go: the next call binds another.
  session.notify("OnMachoObjectDisconnect", [Buffer.from(session.boundCalls.filter((call) => call.method === "LaunchDrones").at(-1).objectID), 0, 0]);
  await drones();
  assert.deepEqual([ships(), session.carried.at(-1)], [4, "LaunchDrones"]);
});

// ── the session's own fleet ──────────────────────────────────────────────────

test("the fleet the pilot is in is the session's own word, as the client's fleet service goes by it", async () => {
  // fleetSvc.py: everything it asks of a fleet is behind session.fleetid, which the server sets with a session change.
  const { pilots, session, handle } = await selected();
  session.calls.length = 0;
  assert.deepEqual(await pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: false });
  session.attributes.fleetid = 1099511627776n;
  session.change({ fleetid: [null, 1099511627776n] });
  assert.deepEqual(await pilots.fleet(FIELDS, handle), { fleetID: 1099511627776, holdsObject: false });
  session.attributes.fleetid = null;
  session.change({ fleetid: [1099511627776n, null] });
  assert.deepEqual(await pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: false });
  // Nothing is asked of the server for it, and a session is its account's own.
  assert.deepEqual([session.calls, session.binds], [[], []]);
  assert.throws(() => pilots.fleet({ userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

// ── the fleet's own object ───────────────────────────────────────────────────
//
// fleetSvc.py keeps one object for the fleet the pilot is in, self.fleet: what CreateFleet answered for a fleet the
// pilot formed, or the invite's Moniker for one it joined. Everything it asks of the fleet it asks of that, until
// the session leaves the fleet. It makes no other Moniker for its own fleet.

const FLEET = 654500010000;
const FLEET_PAIRS = { allowed: new Set([
  "fleetObjectHandler.CreateFleet", "fleetObjectHandler.MachoBindObject", "fleetObjectHandler.Init", "fleetObjectHandler.GetInitState", "fleetObjectHandler.GetWings",
  "fleetObjectHandler.LeaveFleet", "fleetObjectHandler.AcceptInvite", "fleetObjectHandler.RejectInvite", "fleetObjectHandler.UpdateMemberInfo",
  "fleetObjectHandler.CreateWing", "fleetObjectHandler.SetOptions", "fleetObjectHandler.KickMember", "fleetObjectHandler.DisbandFleet",
  "dogmaIM.MachoBindObject", "dogmaIM.GetAllInfo",
]) };
/** The binds made for a fleet, each with the call it carried; and the calls made on bound objects, by object. */
const fleetBinds = (session) => session.binds.map((bind, index) => [bind.service, bind.params, session.carried[index]]).filter(([service]) => service === "fleetObjectHandler");
const onObjects = (session, ...methods) => session.boundCalls.filter((call) => methods.includes(call.method)).map((call) => [call.objectID, call.method, call.args, call.kwargs]);
/** The session comes into a fleet, or out of one, as the server's session change says. */
const intoFleet = (session, fleetID) => {
  const before = session.attributes.fleetid ?? null;
  session.attributes.fleetid = fleetID;
  session.change({ fleetid: [before, fleetID] });
};

/** A pilot that has formed a fleet through the BFF's two steps: `made` is the handle CreateFleet's object went by. */
async function formed(answers = {}, pilotOptions = {}) {
  // The session comes into the fleet while Init is being answered, as the server's session change does.
  const built = await selected({ answers: {
    "fleetObjectHandler.CreateFleet": boundObject("N=1:500"), "bound:Init": () => { intoFleet(built.session, FLEET); return null; },
    "bound:GetInitState": "the state", "bound:GetWings": "the wings", ...answers,
  } }, { ...FLEET_PAIRS, ...pilotOptions });
  const made = await built.pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, built.handle);
  await built.pilots.callBoundMethod("fleetObjectHandler", "Init", [null, null], null, WHO, built.handle, made.boundHandle);
  return { ...built, made };
}
/** The BFF asks for "my fleet" and reads it: says the answer. */
async function readOwnFleet({ pilots, handle }, method = "GetInitState") {
  const own = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [], null, WHO, handle);
  return { own, answer: await pilots.callBoundMethod("fleetObjectHandler", method, [], null, WHO, handle, own.boundHandle) };
}

test("a fleet the pilot forms is the object CreateFleet answered: Init goes on it with the ship's type, and everything after", async () => {
  const built = await selected({ answers: { "fleetObjectHandler.CreateFleet": boundObject("N=1:500"), "bound:GetInitState": "the state", "bound:GetWings": "the wings" } }, FLEET_PAIRS);
  const { pilots, session, handle } = built;
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: false });
  const made = await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
  // fleetSvc.CreateFleet: self.fleet = sm.RemoteSvc('fleetObjectHandler').CreateFleet(), held from that answer on.
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: true });
  await pilots.callBoundMethod("fleetObjectHandler", "Init", [null, null], null, WHO, handle, made.boundHandle);
  // self.fleet.Init(self.GetMyShipTypeID(), setupName, adInfoData=adInfoData): the ship's type is godma's word for it.
  assert.deepEqual(onObjects(session, "Init"), [["N=1:500", "Init", [588, null], { adInfoData: null }]]);
  intoFleet(session, FLEET);
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: FLEET, holdsObject: true });
  // "My fleet", asked for by the BFF, is that object: no Moniker is made for it, and nothing binds.
  const { own, answer } = await readOwnFleet(built);
  assert.equal(answer.result, "the state");
  assert.equal((await pilots.callBoundMethod("fleetObjectHandler", "GetWings", [], null, WHO, handle, own.boundHandle)).result, "the wings");
  // Another service's Moniker, asked for with nothing named, is that service's own for all that.
  const dogma = await pilots.bindObject("dogmaIM", "MachoBindObject", [], null, WHO, handle);
  await pilots.callBoundMethod("dogmaIM", "GetAllInfo", [true, true, null], null, WHO, handle, dogma.boundHandle);
  // And asked for again, as the BFF asks at every read of the panel, it is that object again.
  assert.equal((await readOwnFleet(built, "GetWings")).answer.result, "the wings");
  // So is the session's own fleet asked for by its number, as the BFF asks where it means this fleet and no other.
  const byNumber = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "GetWings", [], null, WHO, handle, byNumber.boundHandle);
  assert.deepEqual(fleetBinds(session), []);
  // The first of these is the client's own reading of the fleet it formed; the rest are what was asked here.
  assert.deepEqual(onObjects(session, "GetInitState", "GetWings").map(([objectID, method]) => [objectID, method]), [["N=1:500", "GetInitState"], ["N=1:500", "GetInitState"], ["N=1:500", "GetWings"], ["N=1:500", "GetWings"], ["N=1:500", "GetWings"]]);
  // A fleet that is named is another fleet's Moniker, as an invite's is: bound for itself by its own first call.
  const other = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "RejectInvite", [true], null, WHO, handle, other.boundHandle);
  assert.deepEqual(fleetBinds(session), [["fleetObjectHandler", FLEET + 1, "RejectInvite"]]);
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: FLEET, holdsObject: true });
  // Whatever is asked of that other fleet's, the pilot's own fleet's object is its own still.
  await pilots.callBoundMethod("fleetObjectHandler", "LeaveFleet", [], null, WHO, handle, other.boundHandle);
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: FLEET, holdsObject: true });
  // UpdateFleetInfo: self.fleet.UpdateMemberInfo(self.GetMyShipTypeID()), whatever the caller named.
  await pilots.callBoundMethod("fleetObjectHandler", "UpdateMemberInfo", [11], null, WHO, handle, own.boundHandle);
  assert.deepEqual(onObjects(session, "UpdateMemberInfo"), [["N=1:500", "UpdateMemberInfo", [588], null]]);
});

test("leaving is asked of the fleet's object, and the object is then forgotten as the client forgets it", async () => {
  let refuse = true;
  const built = await formed({ "bound:LeaveFleet": () => { if (refuse) throw refusedBy("FleetNotAllowed"); return null; } });
  const { pilots, session, handle } = built;
  const { own } = await readOwnFleet(built);
  const leave = () => pilots.callBoundMethod("fleetObjectHandler", "LeaveFleet", [], null, WHO, handle, own.boundHandle);
  // A leaving the server refused has left nothing: the object is the fleet's still.
  await rejects(leave(), "CALL_REFUSED");
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: FLEET, holdsObject: true });
  refuse = false;
  await leave();
  // fleetSvc.LeaveFleet: self.fleet.LeaveFleet(), then self.Clear(), before the session has said anything.
  assert.deepEqual(onObjects(session, "LeaveFleet").map(([objectID]) => objectID), ["N=1:500", "N=1:500"]);
  assert.deepEqual([pilots.fleet(FIELDS, handle), fleetBinds(session)], [{ fleetID: FLEET, holdsObject: false }, []]);
  // Any other call on the fleet's object leaves it held.
  const again = await formed();
  await readOwnFleet(again, "GetWings");
  assert.deepEqual(again.pilots.fleet(FIELDS, again.handle), { fleetID: FLEET, holdsObject: true });
});

test("the fleet's object is kept until the session is in no fleet, or the server lets the object go", async () => {
  // ProcessSessionChange: a fleetid that changes to None forgets self.fleet. One that changes to a fleet does not.
  const left = await formed();
  intoFleet(left.session, FLEET + 5);
  assert.deepEqual(left.pilots.fleet(FIELDS, left.handle), { fleetID: FLEET + 5, holdsObject: true });
  intoFleet(left.session, null);
  assert.deepEqual(left.pilots.fleet(FIELDS, left.handle), { fleetID: null, holdsObject: false });
  // A session change that is about something else forgets nothing.
  const elsewhere = await formed();
  elsewhere.session.change({ fleetrole: [null, 1], wingid: [null, 7] });
  assert.deepEqual(elsewhere.pilots.fleet(FIELDS, elsewhere.handle), { fleetID: FLEET, holdsObject: true });
  // machoNet.OnMachoObjectDisconnect for the fleet's object: it is gone, and "my fleet" is a Moniker by the
  // session's fleet from then on, bound by its first call. Another object's going is nothing to the fleet.
  const dropped = await formed();
  dropped.session.notify("OnMachoObjectDisconnect", ["N=1:499", 1, null]);
  assert.deepEqual(dropped.pilots.fleet(FIELDS, dropped.handle), { fleetID: FLEET, holdsObject: true });
  dropped.session.notify("OnMachoObjectDisconnect", [Buffer.from("N=1:500"), 1, null]);
  assert.deepEqual(dropped.pilots.fleet(FIELDS, dropped.handle), { fleetID: FLEET, holdsObject: false });
  assert.equal((await readOwnFleet(dropped)).answer.result, "the state");
  assert.deepEqual(fleetBinds(dropped.session), [["fleetObjectHandler", FLEET, "GetInitState"]]);
  // That Moniker is the BFF's own making, not one the client would hold: it is not the fleet's object.
  assert.deepEqual(dropped.pilots.fleet(FIELDS, dropped.handle), { fleetID: FLEET, holdsObject: false });
  // A CreateFleet that answered no object leaves nothing held.
  const none = await selected({ answers: { "fleetObjectHandler.CreateFleet": null } }, FLEET_PAIRS);
  await rejects(none.pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, none.handle), "BOUND_NO_OBJECT");
  assert.deepEqual(none.pilots.fleet(FIELDS, none.handle), { fleetID: null, holdsObject: false });
  // And another service's object, come by the same road, is not a fleet's.
  const scan = await selected({ answers: { "scanMgr.GetSystemScanMgr": boundObject("N=1:77") } });
  await scan.pilots.bindObject("scanMgr", "GetSystemScanMgr", [], null, WHO, scan.handle);
  assert.deepEqual(scan.pilots.fleet(FIELDS, scan.handle), { fleetID: null, holdsObject: false });
});

test("a fleet the pilot joins by invite is the Moniker that accepted: bound by the acceptance, with the ship's type, and kept", async () => {
  let refuse = true;
  const built = await selected({ answers: { "bound:AcceptInvite": () => { if (refuse) throw refusedBy("FleetNotFound"); return true; }, "bound:GetInitState": "the state" } }, FLEET_PAIRS);
  const { pilots, session, handle } = built;
  // OnFleetInvite: GetFleet(fleetID), a Moniker for the fleet the invite names.
  const declined = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "RejectInvite", [], null, WHO, handle, declined.boundHandle);
  // A Moniker that declined is nobody's fleet.
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: false });
  const invite = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET]], null, WHO, handle);
  const accept = () => pilots.callBoundMethod("fleetObjectHandler", "AcceptInvite", [null], null, WHO, handle, invite.boundHandle);
  // An acceptance the server refused joined nothing.
  await rejects(accept(), "CALL_REFUSED");
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: false });
  refuse = false;
  session.binds.length = 0;
  session.carried.length = 0;
  session.boundCalls.length = 0;
  await accept();
  // __fleetMoniker.AcceptInvite(self.GetMyShipTypeID()); self.fleet = __fleetMoniker.
  assert.deepEqual(fleetBinds(session), [["fleetObjectHandler", FLEET, "AcceptInvite"]]);
  assert.deepEqual(onObjects(session, "AcceptInvite").map(([, , args, kwargs]) => [args, kwargs]), [[[588], null]]);
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: true });
  intoFleet(session, FLEET);
  const accepted = onObjects(session, "AcceptInvite")[0][0];
  session.binds.length = 0;
  session.carried.length = 0;
  // "My fleet" is that Moniker's object, and nothing binds for it.
  const { answer } = await readOwnFleet(built);
  assert.equal(answer.result, "the state");
  // The fleet's state was read on it when the pilot joined, and is read on it here.
  assert.deepEqual([fleetBinds(session), onObjects(session, "GetInitState").map(([objectID]) => objectID)], [[], [accepted, accepted]]);
});

// ── the fleet as it is kept ──────────────────────────────────────────────────
//
// fleetSvc.py asks a fleet for its state once, when it forms or joins one (InitFleet), and keeps it right from the
// server's notices (src/gamePort/pilotFleet.js). The answers and notices here are a real server's
// (test/fixtures/fleetSession.json: PILOT is its founder).

const fleetRecording = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "fleetSession.json"), "utf8"),
  (key, value) => (value && typeof value.$long === "string" ? BigInt(value.$long) : value && typeof value.$str === "string" ? Buffer.from(value.$str, "latin1") : value));
const recorded = (pilot, call) => fleetRecording[pilot].events.filter((event) => event.kind === "answer" && event.call === call).map((event) => event.value);
const recordedNotice = (pilot, method) => fleetRecording[pilot].events.find((event) => event.kind === "notice" && event.method === method);
const [FOUNDED, WITH_TWO] = recorded("founder", "GetInitState");
const WINGS_AFTER = recorded("founder", "GetWings")[0];
const OTHER = fleetRecording.joiner.characterID;
/** What a read of the kept fleet says, in short: its members' numbers, how many wings it has, its message. */
const keptShort = (kept) => {
  const entries = Object.fromEntries(kept.GetInitState.args.entries);
  return [entries.members.entries.map(([charID]) => Number(charID)), kept.GetWings.entries.length, kept.GetMotd];
};
// Fleet type reads prime godma and register its passive guard (godma.py 2380-2397); neither is a fleet call.
const everyFleetCall = (session) => session.boundCalls.filter((call) => !["GetAllInfo", "GetInventoryFromId", "GetAvailableTurretSlots"].includes(call.method)).map((call) => `${call.objectID} ${call.method}`);
/** Those calls, but for the two windows' own reads, which have tests of their own (windowCalls). */
const fleetCalls = (session) => everyFleetCall(session).filter((call) => !/ (GetJoinRequests|GetFleetComposition)$/.test(call));

test("forming a fleet reads its state once and asks its number, and after that the fleet is read from what is kept", async () => {
  const built = await formed({ "bound:GetInitState": FOUNDED, "bound:GetFleetID": fleetRecording.fleetID });
  const { pilots, session, handle } = built;
  // fleetSvc.CreateFleet: Init, then InitFleet (GetInitState), then self.fleet.GetFleetID(), all on the one object.
  assert.deepEqual(fleetCalls(session), ["N=1:500 Init", "N=1:500 GetInitState", "N=1:500 GetFleetID"]);
  const kept = await pilots.fleetKept(WHO, handle);
  assert.deepEqual(keptShort(kept), [[PILOT], 1, ""]);
  // In the gateway's form, as a read of GetInitState comes: names as text, numbers as the page reads them.
  assert.deepEqual([kept.GetInitState.type, kept.GetInitState.name, Object.fromEntries(kept.GetInitState.args.entries).fleetID], ["object", "util.KeyVal", 654500010000]);
  assert.ok(Array.isArray(kept.notifications));
  // Read again, and again: nothing is asked.
  await pilots.fleetKept(WHO, handle);
  assert.deepEqual(fleetCalls(session).length, 3);
  assert.deepEqual(fleetBinds(session), []);
  // Another pilot's session cannot read it.
  await assert.rejects(pilots.fleetKept({ userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("what the server says of a fleet afterwards is kept without asking, and a wing or squad notice has the wings asked for again", async () => {
  let wings = WINGS_AFTER;
  const built = await formed({ "bound:GetInitState": FOUNDED, "bound:GetWings": () => { if (wings === null) throw refusedBy("FleetError"); return wings; } });
  const { pilots, session, handle } = built;
  const asked = () => fleetCalls(session).slice(3);
  await pilots.fleetKept(WHO, handle);
  session.notify("OnFleetJoin", recordedNotice("founder", "OnFleetJoin").args);
  // The notices the pilot has been sent since its last read come with this one, once.
  const afterJoin = await pilots.fleetKept(WHO, handle);
  assert.deepEqual([afterJoin.notifications.map((each) => each.method), (await pilots.fleetKept(WHO, handle)).notifications], [["OnFleetJoin"], []]);
  assert.deepEqual([keptShort(afterJoin), asked()], [[[PILOT, OTHER], 1, ""], []]);
  session.notify("OnFleetMotdChanged", recordedNotice("founder", "OnFleetMotdChanged").args);
  session.notify("OnFleetMemberChanged", recordedNotice("founder", "OnFleetMemberChanged").args);
  assert.deepEqual([keptShort(await pilots.fleetKept(WHO, handle)), asked()], [[[PILOT, OTHER], 1, "Fly safe"], []]);
  // OnFleetWingAdded: self.wings = self.fleet.GetWings(), on the fleet's object. One asking for each notice.
  session.notify("OnFleetWingAdded", recordedNotice("founder", "OnFleetWingAdded").args);
  assert.deepEqual([keptShort(await pilots.fleetKept(WHO, handle)), asked()], [[[PILOT, OTHER], 2, "Fly safe"], ["N=1:500 GetWings"]]);
  wings = { type: "dict", entries: [] };
  session.notify("OnFleetSquadDeleted", [5n]);
  session.notify("OnFleetWingDeleted", [6n]);
  assert.deepEqual([keptShort(await pilots.fleetKept(WHO, handle)), asked()], [[[PILOT, OTHER], 0, "Fly safe"], ["N=1:500 GetWings", "N=1:500 GetWings", "N=1:500 GetWings"]]);
  // Several in one notification are each taken; the wings are asked for once for it.
  session.notify("__MultiEvent", [["OnFleetLeave", [OTHER]], ["OnFleetSquadAdded", [5n, 6n]], ["OnFleetWingAdded", [7n]]]);
  assert.deepEqual([keptShort(await pilots.fleetKept(WHO, handle))[0], asked().length], [[PILOT], 4]);
  // Wings that could not be had leave the wings as they were, and the fleet readable.
  wings = null;
  session.notify("OnFleetSquadNameChanged", [6n, "x"]);
  assert.deepEqual([keptShort(await pilots.fleetKept(WHO, handle)), asked().length], [[[PILOT], 0, "Fly safe"], 5]);
});

test("a fleet the pilot joins is read once, after the acceptance; its own OnFleetJoin reads it again only where the object is held", async () => {
  const state = { now: recorded("joiner", "GetInitState")[0] };
  // The stand-in pilot is the recording's founder; the notice is the joiner's, so it is made this pilot's own.
  const theirs = recordedNotice("joiner", "OnFleetJoin").args[0];
  const ownJoin = [{ ...theirs, args: { type: "dict", entries: theirs.args.entries.map(([name, value]) => (String(name) === "charID" ? [name, PILOT] : [name, value])) } }];
  let session;
  const built = await selected({ answers: {
    // On this server the session comes into the fleet, and the pilot's own OnFleetJoin comes, before the acceptance is answered.
    "bound:AcceptInvite": () => { intoFleet(session, FLEET); session.notify("OnFleetJoin", ownJoin); return null; },
    "bound:GetInitState": () => state.now,
  } }, FLEET_PAIRS);
  ({ session } = built);
  const { pilots, handle } = built;
  const invite = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "AcceptInvite", [null], null, WHO, handle, invite.boundHandle);
  // OnFleetInvite: AcceptInvite, then self.fleet = the Moniker, then InitFleet. One GetInitState, on what bound.
  const object = fleetCalls(session)[0].split(" ")[0];
  assert.deepEqual(fleetCalls(session), [`${object} AcceptInvite`, `${object} GetInitState`]);
  assert.deepEqual(keptShort(await pilots.fleetKept(WHO, handle))[0], [PILOT, OTHER].sort());
  // Tranquility sends it after: the object is held by then, and the state is read again (fleetSvc.OnFleetJoin).
  state.now = FOUNDED;
  session.notify("OnFleetJoin", ownJoin);
  assert.deepEqual([keptShort(await pilots.fleetKept(WHO, handle))[0], fleetCalls(session)], [[PILOT], [`${object} AcceptInvite`, `${object} GetInitState`, `${object} GetInitState`]]);
});

test("out of the fleet nothing is kept: by the pilot's own leaving, the server's word for it, or the session's", async () => {
  const ways = {
    "LeaveFleet": async ({ pilots, handle }) => { const own = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [], null, WHO, handle); await pilots.callBoundMethod("fleetObjectHandler", "LeaveFleet", [], null, WHO, handle, own.boundHandle); },
    "OnFleetLeave": async ({ session }) => session.notify("OnFleetLeave", [PILOT]),
    "OnFleetDisbanded": async ({ session }) => session.notify("OnFleetDisbanded", [[OTHER, PILOT]]),
    "the session": async ({ session }) => intoFleet(session, null),
    "the object let go": async ({ session }) => session.notify("OnMachoObjectDisconnect", ["N=1:500", 1, null]),
  };
  for (const [name, leave] of Object.entries(ways)) {
    const state = { unreadable: false };
    const built = await formed({ "bound:GetInitState": () => { if (state.unreadable) throw refusedBy("FleetNotFound"); return FOUNDED; } });
    assert.deepEqual(keptShort(await built.pilots.fleetKept(WHO, built.handle))[0], [PILOT], name);
    await leave(built);
    assert.deepEqual([await built.pilots.fleetKept(WHO, built.handle), built.pilots.fleet(FIELDS, built.handle).holdsObject], [null, false], name);
    // A wing notice or the pilot's own joining that comes after is nobody's to ask about: nothing is asked, or counted as asked.
    const asked = () => [fleetCalls(built.session).length, built.pilots.callLedger().filter((row) => row.pair.startsWith("fleetObjectHandler.")).map((row) => `${row.pair} ${row.calls}`)];
    const before = asked();
    built.session.notify("OnFleetWingAdded", [5n]);
    built.session.notify("OnFleetJoin", [keyVal([["charID", PILOT]])]);
    built.session.notify("OnFleetMove", []);
    await built.pilots.fleetKept(WHO, built.handle);
    assert.deepEqual(asked(), before, name);
    // A fleet formed after that whose state cannot be read is not the old fleet: nothing is kept of either.
    state.unreadable = true;
    // (The session is out of its fleet by then, whichever way it left: a server says so with the leaving. From
    // within a fleet a client forms no other, and nor does the game port: fleetSvc.py 332.)
    intoFleet(built.session, null);
    const again = await built.pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, built.handle);
    await built.pilots.callBoundMethod("fleetObjectHandler", "Init", [null, null], null, WHO, built.handle, again.boundHandle);
    assert.deepEqual([await built.pilots.fleetKept(WHO, built.handle), built.pilots.fleet(FIELDS, built.handle).holdsObject], [null, true], name);
  }
  // Another member's leaving is not the pilot's.
  const built = await formed({ "bound:GetInitState": WITH_TWO });
  built.session.notify("OnFleetLeave", [OTHER]);
  assert.deepEqual([keptShort(await built.pilots.fleetKept(WHO, built.handle))[0], built.pilots.fleet(FIELDS, built.handle).holdsObject], [[PILOT], true]);
  // A session that moves to another fleet has no members until the state is read again; the object is kept.
  intoFleet(built.session, FLEET + 5);
  assert.deepEqual(keptShort(await built.pilots.fleetKept(WHO, built.handle))[0], []);
});

test("a message the server has not said is asked for when the fleet is read, and a state that could not be read is asked for again", async () => {
  // fleetSvc.GetMotd: self.fleet.GetMotd() only where self.motd is None.
  const noMotd = { ...FOUNDED, args: { ...FOUNDED.args, entries: FOUNDED.args.entries.map(([name, value]) => (String(name) === "motd" ? [name, null] : [name, value])) } };
  const said = await formed({ "bound:GetInitState": noMotd, "bound:GetMotd": Buffer.from("asked for") });
  assert.deepEqual([keptShort(await said.pilots.fleetKept(WHO, said.handle))[2], fleetCalls(said.session).slice(3)], ["asked for", ["N=1:500 GetMotd"]]);
  await said.pilots.fleetKept(WHO, said.handle);
  assert.deepEqual(fleetCalls(said.session).slice(3), ["N=1:500 GetMotd"]);
  // A pilot who is out of the fleet by the time the message comes has nothing kept to read.
  const gone = await formed({ "bound:GetInitState": noMotd, "bound:GetMotd": () => { intoFleet(gone.session, null); return Buffer.from("late"); } });
  assert.equal(await gone.pilots.fleetKept(WHO, gone.handle), null);

  // The state's reading fails after Init: the fleet is formed all the same, and its number is not asked.
  let fail = true;
  const built = await formed({ "bound:GetInitState": () => { if (fail) throw refusedBy("FleetNotFound"); return FOUNDED; } });
  assert.deepEqual(fleetCalls(built.session), ["N=1:500 Init", "N=1:500 GetInitState"]);
  // Read while it still fails: nothing kept to answer from.
  assert.equal(await built.pilots.fleetKept(WHO, built.handle), null);
  fail = false;
  assert.deepEqual(keptShort(await built.pilots.fleetKept(WHO, built.handle))[0], [PILOT]);
  assert.deepEqual(fleetCalls(built.session), ["N=1:500 Init", "N=1:500 GetInitState", "N=1:500 GetInitState", "N=1:500 GetInitState"]);
  // An answer that is no fleet's state is not kept either.
  const odd = await formed({ "bound:GetInitState": "the state" });
  assert.equal(await odd.pilots.fleetKept(WHO, odd.handle), null);
  // And with no fleet's object held there is nothing to read, and nothing is asked.
  const none = await selected({}, FLEET_PAIRS);
  assert.deepEqual([await none.pilots.fleetKept(WHO, none.handle), fleetCalls(none.session)], [null, []]);
});

test("what the client asks of its fleet of its own accord is asked at once, and an answer that comes too late is not the next fleet's", async () => {
  // Each notice is a tasklet of its own in the client: two wing notices are two askings, neither waiting for the other.
  const waiting = [];
  const state = { now: FOUNDED };
  const built = await formed({ "bound:GetInitState": () => state.now, "bound:GetWings": () => new Promise((resolve) => waiting.push(resolve)) });
  const { pilots, session, handle } = built;
  session.notify("OnFleetWingAdded", [5n]);
  session.notify("OnFleetSquadAdded", [5n, 6n]);
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  await turn();
  assert.deepEqual([waiting.length, fleetCalls(session).slice(3)], [2, ["N=1:500 GetWings", "N=1:500 GetWings"]]);
  // A read of the fleet waits for everything the client is asking, whichever is answered first.
  let read = null;
  const reading = pilots.fleetKept(WHO, handle).then((kept) => { read = kept; });
  waiting[1]({ type: "dict", entries: [] });
  await turn();
  assert.equal(read, null);
  waiting[0](WINGS_AFTER);
  await reading;
  assert.equal(keptShort(read)[1], 2);
  // The pilot leaves, and forms another fleet, before the next is answered: those wings are the old fleet's.
  waiting.length = 0;
  session.notify("OnFleetWingNameChanged", [5n, "x"]);
  await turn();
  assert.equal(waiting.length, 1);
  intoFleet(session, null);
  const again = await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "Init", [null, null], null, WHO, handle, again.boundHandle);
  for (const answer of waiting) answer(WINGS_AFTER);
  assert.deepEqual(keptShort(await pilots.fleetKept(WHO, handle)), [[PILOT], 1, ""]);

  // A state answered as the session leaves the fleet is nobody's: nothing is kept, held or not.
  let leaving = null;
  const gone = await formed({ "bound:GetInitState": () => { if (leaving) leaving(); return FOUNDED; } });
  leaving = () => intoFleet(gone.session, null);
  gone.session.notify("OnFleetJoin", [keyVal([["charID", PILOT]])]);
  assert.deepEqual([await gone.pilots.fleetKept(WHO, gone.handle), gone.pilots.fleet(FIELDS, gone.handle).holdsObject], [null, false]);
});

// ── what the client does about its fleet of its own accord, beside reading it ──

const ledgerOf = (pilots, pair) => { const row = pilots.callLedger().find((each) => each.pair === pair); return row ? [row.statuses, row.source] : null; };

test("a pilot who is moved finishes the move, and a wing the pilot makes is given a squad, as the client does both", async () => {
  let wing = 654500030002n;
  let squadRefused = false;
  const built = await formed({ "bound:GetInitState": FOUNDED, "bound:CreateWing": () => wing, "bound:CreateSquad": () => { if (squadRefused) throw refusedBy("FleetError"); return 654500040002n; } });
  const { pilots, session, handle } = built;
  const asked = () => fleetCalls(session).slice(3);
  // fleetSvc.OnFleetMove (1813): self.fleet.FinishMove(), on the fleet's object. The session's wing and squad change by it.
  session.notify("OnFleetMove", []);
  await pilots.fleetKept(WHO, handle);
  const finished = session.boundCalls.filter((call) => call.method === "FinishMove");
  assert.deepEqual([asked(), finished.map((call) => [call.args, call.kwargs])], [["N=1:500 FinishMove"], [[[], null]]]);
  assert.deepEqual(ledgerOf(pilots, "fleetObjectHandler.FinishMove"), [{ same: 1 }, "eve/client/script/parklife/fleetSvc.py:1816"]);

  // fleetSvc.CreateWing (575): wingID = self.fleet.CreateWing(); if wingID: self.CreateSquad(wingID). Both before it is over.
  const own = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [], null, WHO, handle);
  const makeWing = (handleOf = own) => pilots.callBoundMethod("fleetObjectHandler", "CreateWing", [], null, WHO, handle, handleOf.boundHandle);
  const made = await makeWing();
  assert.equal(made.result, 654500030002);
  assert.deepEqual([asked().slice(1), session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [["N=1:500 CreateWing", "N=1:500 CreateSquad"], [654500030002n], null]);
  assert.deepEqual(ledgerOf(pilots, "fleetObjectHandler.CreateSquad")[0], { same: 1 });
  // No wing, no squad: the server answered none, or nothing.
  for (const none of [null, 0, 0n]) {
    wing = none;
    const before = asked().length;
    await makeWing();
    assert.deepEqual(asked().slice(before), ["N=1:500 CreateWing"], String(none));
  }
  // A squad the server will not make leaves the wing made, and the call's answer the wing's.
  wing = 654500030003n;
  squadRefused = true;
  assert.equal((await makeWing()).result, 654500030003);
  assert.deepEqual(asked().slice(-2), ["N=1:500 CreateWing", "N=1:500 CreateSquad"]);
  // The wing is not made, as far as its maker is told, until its squad has been asked for and answered.
  squadRefused = false;
  let squadAnswers = null;
  const slow = await formed({ "bound:GetInitState": FOUNDED, "bound:CreateWing": 654500030009n, "bound:CreateSquad": () => new Promise((resolve) => { squadAnswers = resolve; }) });
  const slowOwn = await slow.pilots.bindObject("fleetObjectHandler", "MachoBindObject", [], null, WHO, slow.handle);
  let wingMade = false;
  const making = slow.pilots.callBoundMethod("fleetObjectHandler", "CreateWing", [], null, WHO, slow.handle, slowOwn.boundHandle).then(() => { wingMade = true; });
  for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([wingMade, typeof squadAnswers], [false, "function"]);
  squadAnswers(654500040009n);
  await making;
  // A wing asked of another fleet's Moniker is not the client's own doing, and nothing follows it.
  const other = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, handle);
  await makeWing(other);
  assert.deepEqual(fleetCalls(session).slice(-1).map((call) => call.split(" ")[1]), ["CreateWing"]);
  assert.notEqual(fleetCalls(session).at(-1).split(" ")[0], "N=1:500");
});

test("the fleet's writes are judged and shaped by what is kept: who its boss is, its options, and who the pilot is", async () => {
  const built = await formed({ "bound:GetInitState": WITH_TWO });
  const { pilots, session, handle } = built;
  const own = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [], null, WHO, handle);
  const write = (method, args) => pilots.callBoundMethod("fleetObjectHandler", method, args, null, WHO, handle, own.boundHandle);
  const statuses = (method) => ledgerOf(pilots, `fleetObjectHandler.${method}`)[0];
  const optionsOf = (keyValue) => Object.fromEntries(keyValue.args.entries.map(([name, value]) => [String(name), value]));
  // fleetSvc.SetOptions: a copy of the kept options, a KeyVal as the server's is, with free move changed.
  await write("SetOptions", [{ isFreeMove: true }]);
  const sent = session.boundCalls.at(-1).args[0];
  assert.deepEqual([sent.type, String(sent.name), optionsOf(sent)], ["object", "util.KeyVal", { isFreeMove: true, isRegistered: false, autoJoinSquadID: null }]);
  assert.deepEqual(statuses("SetOptions"), { reshaped: 1 });
  // The options the server then says are the ones a later copy is of.
  session.notify("OnFleetOptionsChanged", [sent, keyVal([["isFreeMove", true], ["isRegistered", true], ["autoJoinSquadID", 7n]])]);
  await write("SetOptions", [{ isFreeMove: false }]);
  assert.deepEqual(optionsOf(session.boundCalls.at(-1).args[0]), { isFreeMove: false, isRegistered: true, autoJoinSquadID: 7n });
  // The pilot is the boss of the recording's fleet: it may disband it, and kick the other. Its own number is not kicked.
  await write("KickMember", [OTHER]);
  await write("KickMember", [PILOT]);
  assert.deepEqual(statuses("KickMember"), { same: 1, differs: 1 });
  await write("DisbandFleet", []);
  assert.deepEqual(statuses("DisbandFleet"), { same: 1 });
  // The boss is another now: the client would refuse to disband, itself.
  session.notify("OnFleetMemberChanged", [PILOT, 1n, -1, -1, 1, 2, null, -1, -1, 1, 0, null, false]);
  await write("DisbandFleet", []);
  assert.deepEqual(statuses("DisbandFleet"), { same: 1, differs: 1 });
  // Out of the fleet nothing is kept to copy: the options go as they were spelt, and are said to differ.
  intoFleet(session, null);
  const gone = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "SetOptions", [{ isFreeMove: true }], null, WHO, handle, gone.boundHandle);
  assert.deepEqual([session.boundCalls.at(-1).args, statuses("SetOptions")], [[{ isFreeMove: true }], { reshaped: 2, differs: 1 }]);
});

// ── the two windows the fleet's main one offers to some: join requests, composition ──
//
// fleetwindow.py offers the join requests' window to the boss, and the composition's to a commander or the boss.
// Nobody else's client asks for either. The page shows both with the fleet, so a read of the fleet is those
// windows shown, for those who would have them.

const REQUESTS = { type: "dict", entries: [[140000003, keyVal([["charID", 140000003], ["corpID", 98000000]])]] };
const compositionOf = (shipTypeID) => ({ type: "list", items: [keyVal([["characterID", PILOT], ["shipTypeID", shipTypeID]])] });
/** The pilot's own record changed to this role and job, as the server's notice says it. */
const ownChange = (role, job) => ["OnFleetMemberChanged", [PILOT, 1n, -1, -1, 1, 2, null, -1, -1, role, job, null, false]];
const windowCalls = (session) => everyFleetCall(session).filter((call) => / (GetJoinRequests|GetFleetComposition)$/.test(call)).map((call) => call.split(" ")[1]);
const requestIDs = (kept) => kept.GetJoinRequests.entries.map(([charID]) => Number(charID));
const shipsOf = (kept) => (kept.GetFleetComposition === null ? null : kept.GetFleetComposition.items.map((entry) => Object.fromEntries(entry.args.entries).shipTypeID));

test("the boss's fleet is read with its join requests, asked once, and its composition, kept twenty seconds", async () => {
  const clock = { now: 1_800_000_000_000 };
  let ship = 588;
  const built = await formed({ "bound:GetInitState": WITH_TWO, "bound:GetJoinRequests": REQUESTS, "bound:GetFleetComposition": () => compositionOf(ship) }, { now: () => clock.now });
  const { pilots, session, handle } = built;
  const read = () => pilots.fleetKept(WHO, handle);
  // The first read: both windows shown for the first time.
  const first = await read();
  assert.deepEqual([windowCalls(session), requestIDs(first), shipsOf(first)], [["GetJoinRequests", "GetFleetComposition"], [140000003], [588]]);
  // Both in the gateway's form, as a read of each comes.
  assert.deepEqual([first.GetJoinRequests.entries[0][1].name, first.GetFleetComposition.items[0].name, first.GetFleetComposition.items[0].args.entries[0][0]], ["util.KeyVal", "util.KeyVal", "characterID"]);
  assert.deepEqual(session.boundCalls.slice(-2).map((call) => [call.objectID, call.args, call.kwargs]), [["N=1:500", [], null], ["N=1:500", [], null]]);
  // Read again, at once and nineteen seconds on: neither is asked, and the answers are what is kept.
  ship = 648;
  for (const later of [0, 19_000, 20_000]) {
    clock.now = 1_800_000_000_000 + later;
    const again = await read();
    assert.deepEqual([windowCalls(session).length, requestIDs(again), shipsOf(again)], [2, [140000003], [588]], String(later));
  }
  // After twenty seconds the composition is asked for again. The join requests are not.
  clock.now += 1;
  assert.deepEqual([shipsOf(await read()), windowCalls(session).slice(2)], [[648], ["GetFleetComposition"]]);
  // The pilot's own record changing is the composition good no longer, however lately it was asked.
  ship = 670;
  session.notify(...ownChange(1, 2));
  assert.deepEqual([shipsOf(await read()), windowCalls(session).slice(3)], [[670], ["GetFleetComposition"]]);
  // The join requests are kept right by the server's notices.
  session.notify("OnFleetJoinRequest", [keyVal([["charID", 140000004]])]);
  assert.deepEqual(requestIDs(await read()), [140000003, 140000004]);
  session.notify("OnJoinRequestUpdate", [{ type: "dict", entries: [] }]);
  assert.deepEqual([requestIDs(await read()), windowCalls(session).length], [[], 4]);
  // Each is in the ledger as the client's own call.
  assert.deepEqual(["GetJoinRequests", "GetFleetComposition"].map((method) => ledgerOf(pilots, `fleetObjectHandler.${method}`)[0]), [{ same: 1 }, { same: 3 }]);
});

test("a member who commands nothing is asked for neither; a commander for the composition; whoever becomes the boss for the join requests", async () => {
  const clock = { now: 1_800_000_000_000 };
  const member = recorded("joiner", "GetInitState")[0];
  // The stand-in pilot is the recording's founder; the joiner's view is made this pilot's by leaving the founder its job and taking a member's role in the session.
  const asMember = { ...member, args: { ...member.args, entries: member.args.entries.map(([name, value]) => (String(name) === "members" ? [name, { type: "dict", entries: value.entries.map(([charID, record]) => [charID, { ...record, args: { ...record.args, entries: record.args.entries.map(([field, each]) => (String(field) === "job" ? [field, 0] : [field, each])) } }]) }] : [name, value])) } };
  const built = await formed({ "bound:GetInitState": asMember, "bound:GetJoinRequests": REQUESTS, "bound:GetFleetComposition": compositionOf(588) }, { now: () => clock.now });
  const { pilots, session, handle } = built;
  const read = () => pilots.fleetKept(WHO, handle);
  const role = (fleetrole) => { session.attributes.fleetrole = fleetrole; session.change({ fleetrole: [null, fleetrole] }); };
  // evefleet.fleetRoleMember: nothing is asked, and nothing is kept to show.
  role(4);
  const plain = await read();
  assert.deepEqual([windowCalls(session), requestIDs(plain), shipsOf(plain)], [[], [], null]);
  // A squad commander, a wing commander and a fleet commander (fleetCmdrRoles) have the composition's window; not the boss's.
  for (const [index, fleetrole] of [3, 2, 1].entries()) {
    role(fleetrole);
    clock.now += 20_001;
    const commanding = await read();
    assert.deepEqual([windowCalls(session), requestIDs(commanding), shipsOf(commanding)], [Array(index + 1).fill("GetFleetComposition"), [], [588]], String(fleetrole));
  }
  // The boss, whatever its role: the join requests, asked the once.
  role(4);
  session.notify(...ownChange(4, 2));
  const boss = await read();
  assert.deepEqual([windowCalls(session).slice(3), requestIDs(boss)], [["GetJoinRequests", "GetFleetComposition"], [140000003]]);
  // No longer the boss, and a member again: nothing is asked, and neither window is the pilot's to be shown.
  session.notify(...ownChange(4, 0));
  clock.now += 20_001;
  const after = await read();
  assert.deepEqual([windowCalls(session).length, requestIDs(after), shipsOf(after)], [5, [], null]);
  // The boss again: what was kept all along is shown, the join requests not asked for a second time.
  session.notify(...ownChange(4, 2));
  const back = await read();
  assert.deepEqual([windowCalls(session).slice(5), requestIDs(back), shipsOf(back)], [["GetFleetComposition"], [140000003], [588]]);
});

test("join requests and a composition that came too late, or could not be had, are not kept for the next fleet", async () => {
  const clock = { now: 1_800_000_000_000 };
  const waiting = [];
  let refuse = false;
  const answers = {
    "bound:GetInitState": WITH_TWO,
    "bound:GetJoinRequests": () => { if (refuse) throw refusedBy("FleetNotCreator"); return new Promise((resolve) => waiting.push(["requests", resolve])); },
    "bound:GetFleetComposition": () => { if (refuse) throw refusedBy("FleetNotFound"); return new Promise((resolve) => waiting.push(["composition", resolve])); },
  };
  const built = await formed(answers, { now: () => clock.now });
  const { pilots, session, handle } = built;
  const settle = async () => { for (let turns = 0; turns < 3; turns += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const asked = () => waiting.map(([what]) => what);
  const formAgain = async () => {
    const again = await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
    await pilots.callBoundMethod("fleetObjectHandler", "Init", [null, null], null, WHO, handle, again.boundHandle);
    waiting.length = 0;
  };
  // The join requests are asked for, and the pilot is out of the fleet before they are answered: nothing to read.
  const first = pilots.fleetKept(WHO, handle);
  await settle();
  assert.deepEqual(asked(), ["requests"]);
  intoFleet(session, null);
  waiting[0][1](REQUESTS);
  assert.equal(await first, null);
  // In the next fleet they are asked for afresh: the old fleet's were not kept for it.
  await formAgain();
  const second = pilots.fleetKept(WHO, handle);
  await settle();
  assert.deepEqual(asked(), ["requests"]);
  waiting[0][1]({ type: "dict", entries: [] });
  await settle();
  assert.deepEqual(asked(), ["requests", "composition"]);
  // The same of the composition.
  intoFleet(session, null);
  waiting[1][1](compositionOf(588));
  assert.equal(await second, null);
  await formAgain();
  const third = pilots.fleetKept(WHO, handle);
  await settle();
  waiting[0][1](REQUESTS);
  await settle();
  assert.deepEqual(asked(), ["requests", "composition"]);
  waiting[1][1](compositionOf(648));
  const kept = await third;
  assert.deepEqual([requestIDs(kept), shipsOf(kept)], [[140000003], [648]]);

  // Refused: nothing is kept, and the fleet reads all the same.
  intoFleet(session, null);
  await formAgain();
  refuse = true;
  const before = windowCalls(session).length;
  const refused = await pilots.fleetKept(WHO, handle);
  assert.deepEqual([keptShort(refused)[0], requestIDs(refused), shipsOf(refused), windowCalls(session).slice(before)], [[PILOT, OTHER], [], null, ["GetJoinRequests", "GetFleetComposition"]]);
  // At the next read the composition is asked for again, as the client asks where it has none that is good. The join requests' window has been shown.
  refuse = false;
  const again = pilots.fleetKept(WHO, handle);
  await settle();
  assert.deepEqual(asked(), ["composition"]);
  waiting[0][1](compositionOf(670));
  assert.deepEqual(shipsOf(await again), [670]);
});

// ── the standings as they are kept ───────────────────────────────────────────
//
// standingsvc.py reads a character's standings when it is chosen, and again when its corporation changes
// (__RefreshStandings), and keeps them right from the server's notices (src/gamePort/pilotStandings.js). The
// answers here are a real server's (test/fixtures/standingsSession.json).

const standingsRecording = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "standingsSession.json"), "utf8"),
  (key, value) => (value && typeof value.$long === "string" ? BigInt(value.$long) : value && typeof value.$str === "string" ? Buffer.from(value.$str, "latin1") : value));
const standingAnswer = (call) => standingsRecording.events.find((event) => event.kind === "answer" && event.call === call).value;
const STANDING_ANSWERS = {
  "standingMgr.GetNPCNPCStandings": standingAnswer("GetNPCNPCStandings"),
  "standingMgr.GetCharStandings": standingAnswer("GetCharStandings"),
  "standingMgr.GetCorpStandings": standingAnswer("GetCorpStandings"),
};
const PLAYER_CORP = 98000000;
/** The standing calls a session has been asked, by name. */
const standingCalls = (session) => session.calls.filter((call) => call.service === "standingMgr").map((call) => call.method);
/** A kept answer's rows as [fromID, standing], out of the gateway's form. */
const standingRows = (rowset) => (rowset === null ? null : Object.fromEntries(rowset.args.entries).lines.items.map((line) => [line.items[0], line.items[1]]));
const CHAR_ROWS = [[500001, -3.978], [1000002, 1.069], [1000005, -1.107], [1000006, 1.107], [1000044, 1.25], [3008416, -0.53]];
const CORP_ROWS = [[500001, -1.614], [1000002, 1.069], [1000005, -1.107], [1000006, 1.107], [1000044, 1.25], [3008416, -0.53]];

test("a character chosen has its standings read as the client's standing service reads them, and they are kept", async () => {
  // In an NPC corporation, as the stand-in pilot is: the NPCs' standings with each other, then the character's.
  // The corporation's are none, and are not asked for (standingsvc.py 118).
  const { pilots, session, handle } = await selected({ answers: STANDING_ANSWERS });
  assert.deepEqual(session.calls.map((call) => `${call.service}.${call.method}`), [
    "charUnboundMgr.GetCharacterSelectionData", "charUnboundMgr.GetCharacterLockType", "charUnboundMgr.SelectCharacterID", ...CHOSEN_ASKS,
  ]);
  assert.deepEqual(session.calls.slice(3, 5).map((call) => [call.args, call.kwargs]), [[[], null], [[], null]]);
  const kept = await pilots.standingsKept(WHO, handle);
  assert.deepEqual([standingRows(kept.char), kept.corp], [CHAR_ROWS, null]);
  // In the gateway's form, as a read of GetCharStandings comes.
  assert.deepEqual([kept.char.type, kept.char.name, Object.fromEntries(kept.char.args.entries).header.items], ["object", "eve.common.script.sys.rowset.Rowset", ["fromID", "standing"]]);
  // Read again: nothing is asked. And each call the transport made is in the ledger as the client's own.
  await pilots.standingsKept(WHO, handle);
  assert.deepEqual(standingCalls(session), ["GetNPCNPCStandings", "GetCharStandings"]);
  assert.deepEqual(["GetNPCNPCStandings", "GetCharStandings"].map((method) => ledgerOf(pilots, `standingMgr.${method}`)), [[{ same: 1 }, "eve/client/script/ui/services/standingsvc.py:115"], [{ same: 1 }, "eve/client/script/ui/services/standingsvc.py:119"]]);
  assert.equal(ledgerOf(pilots, "standingMgr.GetCorpStandings"), null);
  // Another account's session cannot read them.
  await assert.rejects(pilots.standingsKept({ userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("a pilot in a player's corporation is asked for its corporation's standings too, and what the server says afterwards is kept without asking", async () => {
  const { pilots, session, handle } = await selected({ answers: STANDING_ANSWERS, corpid: PLAYER_CORP });
  assert.deepEqual(standingCalls(session), ["GetNPCNPCStandings", "GetCharStandings", "GetCorpStandings"]);
  const kept = await pilots.standingsKept(WHO, handle);
  assert.deepEqual([standingRows(kept.char), standingRows(kept.corp)], [CHAR_ROWS, CORP_ROWS]);
  // OnStandingSet and OnStandingsModified, to the character and to its corporation.
  session.notify("OnStandingSet", [1000125, PILOT, 3.5]);
  session.notify("OnStandingSet", [500001, PLAYER_CORP, 0]);
  session.notify("OnStandingsModified", [{ type: "list", items: [{ type: "list", items: [1000044, PILOT, 0.5, 0, 10] }] }]);
  const after = await pilots.standingsKept(WHO, handle);
  assert.deepEqual(new Map(standingRows(after.char)).get(1000125), 3.5);
  assert.deepEqual(new Map(standingRows(after.char)).get(1000044), 10 * (1 - (1 - 0.125) * 0.5));
  assert.deepEqual(standingRows(after.corp).map(([fromID]) => fromID), [1000002, 1000005, 1000006, 1000044, 3008416]);
  assert.deepEqual(standingCalls(session).length, 3);
  // idCheckers.IsNPC is above the system's items and below the players' owners: only there are a corporation's standings none.
  for (const [corpid, calls] of [[10000, 3], [10001, 2], [89999999, 2], [90000000, 3]]) {
    const edge = await selected({ answers: STANDING_ANSWERS, corpid });
    assert.equal(standingCalls(edge.session).length, calls, String(corpid));
  }
});

test("a change of corporation has the standings read again, and standings that could not be read are not kept", async () => {
  // standingsvc.ProcessSessionChange: 'corpid' in change and change['corpid'][1].
  const built = await selected({ answers: STANDING_ANSWERS });
  const { pilots, session, handle } = built;
  session.notify("OnStandingSet", [1000125, PILOT, 3.5]);
  session.attributes.corpid = PLAYER_CORP;
  session.change({ corpid: [1000044, PLAYER_CORP] });
  const joined = await pilots.standingsKept(WHO, handle);
  assert.deepEqual(standingCalls(session), ["GetNPCNPCStandings", "GetCharStandings", "GetNPCNPCStandings", "GetCharStandings", "GetCorpStandings"]);
  // What is kept is what the server answered this time: the standing the notice had set is the old reading's.
  assert.deepEqual([standingRows(joined.char), standingRows(joined.corp)], [CHAR_ROWS, CORP_ROWS]);
  // A session change that is about something else, or a corporation left for none, reads nothing.
  session.change({ fleetrole: [null, 1], wingid: [null, 7] });
  session.attributes.corpid = null;
  session.change({ corpid: [PLAYER_CORP, null] });
  await pilots.standingsKept(WHO, handle);
  assert.equal(standingCalls(session).length, 5);

  // The character's standings cannot be read: the character is chosen all the same, and nothing is kept.
  const refused = await selected({ answers: { ...STANDING_ANSWERS, "standingMgr.GetCharStandings": () => { throw refusedBy("NotNow"); } } });
  assert.equal(typeof refused.handle, "string");
  assert.equal(await refused.pilots.standingsKept(WHO, refused.handle), null);
  // The NPCs' cannot: nothing more is asked, and nothing is kept.
  const early = await selected({ answers: { ...STANDING_ANSWERS, "standingMgr.GetNPCNPCStandings": () => { throw refusedBy("NotNow"); } }, corpid: PLAYER_CORP });
  assert.deepEqual([standingCalls(early.session), await early.pilots.standingsKept(WHO, early.handle)], [["GetNPCNPCStandings"], null]);
  // An answer that is no standings is not kept either.
  const odd = await selected({ answers: { ...STANDING_ANSWERS, "standingMgr.GetCharStandings": "the standings" } });
  assert.equal(await odd.pilots.standingsKept(WHO, odd.handle), null);
  // Later readings replace earlier ones; one that fails leaves what was kept.
  let fail = false;
  const kept = await selected({ answers: { ...STANDING_ANSWERS, "standingMgr.GetCharStandings": () => { if (fail) throw refusedBy("NotNow"); return STANDING_ANSWERS["standingMgr.GetCharStandings"]; } } });
  fail = true;
  kept.session.attributes.corpid = PLAYER_CORP;
  kept.session.change({ corpid: [1000044, PLAYER_CORP] });
  assert.deepEqual(standingRows((await kept.pilots.standingsKept(WHO, kept.handle)).char), CHAR_ROWS);
});

// ── the monikers the BFF asks for ────────────────────────────────────────────
//
// The BFF binds an object and then calls it, in two steps (its gateway's way). The client has no such first step:
// a Moniker is made, and binds when it is first called, carrying that call (moniker.py). So a moniker the BFF
// asks for is made and not bound, and what the server sees is the client's bind.

const HANDLE_PAIRS = { allowed: new Set([
  "fleetObjectHandler.MachoBindObject", "fleetObjectHandler.GetInitState", "fleetObjectHandler.GetWings",
  "agentMgr.MachoBindObject", "agentMgr.DoAction", "ship.MachoBindObject", "ship.Board", "crimewatch.MachoBindObject", "crimewatch.GetClientStates",
  "crimewatch.GetMySecurityStatus", "crimewatch.GetSecurityStatusTransactions",
]) };

test("a moniker the BFF asks for is made and not bound: its first call goes with the bind, and the calls after to the object", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetInitState": "the state", "bound:GetWings": "the wings" } }, HANDLE_PAIRS);
  session.calls.length = 0;
  const fleet = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[1099511627776]], null, WHO, handle);
  assert.deepEqual([typeof fleet.boundHandle, fleet.service, fleet.method], ["string", "fleetObjectHandler", "MachoBindObject"]);
  // Nothing has been sent: not a bind, and nothing by name.
  assert.deepEqual([session.binds, session.boundCalls, session.calls], [[], [], []]);
  const state = await pilots.callBoundMethod("fleetObjectHandler", "GetInitState", [], null, WHO, handle, fleet.boundHandle);
  assert.equal(state.result, "the state");
  assert.deepEqual([session.binds, session.carried], [[{ service: "fleetObjectHandler", params: 1099511627776 }], ["GetInitState"]]);
  const wings = await pilots.callBoundMethod("fleetObjectHandler", "GetWings", [7], { passive: 1 }, WHO, handle, fleet.boundHandle);
  assert.equal(wings.result, "the wings");
  assert.deepEqual([session.binds.length, session.boundCalls.map((call) => [call.objectID, call.method, call.args, call.kwargs])], [1, [["N=1:1", "GetInitState", [], null], ["N=1:1", "GetWings", [7], { passive: 1 }]]]);
  // Another moniker of the same service is another Moniker: bound by its own first call, with what it was asked for.
  const other = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[1099511627777]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "GetWings", [], null, WHO, handle, other.boundHandle);
  assert.deepEqual([session.binds.at(-1), session.carried, session.boundCalls.at(-1).objectID], [{ service: "fleetObjectHandler", params: 1099511627777 }, ["GetInitState", "GetWings"], "N=1:2"]);
  // Two calls at once on one that is not bound: one bind, the other waits for the object.
  const agent = await pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, handle);
  await Promise.all([1, 2].map((actionID) => pilots.callBoundMethod("agentMgr", "DoAction", [actionID], null, WHO, handle, agent.boundHandle)));
  assert.deepEqual([session.binds.filter((bind) => bind.service === "agentMgr"), session.boundCalls.slice(-2).map((call) => [call.objectID, call.args])], [[{ service: "agentMgr", params: 3008416 }], [["N=1:3", [1]], ["N=1:3", [2]]]]);
});

test("where the client makes a Moniker for each call, a moniker the BFF asks for is made anew for each too", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:Board": ([shipID]) => `aboard ${shipID}`, "bound:GetClientStates": "states", "bound:GetMySecurityStatus": 0.25 } }, HANDLE_PAIRS);
  const ship = await pilots.bindObject("ship", "MachoBindObject", [[STATION, 15]], null, WHO, handle);
  const first = await pilots.callBoundMethod("ship", "Board", [SHIP + 1], null, WHO, handle, ship.boundHandle);
  const second = await pilots.callBoundMethod("ship", "Board", [SHIP + 2], null, WHO, handle, ship.boundHandle);
  // Each answer is its own call's, come back with the bind.
  assert.deepEqual([first.result, second.result], [`aboard ${SHIP + 1}`, `aboard ${SHIP + 2}`]);
  const crime = await pilots.bindObject("crimewatch", "MachoBindObject", [], null, WHO, handle);
  await pilots.callBoundMethod("crimewatch", "GetSecurityStatusTransactions", [], null, WHO, handle, crime.boundHandle);
  await pilots.callBoundMethod("crimewatch", "GetSecurityStatusTransactions", [], null, WHO, handle, crime.boundHandle);
  // Docked in a station: a bind for each call of the ship's, and for each of crimewatch's anywhere. (The
  // stand-in lists crimewatch's apart: its first two are the choosing's.)
  assert.deepEqual(session.binds.map((bind) => bind.service), ["ship", "ship"]);
  assert.deepEqual(session.carried, ["Board", "Board"]);
  assert.deepEqual(session.boundCalls.map((call) => call.objectID), ["N=1:1", "N=1:2"]);
  assert.deepEqual(session.crimewatch.slice(2).map((made) => [made.objectID, made.method]), [["N=3:3", "GetSecurityStatusTransactions"], ["N=3:4", "GetSecurityStatusTransactions"]]);
  // What crimewatch's service keeps is answered from there on a handle too: no Moniker is made for it.
  const states = await pilots.callBoundMethod("crimewatch", "GetClientStates", [], null, WHO, handle, crime.boundHandle);
  const status = await pilots.callBoundMethod("crimewatch", "GetMySecurityStatus", [], null, WHO, handle, crime.boundHandle);
  assert.deepEqual([states.result, status.result, session.crimewatch.length], ["states", 0.25, 4]);
  // With something beside it the read is no call of the client's, and a Moniker is made for it.
  await pilots.callBoundMethod("crimewatch", "GetClientStates", [1], null, WHO, handle, crime.boundHandle);
  assert.deepEqual([session.crimewatch.length, session.crimewatch.at(-1).args], [5, [1]]);
});

test("a moniker whose bind finds no object says so at the call that made it bind, and the next call binds again", async () => {
  let answer = () => { throw sessionError("BIND_FAILED", "agentMgr did not return a bound object."); };
  const { pilots, session, handle } = await selected({ answers: { "bind:agentMgr": (params, call) => answer(params, call) } }, HANDLE_PAIRS);
  const agent = await pilots.bindObject("agentMgr", "MachoBindObject", [1], null, WHO, handle);
  const ask = () => pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, handle, agent.boundHandle);
  await rejects(ask(), "BOUND_NO_OBJECT", /^agentMgr\.MachoBindObject did not return a bound object\.$/);
  answer = () => { throw sessionError("RESOLVE_FAILED", "agentMgr could not say where its object lives."); };
  await rejects(ask(), "BOUND_NO_OBJECT");
  // A refusal of the call it carried is the call's own refusal.
  answer = () => { throw refusedBy("NotNow"); };
  await rejects(ask(), "CALL_REFUSED", /^NotNow$/);
  // Any other failure of it is a failed call, and no word about objects.
  answer = () => { throw new Error("the wire fell silent"); };
  await rejects(ask(), "CALL_FAILED", /^agentMgr\.DoAction failed: the wire fell silent$/);
  // Each try was a bind; none bound, so the moniker is still to bind, and does.
  answer = (params, call) => ({ objectID: "N=1:50", nodeID: 1, result: `bound by ${call[0]}` });
  assert.deepEqual([(await ask()).result, session.binds.length], ["bound by DoAction", 5]);
  // A lost connection ends the session, as anywhere.
  answer = null;
  const lost = await selected({ answers: { "bind:agentMgr": () => { throw sessionError("CONNECTION_LOST"); } } }, HANDLE_PAIRS);
  const gone = await lost.pilots.bindObject("agentMgr", "MachoBindObject", [1], null, WHO, lost.handle);
  await rejects(lost.pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, lost.handle, gone.boundHandle), "SESSION_NOT_FOUND");
  assert.equal(lost.pilots.size, 0);
});

// ── the skill handler ────────────────────────────────────────────────────────
//
// skillsvc.GetSkillHandler: the client asks skillMgr2 for its skill handler once, which answers a Moniker, and
// keeps it. Its reads are calls on that moniker: the first goes with the bind, the rest to the object. Recorded
// on Tranquility at login (the moniker names service skillMgr2 and its node; the bind carries GetBoosters), and
// in this server's log of a retail client (the moniker names skillHandler and no node; the bind carries GetSkills).

const skillMoniker = (service, nodeID, characterID = PILOT) => ({ type: "object", name: Buffer.from("carbon.common.script.net.moniker.Moniker"), args: [Buffer.from(service), nodeID, characterID, null] });
const SKILL_PAIRS = { allowed: new Set(["skillHandler.GetImplants", "skillHandler.GetBoosters", "skillHandler.GetSkills", "skillHandler.GetAllSkills", "skillHandler.GetAttributes", "skillHandler.GetSkillHistory", "skillHandler.GetFreeSkillPoints", "skillHandler.GetRespecInfo", "skillHandler.GetSkillPoints", "skillHandler.AbortTraining", "dogmaIM.ItemGetInfo", "someService.GetSkills"]) };
const implantsOf = (...typeIDs) => ({ type: "dict", entries: typeIDs.map((typeID, index) => [index + 1, keyVal([["typeID", typeID]])]) });
const skillOf = (typeID, level, points, rank = 1, virtualLevel = null) => ({ type: "objectex1", header: [{ type: "token", value: "characterskills.common.character_skill_entry.CharacterSkillEntry" }, [typeID, level, points, rank, virtualLevel]], list: [], dict: [] });
const skillsOf = (...entries) => ({ type: "dict", entries: entries.map((entry) => [entry.header[1][0], entry]) });
const historyOf = (...skillTypeIDs) => ({ type: "list", items: skillTypeIDs.map((skillTypeID) => keyVal([["skillTypeID", skillTypeID], ["level", 1]])) });
/** What the handler of a stand-in server answers: a pilot with two skills, nothing queued, no free points. The reads asked after the choosing answer in their own way, so that what is kept can be told from what is asked. */
const handlerAnswers = (more = {}) => ({
  "skillMgr2.GetMySkillHandler": skillMoniker("skillHandler", null),
  "bound:GetSkills": skillsOf(skillOf(3300, 4, 45255), skillOf(3327, 3, 8000, 2)),
  "bound:GetAllSkills": skillsOf(skillOf(3300, 4, 45255), skillOf(3327, 3, 8000, 2), skillOf(3402, 1, 250)),
  "bound:GetBoosters": { type: "dict", entries: [] },
  "bound:GetSkillQueueAndFreePoints": [{ type: "list", items: [] }, 0],
  "bound:CheckAndSendNotifications": { type: "list", items: [] },
  "bound:GetSkillHistory": ([maxresults]) => historyOf(...Array(maxresults === 10 ? 2 : 3).fill(3300)),
  "bound:GetImplants": implantsOf(9899),
  "bound:GetAttributes": { type: "dict", entries: [[164, 20], [165, 21]] },
  "bound:GetFreeSkillPoints": 0,
  "bound:GetRespecInfo": keyVal([["freeRespecs", 3]]),
  "bound:GetSkillPoints": 53505,
  ...more,
});
/** What was asked of the handler's object since `from`: each method, with its arguments where it had any. */
const handlerCalls = (session, from = 0) => session.boundCalls.slice(from).map((call) => (call.args.length ? [call.method, call.args] : call.method));
const LOGIN_READS = ["GetSkills", "GetBoosters", "GetSkillQueueAndFreePoints", "GetAllSkills", "CheckAndSendNotifications", ["GetSkillHistory", [10]]];
const skillRead = async (pilots, handle, method, args = []) => (await pilots.callMethod("skillHandler", method, args, null, FIELDS, handle)).result;
const typesOf = (list) => list.entries.map(([typeID, entry]) => [typeID, entry.header[1][1]]);

test("a character chosen has its skill handler asked for and bound, and asked what the client's skill services ask it then", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers() }, SKILL_PAIRS);
  // Asked of skillMgr2 by name, with nothing, after the standings; the moniker it answered is bound by the first read,
  // by the character, and the rest go to the object, in the order a real client asked this server.
  assert.deepEqual(session.calls.slice(3).map((call) => [`${call.service}.${call.method}`, call.args, call.kwargs]), CHOSEN_ASKS.map((pair) => [pair, pair === "jumpTimers.GetTimers" || pair === "operationsManager.can_character_play_the_tutorial" ? [PILOT] : [], pair === "notificationMgr.GetAllNotifications" ? { fromID: 0 } : null]));
  assert.deepEqual([session.binds, session.carried, session.nodes], [[{ service: "skillHandler", params: PILOT }], ["GetSkills"], []]);
  assert.deepEqual(handlerCalls(session), LOGIN_READS);
  assert.deepEqual([...new Set(session.boundCalls.map((call) => call.objectID))], ["N=1:1"]);
  assert.deepEqual(session.boundCalls.map((call) => call.kwargs), LOGIN_READS.map(() => null));
  // Each is in the ledger once, as the client's own call, with where the client makes it.
  const sources = { GetSkills: "skillsvc.py:136", GetBoosters: "skillsvc.py:962", GetSkillQueueAndFreePoints: "skillQueueSvc.py:117", GetAllSkills: "skillsvc.py:142", CheckAndSendNotifications: "skillHistoryProvider.py:26", GetSkillHistory: "skillsvc.py:363" };
  for (const [method, source] of Object.entries(sources)) {
    const [statuses, noted] = ledgerOf(pilots, `skillHandler.${method}`);
    assert.deepEqual([statuses, noted.endsWith(source)], [{ same: 1 }, true], method);
  }
  assert.deepEqual(ledgerOf(pilots, "skillMgr2.GetMySkillHandler")[0], { same: 1 });
});

test("what the client's skill services keep is answered from what is kept, and asked for once where it was not", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers() }, SKILL_PAIRS);
  const asked = session.boundCalls.length;
  // Read at the choosing: answered as the server answered then, in the gateway's form, with nothing asked.
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetSkills")), [[3300, 4], [3327, 3]]);
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetAllSkills")), [[3300, 4], [3327, 3], [3402, 1]]);
  assert.deepEqual(await skillRead(pilots, handle, "GetBoosters"), { type: "dict", entries: [] });
  // The history is the one the notifications asked for when the character was chosen, however many are asked for now.
  assert.equal((await skillRead(pilots, handle, "GetSkillHistory")).items.length, 2);
  assert.equal((await skillRead(pilots, handle, "GetSkillHistory", [50])).items.length, 2);
  assert.deepEqual([handlerCalls(session, asked), session.binds.length], [[], 1]);
  // And none of those is a call in the ledger: each was made once, at the choosing.
  for (const method of ["GetSkills", "GetAllSkills", "GetBoosters", "GetSkillHistory"]) assert.deepEqual(ledgerOf(pilots, `skillHandler.${method}`)[0], { same: 1 }, method);

  // Not read at the choosing: asked for when first wanted, with nothing whatever the asker passed, and kept from then.
  const implants = await skillRead(pilots, handle, "GetImplants", [7]);
  assert.deepEqual(implants.entries.map(([slot, row]) => [slot, new Map(row.args.entries).get("typeID")]), [[1, 9899]]);
  assert.deepEqual(await skillRead(pilots, handle, "GetImplants"), implants);
  assert.equal(new Map((await skillRead(pilots, handle, "GetRespecInfo")).args.entries).get("freeRespecs"), 3);
  await skillRead(pilots, handle, "GetRespecInfo");
  // The queue's read said no free points, which is nothing kept: they are asked for once (skillsvc.GetFreeSkillPoints).
  assert.deepEqual([await skillRead(pilots, handle, "GetFreeSkillPoints"), await skillRead(pilots, handle, "GetFreeSkillPoints")], [0, 0]);
  assert.deepEqual(handlerCalls(session, asked), ["GetImplants", "GetRespecInfo", "GetFreeSkillPoints"]);
  // The attributes are asked for behind the boosters and the implants, each asked again though kept (GetCharacterAttributes).
  const then = session.boundCalls.length;
  assert.deepEqual(await skillRead(pilots, handle, "GetAttributes"), { type: "dict", entries: [[164, 20], [165, 21]] });
  await skillRead(pilots, handle, "GetAttributes");
  assert.deepEqual(handlerCalls(session, then), ["GetBoosters", "GetImplants", "GetAttributes"]);
  assert.deepEqual(["GetImplants", "GetBoosters", "GetAttributes", "GetRespecInfo", "GetFreeSkillPoints"].map((method) => ledgerOf(pilots, `skillHandler.${method}`)[0]), [{ same: 2 }, { same: 2 }, { same: 1 }, { same: 1 }, { same: 1 }]);

  // What the services do not keep is asked each time, on the same object, and is in the ledger as asked for by name.
  assert.deepEqual([await skillRead(pilots, handle, "GetSkillPoints"), await skillRead(pilots, handle, "GetSkillPoints")], [53505, 53505]);
  assert.deepEqual([handlerCalls(session, then).slice(3), ledgerOf(pilots, "skillHandler.GetSkillPoints")[0], session.binds.length, session.calls.filter((call) => call.service === "skillMgr2").length], [["GetSkillPoints", "GetSkillPoints"], { reshaped: 2 }, 1, 1]);
  // A read of the same name on another service is that service's own, asked and noted as any call is.
  await pilots.callMethod("someService", "GetSkills", [], null, FIELDS, handle);
  assert.deepEqual([session.calls.at(-1).service, ledgerOf(pilots, "someService.GetSkills")[0]], ["someService", { unchecked: 1 }]);
  // Two at once that are not kept are asked once.
  const lost = await selected({ answers: handlerAnswers() }, SKILL_PAIRS);
  const [one, two] = await Promise.all([skillRead(lost.pilots, lost.handle, "GetImplants"), skillRead(lost.pilots, lost.handle, "GetImplants")]);
  assert.deepEqual([one, handlerCalls(lost.session, LOGIN_READS.length)], [two, ["GetImplants"]]);
  // Another account's session reads nothing.
  await assert.rejects(pilots.callMethod("skillHandler", "GetSkills", [], null, { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("free points the queue's read came with are kept, and a history not kept is asked for by how many are wanted", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "bound:GetSkillQueueAndFreePoints": [{ type: "list", items: [] }, 5000], "bound:GetFreeSkillPoints": 1 }) }, SKILL_PAIRS);
  const asked = session.boundCalls.length;
  assert.equal(await skillRead(pilots, handle, "GetFreeSkillPoints"), 5000);
  // A skill changes: the history kept is forgotten, and the next asking of it asks, with the client's own count where none is named.
  session.notify("OnServerSkillsChanged", [skillsOf(skillOf(3300, 5, 256000)), null, 7n]);
  assert.equal((await skillRead(pilots, handle, "GetSkillHistory")).items.length, 3);
  assert.equal((await skillRead(pilots, handle, "GetSkillHistory", [10])).items.length, 3);
  assert.deepEqual(handlerCalls(session, asked), [["GetSkillHistory", [50]]]);
  session.notify("OnServerSkillsChanged", [skillsOf(skillOf(3300, 5, 256001)), null, 8n]);
  assert.equal((await skillRead(pilots, handle, "GetSkillHistory", [10])).items.length, 2);
  assert.deepEqual(handlerCalls(session, asked), [["GetSkillHistory", [50]], ["GetSkillHistory", [10]]]);
  assert.deepEqual(ledgerOf(pilots, "skillHandler.GetSkillHistory")[0], { same: 3 });
});

test("what the server says of the pilot's skills afterwards is kept without asking, and the client's own readings after a notice are made", async () => {
  let implants = implantsOf(9899);
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "bound:GetImplants": () => implants }) }, SKILL_PAIRS);
  const asked = session.boundCalls.length;
  // A skill trained, one lent by its virtual level, and one taken away.
  session.notify("OnServerSkillsChanged", [skillsOf(skillOf(3300, 5, 256000), skillOf(3336, null, null, 8, 1)), null, 7n]);
  session.notify("OnServerSkillsRemoved", [skillsOf(skillOf(3327, 0, -1, 2)), 8n]);
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetSkills")), [[3300, 5], [3336, null]]);
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetAllSkills")), [[3300, 5], [3402, 1], [3336, null]]);
  session.notify("OnFreeSkillPointsChanged", [1200]);
  assert.equal(await skillRead(pilots, handle, "GetFreeSkillPoints"), 1200);
  assert.deepEqual(handlerCalls(session, asked), []);

  // An implant plugged in: the client reads its boosters, its implants and its attributes again, at once, and they are kept.
  await skillRead(pilots, handle, "GetImplants");
  implants = implantsOf(9899, 9941);
  const then = session.boundCalls.length;
  session.notify("OnServerImplantsChanged", []);
  assert.equal((await skillRead(pilots, handle, "GetImplants")).entries.length, 2);
  assert.deepEqual(await skillRead(pilots, handle, "GetAttributes"), { type: "dict", entries: [[164, 20], [165, 21]] });
  assert.deepEqual(handlerCalls(session, then), ["GetBoosters", "GetImplants", "GetAttributes"]);
  for (const method of ["OnServerBoostersChanged", "OnRespecInfoChanged"]) session.notify(method, []);
  await skillRead(pilots, handle, "GetBoosters");
  assert.deepEqual(handlerCalls(session, then).slice(3), ["GetBoosters", "GetImplants", "GetAttributes", "GetBoosters", "GetImplants", "GetAttributes"]);
  // The respec was forgotten by its notice, and is asked for when next wanted.
  const before = session.boundCalls.length;
  await skillRead(pilots, handle, "GetRespecInfo");
  assert.deepEqual(handlerCalls(session, before), ["GetRespecInfo"]);
  // Readings after a notice that fail leave what was kept, and break nothing.
  const failing = await selected({ answers: handlerAnswers({ "bound:GetImplants": () => { throw refusedBy("NotNow"); } }) }, SKILL_PAIRS);
  failing.session.notify("OnServerBoostersChanged", []);
  assert.deepEqual(await skillRead(failing.pilots, failing.handle, "GetBoosters"), { type: "dict", entries: [] });
  assert.deepEqual(handlerCalls(failing.session, LOGIN_READS.length), ["GetBoosters", "GetImplants"]);
});

test("a forced refresh forgets all the skill service keeps, its handler too: the next read asks for the handler and binds it again", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers() }, SKILL_PAIRS);
  const asked = session.boundCalls.length;
  session.notify("OnSkillForcedRefresh", []);
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetSkills")), [[3300, 4], [3327, 3]]);
  await skillRead(pilots, handle, "GetSkills");
  assert.deepEqual([session.calls.filter((call) => call.service === "skillMgr2").length, session.binds, session.carried], [2, [{ service: "skillHandler", params: PILOT }, { service: "skillHandler", params: PILOT }], ["GetSkills", "GetSkills"]]);
  assert.deepEqual(session.boundCalls.slice(asked).map((call) => [call.objectID, call.method]), [["N=1:2", "GetSkills"]]);
});

test("the handler's reads at the choosing stop at the first that cannot be made, and the choosing is none the worse", async () => {
  let refuse = true;
  const { pilots, session, handle, outcome } = await selected({ answers: handlerAnswers({ "bound:GetBoosters": () => { if (refuse) throw refusedBy("NotNow"); return { type: "dict", entries: [[1, 2]] }; } }) }, SKILL_PAIRS);
  assert.deepEqual([outcome.session.characterID, handlerCalls(session)], [PILOT, ["GetSkills", "GetBoosters"]]);
  // What was read is kept; what was not is asked for when it is wanted, and a refusal then is the caller's.
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetSkills")), [[3300, 4], [3327, 3]]);
  await rejects(skillRead(pilots, handle, "GetBoosters"), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual(await skillRead(pilots, handle, "GetBoosters"), { type: "dict", entries: [[1, 2]] });
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetAllSkills")), [[3300, 4], [3327, 3], [3402, 1]]);
  assert.deepEqual(handlerCalls(session), ["GetSkills", "GetBoosters", "GetBoosters", "GetBoosters", "GetAllSkills"]);
  // An answer that is no list of skills is handed on as it came, and is not kept: the next read asks again.
  const odd = await selected({ answers: handlerAnswers({ "bound:GetSkills": 7 }) }, SKILL_PAIRS);
  assert.deepEqual([await skillRead(odd.pilots, odd.handle, "GetSkills"), await skillRead(odd.pilots, odd.handle, "GetSkills")], [7, 7]);
  assert.deepEqual(handlerCalls(odd.session, LOGIN_READS.length), ["GetSkills", "GetSkills"]);
  // A connection lost in the middle of them is the choosing lost, as one lost anywhere in it is: no session is handed out.
  const built = build({ answers: handlerAnswers({ "bound:GetAllSkills": () => { built.session.drop(); throw sessionError("CONNECTION_CLOSED"); } }) }, SKILL_PAIRS);
  await rejects(built.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
  assert.deepEqual([handlerCalls(built.session), built.pilots.size], [["GetSkills", "GetBoosters", "GetSkillQueueAndFreePoints", "GetAllSkills"], 0]);
  // And under the standings' readings before them.
  const early = build({ answers: { "standingMgr.GetCharStandings": () => { early.session.drop(); throw sessionError("CONNECTION_CLOSED"); } } }, SKILL_PAIRS);
  await rejects(early.pilots.selectCharacter([PILOT, null, true], null, FIELDS), "SESSION_SELECT_FAILED", /closed the connection/);
  assert.deepEqual([early.session.calls.filter((call) => call.service === "skillMgr2").length, early.pilots.size], [0, 0]);
});

test("the skill handler's moniker is bound by what it says: its own service, and its node where it names one", async () => {
  // As Tranquility answers: service skillMgr2, on a node. The node is told to the session, which then has no need to ask.
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "skillMgr2.GetMySkillHandler": skillMoniker("skillMgr2", 2290655) }) }, SKILL_PAIRS);
  assert.deepEqual([session.binds, session.carried, session.nodes], [[{ service: "skillMgr2", params: PILOT }], ["GetSkills"], [["skillMgr2", PILOT, 2290655]]]);
  assert.deepEqual(handlerCalls(session), LOGIN_READS);
  const [first, second] = await Promise.all([skillRead(pilots, handle, "GetSkillPoints"), skillRead(pilots, handle, "GetSkillPoints")]);
  assert.deepEqual([first, second, session.calls.filter((call) => call.service === "skillMgr2").length, session.binds.length], [53505, 53505, 1, 1]);
});

test("with no skill handler answered there is nothing to ask, and the next read asks for one again", async () => {
  let answer = null;
  const { pilots, session, handle } = await selected({ answers: { "skillMgr2.GetMySkillHandler": () => { if (answer instanceof Error) throw answer; return answer; }, "bound:GetImplants": implantsOf() } }, SKILL_PAIRS);
  const read = () => pilots.callMethod("skillHandler", "GetImplants", [], null, FIELDS, handle);
  // The choosing asked, and was answered nothing: no call on a handler was made, and none is in the ledger.
  assert.deepEqual([session.calls.filter((call) => call.service === "skillMgr2").length, session.boundCalls, ledgerOf(pilots, "skillHandler.GetSkills")], [1, [], null]);
  // Nothing answered, something that is no moniker (one of them shaped like one), a moniker with no state, no service
  // or nothing to bind by, and a refusal.
  const likeOne = { ...skillMoniker("skillHandler", null), name: Buffer.from("something.Else") };
  const stateless = { ...skillMoniker("skillHandler", null), args: null };
  for (const each of [null, 7, { type: "object", name: Buffer.from("util.KeyVal"), args: { type: "dict", entries: [] } }, likeOne, stateless, skillMoniker("", null), { ...skillMoniker("skillHandler", null), args: [Buffer.from("skillHandler"), null, null, null] }]) {
    answer = each;
    await rejects(read(), "CALL_FAILED", /skill handler/);
  }
  answer = refusedBy("NotNow");
  await rejects(read(), "CALL_REFUSED");
  assert.deepEqual([session.binds, session.calls.filter((call) => call.service === "skillMgr2").length, ledgerOf(pilots, "skillHandler.GetImplants")], [[], 9, null]);
  answer = skillMoniker("skillHandler", null);
  assert.deepEqual((await read()).result, implantsOf());
  assert.deepEqual([session.binds, session.carried, ledgerOf(pilots, "skillHandler.GetImplants")[0]], [[{ service: "skillHandler", params: PILOT }], ["GetImplants"], { same: 1 }]);
});

test("jump clones use the station binding through the quote and install, and rebind for a new ship", async () => {
  const service = "jumpCloneSvc";
  const methods = ["GetCloneState", "GetPriceForClone", "InstallCloneInStation", "SetJumpCloneName", "GetShipCloneState"];
  const { pilots, session, handle } = await selected({ answers: { "bound:GetPriceForClone": 900000 } },
    { allowed: new Set(methods.map(name => service + "." + name)) });
  const call = (method, args = []) => pilots.callMethod(service, method, args, null, FIELDS, handle);
  await call("GetCloneState");
  await call("GetPriceForClone");
  await call("InstallCloneInStation");
  await call("SetJumpCloneName", [84, "Home"]);
  session.attributes.shipid = SHIP + 1;
  session.change({ shipid: [SHIP, SHIP + 1] });
  await call("GetShipCloneState");
  assert.deepEqual(session.binds, [{ service, params: [STATION, 15] }, { service, params: [STATION, 15] }]);
  assert.deepEqual(session.carried, ["GetCloneState", "GetShipCloneState"]);
  assert.deepEqual(session.boundCalls.map(call => call.method), methods);
  const [state, price, install, name, ship] = session.boundCalls;
  assert.equal(state.objectID, price.objectID);
  assert.equal(price.objectID, install.objectID);
  assert.deepEqual(name.args, [84, { type: "wstring", value: "Home" }]);
  assert.notEqual(ship.objectID, state.objectID);
  assert.ok(!session.calls.some(call => call.service === service));
});

test("jump clones in space use a solar system binding and a floating point price", async () => {
  const { pilots, session, handle } = await selectedInSpace({ allowed: new Set(["jumpCloneSvc.CloneJump"]) });
  await pilots.callMethod("jumpCloneSvc", "CloneJump", [STATION, 84, 900000, false], null, FIELDS, handle);
  assert.deepEqual(session.binds.at(-1), { service: "jumpCloneSvc", params: [SYSTEM, 5] });
  assert.deepEqual(session.boundCalls.at(-1).args, [STATION, 84, { type: "real", value: 900000 }, false]);
});

test("a docked ship change retires the old dogma binding without discarding the pilot's skill handler", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "bound:ItemGetInfo": { type: "list", items: [] } }) }, SKILL_PAIRS);
  const read = () => pilots.callMethod("dogmaIM", "ItemGetInfo", [session.attributes.shipid], null, FIELDS, handle);
  await read();
  await read();
  session.attributes.shipid = SHIP + 1;
  session.change({ shipid: [SHIP, SHIP + 1] });
  await read();
  await skillRead(pilots, handle, "GetSkillPoints");
  await read();
  assert.deepEqual(session.binds.map(bind => bind.service), ["skillHandler", "dogmaIM", "dogmaIM"]);
});

test("the skill handler's object is the character's wherever it is: kept when the pilot moves, and bound again only when the server lets it go", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "bound:ItemGetInfo": { type: "list", items: [] } }) }, SKILL_PAIRS);
  await pilots.callMethod("dogmaIM", "ItemGetInfo", [SHIP], null, FIELDS, handle);
  assert.deepEqual(session.binds.map((bind) => bind.service), ["skillHandler", "dogmaIM"]);
  // Another station: dogma's moniker is the old place's, and is bound again. The handler's is not.
  session.attributes.stationid = 60000004;
  session.change({ stationid: [STATION, 60000004], locationid: [STATION, 60000004] });
  await skillRead(pilots, handle, "GetSkillPoints");
  await pilots.callMethod("dogmaIM", "ItemGetInfo", [SHIP], null, FIELDS, handle);
  assert.deepEqual([session.binds.map((bind) => bind.service), session.boundCalls.at(-2).objectID, session.calls.filter((call) => call.service === "skillMgr2").length], [["skillHandler", "dogmaIM", "dogmaIM"], "N=1:1", 1]);
  // The server lets the handler's object go: the moniker is the one the client has, and binds again by its next call.
  session.notify("OnMachoObjectDisconnect", [Buffer.from("N=1:1"), 1065450, null]);
  assert.equal(await skillRead(pilots, handle, "GetSkillPoints"), 53505);
  assert.deepEqual([session.binds.at(-1), session.carried.at(-1), session.calls.filter((call) => call.service === "skillMgr2").length], [{ service: "skillHandler", params: PILOT }, "GetSkillPoints", 1]);
  // What is kept was not the object's to take with it.
  const asked = session.boundCalls.length;
  assert.deepEqual(typesOf(await skillRead(pilots, handle, "GetSkills")), [[3300, 4], [3327, 3]]);
  assert.equal(session.boundCalls.length, asked);
});

// ── the Skills window's sheet ────────────────────────────────────────────────
//
// pilots.js skillSheet: the sheet made from what the client's skill services keep (skillSheet.js), with what is
// not kept asked for as the client's windows would ask.

const queuedSkill = (typeID, toLevel, position, start, end) => ({
  type: "object", name: Buffer.from("utillib.KeyVal"),
  args: { type: "dict", entries: [[Buffer.from("trainingStartSP"), 45255], [Buffer.from("queuePosition"), position], [Buffer.from("trainingTypeID"), typeID], [Buffer.from("trainingDestinationSP"), 256000], [Buffer.from("trainingEndTime"), end], [Buffer.from("trainingStartTime"), start], [Buffer.from("trainingToLevel"), toLevel]] },
});
/** 2026-10-09T13:29:15Z as the server counts time, and as this machine does. */
const QUEUE_START = 134360261550000000n;
const QUEUE_START_MS = Number((QUEUE_START - 116444736000000000n) / 10000n);
const TRAINING = { "bound:GetSkillQueueAndFreePoints": [{ type: "list", items: [queuedSkill(3300, 5, 0, QUEUE_START, QUEUE_START + 36_000_000_000n)] }, 0] };
/** Pilot options for a sheet: the skill handler's pairs, and what the client knows of a type without asking. */
const SHEET = { ...SKILL_PAIRS, typeNames: (typeID) => ({ name: `Skill ${typeID}`, groupName: "A group" }), typeAttribute: (typeID, attributeID) => ({ 180: 165, 181: 164 })[attributeID] ?? null };
const sheetRows = (sheet) => sheet.skills.map((row) => [row.typeID, row.level, row.skillPoints, row.inTraining]);

test("the Skills window's sheet is made from what is kept, and asks only for what the client's window would ask", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "bound:GetFreeSkillPoints": 700 }), serverNow: QUEUE_START_MS + 120_000 }, SHEET);
  const asked = session.boundCalls.length;
  const sheet = await pilots.skillSheet(WHO, handle);
  assert.deepEqual([sheet.characterID, sheet.characterName, sheet.serverNowMs, sheet.queueWarning], [PILOT, "Test Pilot", QUEUE_START_MS + 120_000, null]);
  assert.deepEqual(sheetRows(sheet), [[3300, 4, 45255, false], [3327, 3, 8000, false]]);
  assert.deepEqual(sheet.skills[0], { typeID: 3300, name: "Skill 3300", groupName: "A group", level: 4, rank: 1, skillPoints: 45255, levelSkillPoints: [250, 1415, 8000, 45255, 256000], inTraining: false });
  // The total is of the list with the lapsed (three skills) and the free points.
  assert.deepEqual([sheet.totalSkillPoints, sheet.freeSkillPoints, sheet.queue], [45255 + 8000 + 250 + 700, 700, { active: false, entries: [], endTimeMs: null, maxEntries: 150 }]);
  // The lists and the queue were read at the choosing. The free points were not kept by it (the queue came with none),
  // and are asked for once. Nothing is in training, so the attributes are not wanted.
  assert.deepEqual(handlerCalls(session, asked), ["GetFreeSkillPoints"]);
  await pilots.skillSheet(WHO, handle);
  assert.deepEqual(handlerCalls(session, asked), ["GetFreeSkillPoints"]);
  // What the server says afterwards is in the next sheet, with nothing asked.
  session.notify("OnServerSkillsChanged", [skillsOf(skillOf(3300, 5, 256000), skillOf(3402, 2, 1415)), null, 7n]);
  session.notify("OnFreeSkillPointsChanged", [0]);
  const later = await pilots.skillSheet(WHO, handle);
  assert.deepEqual([sheetRows(later), later.totalSkillPoints, handlerCalls(session, asked)], [[[3300, 5, 256000, false], [3327, 3, 8000, false], [3402, 2, 1415, false]], 256000 + 8000 + 1415, ["GetFreeSkillPoints"]]);
  // Another account's session reads nothing.
  await assert.rejects(pilots.skillSheet({ userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("a skill's level in effect is read off what the client's skill service keeps, as its industry reads it", async () => {
  // industrySvc._UpdateSkills (224): skillInfo.effectiveSkillLevel of each skill a job names, or nought.
  const answers = handlerAnswers({ "bound:GetSkills": skillsOf(skillOf(3300, 4, 45255), skillOf(3327, 3, 8000, 2, 5), skillOf(3380, 0, 0, 1, 2)) });
  const { pilots, session, handle } = await selected({ answers }, SKILL_PAIRS);
  const asked = session.boundCalls.length;
  // The level trained, the level lent where it is the higher, a skill held by a lent level alone, and one the pilot has not.
  assert.deepEqual(await pilots.skillLevels(WHO, handle, [3300, 3327, 3380, 11452]), [4, 5, 2, 0]);
  // They were read at the choosing, and nothing is asked for them.
  assert.deepEqual(handlerCalls(session, asked), []);
  // The server's word of a skill trained is in the next reading.
  session.notify("OnServerSkillsChanged", [skillsOf(skillOf(11452, 3, 8000)), null, 7n]);
  assert.deepEqual(await pilots.skillLevels(WHO, handle, [11452, 3300]), [3, 4]);
  assert.deepEqual(handlerCalls(session, asked), []);
  // Another account's session reads nothing.
  await assert.rejects(pilots.skillLevels({ userid: 9 }, handle, [3300]), (error) => error.code === "SESSION_NOT_FOUND");

  // A pilot whose skills could not be read at the choosing: they are asked for, once, and a refusal is the reading's.
  let refuse = true;
  const late = await selected({ answers: handlerAnswers({ "bound:GetSkills": () => { if (refuse) throw refusedBy("NotNow"); return skillsOf(skillOf(3300, 2, 1415)); } }) }, SKILL_PAIRS);
  await rejects(late.pilots.skillLevels(WHO, late.handle, [3300]), "CALL_REFUSED");
  refuse = false;
  const before = late.session.boundCalls.length;
  assert.deepEqual(await late.pilots.skillLevels(WHO, late.handle, [3300, 3327]), [2, 0]);
  assert.deepEqual(await late.pilots.skillLevels(WHO, late.handle, [3300]), [2]);
  assert.deepEqual(handlerCalls(late.session, before), ["GetSkills"]);
});

test("with a skill in training the sheet asks for the character's attributes as the client does, once, and reckons the skill's points from them", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers(TRAINING), serverNow: QUEUE_START_MS + 120_000 }, SHEET);
  const asked = session.boundCalls.length;
  const sheet = await pilots.skillSheet(WHO, handle);
  // skillsvc.GetCharacterAttributes: the boosters and the implants again, then the attributes. 21 and half of 20 a minute, for two minutes.
  assert.deepEqual(handlerCalls(session, asked), ["GetFreeSkillPoints", "GetBoosters", "GetImplants", "GetAttributes"]);
  assert.deepEqual(sheet.queue, {
    active: true,
    entries: [{ queuePosition: 0, typeID: 3300, toLevel: 5, startSP: 45255, destinationSP: 256000, startTimeMs: QUEUE_START_MS, endTimeMs: QUEUE_START_MS + 3_600_000, skillPointsPerMinute: 31 }],
    endTimeMs: QUEUE_START_MS + 3_600_000,
    maxEntries: 150,
  });
  assert.deepEqual(sheetRows(sheet), [[3300, 4, 45255 + 62, true], [3327, 3, 8000, false]]);
  // Again: nothing asked, and the points are the clock's.
  session.serverNowMs += 60_000;
  assert.deepEqual([sheetRows(await pilots.skillSheet(WHO, handle))[0], handlerCalls(session, asked).length], [[3300, 4, 45255 + 93, true], 4]);
  // The queue panel's pause, skills.AbortTrain: AbortTraining() on the handler, with nothing, and nothing asked after it.
  const before = session.boundCalls.length;
  await pilots.callMethod("skillHandler", "AbortTraining", [], null, FIELDS, handle);
  assert.deepEqual([session.boundCalls.slice(before).map((call) => [call.method, call.args, call.kwargs]), session.calls.filter((call) => call.method === "AbortTraining")], [[["AbortTraining", [], null]], []]);
  assert.deepEqual(ledgerOf(pilots, "skillHandler.AbortTraining"), [{ reshaped: 1 }, "eve/client/script/ui/services/skillsvc.py:796"]);
  // The call itself stops nothing kept: the queue is stopped by the server's word of it, as the client's is.
  assert.equal((await pilots.skillSheet(WHO, handle)).queue.active, true);
  // The queue stopped by the server: nothing is in training, and the points are the entry's.
  session.notify("OnSkillQueuePausedServer", []);
  const stopped = await pilots.skillSheet(WHO, handle);
  assert.deepEqual([stopped.queue.active, stopped.queue.entries.map((entry) => [entry.startTimeMs, entry.endTimeMs, entry.skillPointsPerMinute]), sheetRows(stopped)[0]], [false, [[null, null, 0]], [3300, 4, 45255, false]]);
  // A sheet first asked for with nothing in training, and then with something: the attributes are asked for then.
  const idle = await selected({ answers: handlerAnswers(), serverNow: QUEUE_START_MS }, SHEET);
  await idle.pilots.skillSheet(WHO, idle.handle);
  idle.session.notify("OnNewSkillQueueSaved", [TRAINING["bound:GetSkillQueueAndFreePoints"][0]]);
  const from = idle.session.boundCalls.length;
  assert.equal((await idle.pilots.skillSheet(WHO, idle.handle)).queue.entries[0].skillPointsPerMinute, 31);
  assert.deepEqual(handlerCalls(idle.session, from), ["GetBoosters", "GetImplants", "GetAttributes"]);
});

test("a sheet for a pilot whose reads at the choosing could not be made asks for them, and fails as its reads fail", async () => {
  let refuse = true;
  const answers = handlerAnswers({ ...TRAINING, "bound:GetBoosters": () => { if (refuse) throw refusedBy("NotNow"); return { type: "dict", entries: [] }; } });
  const { pilots, session, handle } = await selected({ answers, serverNow: QUEUE_START_MS }, SHEET);
  // The choosing read the skills and stopped at the boosters: no queue, no list with the lapsed.
  assert.deepEqual(handlerCalls(session), ["GetSkills", "GetBoosters"]);
  // The sheet asks for the list, the queue (PrimeSkillQueue) and the free points; the queue has a skill in training, so
  // the attributes are wanted, and the boosters before them are refused: the sheet is refused, as the client's window would fail.
  await rejects(pilots.skillSheet(WHO, handle), "CALL_REFUSED");
  assert.deepEqual(handlerCalls(session, 2), ["GetAllSkills", "GetSkillQueueAndFreePoints", "GetFreeSkillPoints", "GetBoosters"]);
  refuse = false;
  const sheet = await pilots.skillSheet(WHO, handle);
  assert.deepEqual([sheet.queue.active, sheet.queue.entries[0].skillPointsPerMinute, handlerCalls(session, 6)], [true, 31, ["GetBoosters", "GetImplants", "GetAttributes"]]);
  assert.deepEqual(ledgerOf(pilots, "skillHandler.GetSkillQueueAndFreePoints"), [{ same: 1 }, "eve/client/script/ui/services/skillQueueSvc.py:117"]);
  // A connection lost under it ends the session, as anywhere.
  const lost = await selected({ answers: handlerAnswers({ "bound:GetFreeSkillPoints": () => { throw sessionError("CONNECTION_LOST"); } }) }, SHEET);
  await rejects(lost.pilots.skillSheet(WHO, lost.handle), "SESSION_NOT_FOUND");
  assert.equal(lost.pilots.size, 0);
});

test("a queue is saved as the client's queue panel saves one: on the handler, each entry by its place, started, and the queue asked for again", async () => {
  let queue = [{ type: "list", items: [] }, 0];
  let tell = () => {};
  // The server says the queue was saved before it answers the save, as this server and Tranquility do.
  const answers = handlerAnswers({ "bound:GetSkillQueueAndFreePoints": () => queue, "bound:SaveNewQueue": () => { queue = TRAINING["bound:GetSkillQueueAndFreePoints"]; tell(); return null; } });
  const { pilots, session, handle } = await selected({ answers, serverNow: QUEUE_START_MS + 60_000 }, SHEET);
  tell = () => session.notify("OnNewSkillQueueSaved", [queue[0]]);
  const asked = session.boundCalls.length;
  const saved = await pilots.saveSkillQueue([[3300, 5], [3327, 4]], WHO, handle);
  // What the save answered, and what the server pushed while it was made, as any call's answer has them.
  assert.deepEqual([saved.service, saved.method, saved.result, saved.notifications.map((notice) => notice.method)], ["skillHandler", "SaveNewQueue", null, ["OnNewSkillQueueSaved"]]);
  // skillQueueSvc.TrimQueue reckons each entry's training time, which reads the attributes (the boosters and the implants
  // before them). Then the save, and the panel's new transaction.
  assert.deepEqual(session.boundCalls.slice(asked).map((call) => call.method), ["GetBoosters", "GetImplants", "GetAttributes", "SaveNewQueue", "GetSkillQueueAndFreePoints"]);
  const save = session.boundCalls.find((call) => call.method === "SaveNewQueue");
  // SaveNewQueue({0: (3300, 5), 1: (3327, 4)}, activate=True), on the handler's own object.
  assert.deepEqual([save.objectID, save.args, save.kwargs], ["N=1:1", [{ type: "dict", entries: [[0, [3300, 5]], [1, [3327, 4]]] }], { activate: true }]);
  assert.deepEqual(session.calls.filter((call) => call.method === "SaveNewQueue"), [], "not by name, on any service");
  assert.deepEqual([ledgerOf(pilots, "skillHandler.SaveNewQueue"), ledgerOf(pilots, "skillMgr.SaveNewQueue")], [[{ same: 1 }, "eve/client/script/ui/services/skillQueueSvc.py:153"], null]);
  // The queue the new transaction was answered is the queue kept: the sheet has it, with nothing more asked.
  const then = session.boundCalls.length;
  const sheet = await pilots.skillSheet(WHO, handle);
  assert.deepEqual([sheet.queue.active, sheet.queue.entries.map((entry) => [entry.typeID, entry.toLevel]), handlerCalls(session, then)], [true, [[3300, 5]], ["GetFreeSkillPoints"]]);
  // Saved again: the attributes are kept, and are not asked for.
  await pilots.saveSkillQueue([[3300, 5]], WHO, handle);
  assert.deepEqual(handlerCalls(session, then).slice(1), [["SaveNewQueue", [{ type: "dict", entries: [[0, [3300, 5]]] }]], "GetSkillQueueAndFreePoints"]);
  // An empty queue has nothing to reckon: saved as it is, started as the client always says, and asked for again.
  const empty = await selected({ answers: handlerAnswers() }, SHEET);
  const from = empty.session.boundCalls.length;
  await empty.pilots.saveSkillQueue([], WHO, empty.handle);
  assert.deepEqual(empty.session.boundCalls.slice(from).map((call) => [call.method, call.args, call.kwargs]), [["SaveNewQueue", [{ type: "dict", entries: [] }], { activate: true }], ["GetSkillQueueAndFreePoints", [], null]]);
  // Another account's session saves nothing.
  await assert.rejects(pilots.saveSkillQueue([[3300, 5]], { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("a queue the server refuses is refused with the server's word, and the queue is asked for again unless the client would not", async () => {
  let refusal = "QueueTooLong";
  const answers = handlerAnswers({ "bound:SaveNewQueue": () => { throw refusedBy(refusal); }, "bound:GetAttributes": { type: "dict", entries: [[164, 20], [165, 21]] } });
  const { pilots, session, handle } = await selected({ answers }, SHEET);
  await skillRead(pilots, handle, "GetAttributes");
  const asked = session.boundCalls.length;
  const refused = await pilots.saveSkillQueue([[3300, 5]], WHO, handle).then(() => null, (error) => error);
  assert.deepEqual([refused.code, refused.message, refused.refusal.key], ["CALL_REFUSED", "QueueTooLong", "QueueTooLong"]);
  // The panel rolls its change back and opens a new transaction: the queue is asked for.
  assert.deepEqual(handlerCalls(session, asked).map((call) => (Array.isArray(call) ? call[0] : call)), ["SaveNewQueue", "GetSkillQueueAndFreePoints"]);
  // After these two it opens none, and asks for nothing.
  for (const key of ["UserAlreadyHasSkillInTraining", "SkillInQueueRequiresOmegaCloneState"]) {
    refusal = key;
    const from = session.boundCalls.length;
    await rejects(pilots.saveSkillQueue([[3300, 5]], WHO, handle), "CALL_REFUSED");
    assert.deepEqual(session.boundCalls.slice(from).map((call) => call.method), ["SaveNewQueue"], key);
  }
  // Every save sent is in the ledger, refused or not.
  assert.deepEqual(ledgerOf(pilots, "skillHandler.SaveNewQueue")[0], { same: 3 });
  // The asking after a save failing is no failure of the save.
  const flaky = await selected({ answers: handlerAnswers({ "bound:SaveNewQueue": null }) }, SHEET);
  let asks = 0;
  flaky.session.callBound = ((original) => async (objectID, method, args, kwargs) => {
    if (method === "GetSkillQueueAndFreePoints" && (asks += 1)) throw refusedBy("NotNow");
    return original(objectID, method, args, kwargs);
  })(flaky.session.callBound);
  assert.equal((await flaky.pilots.saveSkillQueue([], WHO, flaky.handle)).result, null);
  assert.equal(asks, 1);
  // With no handler to save on there is no save, and none in the ledger.
  const none = await selected({ answers: {} }, SHEET);
  await rejects(none.pilots.saveSkillQueue([], WHO, none.handle), "CALL_FAILED", /skill handler/);
  assert.deepEqual([none.session.boundCalls, ledgerOf(none.pilots, "skillHandler.SaveNewQueue")], [[], null]);
  // A connection lost under the save ends the session, as anywhere.
  const lost = await selected({ answers: handlerAnswers({ "bound:SaveNewQueue": () => { throw sessionError("CONNECTION_LOST"); } }) }, SHEET);
  await rejects(lost.pilots.saveSkillQueue([], WHO, lost.handle), "SESSION_NOT_FOUND");
  assert.equal(lost.pilots.size, 0);
});

test("a queue's saving asked for by the handler's name is made as the route's is: the attributes, the save on the handler, and the queue again", async () => {
  const SAVES = { ...SHEET, allowed: new Set([...SHEET.allowed, "skillHandler.SaveNewQueue"]) };
  const QUEUE = { type: "dict", entries: [[0, [3300, 5]], [1, [3327, 4]]] };
  /** A pilot whose server saves a queue and says so before it answers, as this server and Tranquility do. */
  const pilot = async () => {
    let queue = [{ type: "list", items: [] }, 0];
    let tell = () => {};
    const answers = handlerAnswers({ "bound:GetSkillQueueAndFreePoints": () => queue, "bound:SaveNewQueue": () => { queue = TRAINING["bound:GetSkillQueueAndFreePoints"]; tell(); return null; } });
    const made = await selected({ answers, serverNow: QUEUE_START_MS + 60_000 }, SAVES);
    tell = () => made.session.notify("OnNewSkillQueueSaved", [queue[0]]);
    return made;
  };
  const sentOf = (session, from) => session.boundCalls.slice(from).map((call) => [call.objectID, call.method, call.args, call.kwargs]);

  const { pilots, session, handle } = await pilot();
  const asked = session.boundCalls.length;
  const saved = await pilots.callMethod("skillHandler", "SaveNewQueue", [QUEUE], { activate: true }, FIELDS, handle);
  // Answered as any call is: what the save answered, and what the server said while it was made.
  assert.deepEqual([saved.service, saved.method, saved.result, saved.notifications.map((notice) => notice.method)], ["skillHandler", "SaveNewQueue", null, ["OnNewSkillQueueSaved"]]);
  // skillQueueSvc.TrimQueue's attributes (the boosters and the implants before them), the save, the panel's new transaction.
  assert.deepEqual(session.boundCalls.slice(asked).map((call) => call.method), ["GetBoosters", "GetImplants", "GetAttributes", "SaveNewQueue", "GetSkillQueueAndFreePoints"]);
  const save = session.boundCalls.find((call) => call.method === "SaveNewQueue");
  assert.deepEqual([save.objectID, save.args, save.kwargs], ["N=1:1", [QUEUE], { activate: true }]);
  assert.deepEqual(session.calls.filter((call) => call.method === "SaveNewQueue"), [], "not by name, on any service");
  // Asked of the handler by its name and made on its moniker: the client's call, reshaped.
  assert.deepEqual(ledgerOf(pilots, "skillHandler.SaveNewQueue"), [{ reshaped: 1 }, "eve/client/script/ui/services/skillQueueSvc.py:153"]);
  // The queue the new transaction was answered is the queue kept.
  const then = session.boundCalls.length;
  const sheet = await pilots.skillSheet(WHO, handle);
  assert.deepEqual([sheet.queue.active, sheet.queue.entries.map((entry) => [entry.typeID, entry.toLevel]), handlerCalls(session, then)], [true, [[3300, 5]], ["GetFreeSkillPoints"]]);

  // The route's way, for another pilot the same: the same calls on the same object with the same things, to a frame.
  const other = await pilot();
  const from = other.session.boundCalls.length;
  await other.pilots.saveSkillQueue([[3300, 5], [3327, 4]], WHO, other.handle);
  assert.deepEqual(sentOf(other.session, from), sentOf(session, asked).slice(0, 5));

  // A queue that is not to be started is not trimmed: no attributes are read for it. Nor for an empty one.
  for (const [queue, kwargs] of [[QUEUE, { activate: false }], [{ type: "dict", entries: [] }, { activate: true }]]) {
    const unstarted = await pilot();
    const at = unstarted.session.boundCalls.length;
    await unstarted.pilots.callMethod("skillHandler", "SaveNewQueue", [queue], kwargs, FIELDS, unstarted.handle);
    assert.deepEqual(sentOf(unstarted.session, at).map((sent) => sent.slice(1)), [["SaveNewQueue", [queue], kwargs], ["GetSkillQueueAndFreePoints", [], null]], JSON.stringify(kwargs));
  }
  // What is not the client's save goes as it came, and is counted as differing: nothing is read for it first.
  const odd = await pilot();
  const oddFrom = odd.session.boundCalls.length;
  await odd.pilots.callMethod("skillHandler", "SaveNewQueue", [[[3300, 5]]], null, FIELDS, odd.handle);
  assert.deepEqual([sentOf(odd.session, oddFrom).map((sent) => sent.slice(1)), ledgerOf(odd.pilots, "skillHandler.SaveNewQueue")[0]], [[["SaveNewQueue", [[[3300, 5]]], null], ["GetSkillQueueAndFreePoints", [], null]], { differs: 1 }]);
  await odd.pilots.callMethod("skillHandler", "SaveNewQueue", [], null, FIELDS, odd.handle);
  assert.deepEqual(sentOf(odd.session, oddFrom).slice(2).map((sent) => sent.slice(1)), [["SaveNewQueue", [], null], ["GetSkillQueueAndFreePoints", [], null]]);
  // Nor for a queue saved with nothing said of starting it, or with something that is not True or False.
  for (const kwargs of [null, { activate: 1 }, { start: true }]) {
    const unsaid = await pilot();
    const at = unsaid.session.boundCalls.length;
    await unsaid.pilots.callMethod("skillHandler", "SaveNewQueue", [QUEUE], kwargs, FIELDS, unsaid.handle);
    assert.deepEqual([sentOf(unsaid.session, at).map((sent) => sent.slice(1)), ledgerOf(unsaid.pilots, "skillHandler.SaveNewQueue")[0]], [[["SaveNewQueue", [QUEUE], kwargs], ["GetSkillQueueAndFreePoints", [], null]], { differs: 1 }], JSON.stringify(kwargs));
  }
});

test("a queue's saving by the handler's name is refused with the server's word, asks again as the panel would, and is on no list it was not put on", async () => {
  const SAVES = { ...SHEET, allowed: new Set([...SHEET.allowed, "skillHandler.SaveNewQueue"]) };
  const QUEUE = { type: "dict", entries: [[0, [3300, 5]]] };
  let refusal = "QueueTooLong";
  const answers = handlerAnswers({ "bound:SaveNewQueue": () => { throw refusedBy(refusal); } });
  const { pilots, session, handle } = await selected({ answers }, SAVES);
  await skillRead(pilots, handle, "GetAttributes");
  const asked = session.boundCalls.length;
  const refused = await pilots.callMethod("skillHandler", "SaveNewQueue", [QUEUE], { activate: true }, FIELDS, handle).then(() => null, (error) => error);
  assert.deepEqual([refused.code, refused.message, refused.refusal.key], ["CALL_REFUSED", "QueueTooLong", "QueueTooLong"]);
  // The panel rolls its change back and opens a new transaction: the queue is asked for.
  assert.deepEqual(session.boundCalls.slice(asked).map((call) => call.method), ["SaveNewQueue", "GetSkillQueueAndFreePoints"]);
  // After these two it opens none, and asks for nothing.
  for (const key of ["UserAlreadyHasSkillInTraining", "SkillInQueueRequiresOmegaCloneState"]) {
    refusal = key;
    const from = session.boundCalls.length;
    await rejects(pilots.callMethod("skillHandler", "SaveNewQueue", [QUEUE], { activate: true }, FIELDS, handle), "CALL_REFUSED");
    assert.deepEqual(session.boundCalls.slice(from).map((call) => call.method), ["SaveNewQueue"], key);
  }
  // The asking after a save failing is no failure of the save.
  const flaky = await selected({ answers: handlerAnswers({ "bound:SaveNewQueue": null }) }, SAVES);
  let asks = 0;
  flaky.session.callBound = ((original) => async (objectID, method, args, kwargs) => {
    if (method === "GetSkillQueueAndFreePoints" && (asks += 1)) throw refusedBy("NotNow");
    return original(objectID, method, args, kwargs);
  })(flaky.session.callBound);
  assert.equal((await flaky.pilots.callMethod("skillHandler", "SaveNewQueue", [{ type: "dict", entries: [] }], { activate: true }, FIELDS, flaky.handle)).result, null);
  assert.equal(asks, 1);
  // Where the list of calls has not got it, it is not made: by any name.
  const without = await selected({ answers: handlerAnswers() }, SHEET);
  const before = without.session.boundCalls.length + without.session.calls.length;
  await rejects(without.pilots.callMethod("skillHandler", "SaveNewQueue", [QUEUE], { activate: true }, FIELDS, without.handle), "CALL_NOT_ALLOWED");
  assert.equal(without.session.boundCalls.length + without.session.calls.length, before);
});

// ── the agents' journal ──────────────────────────────────────────────────────
//
// journal.py: the whole journal is asked for once and kept; a mission's change marks its agent, whose own part is
// then asked for on the agent's own moniker and put into what is kept (pilotJournal.js). The moniker is the one
// the client's agents service keeps for the agent, whoever asks on it.

const missionOf = (agentID, state = 1, contentID = 1) => [state, 0, "UI/Agents/MissionTypes/Courier", 5000 + contentID, agentID, 134365346460600000n, { type: "list", items: [] }, 0, 0, contentID];
const journalWith = (...missions) => [{ type: "list", items: missions }, { type: "list", items: [] }];
const JOURNAL_PAIRS = { allowed: new Set(["agentMgr.MachoBindObject", "agentMgr.DoAction", "agentMgr.GetMyJournalDetails", "station.GetGuests"]) };
const journalStates = (journal) => journal[0].items.map((each) => [each[0], each[4], each[9]]);
const journalAsked = (session) => session.calls.filter((call) => call.service === "agentMgr" && call.method === "GetMyJournalDetails").map((call) => call.method);

test("a character chosen has its agents' journal read as the client's journal service reads it, and it is kept", async () => {
  const { pilots, session, handle } = await selected({ answers: { "agentMgr.GetMyJournalDetails": journalWith(missionOf(3008416)) } }, JOURNAL_PAIRS);
  // By name, with nothing, after the standings, the season, the skill handler and the modified systems.
  assert.deepEqual(session.calls.slice(3).map((call) => [`${call.service}.${call.method}`, call.args, call.kwargs])[5], ["agentMgr.GetMyJournalDetails", [], null]);
  assert.deepEqual(ledgerOf(pilots, "agentMgr.GetMyJournalDetails"), [{ same: 1 }, "eve/client/script/ui/shared/neocom/journal.py:312"]);
  // Read from what is kept, in the gateway's form, with nothing asked.
  const kept = await pilots.journalKept(WHO, handle);
  assert.deepEqual([journalStates(kept), kept[1]], [[[1, 3008416, 1]], { type: "list", items: [] }]);
  assert.deepEqual(kept[0].items[0][5], { type: "long", value: "134365346460600000" });
  await pilots.journalKept(WHO, handle);
  assert.deepEqual([journalAsked(session), session.binds, ledgerOf(pilots, "agentMgr.GetMyJournalDetails")[0]], [["GetMyJournalDetails"], [], { same: 1 }]);
  // Another account's session reads nothing.
  await assert.rejects(pilots.journalKept({ userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
  // A journal that cannot be read at the choosing does not fail the choosing: it is asked for when it is wanted.
  let refuse = true;
  const late = await selected({ answers: { "agentMgr.GetMyJournalDetails": () => { if (refuse) throw refusedBy("NotNow"); return journalWith(missionOf(3008416)); } } }, JOURNAL_PAIRS);
  assert.equal(late.outcome.session.characterID, PILOT);
  refuse = false;
  // Two readers at once are one reading: the second finds what the first kept.
  const [one, two] = await Promise.all([late.pilots.journalKept(WHO, late.handle), late.pilots.journalKept(WHO, late.handle)]);
  assert.deepEqual([journalStates(one), journalStates(two), journalAsked(late.session).length], [[[1, 3008416, 1]], [[1, 3008416, 1]], 2]);
});

test("after a mission changes, its agent is asked for its own part on its own moniker, at once, and that is put into what is kept", async () => {
  let own = journalWith(missionOf(3008416, 2));
  const { pilots, session, handle } = await selected({ answers: { "agentMgr.GetMyJournalDetails": journalWith(missionOf(3008416), missionOf(3008417, 2, 7)), "bound:GetMyJournalDetails": () => own } }, JOURNAL_PAIRS);
  session.notify("OnAgentMissionChange", [Buffer.from("accepted"), 3008416]);
  await settled();
  // Moniker('agentMgr', agentID), bound by this first call on it. The other agent's mission is as it was.
  assert.deepEqual([session.binds, session.carried, session.boundCalls.map((call) => [call.objectID, call.method, call.args, call.kwargs])], [[{ service: "agentMgr", params: 3008416 }], ["GetMyJournalDetails"], [["N=1:1", "GetMyJournalDetails", [], null]]]);
  assert.deepEqual(journalStates(await pilots.journalKept(WHO, handle)), [[2, 3008417, 7], [2, 3008416, 1]]);
  // It was not asked for by name again, and the reading after asks nothing.
  assert.deepEqual([journalAsked(session), session.boundCalls.length], [["GetMyJournalDetails"], 1]);
  assert.deepEqual(ledgerOf(pilots, "agentMgr.GetMyJournalDetails")[0], { same: 2 });
  // Changed again, and gone: asked on the object the moniker bound, with no second bind.
  own = journalWith();
  session.notify("OnAgentMissionChange", ["quit", 3008416]);
  await settled();
  assert.deepEqual([session.binds.length, session.boundCalls.map((call) => call.objectID), journalStates(await pilots.journalKept(WHO, handle))], [1, ["N=1:1", "N=1:1"], [[2, 3008417, 7]]]);
  // Two agents changed before anything is read: both asked, each on its own moniker.
  own = journalWith();
  const before = session.boundCalls.length;
  session.notify("__MultiEvent", []);
  session.notify("OnAgentMissionChange", ["offered", 3008418]);
  session.notify("OnAgentMissionChange", ["offered", 3008417]);
  await settled();
  await pilots.journalKept(WHO, handle);
  assert.deepEqual(session.binds.map((bind) => bind.params), [3008416, 3008418, 3008417]);
  assert.deepEqual([session.boundCalls.length - before, journalStates(await pilots.journalKept(WHO, handle))], [2, []]);
});

test("a change with no agent forgets the journal, which is read again in whole; a reading that fails leaves what was kept", async () => {
  let whole = journalWith(missionOf(3008416));
  let refuse = false;
  const answers = { "agentMgr.GetMyJournalDetails": () => { if (refuse) throw refusedBy("NotNow"); return whole; }, "bound:GetMyJournalDetails": () => { throw refusedBy("NotNow"); } };
  const { pilots, session, handle } = await selected({ answers }, JOURNAL_PAIRS);
  whole = journalWith(missionOf(3008416), missionOf(3008417));
  session.notify("OnAgentMissionChange", ["reset", null]);
  await settled();
  assert.deepEqual([journalAsked(session), journalStates(await pilots.journalKept(WHO, handle)).length, session.binds], [["GetMyJournalDetails", "GetMyJournalDetails"], 2, []]);
  // An agent's own answer refused: the reading the notice set going fails quietly, the agent is marked no longer, and
  // what was kept is what is read, with nothing asked again.
  session.notify("OnAgentMissionChange", ["accepted", 3008416]);
  await settled();
  const asked = session.boundCalls.length;
  assert.deepEqual([journalStates(await pilots.journalKept(WHO, handle)).length, session.boundCalls.length - asked, journalAsked(session).length], [2, 0, 2]);
  // The whole journal refused when it is wanted: the reader is refused, and the next reader asks again.
  refuse = true;
  session.notify("OnAgentMissionChange", ["reset", null]);
  await settled();
  await rejects(pilots.journalKept(WHO, handle), "CALL_REFUSED");
  refuse = false;
  assert.equal(journalStates(await pilots.journalKept(WHO, handle)).length, 2);
  // An answer that is no journal is nothing kept: the reader is told so, and may ask as it used to.
  let answer = 7;
  const none = await selected({ answers: { "agentMgr.GetMyJournalDetails": () => answer, "bound:GetMyJournalDetails": journalWith(missionOf(3008416, 2)) } }, JOURNAL_PAIRS);
  assert.equal(await none.pilots.journalKept(WHO, none.handle), null);
  // A mission changes while none is kept: the whole journal is read, and that is all that reading does. The agent
  // stays marked, and is asked for its own part by the reading after.
  answer = journalWith(missionOf(3008416));
  none.session.notify("OnAgentMissionChange", ["accepted", 3008416]);
  await settled();
  assert.deepEqual([journalAsked(none.session).length, none.session.boundCalls.length], [3, 0]);
  assert.deepEqual([journalStates(await none.pilots.journalKept(WHO, none.handle)), none.session.boundCalls.map((call) => call.method)], [[[2, 3008416, 1]], ["GetMyJournalDetails"]]);
  // A connection lost under a reading ends the session, as anywhere.
  const lost = await selected({ answers: { "agentMgr.GetMyJournalDetails": journalWith() } }, JOURNAL_PAIRS);
  lost.session.notify("OnAgentMissionChange", ["reset", null]);
  lost.session.call = async () => { throw sessionError("CONNECTION_LOST"); };
  await rejects(lost.pilots.journalKept(WHO, lost.handle), "SESSION_NOT_FOUND");
  assert.equal(lost.pilots.size, 0);
});

test("an agent has one object, whoever asks on it: the BFF's handle and the journal's own reading share the moniker", async () => {
  const answers = { "agentMgr.GetMyJournalDetails": journalWith(missionOf(3008416)), "bound:GetMyJournalDetails": journalWith(missionOf(3008416, 2)), "bound:DoAction": "talked" };
  const { pilots, session, handle } = await selected({ answers }, JOURNAL_PAIRS);
  // The BFF talks to the agent first: its handle's moniker binds, carrying the talk.
  const agent = (await pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, handle)).boundHandle;
  await pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, handle, agent);
  session.notify("OnAgentMissionChange", ["accepted", 3008416]);
  await settled();
  // The journal's reading goes to that object: nothing more is bound.
  assert.deepEqual([session.binds, session.carried, session.boundCalls.map((call) => [call.objectID, call.method])], [[{ service: "agentMgr", params: 3008416 }], ["DoAction"], [["N=1:1", "DoAction"], ["N=1:1", "GetMyJournalDetails"]]]);
  // Asked on at the same moment by the BFF's handle and by the journal's reading, an agent not yet bound is bound once.
  const both = await selected({ answers }, JOURNAL_PAIRS);
  const held = (await both.pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, both.handle)).boundHandle;
  const talking = both.pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, both.handle, held);
  both.session.notify("OnAgentMissionChange", ["accepted", 3008416]);
  await talking;
  await both.pilots.journalKept(WHO, both.handle);
  assert.deepEqual([both.session.binds.length, both.session.boundCalls.map((call) => call.objectID)], [1, ["N=1:1", "N=1:1"]]);
  // A second handle for the same agent is the same object too; another agent's is its own.
  const again = (await pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, handle)).boundHandle;
  const other = (await pilots.bindObject("agentMgr", "MachoBindObject", [3008417], null, WHO, handle)).boundHandle;
  await pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, handle, again);
  await pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, handle, other);
  assert.deepEqual([session.binds.map((bind) => bind.params), session.boundCalls.slice(2).map((call) => call.objectID)], [[3008416, 3008417], ["N=1:1", "N=1:2"]]);
  // The other way about: the journal's reading binds the moniker, and the BFF's handle asked for after uses what it bound.
  const first = await selected({ answers }, JOURNAL_PAIRS);
  first.session.notify("OnAgentMissionChange", ["accepted", 3008416]);
  await settled();
  const later = (await first.pilots.bindObject("agentMgr", "MachoBindObject", [3008416], null, WHO, first.handle)).boundHandle;
  await first.pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, first.handle, later);
  assert.deepEqual([first.session.binds.length, first.session.carried, first.session.boundCalls.map((call) => [call.objectID, call.method])], [1, ["GetMyJournalDetails"], [["N=1:1", "GetMyJournalDetails"], ["N=1:1", "DoAction"]]]);
  // The server lets the object go: the handles for it are forgotten, and the agent's moniker binds again by its next call.
  first.session.notify("OnMachoObjectDisconnect", [Buffer.from("N=1:1"), 1065450, null]);
  await rejects(first.pilots.callBoundMethod("agentMgr", "DoAction", [null], null, WHO, first.handle, later), "BOUND_HANDLE_NOT_FOUND");
  first.session.notify("OnAgentMissionChange", ["quit", 3008416]);
  await settled();
  assert.deepEqual([first.session.binds.length, first.session.carried.at(-1), first.session.boundCalls.at(-1).objectID], [2, "GetMyJournalDetails", "N=1:2"]);
});

// ── the agents' table ────────────────────────────────────────────────────────
//
// agents.py __GetAllAgents: the client asks for the whole table of agents once, as its character is chosen, and
// keeps it for as long as it runs. Each pilot here asks the same, and one copy is kept for them all.

const agentsRowset = (...agentIDs) => ({
  type: "object", name: Buffer.from("eve.common.script.sys.rowset.Rowset"),
  args: { type: "dict", entries: [[Buffer.from("header"), { type: "list", items: [Buffer.from("agentID"), Buffer.from("stationID")] }], [Buffer.from("lines"), { type: "list", items: agentIDs.map((agentID) => ({ type: "list", items: [agentID, STATION] })) }]] },
});
const AGENT_PAIRS = { allowed: new Set(["agentMgr.GetAgents", "station.GetGuests", "someService.GetAgents"]) };
const agentIDsIn = (result) => new Map(result.args.entries).get("lines").items.map((line) => line.items[0]);
const agentsAsked = (session) => session.calls.filter((call) => call.service === "agentMgr" && call.method === "GetAgents");
const readAgents = async (pilots, handle, who = WHO) => (await pilots.callMethod("agentMgr", "GetAgents", [], null, who, handle)).result;

test("the table of agents is asked for as a character is chosen, and a read of it after is answered from what was answered then", async () => {
  const { pilots, session, handle } = await selected({ answers: { "agentMgr.GetAgents": agentsRowset(3008416, 3008417) } }, AGENT_PAIRS);
  // By name, with nothing: the last thing the choosing asks.
  assert.deepEqual([agentsAsked(session), session.calls.at(-1).method], [[{ service: "agentMgr", method: "GetAgents", args: [], kwargs: null }], "GetAgents"]);
  const first = await readAgents(pilots, handle);
  // In the gateway's form, as a read of it came before.
  assert.deepEqual([first.type, first.name, agentIDsIn(first)], ["object", "eve.common.script.sys.rowset.Rowset", [3008416, 3008417]]);
  // Read again: the very table that was kept, with nothing asked and nothing more in the ledger.
  const again = await pilots.callMethod("agentMgr", "GetAgents", [], null, WHO, handle);
  assert.equal(again.result, first);
  assert.deepEqual([again.service, again.method, again.notifications, agentsAsked(session).length, ledgerOf(pilots, "agentMgr.GetAgents")], ["agentMgr", "GetAgents", [], 1, [{ same: 1 }, "eve/client/script/ui/station/agents/agents.py:92"]]);
  // A read of the same name on another service is that service's own: asked, and noted as any call is.
  await pilots.callMethod("someService", "GetAgents", [], null, WHO, handle);
  assert.deepEqual([session.calls.at(-1).service, ledgerOf(pilots, "someService.GetAgents")[0], agentsAsked(session).length], ["someService", { unchecked: 1 }, 1]);
  // Another account's session reads nothing, and a transport the pair is not allowed on does not hand it over.
  await assert.rejects(pilots.callMethod("agentMgr", "GetAgents", [], null, { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
  const closed = await selected({ answers: { "agentMgr.GetAgents": agentsRowset(1) } }, { allowed: new Set(["station.GetGuests"]) });
  await rejects(closed.pilots.callMethod("agentMgr", "GetAgents", [], null, WHO, closed.handle), "CALL_NOT_ALLOWED");
});

test("one table of agents is kept for all pilots: each asks as it is chosen, and what the last was answered is what any of them reads", async () => {
  let asked = 0;
  const built = build({
    userid: (userName) => (userName === "test" ? ACCOUNT : 5),
    answers: {
      "charUnboundMgr.GetCharacterSelectionData": selectionData([characterRow(), characterRow({ characterID: 140000099 })]),
      "agentMgr.GetAgents": () => agentsRowset(3008416, 3008500 + (asked += 1)),
    },
  }, AGENT_PAIRS);
  const one = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const own = await readAgents(built.pilots, one.bridgeSessionID);
  assert.deepEqual(agentIDsIn(own), [3008416, 3008501]);
  const other = { userid: 5, userName: "other" };
  const two = await built.pilots.selectCharacter([140000099, null, true], null, other);
  // Each pilot's own session asked, once, as its client would.
  assert.deepEqual(built.made.map((session) => agentsAsked(session).length), [1, 1]);
  const [theirs, mine] = [await readAgents(built.pilots, two.bridgeSessionID, { userid: 5 }), await readAgents(built.pilots, one.bridgeSessionID)];
  assert.deepEqual([agentIDsIn(theirs), mine === theirs, asked], [[3008416, 3008502], true, 2]);
});

test("a table of agents that could not be read at the choosing does not fail it, and is asked for when it is wanted", async () => {
  let refuse = true;
  let asked = 0;
  const { pilots, session, handle, outcome } = await selected({ answers: { "agentMgr.GetAgents": () => { asked += 1; if (refuse) throw refusedBy("NotNow"); return agentsRowset(3008416); } } }, AGENT_PAIRS);
  assert.deepEqual([outcome.session.characterID, asked], [PILOT, 1]);
  // Wanted and refused: the reader is refused. Wanted again once it can be had: asked, once for two readers at once, and kept.
  await rejects(pilots.callMethod("agentMgr", "GetAgents", [], null, WHO, handle), "CALL_REFUSED");
  refuse = false;
  const [first, second] = await Promise.all([readAgents(pilots, handle), readAgents(pilots, handle)]);
  await readAgents(pilots, handle);
  assert.deepEqual([agentIDsIn(first), first === second, asked, agentsAsked(session).length], [[3008416], true, 3, 3]);
  // A connection lost under the asking ends the session, as anywhere.
  let drop = false;
  const lost = await selected({ answers: { "agentMgr.GetAgents": () => { if (drop) throw sessionError("CONNECTION_LOST"); throw refusedBy("NotNow"); } } }, AGENT_PAIRS);
  drop = true;
  await rejects(lost.pilots.callMethod("agentMgr", "GetAgents", [], null, WHO, lost.handle), "SESSION_NOT_FOUND");
  assert.equal(lost.pilots.size, 0);
});

test("with godma not primed there is no entry to give, and the ship is still said", async () => {
  const { pilots, handle } = await selected({ answers: { "bound:GetAllInfo": () => { throw new Error("not now"); } } });
  assert.deepEqual(await pilots.shipInfo(FIELDS, handle), { shipID: SHIP, row: null, online: [] });
});

test("the ship's entry has its capacitor as it has recharged to, as godma reckons it, and no entry at all for a ship godma could not be primed for", async () => {
  let clockMs = DOGMA_T_MS;
  let answers = true;
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => { if (!answers) throw new Error("not now"); return shipAllInfo(); } } }, { now: () => clockMs });
  const charge = async () => new Map(new Map((await pilots.shipInfo(FIELDS, handle)).row.args.entries).get("attributes").entries).get(18);
  assert.equal(await charge(), 50);
  // Ten seconds on, nothing asked: 50 of 125 has recharged by itself, and the entry says what it is now.
  clockMs += 10000;
  const later = await charge();
  assert.ok(later > 50 && later < 125, String(later));
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
  // Another ship, and dogma not answering for it: there is no entry, and the last ship's is not handed over in its place.
  session.attributes.shipid = 555;
  answers = false;
  assert.deepEqual(await pilots.shipInfo(FIELDS, handle), { shipID: 555, row: null, online: [] });
});

// ── what the ship has locked, kept as the client's target service keeps it ───
//
// The client asks for what its ship has locked and what has it locked once each, on undocking or on logging in in
// space, after godma's prime (godma.RefreshTargets; recorded so on Tranquility after an undock), and from then on
// goes by what the server tells it (targetMgr.OnTarget). The BFF's routes read the list each time they want it.

const { MODE: BALL_MODES } = require("../src/gamePort/destiny/state");
const TARGET_PAIRS = new Set(["dogmaIM.GetTargets", "dogmaIM.GetTargeters", "dogmaIM.AddTarget", "dogmaIM.RemoveTarget"]);
const idsOf = (...ids) => ({ type: "list", items: ids });
// The target service holds a lock until its ball enters the local grid.
// Supply slim rows and use the same arrival callback as SetState.
function arriveOnGrid(hand, ...ids) {
  const park = hand.parks.at(-1).space.park;
  park.validState = true;
  const slims = ids.map(id => {
    const slim = new Map([["itemID", id]]);
    park.slimItems.set(id, slim);
    return slim;
  });
  park.onBallsAdded(slims);
}

/** A pilot chosen in space, the dogma location answering the two lists as given. */
async function flying(answers = {}) {
  const hand = handTicked();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetTargets": idsOf(9001), "bound:GetTargeters": idsOf(7001), ...answers } }, { ...hand.options, allowed: TARGET_PAIRS });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const read = async (method = "GetTargets") => (await built.pilots.callMethod("dogmaIM", method, [], null, WHOSE, handle)).result.items;
  /** What has been asked of the dogma location, of godma's prime and the two lists, in the order it was asked. */
  const asked = () => built.session.boundCalls.map((call) => call.method).filter((method) => ["GetAllInfo", "GetTargets", "GetTargeters"].includes(method));
  return { ...built, session: built.session, hand, handle, read, asked };
}

test("a target arriving after its lock is promoted once, and a pending loss cannot return with the ball", async () => {
  const { session, read, hand, asked } = await flying();
  assert.deepEqual(await read(), []);
  session.notify("OnTarget", [Buffer.from("add"), 9002]);
  session.notify("OnTarget", [Buffer.from("lost"), 9002]);
  arriveOnGrid(hand, 9001, 9002);
  assert.deepEqual(await read(), [9001]);
  arriveOnGrid(hand, 9001);
  assert.deepEqual(await read(), [9001]);
  assert.equal(asked().filter(method => method === "GetTargets").length, 1);
});

test("what the ship has locked, and what has it locked, are asked for once on arriving in space, after godma's prime, and kept by the server's word", async () => {
  const { pilots, session, read, asked, hand } = await flying();
  arriveOnGrid(hand, 9001, 9002, 9003);
  assert.deepEqual(asked(), [], "nothing is asked of the dogma location before something wants it");
  assert.deepEqual(await read(), [9001]);
  // godma primed first, then RefreshTargets: the two lists, each once, both for the reading of one.
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(asked(), ["GetAllInfo", "GetTargets", "GetTargeters"]);
  assert.deepEqual(await read("GetTargeters"), [7001]);
  assert.deepEqual(asked(), ["GetAllInfo", "GetTargets", "GetTargeters"]);
  assert.deepEqual(session.binds.filter((bind) => bind.service === "dogmaIM"), [{ service: "dogmaIM", params: [SYSTEM, 5] }]);
  assert.equal(session.calls.some((call) => call.service === "dogmaIM" && call.method !== "ShipGetInfo"), false, "neither was asked by the service's name");

  // The server's word, worked in as the client's OnTarget works it.
  session.notify("OnTarget", [Buffer.from("add"), 9002]);
  assert.deepEqual(await read(), [9001, 9002]);
  session.notify("OnTarget", [Buffer.from("lost"), 9001, Buffer.from("Docking")]);
  assert.deepEqual(await read(), [9002]);
  session.notify("OnTargets", [[[133000000000000000n, Buffer.from("add"), 9003, null], [133000000000000000n, Buffer.from("lost"), 9002, Buffer.from("Exploding")]]]);
  assert.deepEqual(await read(), [9003]);
  session.notify("OnTarget", [Buffer.from("otheradd"), 7002]);
  session.notify("OnTarget", [Buffer.from("otherlost"), 7001, null]);
  assert.deepEqual(await read("GetTargeters"), [7002]);
  session.notify("OnTarget", [Buffer.from("clear")]);
  assert.deepEqual([await read(), await read("GetTargeters")], [[], [7002]]);

  // Through all of it the server was asked each list once, and the ledger counts what was sent.
  assert.deepEqual(asked(), ["GetAllInfo", "GetTargets", "GetTargeters"]);
  const tally = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, [row.calls, row.statuses]]));
  assert.deepEqual([tally["dogmaIM.GetTargets"], tally["dogmaIM.GetTargeters"]], [[1, { same: 1 }], [1, { same: 1 }]]);
});

test("ship and cargo scan results reach the pilot once in simulation order on both game-port paths", async () => {
  const { pilots, session, handle, read } = await flying({ "bound:GetTargets": idsOf() });
  await read();
  const target = 1990002583;
  const time = 134431045000000000n;
  const hardware = { type: "list", items: [[561, 1], [561, 1], [222, 200], [222, 200]] };
  const hold = { type: "list", items: [[222, 80], [222, 68], [681, -2]] };
  const ship = [target, 812.272, 812.5, hardware];
  const cargo = [target, hold];
  const batch = [
    [[Buffer.from("OnCargoScanComplete"), ...cargo], time + 1n],
    [[Buffer.from("OnShipScanCompleted"), ...ship], time],
  ];
  const results = async () => (await pilots.readSpaceSnapshot(handle)).notifications
    .filter(n => n.method === "OnCargoScanComplete" || n.method === "OnShipScanCompleted")
    .map(n => [n.method, ...n.args]);
  const expected = [["OnShipScanCompleted", ...ship], ["OnCargoScanComplete", ...cargo]];
  session.notify("OnMultiEvent", [batch]);
  assert.deepEqual(await results(), expected);
  assert.deepEqual(await results(), []);
  session.notify("DoDestinyUpdate", [[], false, batch]);
  assert.deepEqual(await results(), expected);
  assert.deepEqual(await results(), []);
});

test("the browser sees locks and successful ECM in simulation time and scatter order", async () => {
  const { pilots, session, handle, read } = await flying({ "bound:GetTargets": idsOf() });
  await read();
  const stamp = 133000000000010002n;
  const ids = [9001n, 9002n, 9003n, Buffer.from("electronic")];
  session.notify("OnMultiEvent", [[
    [[Buffer.from("OnJamStart"), ...ids, stamp, 20000], stamp],
    [[Buffer.from("OnTarget"), Buffer.from("add"), 9001], stamp],
    [[Buffer.from("OnTargetClear"), []], stamp],
    [[Buffer.from("OnJamStop"), ...ids], stamp - 1n],
  ]]);
  const names = (await pilots.readSpaceSnapshot(handle)).notifications.map(e => e.method).filter(m => /^On(Jam|Target)/.test(m));
  assert.deepEqual(names, ["OnJamStop", "OnTargetClear", "OnTarget", "OnJamStart"]);
});

test("the page sees the preserved set of an ECM lock clear on the same event stream", async () => {
  const { pilots, session, handle, read } = await flying({ "bound:GetTargets": idsOf() });
  await read();
  const keep = { type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items: [9001n] }]], list: [], dict: [] };
  const stamp = 133000000000010002n;
  session.notify("DoDestinyUpdate", [[], false, [[[Buffer.from("OnTargetClear"), keep], stamp]]]);
  const frame = (await pilots.readSpaceSnapshot(handle)).notifications.filter(e => e.method === "OnTargetClear");
  assert.equal(frame.length, 1);
  assert.equal(frame[0].args[0].header[0].value, "__builtin__.set");
  assert.equal(frame[0].args[0].header[1][0].items[0], 9001);
});

test("successful fitted ECM clocks and both stop kinds survive private and grid event batches", async () => {
  const { pilots, session, handle, read } = await flying({ "bound:GetTargets": idsOf() });
  await read();
  const stamp = 133000000000010002n;
  const ids = [9001n, 9002n, 9003n, Buffer.from("electronic")];
  const start = [Buffer.from("OnJamStart"), ...ids, stamp, 20000];
  const notices = async () => (await pilots.readSpaceSnapshot(handle)).notifications.filter(n => n.method.startsWith("OnJam"));
  session.notify("OnMultiEvent", [[[start, stamp]]]);
  const first = await notices();
  assert.deepEqual(first.map(n => n.method), ["OnJamStart"]);
  assert.equal(String(first[0].args[4].value ?? first[0].args[4]), String(stamp));
  assert.equal(first[0].args[5], 20000);
  session.notify("OnMultiEvent", [[[[Buffer.from("OnJamStop"), ...ids], stamp + 200000000n]]]);
  assert.deepEqual((await notices()).map(n => n.method), ["OnJamStop"]);
  session.notify("DoDestinyUpdate", [[], false, [[[Buffer.from("OnJamEnd"), ...ids], stamp + 210000000n]]]);
  assert.deepEqual((await notices()).map(n => n.method), ["OnJamEnd"]);
});

test("a lock the server tells of inside an OnMultiEvent is kept and told to the page, alone or riding a destiny update", async () => {
  const { pilots, session, handle, read, hand } = await flying({ "bound:GetTargets": idsOf() });
  assert.deepEqual(await read(), []);
  // The ship's ballpark has its state: a target needs its ball.
  for (const update of recordedUpdates.slice(0, 5)) session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const { space } = await pilots.readSpaceSnapshot(handle);
  const wreck = space.entities.find((row) => !row.isSelf).itemID;
  const lockNotices = async () => (await pilots.readSpaceSnapshot(handle)).notifications.filter((each) => each.method === "OnTarget");

  session.notify("OnMultiEvent", [[[[Buffer.from("OnTarget"), Buffer.from("add"), wreck], 133000000000000000n]]]);
  // (What is read first: a call hands on what is waiting.)
  const alone = await lockNotices();
  assert.deepEqual(await read(), [wreck]);
  assert.equal(alone.length, 1);
  assert.equal(alone[0].args[1], wreck);

  session.notify("DoDestinyUpdate", [[], false, [[[Buffer.from("OnTarget"), Buffer.from("lost"), wreck, Buffer.from("Exploding")], 133000000000000001n]]]);
  const riding = await lockNotices();
  assert.deepEqual(await read(), []);
  assert.equal(riding.length, 1);
  assert.equal(riding[0].args[1], wreck);
});

test("the dogma messages riding a destiny update reach the page as an OnMultiEvent, as one the server sends alone does", async () => {
  const { pilots, session, handle, hand, read } = await flying();
  await read();
  for (const update of recordedUpdates.slice(0, 5)) session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const multiEvents = async () => (await pilots.readSpaceSnapshot(handle)).notifications.filter((each) => each.method === "OnMultiEvent");
  // A gun's rounds going down by one, as loadedChargeState.js tells of it: the charge in slot 27, attribute 805.
  const shot = (left, time) => [[Buffer.from("OnModuleAttributeChange"), 90000001, [SHIP, 27, 12608], 805, time, left, left + 1, time], time];

  await multiEvents();
  session.notify("OnMultiEvent", [[shot(33, 133000000000000000n)]]);
  const alone = await multiEvents();
  session.notify("DoDestinyUpdate", [[], false, [shot(32, 133000000000000001n)]]);
  const riding = await multiEvents();

  assert.equal(alone.length, 1);
  assert.equal(riding.length, 1);
  const change = (notice) => {
    const [pair] = notice.args[0].items ?? notice.args[0];
    const event = pair.items ?? pair;
    return (event[0].items ?? event[0]);
  };
  assert.deepEqual([change(alone[0])[0], change(alone[0])[3], change(alone[0])[5]], ["OnModuleAttributeChange", 805, 33]);
  assert.deepEqual([change(riding[0])[0], change(riding[0])[3], change(riding[0])[5]], ["OnModuleAttributeChange", 805, 32]);
});

test("a lock the server says is made already is a target at once; one still being made is none until the server says so", async () => {
  // AddTarget answers (flag, targets): the flag set while the lock is still being made.
  let refused = false;
  const { pilots, session, handle, read, asked, hand } = await flying({ "bound:GetTargets": idsOf(), "bound:AddTarget": (args) => { if (refused) throw refusedBy("TargetNotWithinRangeGeneric"); return [args[0] === 9005 ? 0 : 1, idsOf()]; } });
  arriveOnGrid(hand, 9004, 9005);
  assert.deepEqual(await read(), []);
  await pilots.callMethod("dogmaIM", "AddTarget", [9004], null, WHOSE, handle);
  assert.deepEqual(await read(), [], "being locked is not locked");
  session.notify("OnTarget", [Buffer.from("add"), 9004]);
  assert.deepEqual(await read(), [9004]);
  await pilots.callMethod("dogmaIM", "AddTarget", [9005], null, WHOSE, handle);
  assert.deepEqual(await read(), [9004, 9005]);
  // A lock refused adds nothing.
  refused = true;
  await rejects(pilots.callMethod("dogmaIM", "AddTarget", [9006], null, WHOSE, handle), "CALL_REFUSED");
  assert.deepEqual(await read(), [9004, 9005]);
  assert.deepEqual(asked().filter((method) => method === "GetTargets"), ["GetTargets"]);
});

test("a ball that goes from the ballpark is no target any more, as the client's DoBallsRemove has it", async () => {
  const { hand, read, asked } = await flying({ "bound:GetTargets": idsOf(9001, 9002) });
  arriveOnGrid(hand, 9001, 9002);
  assert.deepEqual(await read(), [9001, 9002]);
  hand.parks[0].space.park.onBallsRemoved([{ id: 9001, slim: null, terminal: false }, { id: 5, slim: null, terminal: true }]);
  assert.deepEqual(await read(), [9002]);
  assert.deepEqual(asked().filter((method) => method === "GetTargets"), ["GetTargets"]);
});

test("in another system or docked the ship has nothing locked and nothing is asked; undocked, both lists are asked for again", async () => {
  const { session, read, asked, hand } = await flying();
  arriveOnGrid(hand, 9001);
  assert.deepEqual([await read(), await read("GetTargeters")], [[9001], [7001]]);
  const moved = (attributes, changes) => { Object.assign(session.attributes, attributes); session.change(changes); };
  // A jump: the old system's ballpark is let go, and the client asks nothing in the new one.
  moved({ solarsystemid: SYSTEM + 1, solarsystemid2: SYSTEM + 1, locationid: SYSTEM + 1 }, { solarsystemid: [SYSTEM, SYSTEM + 1], solarsystemid2: [SYSTEM, SYSTEM + 1], locationid: [SYSTEM, SYSTEM + 1] });
  assert.deepEqual([await read(), await read("GetTargeters")], [[], []]);
  session.notify("OnTarget", [Buffer.from("add"), 9002]);
  arriveOnGrid(hand, 9002);
  assert.deepEqual(await read(), [9002], "and what the server says there is kept");
  // Docked.
  moved({ solarsystemid: null, stationid: STATION, locationid: STATION }, { solarsystemid: [SYSTEM + 1, null], stationid: [null, STATION], locationid: [SYSTEM + 1, STATION] });
  assert.deepEqual([await read(), await read("GetTargeters")], [[], []]);
  assert.deepEqual(asked(), ["GetAllInfo", "GetTargets", "GetTargeters"], "nothing more was asked for either");
  // Undocked: godma's prime for the new place, and then the two lists.
  moved({ solarsystemid: SYSTEM + 1, stationid: null, locationid: SYSTEM + 1 }, { solarsystemid: [null, SYSTEM + 1], stationid: [STATION, null], locationid: [STATION, SYSTEM + 1] });
  arriveOnGrid(hand, 9001);
  assert.deepEqual([await read(), await read("GetTargeters")], [[9001], [7001]]);
  assert.deepEqual(asked(), ["GetAllInfo", "GetTargets", "GetTargeters", "GetAllInfo", "GetTargets", "GetTargeters"]);
});

test("a pilot chosen docked has nothing locked, and is asked nothing for it", async () => {
  const { pilots, session, handle } = await selected({ answers: { "bound:GetTargets": idsOf(9001) } }, { allowed: TARGET_PAIRS });
  assert.deepEqual((await pilots.callMethod("dogmaIM", "GetTargets", [], null, FIELDS, handle)).result, idsOf());
  assert.deepEqual((await pilots.callMethod("dogmaIM", "GetTargeters", [], null, FIELDS, handle)).result, idsOf());
  assert.deepEqual([session.binds, session.boundCalls], [[], []]);
  // A solar system named to a session that is in a station is not an arrival in space.
  session.attributes.solarsystemid = SYSTEM;
  session.change({ solarsystemid: [null, SYSTEM] });
  assert.deepEqual((await pilots.callMethod("dogmaIM", "GetTargets", [], null, FIELDS, handle)).result, idsOf());
  assert.deepEqual(session.boundCalls.filter((call) => call.method === "GetTargets"), []);
  assert.equal(pilots.callLedger().some((row) => row.pair.startsWith("dogmaIM.GetTarget")), false);
});

test("a list the server could not be asked for is not kept as empty: the next reading asks again", async () => {
  let refuse = true;
  const { read, asked, hand } = await flying({ "bound:GetTargets": () => { if (refuse) throw refusedBy("NotNow"); return idsOf(9001); } });
  arriveOnGrid(hand, 9001);
  await rejects(read(), "CALL_REFUSED");
  const refusals = asked().filter((method) => method === "GetTargets").length;
  refuse = false;
  assert.deepEqual([await read(), await read()], [[9001], [9001]]);
  assert.equal(asked().filter((method) => method === "GetTargets").length, refusals + 1, "asked once more, and that answer kept");
});

// ── an order the ship is already flying ──────────────────────────────────────
//
// movementFunctions._IsAlreadyFollowingBallAtRange: the client's menu sends no approach, keep at range or orbit when
// its own ball in its own ballpark is already in that mode, after that ball, at that range.

test("the ship is already flying an order when its own ball says so, and the pilot's last order was not another one", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, { ...hand.options, allowed: new Set(["beyonce.MachoBindObject", "beyonce.CmdStop", "beyonce.CmdFollowBall", "beyonce.CmdOrbit"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const already = (...order) => built.pilots.alreadyFollowing(handle, WHOSE, ...order);
  const reported = async () => (await built.pilots.readFlightStatus(handle, WHOSE)).flight.shipFollow;
  // Before the server's state has come there is no ball to go by, and nothing is held back.
  assert.equal(already("CmdFollowBall", 9001, 50), false);
  assert.equal(await reported(), undefined);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  const ship = park.ballpark.ball(park.ego);
  /** The ship's ball as the server's word would leave it: the range a float, as the ballpark holds one. */
  const flying = (mode, followId, followRange) => Object.assign(ship, { mode, followId, followRange: Math.fround(followRange) });
  assert.equal(already("CmdFollowBall", 9001, 50), false, "the ship is doing something else");

  flying(BALL_MODES.FOLLOW, 9001, 50);
  assert.deepEqual(await reported(), { targetID: 9001, range: 50 });
  park.validState = false;
  assert.equal(await reported(), undefined, "a retired scene cannot suppress a movement order");
  assert.equal(already("CmdFollowBall", 9001, 50), false);
  park.validState = true;
  const previousShip = built.session.attributes.shipid;
  built.session.attributes.shipid = 9002;
  assert.equal(already("CmdFollowBall", 9001, 50), false, "the old ship still has a matching ball during a handoff");
  assert.equal(await reported(), undefined, "a replacement ship cannot inherit the order");
  built.session.attributes.shipid = previousShip;
  assert.deepEqual([already("CmdFollowBall", 9001, 50), already("CmdFollowBall", 9002, 50), already("CmdFollowBall", 9001, 51), already("CmdOrbit", 9001, 50)], [true, false, false, false]);
  flying(BALL_MODES.ORBIT, 9001, 5000);
  assert.deepEqual(await reported(), { targetID: 9001, range: 5000 });
  assert.deepEqual([already("CmdOrbit", 9001, 5000), already("CmdOrbit", 9001, 2500), already("CmdFollowBall", 9001, 5000)], [true, false, false]);
  // The range is compared as the client compares it, with the float the ballpark holds: one a float cannot hold exactly is never "already".
  flying(BALL_MODES.FOLLOW, 9001, 1234.56);
  assert.equal(already("CmdFollowBall", 9001, 1234.56), false);

  // The pilot's last order was another one, which the ballpark has not heard of yet: the client would hold the
  // approach back and leave the ship stopped. Here it is sent.
  flying(BALL_MODES.FOLLOW, 9001, 50);
  const parkHandle = (await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle)).boundHandle;
  await built.pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, handle, parkHandle);
  assert.equal(await reported(), undefined, "the ball has not heard the stop yet");
  assert.equal(already("CmdFollowBall", 9001, 50), false);
  // The order itself, sent, is the last order: held back from then on, for as long as the ball says so.
  await built.pilots.callBoundMethod("beyonce", "CmdFollowBall", [9001, 50], null, WHOSE, handle, parkHandle);
  assert.deepEqual(await reported(), { targetID: 9001, range: 50 });
  assert.deepEqual([already("CmdFollowBall", 9001, 50), already("CmdFollowBall", 9001, 51)], [true, false]);
  await built.pilots.callBoundMethod("beyonce", "CmdFollowBall", [9002, 50], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdFollowBall", 9001, 50), false, "another ball was ordered followed since");
  assert.equal(await reported(), undefined, "an order against a different ball takes priority");
  await built.pilots.callBoundMethod("beyonce", "CmdFollowBall", [9001, 3000], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdFollowBall", 9001, 50), false, "another range was ordered since");
  await built.pilots.callBoundMethod("beyonce", "CmdOrbit", [9001, 50], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdFollowBall", 9001, 50), false, "an orbit was ordered since");
  flying(BALL_MODES.ORBIT, 9001, 50);
  assert.equal(already("CmdOrbit", 9001, 50), true);

  // Docked, the pilot has no ballpark, and its last order is forgotten with it.
  Object.assign(built.session.attributes, { solarsystemid: null, stationid: STATION, locationid: STATION });
  built.session.change({ solarsystemid: [SYSTEM, null], stationid: [null, STATION], locationid: [SYSTEM, STATION] });
  assert.equal(already("CmdOrbit", 9001, 50), false);
  // Undocked into a new ballpark, the old one's last order (an orbit) is not held against what the new one's ball says.
  Object.assign(built.session.attributes, { solarsystemid: SYSTEM, stationid: null, locationid: SYSTEM });
  built.session.change({ solarsystemid: [null, SYSTEM], stationid: [STATION, null], locationid: [STATION, SYSTEM] });
  // The new ballpark starts ticking once its formations are answered.
  await new Promise((resolve) => setImmediate(resolve));
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[1].tick();
  const [newPark, oldPark] = [hand.parks[1].space.park, park];
  assert.notEqual(newPark, oldPark);
  Object.assign(newPark.ballpark.ball(newPark.ego), { mode: BALL_MODES.FOLLOW, followId: 9001, followRange: Math.fround(50) });
  assert.equal(already("CmdFollowBall", 9001, 50), true);
});

// ── what a container lists, kept until it changes ────────────────────────────
//
// The client's inventory cache asks a container for a flag's items once (invCacheContainer.List, ListByFlags) and
// from then on goes by the server's OnItemChange. A whole mining mission recorded on Tranquility has twelve List
// calls, one for each container and flag. The BFF's routes list a container each time they want it.

// (An order to the engines among them is the autopilot's warp, asked by name. The stop was, until it was made on the
// ballpark's own object, of which a docked pilot has none: 2026-10-11.)
const LIST_PAIRS = new Set(["beyonce.CmdJumpThroughFleet", "stationSvc.GetStation", "dogmaIM.MachoBindObject", "dogmaIM.List", "invbroker.GetInventory", "invbroker.GetInventoryFromId", "invbroker.MachoBindObject", "invbroker.List", "invbroker.ListByFlags", "invbroker.GetSelfInvItem", "invbroker.Add", "invbroker.GetCapacity", "station.GetGuests", "slash.SlashCmd", "dogmaIM.AddTarget", "beyonce.CmdStop"]);
/** A docked pilot with its hangar and its ship bound. Each listing the server answers is a different one, so that what was kept can be told from what was asked for again. */
async function withContainers(answers = {}) {
  let answered = 0;
  const lists = (_args, kwargs) => {
    const flags = kwargs?.flags?.items ?? [kwargs?.flag ?? 4];
    answered += 1;
    return { type: "list", items: flags.map((flag, i) => godmaInvItem(answered + i * 100, 34, 18, 4, STATION, flag)) };
  };
  const built = await selected({ answers: { "bound:List": lists, "bound:ListByFlags": lists, ...answers } }, { allowed: LIST_PAIRS });
  const hangar = (await built.pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, built.handle)).boundHandle;
  const ship = (await built.pilots.bindObject("invbroker", "GetInventoryFromId", [SHIP], { passive: 0 }, WHO, built.handle)).boundHandle;
  const rows = async (container, flag = 4, method = "List") =>
    (await built.pilots.callBoundMethod("invbroker", method, [flag], null, WHO, built.handle, container)).result.items;
  const list = async (container, flag = 4) => (await rows(container, flag))[0]?.fields.itemID;
  return { ...built, hangar, ship, list, rows, asked: () => answered };
}

test("dynamic attribute reads send only item IDs returned by the pilot's inventory", async () => {
  const itemID = 9988400000489;
  const { pilots, session, handle, hangar, list } = await withContainers({
    "bound:List": { type: "list", items: [godmaInvItem(itemID, 47745, 46, 7, STATION, 4)] },
    "dynamicItemService.GetDynamicItemInfo": keyVal([["itemID", itemID], ["typeID", 47745], ["attributes", { type: "dict", entries: [[30, 1291.42]] }]]),
  });
  const read = (id) => pilots.callMethod("dynamicItemService", "GetDynamicItemInfo", [id], null, WHO, handle);
  assert.equal((await read(itemID)).result, null);
  await list(hangar);
  assert.equal((await read(itemID + 1)).result, null);
  assert.equal((await read(itemID)).result.name, "util.KeyVal");
  assert.equal(session.calls.filter(call => call.method === "GetDynamicItemInfo").length, 1);
});

test("what a container lists is kept by container and flag, and ListByFlags asks only for unseen flags", async () => {
  const { pilots, session, handle, hangar, ship, list, rows, asked } = await withContainers();
  assert.deepEqual([await list(hangar), await list(hangar), await list(hangar)], [1, 1, 1]);
  assert.deepEqual([await list(hangar, 5), await list(ship), await list(ship, 5)], [2, 3, 4]);
  const both = async flags => (await rows(hangar, flags, "ListByFlags")).map(row => row.fields.itemID).sort();
  assert.deepEqual(await both([4, 5]), [1, 2]);
  assert.equal(asked(), 4);
  assert.deepEqual(await both([4, 6]), [1, 5]);
  assert.deepEqual(await both([4, 5, 6]), [1, 2, 5]);
  assert.deepEqual([await list(hangar), await list(hangar, 5), await list(ship), await list(ship, 5)], [1, 2, 3, 4]);
  assert.equal(asked(), 5);
  assert.deepEqual(session.boundCalls.filter(call => call.method === "ListByFlags").map(call => call.kwargs),
    [{ flags: { type: "list", items: [6] } }]);
  // On the wire as the client spells it, and the ledger counts what was sent.
  assert.deepEqual(session.boundCalls.filter((call) => call.method === "List").map((call) => call.kwargs), [{ flag: 4 }, { flag: 5 }, { flag: 4 }, { flag: 5 }]);
  const tally = Object.fromEntries(pilots.callLedger().map((row) => [row.pair, row.calls]));
  assert.deepEqual([tally["invbroker.List"], tally["invbroker.ListByFlags"]], [4, 1]);
  // Original List1145 primes only the special hangar key. Numeric List leaves its self/type cold.
  assert.equal(session.boundCalls.filter(call => call.method === "GetSelfInvItem").length, 1);
  for (let time = 0; time < 2; time += 1) await pilots.callBoundMethod("invbroker", "GetSelfInvItem", [], null, WHO, handle, hangar);
  assert.equal(session.boundCalls.filter(call => call.method === "GetSelfInvItem").length, 1);
  for (let time = 0; time < 2; time += 1) await pilots.callBoundMethod("invbroker", "GetSelfInvItem", [], null, WHO, handle, ship);
  assert.equal(session.boundCalls.filter(call => call.method === "GetSelfInvItem").length, 2);
  // GetCapacity is still asked each time, as is a List that is not a container's.
  for (let time = 0; time < 2; time += 1) await pilots.callBoundMethod("invbroker", "GetCapacity", [4], null, WHO, handle, hangar);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetCapacity").length, 2);
  const elsewhere = (await pilots.bindObject("dogmaIM", "MachoBindObject", [[STATION, 15]], null, WHO, handle)).boundHandle;
  const others = [];
  for (let time = 0; time < 2; time += 1) others.push((await pilots.callBoundMethod("dogmaIM", "List", [4], null, WHO, handle, elsewhere)).result.items[0].fields.itemID);
  assert.deepEqual(others, [6, 7]);
});

test("item notifications update listed rows and leave unrelated containers alone", async () => {
  const { session, hangar, ship, list, rows, asked } = await withContainers();
  assert.deepEqual([await list(hangar), await list(ship)], [1, 2]);
  const change = hangarItemChange();
  change[0].fields.quantity = change[0].fields.stacksize = 23;
  session.notify("OnItemChange", change);
  assert.equal((await rows(hangar))[0].fields.stacksize, 23);
  assert.deepEqual([await list(hangar), await list(ship), await list(hangar), await list(ship)], [1, 2, 1, 2]);
  session.notify("OnItemsChanged", [{ type: "list", items: [] }, { type: "dict", entries: [] }, null]);
  assert.deepEqual([await list(ship), await list(ship)], [2, 2]);
  // A notice that is not of an item changes nothing kept.
  session.notify("OnTarget", [Buffer.from("add"), 9001]);
  session.notify("OnSomethingElse", [1]);
  assert.deepEqual([await list(ship), asked()], [2, 2]);
});

test("inventory writes await item notifications and refused calls leave the listed rows intact", async () => {
  let refuse = false;
  const { pilots, handle, hangar, ship, list, asked } = await withContainers({ "bound:Add": () => { if (refuse) throw refusedBy("NotEnoughCargoSpace"); return null; } });
  assert.deepEqual([await list(hangar), await list(ship)], [1, 2]);
  // A write on a container.
  await pilots.callBoundMethod("invbroker", "Add", [1, STATION], { flag: 5 }, WHO, handle, hangar);
  assert.deepEqual([await list(hangar), await list(ship), await list(hangar)], [1, 2, 1]);
  // A write the server refuses: what it left done is not known.
  refuse = true;
  await rejects(pilots.callBoundMethod("invbroker", "Add", [1, STATION], { flag: 5 }, WHO, handle, hangar), "CALL_REFUSED");
  assert.deepEqual([await list(hangar), await list(hangar)], [1, 1]);
  // A write by a service's name.
  await pilots.callMethod("slash", "SlashCmd", ["/giveitem 34 1"], null, WHO, handle);
  assert.deepEqual([await list(hangar), await list(hangar)], [1, 1]);
  // Reads, an order to the engines, and a lock: no container is changed by any of them.
  await pilots.callMethod("station", "GetGuests", [], null, WHO, handle);
  await pilots.callMethod("beyonce", "CmdJumpThroughFleet", [140000002, 9002], null, WHO, handle);
  await pilots.callMethod("dogmaIM", "AddTarget", [9001], null, WHO, handle);
  await pilots.callBoundMethod("invbroker", "GetCapacity", [4], null, WHO, handle, hangar);
  assert.deepEqual([await list(hangar), asked()], [1, 2]);
});

test("a docked ship change retains the hangar and a refused listing of another flag is retried", async () => {
  let refuse = false;
  let answered = 0;
  const lists = (_args, kwargs) => {
    if (refuse) throw refusedBy("NotNow");
    return { type: "list", items: [godmaInvItem(++answered, 34, 18, 4, STATION, kwargs.flag)] };
  };
  const { session, hangar, list } = await withContainers({ "bound:List": lists });
  assert.deepEqual([await list(hangar), await list(hangar)], [1, 1]);
  session.attributes.shipid = SHIP + 7;
  session.change({ shipid: [SHIP, SHIP + 7] });
  assert.deepEqual([await list(hangar), await list(hangar)], [1, 1]);
  refuse = true;
  await rejects(list(hangar, 5), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual([await list(hangar, 5), await list(hangar, 5)], [2, 2]);
});

// invControllers._AddItem: an item is added with qty=quantity, the stack's size when the whole stack moves. The
// BFF's routes send no quantity for a whole stack. The transport fills it in from what the pilot's listings hold
// of the item, as the client's own inventory cache would have it.

test("a whole stack is moved with its quantity, from what the pilot's listings hold of it: the stack's size, and 1 for a thing that is one of a kind", async () => {
  const rows = (...items) => ({ type: "list", items: items.map((fields) => ({ type: "packedrow", fields })) });
  // Original invCache.List1138 keys every DBRow by itemID; a row without that field is not a native cache input.
  const held = rows({ itemID: 501, typeID: 34, quantity: 3822, flagID: 4 }, { itemID: 502, typeID: 648, quantity: -1, singleton: 1, flagID: 4 }, { itemID: 503, typeID: 35, quantity: 5, stacksize: 7, flagID: 4 }, { itemID: 504, typeID: 36, flagID: 4 }, { itemID: 506, typeID: 38, quantity: 0, flagID: 4 });
  const { pilots, session, handle, hangar, ship } = await withContainers({ "bound:List": () => held });
  const listed = () => pilots.callBoundMethod("invbroker", "List", [4], null, WHO, handle, hangar);
  const added = async (itemID, kwargs = { flag: 5 }) => {
    await pilots.callBoundMethod("invbroker", "Add", [itemID, STATION], kwargs, WHO, handle, ship);
    return session.boundCalls.findLast((call) => call.method === "Add").kwargs;
  };
  // Nothing listed yet: the item is in no listing held, and the call goes as it came.
  assert.deepEqual(await added(501), { flag: 5 });
  await listed();
  assert.deepEqual(await added(501), { flag: 5, qty: 3822 });
  assert.deepEqual(await added(501), { flag: 5, qty: 3822 }, "until an item notice the original stack is still held");
  await listed();
  assert.deepEqual(await added(502), { flag: 5, qty: 1 }, "one of a kind: its quantity is below nothing, and its stack is 1");
  await listed();
  assert.deepEqual(await added(503), { flag: 5, qty: 7 }, "the row's own stack size, where the codec gives one");
  await listed();
  assert.deepEqual(await added(501, { flag: 5, qty: 100 }), { flag: 5, qty: 100 }, "a quantity given is the caller's");
  await listed();
  assert.deepEqual([await added(504), await added(999)], [{ flag: 5 }, { flag: 5 }], "a row with no quantity, and an item in no listing: as they came");
  await listed();
  assert.deepEqual(await added(506), { flag: 5, qty: 0 }, "a stack of nothing is a stack of nothing, as the client would send it");
  // An item ID not held by the native cache cannot supply a quantity.
  await listed();
  assert.deepEqual(await added(0), { flag: 5 });
  const tally = pilots.callLedger().find((row) => row.pair === "invbroker.Add").statuses;
  assert.deepEqual(tally, { differs: 4, reshaped: 5, same: 1 });
});

// ── an attribute's value, from what godma holds ──────────────────────────────
//
// The client never asks the server for an attribute's value: its own dogma location works it out from what
// GetAllInfo and the server's notices brought (baseDogmaLocation.GetAttributeValue). The BFF asks the server
// (QueryAttributeValue) for a module's cycle each time one is switched off.

test("an attribute of an item godma holds is answered from what it holds, and the server is asked only of what godma was not told of", async () => {
  let asked = 0;
  const { pilots, session, handle } = await selected(
    { answers: { "bound:GetAllInfo": shipAllInfo(), "bound:QueryAttributeValue": () => { asked += 1; return 777; } } },
    { allowed: new Set(["dogmaIM.QueryAttributeValue", "dogmaIM.MachoBindObject", "dogmaIM.Overload"]) },
  );
  const value = async (...args) => (await pilots.callMethod("dogmaIM", "QueryAttributeValue", args, null, FIELDS, handle)).result;
  // PrimeLocation retains the passive ship guard after GetAllInfo (godma.py 2380 to 2397), without a List/self read.
  assert.equal(await value(FITTED_MODULE, 9), 40);
  assert.deepEqual(session.boundCalls.filter((call) => call.method !== "GetAvailableTurretSlots").map((call) => [call.method, call.args]), [["GetAllInfo", [true, true, null]], ["GetInventoryFromId", [SHIP, 1]]]);
  assert.deepEqual([await value(SHIP, 482), await value(SHIP, 9), await value(BigInt(SHIP), 265)], [125, 151, 150]);
  assert.equal(asked, 0);
  // The server's word of a change is what is answered after it.
  session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, BigInt(FITTED_MODULE), 9, DOGMA_T + 10000000n, 55, 40, DOGMA_T + 10000000n]] }]);
  assert.deepEqual([await value(FITTED_MODULE, 9), asked], [55, 0]);
  // An attribute godma holds nothing of for the item, an item it was not told of, and no item named: the server is asked.
  assert.deepEqual([await value(FITTED_MODULE, 73), await value(SHIP + 99, 9), await value(0, 4)], [777, 777, 777]);
  assert.equal(asked, 3);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "QueryAttributeValue", args: [0, 4], kwargs: null });
  // The same through a handle the BFF bound.
  const bound = (await pilots.bindObject("dogmaIM", "MachoBindObject", [[STATION, 15]], null, WHO, handle)).boundHandle;
  const through = async (...args) => (await pilots.callBoundMethod("dogmaIM", "QueryAttributeValue", args, null, WHO, handle, bound)).result;
  assert.deepEqual([await through(FITTED_MODULE, 9), asked], [55, 3]);
  assert.deepEqual([await through(FITTED_MODULE, 73), asked], [777, 4]);
  // Another call of the dogma location's that names the same two numbers is no question of an attribute: it is sent.
  await pilots.callMethod("dogmaIM", "Overload", [FITTED_MODULE, 9], null, FIELDS, handle);
  await pilots.callBoundMethod("dogmaIM", "Overload", [FITTED_MODULE, 9], null, WHO, handle, bound);
  assert.deepEqual(session.boundCalls.slice(-2).map((call) => [call.method, call.args]), [["Overload", [FITTED_MODULE, 9]], ["Overload", [FITTED_MODULE, 9]]]);
  // What was sent is counted, as the web's alone; what godma answered is not a call, and is not counted.
  const row = pilots.callLedger().find((each) => each.pair === "dogmaIM.QueryAttributeValue");
  assert.deepEqual([row.calls, row.statuses], [4, { "web-only": 4 }]);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetAllInfo").length, 1);
});

/**
 * A GetAllInfo answer with the pilot's own character in it, as the server gives it: charInfo is the character's
 * items by their IDs and then the brain, and shipModifiedCharAttribs the character's attributes the ship changes.
 */
const withCharacter = (attributes, shipModified = null) => keyVal([
  ...shipAllInfo().args.entries.map(([name, value]) => [name.toString(), value]),
  ["charInfo", [{ type: "dict", entries: [[BigInt(PILOT), godmaInfoRow(BigInt(PILOT), godmaInvItem(PILOT, 1373, 1, 3, SHIP, 57), attributes)]] }, [0, [], [], []]]],
  ["shipModifiedCharAttribs", shipModified],
]);

test("the pilot's own character is among what godma holds, so an attribute of it is answered and never asked", async () => {
  // godma.ProcessAllInfo (2443 to 2447): the first of charInfo's two primes the character, and the attributes the
  // ship changes are laid over it. The client's industry reads the pilot's manufacturing time so (attribute 219).
  let asked = 0;
  const shipModified = keyVal([["time", DOGMA_T], ["wallclockTime", DOGMA_T], ["attributes", { type: "dict", entries: [[352, 7]] }]]);
  const { pilots, session, handle } = await selected(
    { answers: { "bound:GetAllInfo": withCharacter([[219, 0.68], [196, 11], [352, 5]], shipModified), "bound:QueryAttributeValue": () => { asked += 1; return 777; } } },
    { allowed: new Set(["dogmaIM.QueryAttributeValue", "dogmaIM.MachoBindObject"]) },
  );
  const value = async (...args) => (await pilots.callMethod("dogmaIM", "QueryAttributeValue", args, null, FIELDS, handle)).result;
  assert.deepEqual([await value(PILOT, 219), await value(BigInt(PILOT), 196)], [0.68, 11]);
  // What the ship changes of the character is over what the character's own row said.
  assert.equal(await value(PILOT, 352), 7);
  // The ship's are held as they were.
  assert.equal(await value(SHIP, 482), 125);
  // ProcessAllInfo primes ship then character, retaining each passive guard (godma.py 2435 to 2452).
  assert.deepEqual([asked, session.boundCalls.filter((call) => call.method !== "GetAvailableTurretSlots").map((call) => [call.method, call.args])], [0, [["GetAllInfo", [true, true, null]], ["GetInventoryFromId", [SHIP, 1]], ["GetInventoryFromId", [PILOT, 1]]]]);
  // The server's word of a change to the character's is what is answered after it (a skill trained).
  session.notify("OnModuleAttributeChanges", [{ type: "list", items: [["OnModuleAttributeChange", PILOT, PILOT, 219, DOGMA_T + 10000000n, 0.64, 0.68, DOGMA_T + 10000000n]] }]);
  assert.deepEqual([await value(PILOT, 219), asked], [0.64, 0]);
  // An attribute the character's row has not is the server's to answer, as any other's.
  assert.deepEqual([await value(PILOT, 2660), asked], [777, 1]);

  // With nothing the ship changes, the character's own row stands.
  const plain = await selected(
    { answers: { "bound:GetAllInfo": withCharacter([[219, 0.8], [352, 5]]), "bound:QueryAttributeValue": () => 777 } },
    { allowed: new Set(["dogmaIM.QueryAttributeValue", "dogmaIM.MachoBindObject"]) },
  );
  const plainly = async (...args) => (await plain.pilots.callMethod("dogmaIM", "QueryAttributeValue", args, null, FIELDS, plain.handle)).result;
  assert.deepEqual([await plainly(PILOT, 219), await plainly(PILOT, 352)], [0.8, 5]);
});

test("where godma cannot be primed an attribute's value is asked of the server, as it was", async () => {
  const { pilots, session, handle } = await selected(
    { answers: { "bound:GetAllInfo": () => { throw refusedBy("NotNow"); }, "bound:QueryAttributeValue": () => 8500 } },
    { allowed: new Set(["dogmaIM.QueryAttributeValue"]) },
  );
  assert.equal((await pilots.callMethod("dogmaIM", "QueryAttributeValue", [FITTED_MODULE, 73], null, FIELDS, handle)).result, 8500);
  assert.deepEqual(session.boundCalls.at(-1).args, [FITTED_MODULE, 73]);
});

function decodedAttributeNotice(value) {
  const time = DOGMA_T + BigInt(value) * 10000000n;
  const args = [PILOT, BigInt(SHIP), 9, time, value, 151, time];
  const inner = marshalEncode([1, Buffer.from("OnModuleAttributeChange"), args, null]);
  const frame = marshalEncode(buildPacket(TYPE.NOTIFICATION, {
    source: nodeAddress(1), destination: anyAddress(), body: [[0, inner]],
  }));
  return readNotification(parsePacket(marshalDecode(frame, { preserveNumberKinds: true })));
}

test("Godma Prime releases decoded notices on failure and close, and delivers a later successful Prime", { timeout: 5000 }, async () => {
  const attempts = Array.from({ length: 4 }, () => ({ entered: Promise.withResolvers(), reply: Promise.withResolvers() }));
  let calls = 0;
  const { pilots, session, handle } = await selected({ answers: {
    "bound:GetAllInfo": () => {
      const attempt = attempts[calls++];
      attempt.entered.resolve();
      return attempt.reply.promise;
    },
  } });
  const nextTurn = () => new Promise(setImmediate);
  async function start(attempt) {
    const read = pilots.shipInfo(FIELDS, handle);
    await attempt.entered.promise;
    return { read };
  }
  function notices(first, count = 64) {
    return Array.from({ length: count }, (_, offset) => {
      const notification = decodedAttributeNotice(first + offset);
      session.emitNotification(notification);
      return new WeakRef(notification.packet);
    });
  }
  // `node --test` runs without --expose-gc; take V8's gc so the check always runs.
  const collect = typeof global.gc === "function"
    ? global.gc
    : (require("node:v8").setFlagsFromString("--expose-gc"), require("node:vm").runInNewContext("gc"));
  async function packetsReleased(refs) {
    for (let turn = 0; turn < 3; turn++) {
      await nextTurn();
      collect();
    }
    assert.equal(refs.filter(ref => ref.deref()).length, 0, "the receive queue retained decoded packets");
  }
  async function finished(read) {
    const pending = Symbol();
    // Long enough for any honest settling; a barrier that never settles still loses the race.
    const answer = await Promise.race([read, new Promise(resolve => setTimeout(resolve, 200)).then(() => pending)]);
    assert.notEqual(answer, pending, "the Godma work barrier stayed pending");
    return answer;
  }

  for (const [index, attempt] of attempts.slice(0, 2).entries()) {
    const { read } = await start(attempt);
    const queued = notices(300 + index * 64);
    attempt.reply.reject(refusedBy("NotNow"));
    assert.equal((await finished(read)).row, null);
    await packetsReleased([...queued, ...notices(500 + index * 64)]);
  }

  const successful = attempts[2];
  const { read } = await start(successful);
  const queued = notices(200, 2);
  successful.reply.resolve(shipAllInfo());
  assert.ok((await finished(read)).row);
  assert.equal(await pilots.shipAttribute(9, FIELDS, handle), 201);
  await packetsReleased(queued);
  notices(202, 1);
  assert.equal(await pilots.shipAttribute(9, FIELDS, handle), 202);

  const station = STATION + 1;
  session.attributes.stationid = station;
  session.change({ stationid: [STATION, station] });
  const closing = attempts[3];
  const { read: closingRead } = await start(closing);
  const retiring = notices(800);
  await pilots.releaseBridgeSession(handle, FIELDS);
  // Release the queued packets while the stand-in still holds the GetAllInfo reply.
  await packetsReleased(retiring);
  closing.reply.resolve(shipAllInfo(50, station));
  assert.equal((await finished(closingRead)).row, null);
});

// ── the formations, asked for once ───────────────────────────────────────────
//
// michelle.AddBallpark asks sm.RemoteSvc('beyonce').GetFormations() each time it makes a ballpark, and the client's
// object cache answers every asking after the first: a Tranquility recording of a flight through several systems
// has "returning a cached result" at each ballpark. The server is asked once for the pilot.

const FORMATIONS = { type: "list", items: [[Buffer.from("Diamond"), [[100, 0, 0]]]] };
/** The same as the BFF hands it on: the name as text. */
const FORMATIONS_AS_JSON = { type: "list", items: [["Diamond", [[100, 0, 0]]]] };
const formationsAsked = (session) => session.calls.filter((call) => call.service === "beyonce" && call.method === "GetFormations").length;

test("the formations are asked for once for a pilot: by its first ballpark, and whatever asks after is answered from that", async () => {
  const hand = handTicked();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "beyonce.GetFormations": FORMATIONS } }, { ...hand.options, allowed: new Set(["beyonce.GetFormations", "beyonce.CmdJumpThroughFleet"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { pilots, session } = built;
  const asks = async () => (await pilots.callMethod("beyonce", "GetFormations", [], null, WHOSE, handle)).result;
  assert.equal(formationsAsked(session), 1, "the park asked as it was made");
  // The BFF's own asking is answered with what the park was, as the client's object cache answers a second asking.
  assert.deepEqual([await asks(), await asks(), formationsAsked(session)], [FORMATIONS_AS_JSON, FORMATIONS_AS_JSON, 1]);
  // Another system, another ballpark: it has the formations the first was given, and the server is not asked.
  Object.assign(session.attributes, { solarsystemid: SYSTEM + 1, solarsystemid2: SYSTEM + 1, locationid: SYSTEM + 1 });
  session.change({ solarsystemid: [SYSTEM, SYSTEM + 1], solarsystemid2: [SYSTEM, SYSTEM + 1], locationid: [SYSTEM, SYSTEM + 1] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([hand.parks.length, hand.parks[1].space.formations, formationsAsked(session)], [2, FORMATIONS, 1]);
  assert.equal(typeof hand.parks[1].tick, "function", "the second park is ticking");
  // Anything else asked of the service by its name is sent, and is answered as the server answers it.
  // (A jump through a fleet member: the autopilot's warp was asked here until it was made on the ballpark's object,
  // and the stargate jump until 2026-10-14, when it was made there too.)
  assert.equal((await pilots.callMethod("beyonce", "CmdJumpThroughFleet", [140000002, 9002], null, WHOSE, handle)).result, null);
  assert.deepEqual(session.calls.at(-1), { service: "beyonce", method: "CmdJumpThroughFleet", args: [140000002, 9002], kwargs: null });
  // Counted once, as the client's own call.
  const row = pilots.callLedger().find((each) => each.pair === "beyonce.GetFormations");
  assert.deepEqual([row.calls, row.statuses], [1, { same: 1 }]);
});

test("a docked pilot's formations are asked for when something first wants them, and its ballpark is given those", async () => {
  const hand = handTicked();
  const built = build({ answers: { "beyonce.GetFormations": FORMATIONS } }, { ...hand.options, allowed: new Set(["beyonce.GetFormations"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { pilots, session } = built;
  assert.equal(formationsAsked(session), 0, "docked, there is no ballpark to ask for them");
  assert.deepEqual((await pilots.callMethod("beyonce", "GetFormations", [], null, FIELDS, handle)).result, FORMATIONS_AS_JSON);
  assert.deepEqual((await pilots.callMethod("beyonce", "GetFormations", [], null, FIELDS, handle)).result, FORMATIONS_AS_JSON);
  assert.equal(formationsAsked(session), 1);
  // Undocked: the ballpark is made with what is kept.
  Object.assign(session.attributes, { solarsystemid: SYSTEM, stationid: null, locationid: SYSTEM });
  session.change({ solarsystemid: [null, SYSTEM], stationid: [STATION, null], locationid: [STATION, SYSTEM] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([hand.parks.length, hand.parks[0].space.formations, formationsAsked(session)], [1, FORMATIONS, 1]);
});

test("formations the server refused are not kept: the park goes on without them, and the next asking asks again", async () => {
  let refuse = true;
  const hand = handTicked();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "beyonce.GetFormations": () => { if (refuse) throw refusedBy("NotNow"); return FORMATIONS; } } }, { ...hand.options, allowed: new Set(["beyonce.GetFormations"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { pilots, session } = built;
  // The park asked, was refused, said so, and ticks all the same.
  assert.deepEqual([formationsAsked(session), hand.parks[0].space.formations, typeof hand.parks[0].tick], [1, null, "function"]);
  assert.deepEqual(hand.errors.map(([what]) => what), ["GetFormations"]);
  await rejects(pilots.callMethod("beyonce", "GetFormations", [], null, WHOSE, handle), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual([(await pilots.callMethod("beyonce", "GetFormations", [], null, WHOSE, handle)).result, formationsAsked(session)], [FORMATIONS_AS_JSON, 3]);
  assert.deepEqual([(await pilots.callMethod("beyonce", "GetFormations", [], null, WHOSE, handle)).result, formationsAsked(session)], [FORMATIONS_AS_JSON, 3]);
});

// ── beside the session's object cache ────────────────────────────────────────
//
// The session keeps what the server marks as cached, as the client's object cache does (session.js
// cachedMethodCall). A call it answers is not sent, so the transport does not count it. An answer kept is
// forgotten when the server names it, which is the session's own to hear, and when the client's own code
// would name it (cachedCallsNamed.js): on a notice, on a change to the session, and beside one of the pilot's
// own calls. A write the client names nothing beside forgets nothing: the first build of this forgot every
// answer at every write, and asked again for what no client would.

/** The stand-in session with an object cache of its own: what it holds by call, and each call it was told to forget. */
function withObjectCache(session, held = {}) {
  const cached = new Map(Object.entries(held));
  const named = [];
  const keyOf = (service, method, args) => `${service}.${method}.${JSON.stringify(args, (key, value) => (typeof value === "bigint" ? Number(value) : value))}`;
  session.cachedMethodCall = (service, method, args) => { const kept = cached.get(keyOf(service, method, args)); return kept === undefined ? null : { result: kept }; };
  session.invalidateCachedMethodCalls = (calls) => { for (const call of calls) { named.push(call); cached.delete(keyOf(...call)); } };
  // The first build's way: there to show that nothing calls it any more.
  session.forgetCachedMethodCalls = () => { named.push("everything"); cached.clear(); };
  return { cached, named };
}

test("a call the session's object cache answers is not sent and not counted; a write the client names nothing beside forgets none of it", async () => {
  const { pilots, session, handle, hangar, list } = await withContainers();
  const { named } = withObjectCache(session, { "stationSvc.GetStation.[60003760]": { type: "list", items: [7] } });
  const sent = () => session.calls.filter((call) => call.service === "stationSvc" && call.method === "GetStation").length;
  const station = (...args) => pilots.callMethod("stationSvc", "GetStation", args, null, WHO, handle);
  // Answered by the cache: as the server answered it, with nothing sent and nothing counted.
  assert.deepEqual([(await station(60003760)).result, sent(), pilots.callLedger().some((row) => row.pair === "stationSvc.GetStation")], [{ type: "list", items: [7] }, 0, false]);
  // Not in the cache: sent, and counted.
  await station(60000004);
  assert.deepEqual([sent(), pilots.callLedger().find((row) => row.pair === "stationSvc.GetStation").calls], [1, 1]);
  // A read, an order to the engines, a lock, and a write by name or on an object: the client's code names nothing beside any of them.
  const listed = await list(hangar);
  await pilots.callMethod("station", "GetGuests", [], null, WHO, handle);
  await pilots.callMethod("beyonce", "CmdJumpThroughFleet", [140000002, 9002], null, WHO, handle);
  await pilots.callMethod("dogmaIM", "AddTarget", [9001], null, WHO, handle);
  await pilots.callMethod("slash", "SlashCmd", ["/giveitem 34 1"], null, WHO, handle);
  await pilots.callBoundMethod("invbroker", "Add", [1, STATION], { flag: 5 }, WHO, handle, hangar);
  assert.deepEqual(named, []);
  // invCache retains its listing until the server sends item changes.
  await station(60003760);
  assert.equal(sent(), 1);
  assert.equal(await list(hangar), listed);
});

test("on a notice the client's code names cached calls on, the session forgets those; on any other notice, none", async () => {
  const { pilots, session, handle } = await withContainers();
  const { named } = withObjectCache(session, { "stationSvc.GetStation.[60003760]": 1, "stationSvc.GetStation.[60000004]": 2 });
  const sent = () => session.calls.filter((call) => call.service === "stationSvc" && call.method === "GetStation").length;
  const station = (...args) => pilots.callMethod("stationSvc", "GetStation", args, null, WHO, handle);
  session.notify("OnItemChange", hangarItemChange());
  session.notify("OnSomethingElse", [60003760]);
  assert.deepEqual(named, []);
  // station/base.py OnStationInformationUpdated(stationID): that station's, and no other's.
  session.notify("OnStationInformationUpdated", [60003760n]);
  assert.deepEqual(named, [["stationSvc", "GetStation", [60003760n]]]);
  await station(60000004);
  assert.equal(sent(), 0, "the other station's answer is kept still");
  await station(60003760);
  assert.equal(sent(), 1, "the one named is asked of the server");
  // The pilot's own orders changed (marketsvc.py OnOwnOrdersChanged), as the server sends it: read with the session's own attributes.
  named.length = 0;
  session.notify("OnOwnOrdersChanged", [{ type: "list", items: [{ type: "object", name: Buffer.from("util.KeyVal"), args: { type: "dict", entries: [[Buffer.from("orderID"), 77], [Buffer.from("typeID"), 34]] } }] }, Buffer.from("Created"), 0]);
  assert.deepEqual(named.map(([service, method, args]) => `${service}.${method}(${args.join(",")})`),
    ["marketProxy.GetCharOrders()", "marketProxy.GetOrders(34)", "marketProxy.GetPlexOrders()", "marketProxy.GetSystemAsks()", "marketProxy.GetStationAsks()", "marketProxy.GetMarketOrderHistory()", "marketProxy.GetPlexBest()"]);
  named.length = 0;
  session.notify("OnMedalIssued", []);
  assert.deepEqual(named, [["corporationSvc", "GetMedalsReceived", [session.attributes.charid]]]);
});

test("beside one of the pilot's own calls the client's code names cached calls after, the session forgets those once it is done, and nothing if it is refused", async () => {
  let refuse = false;
  const built = await selected({ answers: { "bountyProxy.AddToBounty": () => { if (refuse) throw refusedBy("NotEnoughMoney"); return null; } } }, { allowed: new Set(["bountyProxy.AddToBounty", "charMgr.GetPublicInfo3", "calendarMgr.UpdateEventParticipants"]) });
  const { pilots, session, handle } = built;
  const { named } = withObjectCache(session, { "charMgr.GetPublicInfo3.[140000009]": { type: "list", items: [1] } });
  const asked = () => session.calls.filter((call) => call.method === "GetPublicInfo3").length;
  const info = () => pilots.callMethod("charMgr", "GetPublicInfo3", [140000009], null, WHO, handle);
  await info();
  assert.equal(asked(), 0);
  // bountyWindow.py PlaceBounty: refused, the window's code after the call is not reached.
  refuse = true;
  await rejects(pilots.callMethod("bountyProxy", "AddToBounty", [140000009, 100000], null, WHO, handle), "CALL_REFUSED");
  assert.deepEqual(named, []);
  refuse = false;
  await pilots.callMethod("bountyProxy", "AddToBounty", [140000009, 100000], null, WHO, handle);
  assert.deepEqual(named, [["charMgr", "GetPublicInfo3", [140000009]]]);
  await info();
  assert.equal(asked(), 1, "the one it was put on is asked of the server again");
  // eveCalendarsvc.py UpdateEventParticipants: named with the session's own character, and the arguments as they went to the wire.
  named.length = 0;
  await pilots.callMethod("calendarMgr", "UpdateEventParticipants", [{ type: "long", value: "9001" }, [140000009], []], null, WHO, handle);
  assert.deepEqual(named, [["calendarMgr", "GetResponsesToEvent", [{ type: "long", value: "9001" }, session.attributes.charid]]]);
});

// marketQuote.GetMyOrders: the client has the pilot's own orders off its object cache, and takes an order down or
// reprices it with what that order's row has (quote.py 302, marketsvc.py 285). The list below is this server's off
// a game-port session, in shape and in the kinds of value: a Rowset, its names some text and some bytes, an order's
// ID and its date of issue longs. The numbers are made up.

const ORDER_COLUMNS = ["orderID", "typeID", "charID", "regionID", "stationID", "range", "bid", "price", "volEntered", "volRemaining", Buffer.from("issueDate"), "minVolume", "contraband", "duration", Buffer.from("isCorp"), "solarSystemID", Buffer.from("escrow")];
const ordersRowset = (...lines) => ({
  type: "object",
  name: Buffer.from("eve.common.script.sys.rowset.Rowset"),
  args: { type: "dict", entries: [["header", { type: "list", items: ORDER_COLUMNS }], [Buffer.from("columns"), { type: "list", items: ORDER_COLUMNS }], ["RowClass", { type: "token", value: "util.Row" }], ["lines", { type: "list", items: lines.map((line) => ({ type: "list", items: line })) }]] },
});
const ORDER_LINE = [77n, 34, 140000002, 10000002, 60003760, -1, 1, 0.01, 1, 1, 134360517603990000n, 1, 0, 1, 0, 30000142, 0.01];
const MARKET_PAIRS = new Set(["marketProxy.GetCharOrders", "marketProxy.CancelCharOrder", "marketProxy.ModifyCharOrder"]);
/** The market's calls, which the client makes of the proxy (sm.ProxySvc), in the order they were sent. */
const marketCalls = (session) => session.proxyCalls.filter((call) => call.service === "marketProxy").map((call) => [call.method, call.args]);

test("an order is taken down and repriced with what its own row has in the pilot's orders the session keeps", async () => {
  const { pilots, session, handle } = await selected({}, { allowed: MARKET_PAIRS });
  withObjectCache(session, { "marketProxy.GetCharOrders.[]": ordersRowset([78n, 35, 140000002, 10000033, 60000004, 5, 0, 9.5, 3, 2, 5n, 1, 0, 3, 0, 30000001, 0], ORDER_LINE) });
  await pilots.callMethod("marketProxy", "ModifyCharOrder", ["77", 0.02, true, 60000004, 30000001, 5, 32767, 9, 0], null, WHO, handle);
  await pilots.callMethod("marketProxy", "CancelCharOrder", ["77", 0], null, WHO, handle);
  assert.deepEqual(marketCalls(session), [
    ["ModifyCharOrder", [77n, 0.02, 1, 60003760, 30000142, 0.01, -1, 1, 134360517603990000n]],
    ["CancelCharOrder", [77n, 10000002]],
  ]);
  const ledger = Object.fromEntries(pilots.callLedger().filter((row) => row.pair.startsWith("marketProxy.")).map((row) => [row.pair, row.statuses]));
  assert.deepEqual(ledger, { "marketProxy.ModifyCharOrder": { reshaped: 1 }, "marketProxy.CancelCharOrder": { reshaped: 1 } });
  // The other order of the list, by its own row.
  await pilots.callMethod("marketProxy", "CancelCharOrder", [78, 0], null, WHO, handle);
  assert.deepEqual(marketCalls(session).at(-1), ["CancelCharOrder", [78n, 10000033]]);
  // A list whose names all came as bytes is read the same: which names are text is the wire's affair.
  const bytes = ordersRowset(ORDER_LINE);
  bytes.args.entries = bytes.args.entries.map(([name, value]) => [Buffer.from(String(name)), String(name) === "header" ? { type: "list", items: value.items.map((column) => Buffer.from(String(column))) } : value]);
  withObjectCache(session, { "marketProxy.GetCharOrders.[]": bytes });
  await pilots.callMethod("marketProxy", "ModifyCharOrder", [77, 0.03], null, WHO, handle);
  assert.deepEqual(marketCalls(session).at(-1), ["ModifyCharOrder", [77n, 0.03, 1, 60003760, 30000142, 0.01, -1, 1, 134360517603990000n]]);
});

test("with no orders kept, the pilot's orders are asked for first, as the client has them before it touches one; an order not among them goes out as it came", async () => {
  let refuse = false;
  const cached = { held: null };
  const built = await selected({ answers: { "marketProxy.GetCharOrders": () => { if (refuse) throw refusedBy("NotNow"); cached.held = ordersRowset(ORDER_LINE); return cached.held; } } }, { allowed: MARKET_PAIRS });
  const { pilots, session, handle } = built;
  // The session's cache, keeping the pilot's orders once they have been answered, as the real one does.
  session.cachedMethodCall = (service, method) => (service === "marketProxy" && method === "GetCharOrders" && cached.held ? { result: cached.held } : null);
  refuse = true;
  await pilots.callMethod("marketProxy", "CancelCharOrder", ["77", 0], null, WHO, handle);
  assert.deepEqual(marketCalls(session), [["GetCharOrders", []], ["CancelCharOrder", [77, 0]]], "the asking refused: the call as it came");
  refuse = false;
  session.proxyCalls.length = 0;
  await pilots.callMethod("marketProxy", "CancelCharOrder", ["77", 0], null, WHO, handle);
  await pilots.callMethod("marketProxy", "ModifyCharOrder", ["77", 0.02], null, WHO, handle);
  assert.deepEqual(marketCalls(session), [
    ["GetCharOrders", []],
    ["CancelCharOrder", [77n, 10000002]],
    ["ModifyCharOrder", [77n, 0.02, 1, 60003760, 30000142, 0.01, -1, 1, 134360517603990000n]],
  ], "asked once, and kept");
  // The asking is the client's own, and counted as one.
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "marketProxy.GetCharOrders").statuses, { same: 2 });
  // An order that is not the pilot's, or not open any more: nothing to read it off.
  await pilots.callMethod("marketProxy", "CancelCharOrder", ["79", 0], null, WHO, handle);
  assert.deepEqual(marketCalls(session).at(-1), ["CancelCharOrder", [79, 0]]);
});

// marketsvc.GetBrokersFeeCommissionFromStationID: the broker's fee rate the client names with an order, worked out
// from the pilot's Broker Relations in effect and the standings the station's owner and its faction have to the
// pilot (src/gamePort/brokerFee.js). The standings are a real server's answer; the skills are the stand-in's.

const FEE_PAIRS = new Set(["marketProxy.PlaceBuyOrder", "marketProxy.PlaceMultiSellOrder"]);
const BROKER_RELATIONS = 3446;
/** A station of the corporation 1000002, of the faction 500001: both have standings to the pilot in the recorded answer. */
const ownedStation = (stationID) => (stationID === 60003760 ? { ownerID: 1000002, factionID: 500001 } : stationID === 60000004 ? { ownerID: 98000000, factionID: null } : null);
const buyOrder = (stationID, fee = null) => [stationID, 34, 0.01, 1, -1, 1, 1, false, fee];
const lastMarketCall = (session) => session.proxyCalls.filter((call) => call.service === "marketProxy").at(-1);

test("a buy order goes out with the broker's fee rate worked out from the pilot's skill and the owner's standings; a sale's item and call with it too", async () => {
  // Broker Relations trained to 2 and lent at 3: the level in effect is 3.
  const skills = skillsOf(skillOf(BROKER_RELATIONS, 2, 2829, 2, 3), skillOf(3300, 4, 45255));
  const { pilots, session, handle } = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers({ "bound:GetSkills": skills }) } }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  const rate = brokersFeeRate({ brokerRelations: 3, factionToCharStanding: -3.978, corpToCharStanding: 1.069 });
  assert.ok(rate > 0.02 && rate < 0.03, String(rate));
  await pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, handle);
  assert.deepEqual(lastMarketCall(session).args, buyOrder(60003760, rate));
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "marketProxy.PlaceBuyOrder").statuses, { reshaped: 1 });
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: 60003760, price: 5.5, quantity: 2 }], false, 1, null], null, WHO, handle);
  const [items, , , fee] = lastMarketCall(session).args;
  assert.deepEqual([fee, items.items[0].args.entries.find(([name]) => name === "rawBrokerFeePercentage")[1]], [rate, rate]);
  // A station whose owner is no NPC: no standing counts, and the skill does.
  await pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60000004), null, WHO, handle);
  assert.equal(lastMarketCall(session).args[8], brokersFeeRate({ brokerRelations: 3, factionToCharStanding: 0.0, corpToCharStanding: 0.0 }));
  // Nothing was asked of a structure's settings for a station's order.
  assert.deepEqual(session.calls.filter((call) => call.service === "structureSettings"), []);
  // What is no station (a structure): its rate is its own market tax, asked of its settings (the tests of it are
  // below). The stand-in answers none for it, which is no market for the pilot there: a rate of nothing.
  await pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(1030000000001), null, WHO, handle);
  assert.deepEqual(lastMarketCall(session).args[8], { type: "real", value: 0 });
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "marketProxy.PlaceBuyOrder").statuses, { reshaped: 3 });
});

// buySellItemContainerBase.py 28: the entry of a sale asks the market for the type's average price when it is
// made, which is the two halves of its history (marketsvc.py 333), and the item carries how far its price is
// from it. The history below is the server's Rowset in shape and in kinds of value, read off a game-port session;
// the numbers are made up, and its days are counted back from the stand-in server's clock.

const FILETIME_OF_UNIX = 116444736000000000n;
const A_DAY = 864000000000n;
const serverMidnight = (serverNowMs) => ((BigInt(serverNowMs) * 10000n + FILETIME_OF_UNIX) / A_DAY) * A_DAY;
const pricesRowset = (...lines) => ({
  type: "object",
  name: Buffer.from("eve.common.script.sys.rowset.Rowset"),
  args: { type: "dict", entries: [[Buffer.from("columns"), { type: "list", items: ["historyDate", "lowPrice", "highPrice", "avgPrice", "volume", "orders"].map((name) => Buffer.from(name)) }], ["RowClass", { type: "token", value: "blue.DBRow" }], ["lines", { type: "list", items: lines }]] },
});
const SALE_PAIRS = new Set(["marketProxy.PlaceMultiSellOrder", "marketProxy.GetOldPriceHistory", "marketProxy.GetNewPriceHistory"]);
const fieldOfSaleItem = (call, name) => (call.args[0].items[0].args.entries.find(([key]) => key === name) ?? [])[1];

test("a sale asks for the two halves of its item's price history first, and the item carries how far its price is from the week's average", async () => {
  const serverNow = 1_700_000_000_000;
  const midnight = serverMidnight(serverNow);
  // Three days ago 10 traded at 5; today 30 at 7. The two days between are carried at 5, two traded each.
  let unreadable = false;
  const answers = {
    ...STANDING_ANSWERS,
    ...handlerAnswers(),
    "marketProxy.GetOldPriceHistory": ([typeID]) => { if (unreadable) throw refusedBy("NotNow"); return typeID === 34 ? pricesRowset([midnight - 3n * A_DAY, 4, 6, 5, 10, 3]) : pricesRowset(); },
    "marketProxy.GetNewPriceHistory": ([typeID]) => (typeID === 34 ? pricesRowset([midnight, 6, 8, 7, 30, 4]) : pricesRowset()),
  };
  const { pilots, session, handle } = await selected({ answers, serverNow }, { allowed: SALE_PAIRS, stationOwner: () => ({ ownerID: 1000099, factionID: 500099 }), typeBasePrice: (typeID) => (typeID === 35 ? { basePrice: 12500, portionSize: 100 } : null) });
  const sale = (typeID, price) => pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID, stationID: 60003760, price, quantity: 2 }], false, 1, null], null, WHO, handle);
  await sale(34, 5.5);
  const calls = session.proxyCalls.filter((call) => call.service === "marketProxy");
  assert.deepEqual(calls.map((call) => [call.method, call.method === "PlaceMultiSellOrder" ? "..." : call.args]), [["GetOldPriceHistory", [34]], ["GetNewPriceHistory", [34]], ["PlaceMultiSellOrder", "..."]]);
  const average = Number(((5 * 10 + 5 * 2 + 5 * 2 + 7 * 30) / (10 + 2 + 2 + 30)).toFixed(2));
  assert.equal(average, 6.36);
  assert.equal(fieldOfSaleItem(calls.at(-1), "delta"), (5.5 - average) / average);
  // The whole of the client's call now: the eight fields, and the fee named.
  assert.equal(calls.at(-1).args[0].items[0].args.entries.length, 8);
  assert.deepEqual(Object.fromEntries(pilots.callLedger().filter((row) => row.pair.startsWith("marketProxy.")).map((row) => [row.pair, row.statuses])),
    { "marketProxy.GetOldPriceHistory": { same: 1 }, "marketProxy.GetNewPriceHistory": { same: 1 }, "marketProxy.PlaceMultiSellOrder": { reshaped: 1 } });
  // A type nothing has traded: its base price over its portion size, from the game's data.
  // (A delta of one whole goes as the client's quotient goes, a float: retailCalls.js, asFloat.)
  await sale(35, 250);
  assert.deepEqual(fieldOfSaleItem(lastMarketCall(session), "delta"), { type: "real", value: (250 - 125) / 125 });
  // The halves are asked for again at each sale, as each entry of the client's asks.
  assert.equal(session.proxyCalls.filter((call) => call.method === "GetOldPriceHistory").length, 2);
  // Two items of two types in one sale: each by its own type's average.
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 35, stationID: 60003760, price: 250, quantity: 2 }, { itemID: 9002, typeID: 34, stationID: 60003760, price: 5.5, quantity: 1 }], false, 1, null], null, WHO, handle);
  assert.deepEqual(lastMarketCall(session).args[0].items.map((item) => item.args.entries.find(([key]) => key === "delta")[1]), [{ type: "real", value: (250 - 125) / 125 }, (5.5 - average) / average]);
  // An average is the sale's own: a history that cannot be read at the next sale leaves that sale's item without a delta.
  unreadable = true;
  await sale(34, 5.5);
  assert.equal(fieldOfSaleItem(lastMarketCall(session), "delta"), undefined);
});

test("a sale has the pilot's skills read first where they are not kept, as an order has, for the fee its item carries", async () => {
  let asked = 0;
  const skills = () => { asked += 1; if (asked === 1) throw refusedBy("NotNow"); return skillsOf(skillOf(BROKER_RELATIONS, 1, 250, 2)); };
  const { pilots, session, handle } = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers({ "bound:GetSkills": skills }), "marketProxy.GetOldPriceHistory": pricesRowset(), "marketProxy.GetNewPriceHistory": pricesRowset() } }, { allowed: SALE_PAIRS, stationOwner: () => ({ ownerID: 1000099, factionID: 500099 }) });
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: 60003760, price: 5.5, quantity: 2 }], false, 1, null], null, WHO, handle);
  assert.deepEqual([asked, fieldOfSaleItem(lastMarketCall(session), "rawBrokerFeePercentage")], [2, brokersFeeRate({ brokerRelations: 1, factionToCharStanding: 0.0, corpToCharStanding: 0.0 })]);
});

test("a history that cannot be read leaves the sale's item without a delta, and the sale goes all the same", async () => {
  const answers = { ...STANDING_ANSWERS, ...handlerAnswers(), "marketProxy.GetOldPriceHistory": () => { throw refusedBy("NotNow"); }, "marketProxy.GetNewPriceHistory": pricesRowset() };
  const { pilots, session, handle } = await selected({ answers }, { allowed: SALE_PAIRS, stationOwner: () => ({ ownerID: 1000099, factionID: 500099 }) });
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: 60003760, price: 5.5, quantity: 2 }], false, 1, null], null, WHO, handle);
  assert.equal(fieldOfSaleItem(lastMarketCall(session), "delta"), undefined);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "marketProxy.PlaceMultiSellOrder").statuses, { differs: 1 });
  // An item that has its delta already, and what is no item, ask for nothing.
  session.proxyCalls.length = 0;
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: 60003760, price: 5.5, quantity: 2, delta: 0.5 }, "x"], false, 1, null], null, WHO, handle).catch(() => {});
  assert.deepEqual(session.proxyCalls.map((call) => call.method), ["PlaceMultiSellOrder"]);
});

test("a pilot with no Broker Relations and an owner with no standing to it pays the base rate; with its skills not to be had, no rate is named", async () => {
  const none = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers() } }, { allowed: FEE_PAIRS, stationOwner: () => ({ ownerID: 1000099, factionID: 500099 }) });
  await none.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, none.handle);
  assert.equal(lastMarketCall(none.session).args[8], 0.03);
  // An owner the game's data gives no faction: the owner's own standing alone.
  const factionless = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers() } }, { allowed: FEE_PAIRS, stationOwner: () => ({ ownerID: 1000002, factionID: null }) });
  await factionless.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, factionless.handle);
  assert.equal(lastMarketCall(factionless.session).args[8], brokersFeeRate({ brokerRelations: 0, factionToCharStanding: 0.0, corpToCharStanding: 1.069 }));
  // An owner that is no NPC, whatever faction the data gives it: neither standing counts (marketsvc.py 746).
  const players = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers() } }, { allowed: FEE_PAIRS, stationOwner: () => ({ ownerID: 98000000, factionID: 500001 }) });
  await players.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, players.handle);
  assert.equal(lastMarketCall(players.session).args[8], 0.03);
  // Broker Relations trained to 4 and lent at nothing: the level trained is the one in effect.
  const trained = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers({ "bound:GetSkills": skillsOf(skillOf(BROKER_RELATIONS, 4, 45255, 2)) }) } }, { allowed: FEE_PAIRS, stationOwner: () => ({ ownerID: 1000099, factionID: 500099 }) });
  await trained.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, trained.handle);
  assert.equal(lastMarketCall(trained.session).args[8], brokersFeeRate({ brokerRelations: 4, factionToCharStanding: 0.0, corpToCharStanding: 0.0 }));
  // Skills that could not be read when the pilot was chosen are asked for again before the order goes: the client has them by then.
  let asked = 0;
  const late = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers({ "bound:GetSkills": () => { asked += 1; if (asked === 1) throw refusedBy("NotNow"); return skillsOf(skillOf(BROKER_RELATIONS, 1, 250, 2)); } }) } }, { allowed: FEE_PAIRS, stationOwner: () => ({ ownerID: 1000099, factionID: 500099 }) });
  await late.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, late.handle);
  assert.deepEqual([asked, lastMarketCall(late.session).args[8]], [2, brokersFeeRate({ brokerRelations: 1, factionToCharStanding: 0.0, corpToCharStanding: 0.0 })]);
  // No skills answered (the stand-in has no skill handler to ask): the rate cannot be worked out, and none is named.
  const skilless = await selected({ answers: STANDING_ANSWERS }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  await skilless.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, skilless.handle);
  assert.equal(lastMarketCall(skilless.session).args[8], null);
  // No standings answered: the same.
  const unknown = await selected({ answers: handlerAnswers() }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  await unknown.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(60003760), null, WHO, unknown.handle);
  assert.equal(lastMarketCall(unknown.session).args[8], null);
});

test("another corporation invalidates only the pilot's public profile and employment record", async () => {
  const { session } = await withContainers();
  const own = `charMgr.GetPublicInfo3.[${session.attributes.charid}]`;
  const other = "charMgr.GetPublicInfo3.[140000009]";
  const { named, cached } = withObjectCache(session, { [own]: 1, [other]: 2 });
  session.change({ stationid: [60003760, null] });
  assert.deepEqual(named, []);
  assert.equal(cached.get(own), 1);
  session.change({ corpid: [1000044, 98000000] });
  assert.deepEqual(named, [
    ["corporationSvc", "GetEmploymentRecord", [session.attributes.charid]],
    ["charMgr", "GetPublicInfo3", [session.attributes.charid]],
  ]);
  assert.equal(cached.has(own), false);
  assert.equal(cached.get(other), 2);
});

// The rate for whoever wants to show it (the BFF's Market read): what an order placed at that station would name.

test("the broker's fee rate at a station is answered for a pilot as an order there would name it, its skills read first where they are not kept", async () => {
  let asked = 0;
  const skills = () => { asked += 1; if (asked === 1) throw refusedBy("NotNow"); return skillsOf(skillOf(BROKER_RELATIONS, 2, 2829, 2)); };
  const { pilots, session, handle } = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers({ "bound:GetSkills": skills }) } }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  assert.equal(await pilots.brokersFeeRate(60003760, WHO, handle), brokersFeeRate({ brokerRelations: 2, factionToCharStanding: -3.978, corpToCharStanding: 1.069 }));
  assert.equal(asked, 2, "the skills that could not be read at the choosing were asked for again");
  // A station the game's data has not: no rate. And no place at all: none, and nothing asked for it.
  assert.equal(await pilots.brokersFeeRate(60999999, WHO, handle), null);
  assert.equal(await pilots.brokersFeeRate(null, WHO, handle), null);
  // A station is one by its number alone, from the first of the stations' to the last (idCheckers.IsStation): no
  // structure's settings are asked for one, nor for no place.
  assert.deepEqual([await pilots.brokersFeeRate(60000000, WHO, handle), await pilots.brokersFeeRate(63999999, WHO, handle)], [null, null]);
  assert.deepEqual(session.calls.filter((call) => call.service === "structureSettings"), []);
  // The numbers either side are no station's: each is asked of the structure's settings, as the client asks for
  // whatever is no station. (The stand-in answers none: a rate of nothing.)
  assert.deepEqual([await pilots.brokersFeeRate(59999999, WHO, handle), await pilots.brokersFeeRate(64000000, WHO, handle)], [0, 0]);
  assert.deepEqual(session.calls.filter((call) => call.service === "structureSettings").map((call) => call.args), [[59999999, 5], [64000000, 5]]);
  // Not this pilot's session: the gateway's refusal.
  await rejects(pilots.brokersFeeRate(60003760, WHO, "nobody"), "SESSION_NOT_FOUND");
});

// fittingSvc.LoadFitting (554): shipInv = invCache.GetInventoryFromId(activeShip), and the fitting is applied on
// that: the ship's own inventory. The BFF's route applies it on the inventory manager of where the pilot is.

test("a saved fitting is applied on the ship's own inventory, which the location's manager is asked for, with the client's arguments", async () => {
  const { pilots, session, handle } = await selected({}, { allowed: new Set(["invbroker.MachoBindObject", "invbroker.FitFitting", "invbroker.GetInventoryFromId"]) });
  const manager = (await pilots.bindObject("invbroker", "MachoBindObject", [[STATION, 15]], null, WHO, handle)).boundHandle;
  session.boundCalls.length = 0;
  const answer = await pilots.callBoundMethod("invbroker", "FitFitting", [SHIP, null, { 483: [9001] }, STATION, { 27: 483 }, {}, false], null, WHO, handle, manager);
  assert.deepEqual(answer.result, null);
  const [asked, turretSlots, fitted] = session.boundCalls.slice(-3);
  // Dogma primes the ship passively. The turret read and FitFitting reuse this binding.
  assert.deepEqual([asked.method, asked.args], ["GetInventoryFromId", [SHIP, 1]]);
  assert.equal(fitted.method, "FitFitting");
  assert.deepEqual([turretSlots.objectID, turretSlots.method, turretSlots.args], [fitted.objectID, "GetAvailableTurretSlots", []]);
  // Applied on the object the manager answered (the stand-in's newest), not on the manager, nor on the route's own bind.
  assert.equal(fitted.objectID, `N=1:${session.objects}`);
  assert.notEqual(fitted.objectID, asked.objectID);
  assert.equal(fitted.args[0], SHIP);
  assert.equal(fitted.args[2].header[0].value, "collections.defaultdict");
  assert.equal(fitted.args[4].name, "util.KeyVal");
  const ledger = Object.fromEntries(pilots.callLedger().filter((row) => /FitFitting|GetInventoryFromId/.test(row.pair)).map((row) => [row.pair, Object.keys(row.statuses)]));
  assert.deepEqual(ledger, { "invbroker.GetInventoryFromId": ["reshaped"], "invbroker.FitFitting": ["reshaped"] });
});

// At a customs office (importExportUI.py 383, 549): the office's tax rate asked of the system's orbital registry on
// a Moniker made for that call, bound by session.solarsystemid and carrying it; and the goods sent on the office's
// own inventory, which invCache asks the manager for where the pilot is. Tranquility's recording of an export has
// the registry bound three times, each time with the call.

const CUSTOMS_PAIRS = { allowed: undefined };
/** A pilot left in space on the transport's own list of calls, with these answers beside the choosing's. */
async function atCustomsOffice(answers = {}) {
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, ...answers } }, { ...handTicked().options, ...CUSTOMS_PAIRS });
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  return { ...built, handle: outcome.bridgeSessionID };
}
const OFFICE = 1200040176368;
const LAUNCHPAD = 1054656331535;

test("a customs office's tax rate is asked on a Moniker made for the call, bound by the system the pilot is in space in", async () => {
  const { pilots, session, handle } = await atCustomsOffice({ "bound:GetTaxRate": 0.05 });
  session.calls.length = 0;
  const before = session.binds.length;
  const first = await pilots.callMethod("planetOrbitalRegistryBroker", "GetTaxRate", [OFFICE], null, FIELDS, handle);
  await pilots.callMethod("planetOrbitalRegistryBroker", "GetTaxRate", [OFFICE], null, FIELDS, handle);
  assert.equal(first.result, 0.05);
  // Two Monikers, each bound by the system and carrying its call; nothing asked by the service's name.
  assert.deepEqual(session.binds.slice(before), Array(2).fill({ service: "planetOrbitalRegistryBroker", params: SYSTEM }));
  assert.deepEqual(session.carried.slice(-2), ["GetTaxRate", "GetTaxRate"]);
  assert.deepEqual(session.boundCalls.slice(-2).map((call) => [call.method, call.args]), [["GetTaxRate", [OFFICE]], ["GetTaxRate", [OFFICE]]]);
  assert.deepEqual(session.calls.filter((call) => call.service === "planetOrbitalRegistryBroker"), []);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "planetOrbitalRegistryBroker.GetTaxRate").statuses, { reshaped: 2 });
});

test("docked, a customs office's tax rate is no call of the client's: it goes by name, and the ledger says it is the web's", async () => {
  const { pilots, session, handle } = await selected(undefined, CUSTOMS_PAIRS);
  session.calls.length = 0;
  const before = session.binds.length;
  await pilots.callMethod("planetOrbitalRegistryBroker", "GetTaxRate", [OFFICE], null, FIELDS, handle);
  assert.deepEqual(session.calls.map((call) => [call.service, call.method, call.args]), [["planetOrbitalRegistryBroker", "GetTaxRate", [OFFICE]]]);
  assert.equal(session.binds.length, before);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "planetOrbitalRegistryBroker.GetTaxRate").statuses, { "web-only": 1 });
});

test("a launchpad's goods go up on the office's own inventory, in the client's form, though the gateway's list has no such call", async () => {
  const { pilots, session, handle } = await atCustomsOffice();
  const { boundHandle } = await pilots.bindObject("invbroker", "GetInventoryFromId", [OFFICE], { passive: 0 }, FIELDS, handle);
  const office = session.boundCalls.at(-1);
  assert.deepEqual([office.method, office.args], ["GetInventoryFromId", [OFFICE, 0]]);
  const answer = await pilots.callBoundMethod("invbroker", "ImportExportWithPlanet", [LAUNCHPAD, {}, { 2268: 200, 2073: 5, 9848: 3 }, 0.05], null, FIELDS, handle, boundHandle);
  assert.equal(answer.method, "ImportExportWithPlanet");
  const sent = session.boundCalls.at(-1);
  // On the object the manager answered for the office, not on the manager.
  assert.notEqual(sent.objectID, office.objectID);
  assert.deepEqual([sent.method, sent.args, sent.kwargs], ["ImportExportWithPlanet", [LAUNCHPAD, { type: "dict", entries: [] }, { type: "dict", entries: [[9848, 3], [2073, 5], [2268, 200]] }, 0.05], null]);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "invbroker.ImportExportWithPlanet").statuses, { reshaped: 1 });
  // A pair on neither list is still refused.
  await assert.rejects(pilots.callBoundMethod("invbroker", "NoSuchThing", [], null, FIELDS, handle, boundHandle), (error) => error.code === "CALL_NOT_ALLOWED");
});

// planetSvc.GetMyPlanets (planetSvc.py 65) and planetUISvc.GetLaunches (planetUISvc.py 170): the pilot's colonies
// and its launches are each asked for once and kept. The launches are forgotten at the server's OnPILaunchesChange
// and asked afresh after the pilot removes one (journal.py 465). The colonies the client changes itself as a
// planet's state changes (OnMajorPlanetStateUpdate) and as its own changes to a colony are submitted. A haul's
// collecting of launches asked for each sixteen times, once every two seconds.

const PLANET_PAIRS = { allowed: new Set(["planetMgr.GetPlanetsForChar", "planetMgr.GetMyLaunchesDetails", "planetMgr.DeleteLaunch", "planetMgr.MachoBindObject", "planetMgr.UserUpdateNetwork", "planetMgr.UserLaunchCommodities"]) };
function planetAnswers(more = {}) {
  const asked = { colonies: 0, launches: 0 };
  return { asked, answers: { "planetMgr.GetPlanetsForChar": () => `colonies ${asked.colonies += 1}`, "planetMgr.GetMyLaunchesDetails": () => `launches ${asked.launches += 1}`, ...more } };
}

test("a pilot's colonies and launches are asked for once and kept, as the client's planet services keep them", async () => {
  const { asked, answers } = planetAnswers();
  const { pilots, session, handle } = await selected({ answers }, PLANET_PAIRS);
  const read = async (method, args = []) => (await pilots.callMethod("planetMgr", method, args, null, FIELDS, handle)).result;
  assert.deepEqual([await read("GetPlanetsForChar"), await read("GetPlanetsForChar"), await read("GetMyLaunchesDetails"), await read("GetMyLaunchesDetails"), await read("GetPlanetsForChar")],
    ["colonies 1", "colonies 1", "launches 1", "launches 1", "colonies 1"]);
  assert.deepEqual(asked, { colonies: 1, launches: 1 });
  // Noted where it was asked, which is once each.
  assert.deepEqual([ledgerOf(pilots, "planetMgr.GetPlanetsForChar")[0], ledgerOf(pilots, "planetMgr.GetMyLaunchesDetails")[0]], [{ same: 1 }, { same: 1 }]);
  // Two at once that find nothing kept ask once.
  session.notify("OnPILaunchesChange", []);
  assert.deepEqual(await Promise.all([read("GetMyLaunchesDetails"), read("GetMyLaunchesDetails")]), ["launches 2", "launches 2"]);
  // A read with something sent beside it is no call of the client's, and is asked as it came each time.
  assert.deepEqual([await read("GetMyLaunchesDetails", [PILOT]), await read("GetMyLaunchesDetails", [PILOT])], ["launches 3", "launches 4"]);
});

test("the kept colonies and launches are asked for again after the server's word of a change, the pilot's own removing of a launch, and its change to a colony", async () => {
  let refuse = false;
  let refuseChange = false;
  const { asked, answers } = planetAnswers({
    "planetMgr.DeleteLaunch": () => { if (refuse) throw refusedBy("NotNow"); return null; },
    "bound:UserUpdateNetwork": () => { if (refuseChange) throw refusedBy("NotNow"); return null; },
  });
  const { pilots, session, handle } = await selected({ answers }, PLANET_PAIRS);
  const read = async (method) => (await pilots.callMethod("planetMgr", method, [], null, FIELDS, handle)).result;
  const both = async () => { await read("GetPlanetsForChar"); await read("GetMyLaunchesDetails"); await read("GetPlanetsForChar"); await read("GetMyLaunchesDetails"); return { ...asked }; };
  assert.deepEqual(await both(), { colonies: 1, launches: 1 });
  // A notice that is none of the planet services' leaves them kept.
  session.notify("OnPlanetSomethingElse", [40009077]);
  assert.deepEqual(await both(), { colonies: 1, launches: 1 });
  // planetUISvc.OnPILaunchesChange and planetSvc.OnMajorPlanetStateUpdate.
  session.notify("OnPILaunchesChange", []);
  assert.deepEqual(await both(), { colonies: 2, launches: 2 });
  session.notify("OnMajorPlanetStateUpdate", [40009077, true]);
  assert.deepEqual(await both(), { colonies: 3, launches: 3 });
  // journal.DeleteLaunchEntry: the launch removed, done or refused, and the launches asked afresh.
  await pilots.callMethod("planetMgr", "DeleteLaunch", [910000000], null, FIELDS, handle);
  assert.deepEqual(await both(), { colonies: 4, launches: 4 });
  refuse = true;
  await assert.rejects(pilots.callMethod("planetMgr", "DeleteLaunch", [910000000], null, FIELDS, handle));
  assert.deepEqual(await both(), { colonies: 5, launches: 5 });
  // A change to a colony, made on the planet's own object: the client changes its own count of the colony's pins.
  const { boundHandle } = await pilots.bindObject("planetMgr", "MachoBindObject", [40009077], null, FIELDS, handle);
  await pilots.callBoundMethod("planetMgr", "UserUpdateNetwork", [[]], null, FIELDS, handle, boundHandle);
  assert.deepEqual(await both(), { colonies: 6, launches: 6 });
  // Refused, it may still have changed something: asked again all the same.
  refuseChange = true;
  await assert.rejects(pilots.callBoundMethod("planetMgr", "UserUpdateNetwork", [[]], null, FIELDS, handle, boundHandle));
  assert.deepEqual(await both(), { colonies: 7, launches: 7 });
  // A launch from a colony changes neither by itself: the server's notice is what says the launches changed.
  await pilots.callBoundMethod("planetMgr", "UserLaunchCommodities", [1054656331534, { 2268: 1 }], null, FIELDS, handle, boundHandle);
  assert.deepEqual(await both(), { colonies: 7, launches: 7 });
});

// clientPlanet.PreparePlanet (clientPlanet.py 83): a planet's colony is asked of the planet's own object when the
// client first wants the planet, and kept. The client then goes by its own reckoning of what the colony makes,
// and asks again when the server says the planet's state changed (planetSvc.OnMajorPlanetStateUpdate re-inits
// the planet). The transport reckons nothing: it keeps the answer for a while, and forgets it at the server's
// word of a change and at the pilot's own. What a planet carries does not change, and is kept.

const COLONY_PAIRS = { allowed: new Set(["planetMgr.MachoBindObject", "planetMgr.UserAbandonPlanet", "planetMgr.GetPlanetInfo", "planetMgr.GetPlanetResourceInfo", "planetMgr.UserUpdateNetwork", "planetMgr.UserLaunchCommodities", "planetMgr.UserTransferCommodities", "planetMgr.GetProgramResultInfo", "invbroker.GetInventoryFromId", "invbroker.ImportExportWithPlanet"]) };
const COLONY_PLANET = 40176368;
const OTHER_PLANET = 40176369;

/** A docked pilot with a clock a test moves, and a planet's object to ask. */
async function withAColony(more = {}) {
  const clock = { ms: 1_000_000 };
  const asked = { info: 0, resources: 0 };
  const answers = { "bound:GetPlanetInfo": () => `colony ${asked.info += 1}`, "bound:GetPlanetResourceInfo": () => `resources ${asked.resources += 1}`, ...more };
  const { pilots, session, handle } = await selected({ answers }, { ...COLONY_PAIRS, now: () => clock.ms });
  const planet = async (planetID) => (await pilots.bindObject("planetMgr", "MachoBindObject", [planetID], null, FIELDS, handle)).boundHandle;
  const on = async (boundHandle, method, args = []) => (await pilots.callBoundMethod("planetMgr", method, args, null, FIELDS, handle, boundHandle)).result;
  return { pilots, session, handle, clock, asked, planet, on };
}

test("a planet's colony is asked of the planet's own object once and kept for a minute; what the planet carries is kept", async () => {
  const { pilots, session, clock, asked, planet, on } = await withAColony();
  const here = await planet(COLONY_PLANET);
  assert.deepEqual([await on(here, "GetPlanetInfo"), await on(here, "GetPlanetInfo"), await on(here, "GetPlanetResourceInfo"), await on(here, "GetPlanetResourceInfo"), await on(here, "GetPlanetInfo")],
    ["colony 1", "colony 1", "resources 1", "resources 1", "colony 1"]);
  // The first rode the planet's bind, and nothing was asked by the service's name.
  assert.deepEqual([session.binds.filter((bind) => bind.service === "planetMgr"), session.carried.includes("GetPlanetInfo"), session.calls.filter((call) => call.service === "planetMgr")], [[{ service: "planetMgr", params: COLONY_PLANET }], true, []]);
  // Noted where it was asked: once each.
  assert.deepEqual([ledgerOf(pilots, "planetMgr.GetPlanetInfo")[0], ledgerOf(pilots, "planetMgr.GetPlanetResourceInfo")[0]], [{ same: 1 }, { same: 1 }]);
  // Another handle on the same planet is the same planet's.
  const again = await planet(COLONY_PLANET);
  assert.equal(await on(again, "GetPlanetInfo"), "colony 1");
  // Another planet is another's.
  const there = await planet(OTHER_PLANET);
  assert.deepEqual([await on(there, "GetPlanetInfo"), await on(there, "GetPlanetInfo"), await on(here, "GetPlanetInfo")], ["colony 2", "colony 2", "colony 1"]);
  // A minute on, less a moment: still kept. At the minute: asked again, and kept again. What the planet carries stays.
  clock.ms += 59_999;
  assert.equal(await on(here, "GetPlanetInfo"), "colony 1");
  clock.ms += 1;
  assert.deepEqual([await on(here, "GetPlanetInfo"), await on(here, "GetPlanetInfo"), await on(here, "GetPlanetResourceInfo")], ["colony 3", "colony 3", "resources 1"]);
  // Two at once that find nothing kept ask once.
  clock.ms += 60_000;
  assert.deepEqual(await Promise.all([on(here, "GetPlanetInfo"), on(here, "GetPlanetInfo")]), ["colony 4", "colony 4"]);
  // With the planet named beside it, it is no call of the client's: asked as it came each time, and not kept.
  assert.deepEqual([await on(here, "GetPlanetInfo", [COLONY_PLANET]), await on(here, "GetPlanetInfo", [COLONY_PLANET]), await on(here, "GetPlanetInfo")], ["colony 5", "colony 6", "colony 4"]);
  assert.deepEqual(asked, { info: 6, resources: 1 });
  // Nothing else asked of a planet's object is kept, though it be asked with nothing: each asking is sent.
  await on(there, "UserAbandonPlanet");
  await on(there, "UserAbandonPlanet");
  assert.equal(session.boundCalls.filter((call) => call.method === "UserAbandonPlanet").length, 2);
});

test("a kept colony is asked for again after the server's word of a change, and after the pilot's own change to a colony or sending of goods", async () => {
  let refuse = false;
  const { pilots, session, handle, asked, planet, on } = await withAColony({ "bound:UserUpdateNetwork": () => { if (refuse) throw refusedBy("NotNow"); return null; } });
  const here = await planet(COLONY_PLANET);
  const read = async () => { await on(here, "GetPlanetInfo"); await on(here, "GetPlanetInfo"); await on(here, "GetPlanetResourceInfo"); return { ...asked }; };
  assert.deepEqual(await read(), { info: 1, resources: 1 });
  // A notice that is none of the planet's leaves it kept.
  session.notify("OnPILaunchesChange", []);
  session.notify("OnPlanetSomethingElse", [COLONY_PLANET]);
  assert.deepEqual(await read(), { info: 1, resources: 1 });
  // planetSvc.OnMajorPlanetStateUpdate, and the pins the server says to look at again.
  let colonies = 1;
  for (const [notice, args] of [["OnMajorPlanetStateUpdate", [COLONY_PLANET]], ["OnRefreshPins", [[1054656331534]]]]) {
    session.notify(notice, args);
    colonies += 1;
    assert.deepEqual(await read(), { info: colonies, resources: 1 }, notice);
  }
  // The pilot's own, on the planet's object: a change to the colony, a launch, goods moved between pins. Not a read.
  for (const [write, args] of [["UserUpdateNetwork", [[]]], ["UserLaunchCommodities", [1054656331534, { 2268: 1 }]], ["UserTransferCommodities", [[1054656331535, 1054656331534], { 2268: 1 }]]]) {
    await on(here, write, args);
    colonies += 1;
    assert.deepEqual(await read(), { info: colonies, resources: 1 }, write);
  }
  await on(here, "GetProgramResultInfo", [1, 2268, [], 0.01]);
  assert.deepEqual(await read(), { info: colonies, resources: 1 });
  // Refused, a change may still have changed something.
  refuse = true;
  await assert.rejects(on(here, "UserUpdateNetwork", [[]]));
  assert.deepEqual(await read(), { info: colonies + 1, resources: 1 });
  // And goods sent up from a launchpad through a customs office, which is the office's inventory's call.
  const { boundHandle } = await pilots.bindObject("invbroker", "GetInventoryFromId", [1200040176368], { passive: 0 }, FIELDS, handle);
  await pilots.callBoundMethod("invbroker", "ImportExportWithPlanet", [1054656331535, {}, { 2268: 1 }, 0.05], null, FIELDS, handle, boundHandle);
  assert.deepEqual(await read(), { info: colonies + 2, resources: 1 });
});

// station/base.py: the guests of the station a pilot is docked in are asked for once (GetGuests, 99) and from then
// on are what the server says of each pilot who arrives or leaves (OnCharNowInStation, OnCharNoLongerInStation);
// the station's own item is asked for while the one had is not this station's (GetStationItem, 573). Both are let
// go when the pilot leaves the station. The answers and the notices below are in the shapes this server sent a
// game-port pilot on 2026-10-10: a guest is [charID, corpID, allianceID, warFactionID], nought where there is none.

const STATION_PAIRS = { allowed: new Set(["station.GetGuests", "stationSvc.GetStationItemBits"]) };
const aGuest = (charID, corpID = 1000044, allianceID = 0) => [charID, corpID, allianceID, 0];
const STATION_ITEM = [1000035, STATION, 14, 52678];
function stationAnswers(more = {}) {
  const asked = { guests: 0, item: 0 };
  return { asked, answers: {
    "station.GetGuests": () => { asked.guests += 1; return { type: "list", items: [aGuest(PILOT)] }; },
    "stationSvc.GetStationItemBits": () => { asked.item += 1; return [...STATION_ITEM]; },
    ...more,
  } };
}
const guestsOf = async (pilots, handle, args = []) => (await pilots.callMethod("station", "GetGuests", args, null, FIELDS, handle)).result;
const itemOf = async (pilots, handle) => (await pilots.callMethod("stationSvc", "GetStationItemBits", [], null, FIELDS, handle)).result;

test("a docked pilot's guests are asked for once, and are then what the server said of who arrived and who left", async () => {
  const { asked, answers } = stationAnswers();
  const { pilots, session, handle } = await selected({ answers }, STATION_PAIRS);
  assert.deepEqual([await guestsOf(pilots, handle), await guestsOf(pilots, handle)], Array(2).fill({ type: "list", items: [aGuest(PILOT)] }));
  assert.equal(asked.guests, 1);
  session.notify("OnCharNowInStation", [aGuest(140000003, 98000000, 99000000)]);
  assert.deepEqual((await guestsOf(pilots, handle)).items, [aGuest(PILOT), aGuest(140000003, 98000000, 99000000)]);
  session.notify("OnCharNoLongerInStation", [aGuest(140000003, 98000000, 99000000)]);
  assert.deepEqual((await guestsOf(pilots, handle)).items, [aGuest(PILOT)]);
  // Asked once in all, and noted once, where it was asked.
  assert.deepEqual([asked.guests, session.calls.filter((call) => call.service === "station").length, ledgerOf(pilots, "station.GetGuests")[0]], [1, 1, { same: 1 }]);
  // The notices still reach the page with the answers.
  session.notify("OnCharNowInStation", [aGuest(140000004)]);
  const told = await pilots.callMethod("station", "GetGuests", [], null, FIELDS, handle);
  assert.deepEqual([told.notifications.map((notification) => notification.method), told.result.items.length], [["OnCharNowInStation"], 2]);
  // With something sent beside it, it is no call of the client's: asked as it came, each time, and nothing kept of it.
  await guestsOf(pilots, handle, [7]);
  await guestsOf(pilots, handle, [7]);
  assert.equal(asked.guests, 3);
});

test("two readings at once of guests not yet had ask once", async () => {
  const { asked, answers } = stationAnswers();
  const { pilots, handle } = await selected({ answers }, STATION_PAIRS);
  const both = await Promise.all([guestsOf(pilots, handle), guestsOf(pilots, handle)]);
  assert.deepEqual([both.map((answer) => answer.items), asked.guests], [[[aGuest(PILOT)], [aGuest(PILOT)]], 1]);
});

test("the station's own item is asked for once while the pilot is in that station", async () => {
  const { asked, answers } = stationAnswers();
  const { pilots, handle } = await selected({ answers }, STATION_PAIRS);
  assert.deepEqual([await itemOf(pilots, handle), await itemOf(pilots, handle), asked.item], [STATION_ITEM, STATION_ITEM, 1]);
  assert.deepEqual(ledgerOf(pilots, "stationSvc.GetStationItemBits")[0], { same: 1 });
  // An item that is another station's is no answer to keep: asked again.
  const other = stationAnswers({ "stationSvc.GetStationItemBits": () => { other.asked.item += 1; return [1000035, 60008494, 14, 52678]; } });
  const elsewhere = await selected({ answers: other.answers }, STATION_PAIRS);
  await itemOf(elsewhere.pilots, elsewhere.handle);
  await itemOf(elsewhere.pilots, elsewhere.handle);
  // At the choosing, and at each of the two readings.
  assert.equal(other.asked.item, 3);
});

test("leaving the station lets the guests and the item go; in space each asking is sent; docked again each is asked for once", async () => {
  const { asked, answers } = stationAnswers();
  const { pilots, session, handle } = await selected({ answers }, STATION_PAIRS);
  await guestsOf(pilots, handle);
  await itemOf(pilots, handle);
  session.notify("OnCharNowInStation", [aGuest(140000003)]);
  // Undocked: the session has no station.
  session.attributes.stationid = null;
  session.change({ stationid: [STATION, null] });
  await guestsOf(pilots, handle);
  await guestsOf(pilots, handle);
  await itemOf(pilots, handle);
  assert.deepEqual(asked, { guests: 3, item: 2 });
  // Docked again, in the same station: asked for afresh, and the guest who had arrived before is not remembered.
  session.attributes.stationid = STATION;
  session.change({ stationid: [null, STATION] });
  assert.deepEqual([(await guestsOf(pilots, handle)).items, (await guestsOf(pilots, handle)).items], [[aGuest(PILOT)], [aGuest(PILOT)]]);
  await itemOf(pilots, handle);
  await itemOf(pilots, handle);
  assert.deepEqual(asked, { guests: 4, item: 3 });
});

test("an answer that is no list is handed on as it came with nothing kept, and a refusal keeps nothing", async () => {
  let answer = null;
  let refuse = false;
  let asked = 0;
  const { pilots, handle } = await selected({ answers: { "station.GetGuests": () => { asked += 1; if (refuse) throw refusedBy("NotNow"); return answer; } } }, STATION_PAIRS);
  // Asked at the choosing, and at each reading after: none of the three answers was a list to keep.
  assert.deepEqual([await guestsOf(pilots, handle), await guestsOf(pilots, handle), asked], [null, null, 3]);
  refuse = true;
  await assert.rejects(guestsOf(pilots, handle), (error) => error.code === "CALL_REFUSED");
  refuse = false;
  answer = { type: "list", items: [aGuest(PILOT)] };
  assert.deepEqual([(await guestsOf(pilots, handle)).items, (await guestsOf(pilots, handle)).items, asked], [[aGuest(PILOT)], [aGuest(PILOT)], 5]);
});

// ── the price table the client's cfg asks for ────────────────────────────────
//
// eveCfg.LoadCfgData (400 to 402): the client's cfg starts with no prices and starts a thread,
// GetAveragePricesThread (522 to 525), which waits two seconds and asks
// sm.RemoteSvc('config').GetAverageMarketPrices() once. What answers is kept for as long as the client runs:
// {typeID: KeyVal(averagePrice, adjustedPrice)}, read by inventorycommon.typeHelpers (92 to 110). This server's log
// of a retail client's login has the one asking, before a character is chosen. No Tranquility recording starts
// early enough to have it.

const pricesOf = (...rows) => ({ type: "dict", entries: rows.map(([typeID, averagePrice, adjustedPrice]) => [typeID, keyVal([["averagePrice", averagePrice], ["adjustedPrice", adjustedPrice]])]) });
/** Timers that go off when a test says so, for a transport that asks for the price table as the client does. */
function heldTimers(averagePricesAfterMs = 2000) {
  const set = [];
  return {
    set,
    options: {
      averagePricesAfterMs,
      timers: { setTimeout: (fn, ms) => { const timer = { fn, ms, cleared: false }; set.push(timer); return timer; }, clearTimeout: (timer) => { if (timer) timer.cleared = true; } },
    },
    /** The timers of two seconds: whether each was put out. */
    twoSeconds: () => set.filter((timer) => timer.ms === 2000).map((timer) => timer.cleared),
    /** Those that were not put out go off. */
    goOff() { for (const timer of set.filter((each) => each.ms === 2000 && !each.cleared)) { timer.cleared = true; timer.fn(); } },
  };
}
/** Until what nobody waits for is done. */
const aMoment = () => new Promise((resolve) => { setTimeout(resolve, 5); });

test("the price table is asked for once, two seconds after a login, and kept for the pilot", async () => {
  const timers = heldTimers();
  const table = pricesOf([34, 4.5, 4.25], [587, 400000, 380000.5], [79785, 7, 6], [36, 12n, "n/a"]);
  // (And rows that are no type's prices: one that is nothing, one that is no KeyVal, and one under a key that is no type.)
  table.entries.push([38, null], [39, 5], ["x", keyVal([["averagePrice", 1], ["adjustedPrice", 1]])]);
  // How long after the login is the transport's own to say: two seconds, as the client's thread waits.
  const { pilots, session, handle } = await selected({ answers: { "config.GetAverageMarketPrices": table } }, { ...timers.options, averagePricesAfterMs: undefined });
  const price = (typeID) => pilots.averageMarketPrice(WHO, handle, typeID);
  // The choosing is done and the two seconds are not: the timer is set, nothing is asked, and the pilot has no table.
  assert.deepEqual([timers.twoSeconds(), session.priceAsks.length, price(34)], [[false], 0, null]);
  timers.goOff();
  await aMoment();
  assert.deepEqual(session.priceAsks.map((asked) => [asked.args, asked.kwargs]), [[[], null]]);
  // typeHelpers.GetAveragePrice and GetAdjustedAveragePrice: a type's two prices, and none of either for a type the table has not.
  assert.deepEqual([price(34), price(587n), price(588), price(0)],
    [{ averagePrice: 4.5, adjustedPrice: 4.25 }, { averagePrice: 400000, adjustedPrice: 380000.5 }, { averagePrice: null, adjustedPrice: null }, { averagePrice: null, adjustedPrice: null }]);
  // One type's average is the client's own to say (101 to 104), whatever the table has of it.
  assert.deepEqual(price(79785), { averagePrice: 1000, adjustedPrice: 6 });
  // A price that came as a long is its number; one that is no number is none; a row that is no type's prices is no row.
  assert.deepEqual([price(36), price(38), price(39)], [{ averagePrice: 12, adjustedPrice: null }, { averagePrice: null, adjustedPrice: null }, { averagePrice: null, adjustedPrice: null }]);
  // Nothing more is asked: by a reading, or by anything the pilot does after.
  await pilots.callMethod("station", "GetGuests", [], null, FIELDS, handle);
  assert.deepEqual([session.priceAsks.length, timers.twoSeconds()], [1, [true]]);
  // The transport's own call, the client's as it stands: no route's pair.
  assert.deepEqual(ledgerOf(pilots, "config.GetAverageMarketPrices"), [{ same: 1 }, "eve/common/script/sys/eveCfg.py:524"]);
  // Another account's session reads nothing.
  assert.throws(() => pilots.averageMarketPrice({ userid: 9 }, handle, 34), (error) => error.code === "SESSION_NOT_FOUND");
});

test("a price table that could not be asked for is none and is not asked for again, and a pilot gone before the two seconds asks nothing", async () => {
  // Refused: the client's thread ends with its cfg's prices as they were, none, and nothing asks again.
  const refused = heldTimers();
  const one = await selected({ answers: { "config.GetAverageMarketPrices": () => { throw refusedBy("NotNow"); } } }, refused.options);
  refused.goOff();
  await aMoment();
  assert.deepEqual([one.session.priceAsks.length, one.pilots.averageMarketPrice(WHO, one.handle, 34), one.pilots.size], [1, null, 1]);
  await one.pilots.callMethod("station", "GetGuests", [], null, FIELDS, one.handle);
  assert.deepEqual([one.session.priceAsks.length, refused.twoSeconds()], [1, [true]]);

  // What answers that is no table of prices is none; a table of nothing is a table, with no price for any type.
  const odd = heldTimers();
  const two = await selected({ answers: { "config.GetAverageMarketPrices": { type: "list", items: [] } } }, odd.options);
  odd.goOff();
  await aMoment();
  assert.equal(two.pilots.averageMarketPrice(WHO, two.handle, 34), null);
  const bare = heldTimers();
  const three = await selected({}, bare.options);
  bare.goOff();
  await aMoment();
  assert.deepEqual(three.pilots.averageMarketPrice(WHO, three.handle, 34), { averagePrice: null, adjustedPrice: null });

  // A pilot released before the two seconds are up: its timer is put out, and nothing is asked.
  const early = heldTimers();
  const four = await selected({}, early.options);
  await four.pilots.releaseBridgeSession(four.handle, { userid: ACCOUNT });
  assert.deepEqual(early.twoSeconds(), [true]);
  early.goOff();
  await aMoment();
  assert.equal(four.session.priceAsks.length, 0);

  // A choosing that fails leaves no timer behind it.
  const failing = heldTimers();
  const built = build({}, failing.options);
  await rejects(built.pilots.selectCharacter([PILOT + 99, null, true], null, FIELDS), "CALL_REFUSED");
  assert.deepEqual(failing.twoSeconds(), [true]);

  // And a transport told to ask for none sets no timer at all.
  const none = heldTimers(null);
  const five = await selected({}, none.options);
  assert.deepEqual([none.set.length, five.pilots.averageMarketPrice(WHO, five.handle, 34)], [0, null]);
});

// ── the region's facilities, as the client's facility service keeps them ─────
//
// facilitySvc.py: the region's facilities are asked for once (GetFacilities(), 133) and kept until the region
// changes (29) or the server says the system's activity changed (37); the largest system index of each activity
// likewise (87), but for the region. A facility the server names (42), one a job was refused at
// (industrySvc.InstallJob, 143) and one a job is given that has rig modifiers or is not among the region's (107,
// 71) is asked for by itself (GetFacility) and kept by its ID in the place of what was kept of it. No recording
// has any of the manager's calls; six have the notice of a system's activity, with nothing sent beside it.

const FACILITIES = "facilityManager.GetFacilities";
const LARGEST_INDICES = "facilityManager.GetMaxActivityModifiers";
const ONE_FACILITY = "facilityManager.GetFacility";
const OWNERS_JOBS = "industryManager.GetJobsByOwner";
const ONE_JOB = "industryManager.GetJob";
const PLACES = "facilityManager.GetFacilityLocations";
const MONITOR_OPENED = "industryMonitor.ConnectJob";
const MONITOR_LET_GO = "industryMonitor.DisconnectJob";
const JOB_INSTALLED = "industryManager.InstallJob";
const FACILITY_PAIRS = { allowed: new Set([FACILITIES, LARGEST_INDICES, JOB_INSTALLED, MONITOR_OPENED, MONITOR_LET_GO, PLACES, OWNERS_JOBS, ONE_JOB]) };
const A_STRUCTURE = 1030000000001;
const SOME_RIGS = [[1, { type: "list", items: [] }]];
const facilityOf = (facilityID, tax, rigs = []) => keyVal([["facilityID", BigInt(facilityID)], ["typeID", 35825], ["tax", tax], ["rigModifiers", { type: "dict", entries: rigs }]]);
/** One field of a row as the transport hands it on. */
const fieldIn = (row, name) => (row.args.entries.find(([key]) => key === name) ?? [])[1];
/**
 * A pilot whose facility manager answers the station and a structure. Each row's tax tells which asking it came
 * of: the number of the asking for the region's, and a hundred and the number of the asking for one by itself.
 * `rigs` are the structure's rig modifiers, and those of any facility asked for by itself.
 */
async function withFacilities(more = {}, rigs = []) {
  const asked = { region: 0, largest: 0, one: [] };
  const chosen = await selected({ answers: {
    [FACILITIES]: () => { asked.region += 1; return { type: "list", items: [facilityOf(STATION, asked.region), facilityOf(A_STRUCTURE, asked.region, rigs)] }; },
    [LARGEST_INDICES]: () => { asked.largest += 1; return { type: "dict", entries: [[1, asked.largest]] }; },
    [ONE_FACILITY]: ([facilityID]) => { asked.one.push(Number(facilityID)); return facilityOf(facilityID, 100 + asked.one.length, rigs); },
    ...more,
  } }, FACILITY_PAIRS);
  /** The region's facilities as a read of them answers now: each one's tax, by its ID. */
  const region = async (args = [], kwargs = null) => {
    const rows = (await chosen.pilots.callMethod("facilityManager", "GetFacilities", args, kwargs, FIELDS, chosen.handle)).result.items.map((row) => [fieldIn(row, "facilityID"), fieldIn(row, "tax")]);
    assert.equal(new Set(rows.map(([facilityID]) => facilityID)).size, rows.length, "each facility is kept once");
    return Object.fromEntries(rows);
  };
  const largest = async () => (await chosen.pilots.callMethod("facilityManager", "GetMaxActivityModifiers", [], null, FIELDS, chosen.handle)).result.entries[0][1];
  /** Until the transport's own askings, which nobody waits for, are done. */
  const settled = () => new Promise((resolve) => { setTimeout(resolve, 5); });
  return { ...chosen, asked, region, largest, settled };
}
const A_PLACE_OF_WORK = { itemID: A_STRUCTURE, typeID: 35825, ownerID: PILOT, flagID: 4, solarSystemID: SYSTEM, canView: true, canTake: true };
const jobAt = (facilityID) => ({
  blueprintID: 9988400109051, blueprintTypeID: 811, activityID: 1, facilityID, solarSystemID: SYSTEM, characterID: PILOT, corporationID: 1000044,
  account: [PILOT, 1000], runs: 3, licensedRuns: 1, cost: 0, tax: 0, time: 0, materials: {}, inputLocation: A_PLACE_OF_WORK, outputLocation: null, productTypeID: null,
});

test("the region's facilities and the largest indices are asked for once and kept, as the client's facility service keeps them", async () => {
  const { pilots, session, asked, region, largest } = await withFacilities();
  assert.deepEqual([await region(), await region()], [{ [STATION]: 1, [A_STRUCTURE]: 1 }, { [STATION]: 1, [A_STRUCTURE]: 1 }]);
  assert.deepEqual([await largest(), await largest()], [1, 1]);
  assert.deepEqual(session.calls.filter((call) => call.service === "facilityManager").map((call) => [call.method, call.args, call.kwargs]),
    [["GetFacilities", [], null], ["GetMaxActivityModifiers", [], null]]);
  assert.deepEqual([ledgerOf(pilots, FACILITIES), ledgerOf(pilots, LARGEST_INDICES)],
    [[{ same: 1 }, "eve/client/script/industry/facilitySvc.py:133"], [{ same: 1 }, "eve/client/script/industry/facilitySvc.py:87"]]);
  // Two at once that find nothing kept ask once.
  session.notify("OnSystemActivityUpdated", []);
  assert.deepEqual((await Promise.all([region(), region()])).map((rows) => rows[STATION]), [2, 2]);
  assert.equal(asked.region, 2);
  // A read of them with something sent beside it is no call of the client's: asked as it came, each time, and not kept.
  assert.deepEqual([(await region([7]))[STATION], (await region([7]))[STATION], (await region())[STATION], asked.region], [3, 4, 2, 4]);
});

test("the facilities kept are let go when the system's activity changes and in another region, and the largest indices only at the first", async () => {
  const { session, asked, region, largest } = await withFacilities();
  assert.deepEqual([(await region())[STATION], await largest()], [1, 1]);
  const after = async () => [(await region())[STATION], await largest(), asked.region, asked.largest];
  // facilitySvc.OnSystemActivityUpdated (37): the largest indices are let go, and every facility (Reload).
  session.notify("OnSystemActivityUpdated", []);
  assert.deepEqual(await after(), [2, 2, 2, 2]);
  // OnSessionChanged (29): in another region the facilities are let go, and the largest indices are kept.
  session.change({ regionid: [10000002, 10000016] });
  assert.deepEqual(await after(), [3, 2, 3, 2]);
  // Another system of the same region: the client reckons its distances again, and asks nothing.
  session.change({ solarsystemid2: [SYSTEM, SYSTEM + 1] });
  // And a notice that is another service's.
  session.notify("OnOfficeRentalChange", [98000001, 1054657764826n]);
  assert.deepEqual(await after(), [3, 2, 3, 2]);
});

test("a facility the server names is asked for by itself and kept in the place of what was kept of it", async () => {
  const { pilots, session, asked, region, settled } = await withFacilities();
  await region();
  // facilitySvc.OnFacilitiesUpdated (42 to 48): each one named is let go and asked for, GetFacility(facilityID),
  // and what is answered is kept by its ID.
  session.notify("OnFacilitiesUpdated", [{ type: "list", items: [A_STRUCTURE] }]);
  await settled();
  assert.deepEqual(session.calls.filter((call) => call.method === "GetFacility").map((call) => [call.service, call.args, call.kwargs]), [["facilityManager", [A_STRUCTURE], null]]);
  assert.deepEqual([await region(), asked.region], [{ [STATION]: 1, [A_STRUCTURE]: 101 }, 1]);
  assert.deepEqual(ledgerOf(pilots, ONE_FACILITY), [{ same: 1 }, "eve/client/script/industry/facilitySvc.py:71"]);
  // Two named: one after the other, as the client asks them.
  session.notify("OnFacilitiesUpdated", [[STATION, A_STRUCTURE]]);
  await settled();
  assert.deepEqual([asked.one, await region(), asked.region], [[A_STRUCTURE, STATION, A_STRUCTURE], { [STATION]: 102, [A_STRUCTURE]: 103 }, 1]);

  // One the server will not answer for is left out of what is kept (the client's `except UserError: pass`), and nothing fails.
  const gone = await withFacilities({ [ONE_FACILITY]: () => { throw refusedBy("CustomNotify", "That facility could not be found."); } });
  await gone.region();
  gone.session.notify("OnFacilitiesUpdated", [[A_STRUCTURE]]);
  await gone.settled();
  assert.deepEqual([await gone.region(), gone.asked.region], [{ [STATION]: 1 }, 1]);

  // With nothing kept the facility is asked for all the same, as the client asks, and the next reading asks for the region's.
  const none = await withFacilities();
  none.session.notify("OnFacilitiesUpdated", [[A_STRUCTURE]]);
  await none.settled();
  assert.deepEqual([none.asked.one, none.asked.region, await none.region(), none.asked.region], [[A_STRUCTURE], 0, { [STATION]: 1, [A_STRUCTURE]: 1 }, 1]);
  // What names no facility asks for none.
  none.session.notify("OnFacilitiesUpdated", [[0, null, "x"]]);
  none.session.notify("OnFacilitiesUpdated", []);
  await none.settled();
  assert.deepEqual(none.asked.one, [A_STRUCTURE]);
});

test("a job refused at a facility has the facility asked for afresh, as the client's industry service asks", async () => {
  // industrySvc.InstallJob (139 to 144): `except UserError: self.facilitySvc.Reload(job.facilityID); raise`.
  let refuse = true;
  const taken = () => { if (refuse) throw refusedBy("IndustryValidationError", "MISMATCH_TIME"); return 970000000000005; };
  const { pilots, handle, asked, region, settled } = await withFacilities({ "industryManager.InstallJob": taken, "industryMonitor.ConnectJob": taken });
  await region();
  await rejects(pilots.callMethod("industryManager", "InstallJob", [jobAt(A_STRUCTURE)], null, FIELDS, handle), "CALL_REFUSED");
  await settled();
  assert.deepEqual([asked.one, await region(), asked.region], [[A_STRUCTURE], { [STATION]: 1, [A_STRUCTURE]: 101 }, 1]);
  // A preview refused asks nothing (ConnectJob has no such handler), nor a refused job that names no facility.
  await rejects(pilots.callMethod("industryMonitor", "ConnectJob", [jobAt(A_STRUCTURE)], null, FIELDS, handle), "CALL_REFUSED");
  await rejects(pilots.callMethod("industryManager", "InstallJob", [jobAt(0)], null, FIELDS, handle), "CALL_REFUSED");
  // Nor a job that is taken.
  refuse = false;
  await pilots.callMethod("industryManager", "InstallJob", [jobAt(A_STRUCTURE)], null, FIELDS, handle);
  await settled();
  assert.deepEqual([asked.one, await region()], [[A_STRUCTURE], { [STATION]: 1, [A_STRUCTURE]: 101 }]);

  // A job in the client's own dict, refused: the facility it names is asked for likewise.
  refuse = true;
  await rejects(pilots.callMethod("industryManager", "InstallJob", [{ type: "dict", entries: [["facilityID", STATION]] }], null, FIELDS, handle), "CALL_REFUSED");
  await settled();
  assert.deepEqual([asked.one, await region()], [[A_STRUCTURE, STATION], { [STATION]: 102, [A_STRUCTURE]: 101 }]);

  // A job that was not answered in time was not refused (the client's handler is for a UserError): nothing is asked.
  const slow = await withFacilities({ "industryManager.InstallJob": () => { throw sessionError("CALL_TIMEOUT"); } });
  await rejects(slow.pilots.callMethod("industryManager", "InstallJob", [jobAt(A_STRUCTURE)], null, FIELDS, slow.handle), "EVE_GATEWAY_TIMEOUT");
  await slow.settled();
  assert.deepEqual(slow.asked.one, []);
});

test("the facility a job is given is the one kept, asked for afresh where it has rig modifiers or is not among the region's", async () => {
  // industrySvc.CreateJob (109): job.facility = facilitySvc.GetFreshFacility(facilityID) (107 to 112; GetFacility, 66 to 74).
  // Asked as the page asks it for a job's facility: facilityManager.GetFacility by the generic call.
  const { pilots, handle, asked } = await withFacilities();
  const fresh = async (facilityID) => {
    const row = (await pilots.callMethod("facilityManager", "GetFacility", [facilityID], null, FIELDS, handle)).result;
    return row === null ? null : [fieldIn(row, "facilityID"), fieldIn(row, "tax")];
  };
  // Nothing kept: the region's are asked for, and the facility is among them.
  assert.deepEqual([await fresh(STATION), asked.region, asked.one], [[STATION, 1], 1, []]);
  // Kept, with no rig modifiers: nothing is asked.
  assert.deepEqual([await fresh(A_STRUCTURE), await fresh(STATION), asked.region, asked.one], [[A_STRUCTURE, 1], [STATION, 1], 1, []]);
  // One that is not among the region's is asked for by itself, and kept from then on.
  assert.deepEqual([await fresh(A_STRUCTURE + 1), await fresh(A_STRUCTURE + 1), asked.region, asked.one], [[A_STRUCTURE + 1, 101], [A_STRUCTURE + 1, 101], 1, [A_STRUCTURE + 1]]);
  // No facility named: refused before anything is asked (the client's `if facilityID:` has none to give).
  await rejects(pilots.callMethod("facilityManager", "GetFacility", [0], null, FIELDS, handle), "INVALID_FACILITY");
  await rejects(pilots.callMethod("facilityManager", "GetFacility", [null], null, FIELDS, handle), "INVALID_FACILITY");
  assert.deepEqual([asked.region, asked.one.length], [1, 1]);
  assert.deepEqual([ledgerOf(pilots, FACILITIES)[0], ledgerOf(pilots, ONE_FACILITY)[0]], [{ same: 1 }, { same: 1 }]);
  // Another account's session reads nothing.
  await assert.rejects(pilots.callMethod("facilityManager", "GetFacility", [STATION], null, { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");

  // One kept with rig modifiers is let go and asked for by itself, each time a job is given it.
  const rigged = await withFacilities({}, SOME_RIGS);
  const again = async (facilityID) => fieldIn((await rigged.pilots.callMethod("facilityManager", "GetFacility", [facilityID], null, FIELDS, rigged.handle)).result, "tax");
  // (Not kept yet, the region's are asked for and it is among them: the client looks for rig modifiers in what it holds, before it asks.)
  assert.deepEqual([await again(A_STRUCTURE), rigged.asked.region, rigged.asked.one], [1, 1, []]);
  assert.deepEqual([await again(A_STRUCTURE), await again(A_STRUCTURE), rigged.asked.region, rigged.asked.one], [101, 102, 1, [A_STRUCTURE, A_STRUCTURE]]);
  // What was asked for by itself is what a reading of the region's has from then on. The station beside it has no rig modifiers, and is as kept.
  assert.deepEqual([await rigged.region(), await again(STATION), rigged.asked.one.length], [{ [STATION]: 1, [A_STRUCTURE]: 102 }, 1, 2]);

  // Refused, the asking fails as it failed, and the facility is not among what is kept.
  const gone = await withFacilities({ [ONE_FACILITY]: () => { throw refusedBy("CustomNotify", "That facility could not be found."); } }, SOME_RIGS);
  await gone.region();
  await rejects(gone.pilots.callMethod("facilityManager", "GetFacility", [A_STRUCTURE], null, FIELDS, gone.handle), "CALL_REFUSED");
  assert.deepEqual(await gone.region(), { [STATION]: 1 });
});

test("each job the server answers is given its facility afresh, as the client's industry service makes its jobs", async () => {
  // industrySvc.GetOwnerJobs (73 to 74) and GetJobByID (60) make each row the client's job (_JobInstance, 190 to
  // 197), and a job whose row names a facility is given facilitySvc.GetFreshFacility(data.facilityID): one that
  // is kept and has rig modifiers is let go and asked for by itself, one that is not among the region's is asked
  // for by itself, and any other is as kept.
  /** A job's row as the server answers it: its facility among its fields. */
  const jobRow = (jobID, facilityID) => keyVal([["jobID", jobID], ["facilityID", facilityID], ["activityID", 1]]);
  const jobs = { rows: [] };
  /** (A row as the server sends it has its names as bytes.) */
  const sentJobID = (row) => (row.args.entries.find(([name]) => String(name) === "jobID") ?? [])[1];
  const answers = { [OWNERS_JOBS]: () => ({ type: "list", items: jobs.rows }), [ONE_JOB]: ([jobID]) => jobs.rows.find((row) => sentJobID(row) === Number(jobID)) ?? null };
  const reading = async (chosen) => (await chosen.pilots.callMethod("industryManager", "GetJobsByOwner", [PILOT, true], null, FIELDS, chosen.handle)).result.items.map((row) => fieldIn(row, "jobID"));
  const sent = (chosen) => chosen.session.calls.filter((call) => call.service === "facilityManager" || call.service === "industryManager").map((call) => (call.method === "GetFacility" ? `GetFacility ${call.args[0]}` : call.method));

  // No facility has rig modifiers. Two jobs at the station, one at the structure, one whose row names no
  // facility, and two at a facility that is not among the region's.
  const plain = await withFacilities(answers);
  jobs.rows = [jobRow(1, STATION), jobRow(2, A_STRUCTURE), jobRow(3, STATION), jobRow(4, null), jobRow(5, A_STRUCTURE + 1), jobRow(6, A_STRUCTURE + 1), jobRow(7, 0)];
  // The rows are answered as they came. With nothing kept the region's facilities are asked for, by the first job
  // that is given one; the one that is not among them is asked for by itself, once, and kept.
  assert.deepEqual(await reading(plain), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([sent(plain), plain.asked.region, plain.asked.one], [["GetJobsByOwner", "GetFacilities", `GetFacility ${A_STRUCTURE + 1}`], 1, [A_STRUCTURE + 1]]);
  // Read again: every facility is kept and none has rig modifiers, so nothing is asked but the jobs.
  await reading(plain);
  assert.deepEqual([sent(plain).slice(3), plain.asked.region, plain.asked.one.length], [["GetJobsByOwner"], 1, 1]);
  assert.deepEqual(ledgerOf(plain.pilots, ONE_FACILITY), [{ same: 1 }, "eve/client/script/industry/facilitySvc.py:71"]);

  // The structure has rig modifiers. With nothing kept: the station's job has the region's asked for; each of the
  // structure's two jobs then finds it kept with rig modifiers, lets it go and asks for it by itself.
  const rigged = await withFacilities(answers, SOME_RIGS);
  jobs.rows = [jobRow(1, STATION), jobRow(2, A_STRUCTURE), jobRow(3, A_STRUCTURE)];
  await reading(rigged);
  assert.deepEqual([sent(rigged), rigged.asked.region, rigged.asked.one], [["GetJobsByOwner", "GetFacilities", `GetFacility ${A_STRUCTURE}`, `GetFacility ${A_STRUCTURE}`], 1, [A_STRUCTURE, A_STRUCTURE]]);
  // And again at each reading of the jobs, one for each job there; what was last asked for is what is kept.
  await reading(rigged);
  assert.deepEqual([rigged.asked.one.length, rigged.asked.region, await rigged.region()], [4, 1, { [STATION]: 1, [A_STRUCTURE]: 104 }]);
  // One job asked for by its ID is made a job the same way.
  const one = await rigged.pilots.callMethod("industryManager", "GetJob", [2], null, FIELDS, rigged.handle);
  assert.deepEqual([fieldIn(one.result, "jobID"), rigged.asked.one.length, (await rigged.region())[A_STRUCTURE]], [2, 5, 105]);
  // A job that is not there is no job to make, and nothing is asked for it.
  assert.deepEqual([(await rigged.pilots.callMethod("industryManager", "GetJob", [99], null, FIELDS, rigged.handle)).result, rigged.asked.one.length], [null, 5]);

  // A facility the server will not answer for: the jobs are answered all the same, the rest are given theirs,
  // and the facility is not among what is kept.
  const gone = await withFacilities({ ...answers, [ONE_FACILITY]: ([facilityID]) => { gone.asked.one.push(Number(facilityID)); throw refusedBy("CustomNotify", "That facility could not be found."); } }, SOME_RIGS);
  await gone.region();
  jobs.rows = [jobRow(1, A_STRUCTURE), jobRow(2, A_STRUCTURE + 1), jobRow(3, STATION)];
  assert.deepEqual([await reading(gone), gone.asked.one, await gone.region()], [[1, 2, 3], [A_STRUCTURE, A_STRUCTURE + 1], { [STATION]: 1 }]);
});

test("a facility's places are kept a minute by the facility and the owner they were asked for", async () => {
  // facilitySvc.GetFacilityLocations (113 to 120) is @Memoize(1): what it answered for (facilityID, ownerID) is
  // what it answers for a minute from then, with nothing asked.
  const clock = { ms: 5_000_000 };
  const asked = [];
  const { pilots, handle } = await selected({ answers: {
    [PLACES]: (args) => { if (Number(args[0]) === A_STRUCTURE + 9) throw refusedBy("CustomNotify", "No such facility."); asked.push(args.map(Number)); return { type: "list", items: [asked.length] }; },
  } }, { ...FACILITY_PAIRS, now: () => clock.ms });
  const places = async (facilityID, ownerID = PILOT) => (await pilots.callMethod("facilityManager", "GetFacilityLocations", [facilityID, ownerID], null, FIELDS, handle)).result.items[0];
  assert.deepEqual([await places(STATION), await places(STATION), asked], [1, 1, [[STATION, PILOT]]]);
  // Another facility, and another owner at the same one, are each asked for and kept by themselves.
  assert.deepEqual([await places(A_STRUCTURE), await places(STATION, 1000044), await places(A_STRUCTURE), await places(STATION), asked.length], [2, 3, 2, 1, 3]);
  // Kept till the minute is out (caching/memoize.py 100: saved_time + cache_seconds < time.time()), and asked for again after it.
  clock.ms += 60_000;
  assert.deepEqual([await places(STATION), asked.length], [1, 3]);
  clock.ms += 1;
  assert.deepEqual([await places(STATION), await places(STATION), asked.length], [4, 4, 4]);
  // What could not be asked is not kept: asked again, it is asked again.
  await rejects(places(A_STRUCTURE + 9), "CALL_REFUSED");
  await rejects(places(A_STRUCTURE + 9), "CALL_REFUSED");
  // Each asking that was sent is counted, and none that was answered from what is kept.
  assert.deepEqual(ledgerOf(pilots, PLACES), [{ same: 6 }, "eve/client/script/industry/facilitySvc.py:118"]);
});

// The transport's keeping of the Industry window's job went on 2026-10-14, the page keeping it as the client's industry
// service does (web/src/app/flow.ts; web/src/bridge/industryMonitor.ts), and with it its three tests: the job monitored
// once and its monitor let go at the window's close, what the monitored job's place has as the server last said it, and
// a job given its facility afresh once, when it is made, until the window lets it go.



// ── the offices the pilot's corporation rents ────────────────────────────────

const OFFICES = "officeManager.GetMyCorporationsOffices";
const OFFICE_PAIRS = { allowed: new Set([OFFICES, "officeManager.GetSomethingElse", "someService.GetMyCorporationsOffices", "calendarProxy.GetEventList", "station.GetGuests"]) };
const OWN_CORPORATION = 98000001;
/** A pilot of a player's corporation, whose office manager answers with the count of times it was asked. */
async function withOffices(more = {}) {
  const asked = { times: 0 };
  const chosen = await selected({ corpid: OWN_CORPORATION, answers: { [OFFICES]: () => { asked.times += 1; return { type: "list", items: [asked.times] }; }, ...more } }, OFFICE_PAIRS);
  const offices = async (args = [], kwargs = null) => (await chosen.pilots.callMethod("officeManager", "GetMyCorporationsOffices", args, kwargs, FIELDS, chosen.handle)).result.items[0];
  return { ...chosen, asked, offices };
}

test("the offices a pilot's corporation rents are asked for once and kept, as the client's office manager keeps them", async () => {
  const { pilots, session, handle, asked, offices } = await withOffices();
  // officeManager.corp_offices (officeManager.py 41): asked for while there is none, by name, with nothing.
  assert.deepEqual([await offices(), await offices(), await offices()], [1, 1, 1]);
  const sent = session.calls.filter((call) => call.service === "officeManager");
  assert.deepEqual(sent.map((call) => [call.method, call.args, call.kwargs]), [["GetMyCorporationsOffices", [], null]]);
  assert.deepEqual(ledgerOf(pilots, OFFICES), [{ same: 1 }, "eve/client/script/ui/services/corporation/officeManager.py:41"]);
  // Two at once that find nothing kept ask once.
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 1054657764826n]);
  assert.deepEqual(await Promise.all([offices(), offices()]), [2, 2]);
  assert.equal(asked.times, 2);
  // A read of the same name on another service is that service's own, each time.
  await pilots.callMethod("someService", "GetMyCorporationsOffices", [], null, FIELDS, handle);
  await pilots.callMethod("someService", "GetMyCorporationsOffices", [], null, FIELDS, handle);
  assert.equal(session.calls.filter((call) => call.service === "someService").length, 2);
  // And another read of the office manager's is asked each time, of the station's own object.
  await pilots.callMethod("officeManager", "GetSomethingElse", [], null, FIELDS, handle);
  await pilots.callMethod("officeManager", "GetSomethingElse", [], null, FIELDS, handle);
  assert.equal(session.boundCalls.filter((call) => call.method === "GetSomethingElse").length, 2);
});

test("the offices kept are forgotten when the pilot's own corporation rents an office or gives one up, and in another corporation", async () => {
  const { session, asked, offices } = await withOffices();
  assert.equal(await offices(), 1);
  const forgets = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([await offices(), await offices(), asked.times], [before + 1, before + 1, before + 1], what);
  };
  const keeps = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([await offices(), asked.times], [before, before], what);
  };
  // officeManager.OnOfficeRentalChange (69): the corporation's offices are let go where the corporation is the
  // session's (72). The server tells it of the station's and of the corporation's, so it comes twice.
  await forgets("its own corporation's office", () => session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 1054657764826n]));
  await forgets("told twice", () => { session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]); session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]); });
  await forgets("the corporation's ID as the wire has a big one", () => session.notify("OnOfficeRentalChange", [BigInt(OWN_CORPORATION), 7]));
  // Another corporation's office in the same station is none of this corporation's.
  await keeps("another corporation's office", () => session.notify("OnOfficeRentalChange", [OWN_CORPORATION + 1, 7]));
  await keeps("a notice that names no corporation", () => { session.notify("OnOfficeRentalChange", []); session.notify("OnOfficeRentalChange", [null, 7]); });
  // Another notice, one that forgets what another service keeps among them, leaves the offices kept.
  await keeps("another notice", () => { session.notify("OnNewCalendarEvent", [OWN_CORPORATION, 7]); session.notify("OnOfficeSomethingElse", [OWN_CORPORATION, 7]); });
  // officeManager.OnSessionChanged (62): in another corporation the offices are another corporation's.
  await forgets("another corporation", async () => { session.attributes.corpid = OWN_CORPORATION + 1; session.change({ corpid: [OWN_CORPORATION, OWN_CORPORATION + 1] }); await settled(); });
  // The notice is now of the corporation the pilot is in.
  await forgets("its new corporation's office", () => session.notify("OnOfficeRentalChange", [OWN_CORPORATION + 1, 7]));
  await keeps("its old corporation's office", () => session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]));
  // Another station, or another alliance, is not another corporation.
  await keeps("another station", async () => { session.attributes.stationid = 60000004; session.change({ stationid: [STATION, 60000004] }); await settled(); });
  await keeps("another alliance", async () => { session.attributes.allianceid = ALLIANCE; session.change({ allianceid: [null, ALLIANCE] }); await settled(); });
});

test("what forgets the offices leaves the calendar's months kept, and an asking with something beside it is sent as it is asked", async () => {
  const { pilots, session, handle, asked, offices } = await withOffices(calendarAnswers());
  const month = async () => (await pilots.callMethod("calendarProxy", "GetEventList", NOVEMBER, null, FIELDS, handle)).result.items[2];
  assert.deepEqual([await offices(), await month()], [1, 1]);
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]);
  assert.deepEqual([await offices(), await month()], [2, 1]);
  // The client asks with nothing. An asking with something beside it is no call of its, and is sent each time, with
  // nothing kept of it and what is kept left as it is.
  assert.deepEqual([await offices([60003760]), await offices([60003760]), await offices([], { all: true }), await offices()], [3, 4, 5, 2]);
  assert.equal(asked.times, 5);
});

test("an answer on its way when an office changes is handed on and not kept, and a refusal keeps nothing", async () => {
  let release = null;
  let refuse = false;
  let times = 0;
  const { pilots, session, handle } = await selected({ corpid: OWN_CORPORATION, answers: { [OFFICES]: () => {
    times += 1;
    if (refuse) throw refusedBy("NotNow");
    const answer = { type: "list", items: [times] };
    // The choosing asks first, and is answered at once. The asking after it is the one held back.
    return times === 2 ? new Promise((resolve) => { release = () => resolve(answer); }) : answer;
  } } }, OFFICE_PAIRS);
  const offices = async () => (await pilots.callMethod("officeManager", "GetMyCorporationsOffices", [], null, FIELDS, handle)).result.items[0];
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]);
  const first = offices();
  await settled();
  // The office changes while that answer is on its way: the answer may be from before it.
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]);
  release();
  assert.deepEqual([await first, await offices(), await offices()], [2, 3, 3]);
  refuse = true;
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]);
  await rejects(offices(), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual([await offices(), await offices(), times], [5, 5, 5]);
});

// ── the offices of the station a pilot is docked in ─────────────────────────

const WITH_OFFICES = "officeManager.GetCorporationsWithOffices";
const FREE_OFFICES = "officeManager.GetEmptyOfficeCount";
const STATION_OFFICE_PAIRS = { allowed: new Set([OFFICES, WITH_OFFICES, FREE_OFFICES, "station.GetGuests"]) };
const OFFICE_MANAGER_SOURCE = "eve/client/script/ui/services/corporation/officeManager.py";
/** A docked pilot whose station's office object answers the corporations with offices, with the count of times it was asked, and eight offices free. */
async function inAStationWithOffices(sessionOptions = {}) {
  const asked = { corporations: 0, free: 0 };
  const chosen = await selected({ corpid: OWN_CORPORATION, ...sessionOptions, answers: {
    "bound:GetCorporationsWithOffices": () => { asked.corporations += 1; return { type: "list", items: [1000035, asked.corporations] }; },
    "bound:GetEmptyOfficeCount": () => { asked.free += 1; return 8; },
    [OFFICES]: () => ({ type: "list", items: [] }),
  } }, STATION_OFFICE_PAIRS);
  const ask = async (method, args = [], kwargs = null) => (await chosen.pilots.callMethod("officeManager", method, args, kwargs, FIELDS, chosen.handle)).result;
  const corporations = async () => (await ask("GetCorporationsWithOffices")).items[1];
  /** The binds of the station's office object, and the calls made on what they bound. */
  const binds = () => chosen.session.binds.filter((bind) => bind.service === "officeManager").map((bind) => bind.params);
  const onObjects = () => chosen.session.boundCalls.filter((call) => /Office/.test(call.method)).map((call) => [call.objectID, call.method, call.args, call.kwargs]);
  return { ...chosen, asked, ask, corporations, binds, onObjects };
}

test("the corporations with offices in a station are asked of the station's own object, bound by the station, and kept", async () => {
  const { pilots, session, asked, ask, corporations, binds, onObjects } = await inAStationWithOffices();
  // officeManager.offices (officeManager.py 34): Moniker('officeManager', stationID), and asked while there is none.
  assert.deepEqual([await corporations(), await corporations(), await corporations()], [1, 1, 1]);
  assert.deepEqual(binds(), [STATION]);
  const [[object]] = onObjects();
  assert.deepEqual(onObjects(), [[object, "GetCorporationsWithOffices", [], null]]);
  // The first call rode the bind.
  assert.equal(session.carried.at(-1), "GetCorporationsWithOffices");
  assert.deepEqual(ledgerOf(pilots, WITH_OFFICES), [{ reshaped: 1 }, `${OFFICE_MANAGER_SOURCE}:34`]);
  // The count of offices free is asked each time, on the same object (officeManager.py 136).
  assert.deepEqual([await ask("GetEmptyOfficeCount"), await ask("GetEmptyOfficeCount"), asked.free], [8, 8, 2]);
  assert.deepEqual([binds(), onObjects().slice(1)], [[STATION], [[object, "GetEmptyOfficeCount", [], null], [object, "GetEmptyOfficeCount", [], null]]]);
  assert.deepEqual(ledgerOf(pilots, FREE_OFFICES), [{ reshaped: 2 }, `${OFFICE_MANAGER_SOURCE}:136`]);
  // The corporation's own offices are asked of the service by its name all the same (officeManager.py 41).
  await ask("GetMyCorporationsOffices");
  assert.deepEqual([session.calls.filter((call) => call.service === "officeManager").map((call) => call.method), binds()], [["GetMyCorporationsOffices"], [STATION]]);
  // Two at once that find nothing kept ask once.
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION + 5, 7]);
  assert.deepEqual([await Promise.all([corporations(), corporations()]), asked.corporations], [[2, 2], 2]);
});

test("the station's corporations kept are let go at any office rented or given up there, and out of the station", async () => {
  const { session, asked, corporations, binds } = await inAStationWithOffices();
  assert.equal(await corporations(), 1);
  const forgets = async (what, change) => {
    const before = asked.corporations;
    await change();
    assert.deepEqual([await corporations(), await corporations(), asked.corporations], [before + 1, before + 1, before + 1], what);
  };
  const keeps = async (what, change) => {
    const before = asked.corporations;
    await change();
    assert.deepEqual([await corporations(), asked.corporations], [before, before], what);
  };
  // officeManager.OnOfficeRentalChange (71): the station's offices are let go whoever's the office is.
  await forgets("another corporation's office", () => session.notify("OnOfficeRentalChange", [OWN_CORPORATION + 5, 7]));
  await forgets("its own corporation's office", () => session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]));
  await keeps("another notice", () => { session.notify("OnOfficeSomethingElse", [OWN_CORPORATION, 7]); session.notify("OnNewCalendarEvent", [1]); });
  // Another corporation is not another station.
  await keeps("another corporation", async () => { session.attributes.corpid = OWN_CORPORATION + 1; session.change({ corpid: [OWN_CORPORATION, OWN_CORPORATION + 1] }); await settled(); });
  assert.deepEqual(binds(), [STATION]);
  // officeManager.DoSessionChanging and OnSessionChanged (58, 66): another station, another moniker and another list.
  await forgets("another station", async () => { session.attributes.stationid = 60000004; session.change({ stationid: [STATION, 60000004] }); await settled(); });
  assert.deepEqual(binds(), [STATION, 60000004]);
  // Docked in a structure, the moniker is the structure's (48: session.stationid or session.structureid).
  await forgets("a structure", async () => {
    Object.assign(session.attributes, { stationid: null, structureid: 1052851966475n });
    session.change({ stationid: [60000004, null], structureid: [null, 1052851966475n] });
    await settled();
  });
  assert.deepEqual(binds(), [STATION, 60000004, 1052851966475]);
  // From one structure to another the session's station does not change, and the offices are another's all the same.
  await forgets("another structure", async () => {
    session.attributes.structureid = 1052851966476n;
    session.change({ structureid: [1052851966475n, 1052851966476n] });
    await settled();
  });
  assert.deepEqual(binds(), [STATION, 60000004, 1052851966475, 1052851966476]);
});

test("in space the station's office object is not the client's to ask, and an asking with something beside it is sent each time", async () => {
  const { pilots, session, asked, ask, corporations, binds } = await inAStationWithOffices();
  // With something beside it the asking is no call of the client's: sent on the object each time, and nothing kept of it.
  await ask("GetCorporationsWithOffices", [STATION]);
  await ask("GetCorporationsWithOffices", [STATION]);
  assert.deepEqual([asked.corporations, await corporations(), await corporations(), asked.corporations], [2, 3, 3, 3]);
  assert.deepEqual(ledgerOf(pilots, WITH_OFFICES)[0], { differs: 2, reshaped: 1 });
  // And so is one with a keyword beside it.
  await ask("GetCorporationsWithOffices", [], { all: true });
  await ask("GetCorporationsWithOffices", [], { all: true });
  assert.deepEqual([asked.corporations, await corporations()], [5, 3]);
  assert.deepEqual(ledgerOf(pilots, WITH_OFFICES)[0], { differs: 4, reshaped: 1 });
  // Undocked: the client's office manager has no station, and asks nothing (33). What is asked all the same goes by the service's name.
  session.attributes.stationid = null;
  session.change({ stationid: [STATION, null] });
  await settled();
  await ask("GetCorporationsWithOffices");
  await ask("GetCorporationsWithOffices");
  assert.deepEqual([binds(), session.calls.filter((call) => call.method === "GetCorporationsWithOffices").length], [[STATION], 2]);
  assert.equal(ledgerOf(pilots, WITH_OFFICES)[0]["web-only"], 2);
});

// ── an office rented and given up ────────────────────────────────────────────

const RENTING_PAIRS = { allowed: new Set([OFFICES, WITH_OFFICES, FREE_OFFICES, "officeManager.GetPriceQuote", "officeManager.RentOffice", "officeManager.UnrentOffice", "officeManager.PrimeOfficeItem", "officeManager.HasCorpImpoundedItems", "station.GetGuests"]) };
/**
 * A docked pilot of a player's corporation whose station's office object quotes 10,000 (or the price it is given,
 * as the wire's decoder hands it on) and counts what it is asked.
 */
async function atTheOffices(sessionOptions = {}, price = 10000, rented = null) {
  const asked = { primed: 0, impounded: 0 };
  const chosen = await selected({ corpid: OWN_CORPORATION, ...sessionOptions, answers: {
    "bound:GetPriceQuote": () => price,
    "bound:RentOffice": () => rented,
    "bound:UnrentOffice": () => null,
    "bound:PrimeOfficeItem": () => { asked.primed += 1; return null; },
    "bound:HasCorpImpoundedItems": () => { asked.impounded += 1; return false; },
    "bound:GetCorporationsWithOffices": () => ({ type: "list", items: [] }),
    [OFFICES]: () => ({ type: "list", items: [] }),
  } }, RENTING_PAIRS);
  const ask = async (method, args = [], kwargs = null) => (await chosen.pilots.callMethod("officeManager", method, args, kwargs, FIELDS, chosen.handle)).result;
  const onObjects = () => chosen.session.boundCalls.filter((call) => /Office|Quote|Impounded/.test(call.method)).map((call) => [call.objectID, call.method, call.args, call.kwargs]);
  const binds = () => chosen.session.binds.filter((bind) => bind.service === "officeManager").map((bind) => bind.params);
  return { ...chosen, asked, ask, onObjects, binds };
}

test("an office's price, its renting and its giving up are asked of the station's own object, as the client sends them", async () => {
  const { pilots, session, ask, onObjects, binds } = await atTheOffices();
  assert.equal(await ask("GetPriceQuote", [OWN_CORPORATION]), 10000);
  assert.equal(await ask("RentOffice", [10000]), null);
  assert.equal(await ask("UnrentOffice"), null);
  const [[object]] = onObjects();
  // One Moniker for the station, bound by the first call, and every call on what it bound.
  assert.deepEqual(binds(), [STATION]);
  assert.deepEqual(onObjects(), [[object, "GetPriceQuote", [OWN_CORPORATION], null], [object, "RentOffice", [10000], null], [object, "UnrentOffice", [], null]]);
  // By the service's name, the corporation's own offices at the choosing and nothing else.
  assert.deepEqual(session.calls.filter((call) => call.service === "officeManager").map((call) => call.method), ["GetMyCorporationsOffices"]);
  assert.deepEqual([ledgerOf(pilots, "officeManager.GetPriceQuote"), ledgerOf(pilots, "officeManager.RentOffice"), ledgerOf(pilots, "officeManager.UnrentOffice")], [
    [{ reshaped: 1 }, `${OFFICE_MANAGER_SOURCE}:114`], [{ reshaped: 1 }, `${OFFICE_MANAGER_SOURCE}:117`], [{ reshaped: 1 }, `${OFFICE_MANAGER_SOURCE}:122`],
  ]);
  // A price asked for another corporation is no call of the client's, and is sent as it is asked.
  await ask("GetPriceQuote", [OWN_CORPORATION + 1]);
  assert.deepEqual([onObjects().at(-1), ledgerOf(pilots, "officeManager.GetPriceQuote")[0]], [[object, "GetPriceQuote", [OWN_CORPORATION + 1], null], { differs: 1, reshaped: 1 }]);
});

test("an office's price the station answers as a long is handed the page a long, and goes back the long it came", async () => {
  // Tranquility: GetPriceQuote(98838096) answered the long 100113, and RentOffice was sent that long back. This
  // server answers a long too, and the decoder hands a long on as a bigint.
  const { pilots, ask, onObjects } = await atTheOffices({}, 100113n, 7n);
  const quoted = await ask("GetPriceQuote", [OWN_CORPORATION]);
  assert.deepEqual(quoted, { type: "long", value: "100113" });
  // What the page hands back is what it was handed (web/src/bridge/officeWrites.ts, rentOffice). And a long that
  // another call answers (the station's rent answers None; this one is made to answer a long) is a number for
  // the page, as an item's ID is: only what is handed back keeps its form.
  assert.equal(await ask("RentOffice", [quoted]), 7);
  const [, [, method, args, kwargs]] = onObjects();
  assert.deepEqual([method, args, kwargs], ["RentOffice", [{ type: "long", value: "100113" }], null]);
  // On the wire that is a Python long of the client's (blue's 0x2f), where a number the page made is an int.
  const { encodeClient, long } = require("../src/gamePort/clientMarshal");
  assert.equal(encodeClient(args).toString("hex"), encodeClient([long(100113n)]).toString("hex"));
  assert.match(encodeClient(args).toString("hex"), /2f03118701$/);
  assert.notEqual(encodeClient(args).toString("hex"), encodeClient([100113]).toString("hex"));
  assert.deepEqual([ledgerOf(pilots, "officeManager.GetPriceQuote"), ledgerOf(pilots, "officeManager.RentOffice")], [
    [{ reshaped: 1 }, `${OFFICE_MANAGER_SOURCE}:114`], [{ reshaped: 1 }, `${OFFICE_MANAGER_SOURCE}:117`],
  ]);
});

test("the office's item is primed once for a station's Moniker, and the impound is asked each time", async () => {
  const { session, asked, ask, binds } = await atTheOffices();
  // officeManager.GetCorpOfficeAtLocation (106): PrimeOfficeItem once for a Moniker (isPrimed), whatever is rented or given up since.
  await ask("PrimeOfficeItem");
  await ask("PrimeOfficeItem");
  session.notify("OnOfficeRentalChange", [OWN_CORPORATION, 7]);
  await ask("PrimeOfficeItem");
  assert.equal(asked.primed, 1);
  // officeManager.HasCorpImpoundedItemsAtStation (143): asked of the station each time.
  await ask("HasCorpImpoundedItems");
  await ask("HasCorpImpoundedItems");
  assert.equal(asked.impounded, 2);
  // Another station is another Moniker, not primed yet.
  session.attributes.stationid = 60000004;
  session.change({ stationid: [STATION, 60000004] });
  await settled();
  await ask("PrimeOfficeItem");
  await ask("PrimeOfficeItem");
  assert.deepEqual([asked.primed, binds()], [2, [STATION, 60000004]]);
  // With something beside it, it is no call of the client's: sent each time.
  await ask("PrimeOfficeItem", [1]);
  await ask("PrimeOfficeItem", [1]);
  await ask("PrimeOfficeItem", [], { all: true });
  await ask("PrimeOfficeItem", [], { all: true });
  assert.equal(asked.primed, 6);
  // Out of the station there is no Moniker to prime: what is asked all the same goes by the service's name, each time.
  session.attributes.stationid = null;
  session.change({ stationid: [60000004, null] });
  await settled();
  await ask("PrimeOfficeItem");
  await ask("PrimeOfficeItem");
  assert.deepEqual([asked.primed, binds(), session.calls.filter((call) => call.method === "PrimeOfficeItem").length], [6, [STATION, 60000004], 2]);
});

test("the roles a pilot's session has in its corporation are said with its flight's status, as the session has them", async () => {
  const { pilots, session, handle } = await atTheOffices();
  const roles = async () => (await pilots.readFlightStatus(handle, FIELDS)).flight.corpRole;
  // The server's session change for a character chosen names none here: no role is no role.
  assert.equal(await roles(), "0");
  // session.corprole, a 64-bit mask: as its digits, which no number of the page's could hold.
  session.attributes.corprole = 9223369906550996879n;
  session.change({ corprole: [0n, 9223369906550996879n] });
  await settled();
  assert.equal(await roles(), "9223369906550996879");
  session.attributes.corprole = 562949953421313;
  assert.equal(await roles(), "562949953421313");
});

// ── the lobby's reads, as a pilot is chosen docked ────────────────────────────
//
// A retail client docked in a station has its lobby up from the first. The server's log of one logging in docked
// has, with nothing opened: officeManager.GetMyCorporationsOffices, stationSvc.GetStationItemBits,
// station.GetGuests and map.GetStationInfo, each once. The log of one logging in in space has none of the four.

const LOBBY_READS = ["officeManager.GetMyCorporationsOffices", "stationSvc.GetStationItemBits", "station.GetGuests", "map.GetStationInfo"];
const LOBBY_PAIRS = { allowed: new Set(LOBBY_READS) };
/** Answers for the lobby's four, each counting how often it was asked. */
function lobbyAnswers(asked, more = {}) {
  const counted = (pair, answer) => [pair, () => { asked[pair] = (asked[pair] || 0) + 1; return answer(); }];
  return Object.fromEntries([
    counted("officeManager.GetMyCorporationsOffices", () => ({ type: "list", items: [] })),
    counted("stationSvc.GetStationItemBits", () => [1000035, STATION, 14, 52678]),
    counted("station.GetGuests", () => ({ type: "list", items: [aGuest(PILOT)] })),
    counted("map.GetStationInfo", () => "stations"),
    ...Object.entries(more),
  ]);
}
const lobbyCalls = (session) => session.calls.map((call) => `${call.service}.${call.method}`).filter((pair) => LOBBY_READS.includes(pair));

test("a pilot chosen in a station has the lobby's four reads asked, each once and as the client sends it, and kept", async () => {
  const asked = {};
  const { pilots, session, handle } = await selected({ answers: lobbyAnswers(asked) }, LOBBY_PAIRS);
  // The corporation's offices first, then the station's own item and its guests, then the map's stations.
  assert.deepEqual(lobbyCalls(session), LOBBY_READS);
  for (const call of session.calls.filter((each) => LOBBY_READS.includes(`${each.service}.${each.method}`))) assert.deepEqual([call.args, call.kwargs], [[], null], call.method);
  assert.deepEqual(LOBBY_READS.map((pair) => ledgerOf(pilots, pair)[0]), Array(4).fill({ same: 1 }));
  // What the page reads of the first three after is what was answered then, with nothing asked.
  const read = async (pair) => (await pilots.callMethod(...pair.split("."), [], null, FIELDS, handle)).result;
  assert.deepEqual((await read("station.GetGuests")).items, [aGuest(PILOT)]);
  assert.deepEqual(await read("stationSvc.GetStationItemBits"), [1000035, STATION, 14, 52678]);
  assert.deepEqual((await read("officeManager.GetMyCorporationsOffices")).items, []);
  assert.deepEqual([asked["station.GetGuests"], asked["stationSvc.GetStationItemBits"], asked["officeManager.GetMyCorporationsOffices"], lobbyCalls(session).length], [1, 1, 1, 4]);
});

test("a pilot chosen in space is asked none of the lobby's reads", async () => {
  const asked = {};
  const built = build({ ...IN_SPACE, answers: lobbyAnswers(asked) }, { ...handTicked().options, ...LOBBY_PAIRS });
  await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.deepEqual([lobbyCalls(built.session), asked], [[], {}]);
});

test("each of the lobby's reads fails for itself, and the choosing does not fail with it", async () => {
  for (const failing of LOBBY_READS) {
    const asked = {};
    const { session, outcome } = await selected({ answers: lobbyAnswers(asked, { [failing]: () => { throw refusedBy("NotNow"); } }) }, LOBBY_PAIRS);
    assert.equal(typeof outcome.bridgeSessionID, "string", failing);
    // The other three were asked all the same, and in their order.
    assert.deepEqual(lobbyCalls(session), LOBBY_READS, failing);
  }
});

test("a pilot that docks has the station's item and its guests asked, and not what the client has already", async () => {
  const asked = {};
  const { session } = await selected({ answers: lobbyAnswers(asked) }, LOBBY_PAIRS);
  // Undocked, then docked in another station (base.py: the item is not this station's, and the guests were let go).
  session.attributes.stationid = null;
  session.change({ stationid: [STATION, null] });
  await settled();
  assert.equal(lobbyCalls(session).length, 4);
  // An office of its corporation changes meanwhile: the offices kept are let go, and docking is no asking for them.
  session.notify("OnOfficeRentalChange", [1000044, 7]);
  session.attributes.stationid = 60000004;
  session.change({ stationid: [null, 60000004] });
  await settled();
  await settled();
  assert.deepEqual(lobbyCalls(session).slice(4), ["stationSvc.GetStationItemBits", "station.GetGuests"]);
  // The corporation's offices and the map's stations are kept across stations: neither is asked again.
  assert.deepEqual([asked["officeManager.GetMyCorporationsOffices"], asked["map.GetStationInfo"]], [1, 1]);
  // A change that is not an arrival in a station asks nothing: another corporation, another ship.
  session.attributes.shipid = SHIP + 1;
  session.change({ shipid: [SHIP, SHIP + 1] });
  await settled();
  assert.equal(lobbyCalls(session).length, 6);
});

// ── crimewatch, as the client's crimewatch service asks it ───────────────────
//
// crimewatchSvc.py. ProcessSessionChange (94): with 'locationid' or 'charid' in the change, GetClientStates, for
// the combat timers, the engagements and who is flagged. OnSessionChanged (116): in space, with 'solarsystemid'
// or 'shipid' in the change, GetClientStates again, for the safety level. GetMySecurityStatus (590): asked while
// there is none, and from then on what OnSecurityStatusUpdate says. Each on a Moniker made for the call. The
// server's log of a retail client logging in docked has the states once and the status once; of one logging in
// in space, the states twice and the status once.

/** Crimewatch that answers its client states with the count of times it was asked, and a security status. */
function crimewatchAnswers(asked = { states: 0, status: 0 }) {
  return { asked, answers: {
    "bound:GetClientStates": () => { asked.states += 1; return { type: "list", items: ["states", asked.states] }; },
    "bound:GetMySecurityStatus": () => { asked.status += 1; return 0.5; },
  } };
}
const carriedByCrimewatch = (session) => session.crimewatch.map((made) => made.method);

test("a character chosen in a station has crimewatch asked its states once and its security status once, and both are kept", async () => {
  const { asked, answers } = crimewatchAnswers();
  const { pilots, session, handle } = await selected({ answers }, CRIME_PAIRS);
  assert.deepEqual([carriedByCrimewatch(session), asked], [["GetClientStates", "GetMySecurityStatus"], { states: 1, status: 1 }]);
  assert.deepEqual([ledgerOf(pilots, "crimewatch.GetClientStates")[0], ledgerOf(pilots, "crimewatch.GetMySecurityStatus")[0]], [{ same: 1 }, { same: 1 }]);
  // What is read of either after is what was answered then, with nothing asked and nothing bound.
  const states = async () => (await pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle)).result.items[1];
  const status = async () => (await pilots.callMethod("crimewatch", "GetMySecurityStatus", [], null, FIELDS, handle)).result;
  assert.deepEqual([await states(), await states(), await status(), await status(), asked, carriedByCrimewatch(session).length], [1, 1, 0.5, 0.5, { states: 1, status: 1 }, 2]);
});

test("a character chosen in space has crimewatch asked its states twice, for its timers and for its safety level", async () => {
  const { asked, answers } = crimewatchAnswers();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, ...answers } }, { ...handTicked().options, ...CRIME_PAIRS });
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  assert.deepEqual([carriedByCrimewatch(built.session), asked], [["GetClientStates", "GetClientStates", "GetMySecurityStatus"], { states: 2, status: 1 }]);
  // The later of the two is what is kept.
  assert.equal((await built.pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, outcome.bridgeSessionID)).result.items[1], 2);
});

test("crimewatch's states are asked again as the client asks: at a change of place, and in space at a change of system or ship", async () => {
  const { asked, answers } = crimewatchAnswers();
  const { session } = await selected({ answers }, CRIME_PAIRS);
  const after = async (changes, attributes = {}) => {
    Object.assign(session.attributes, attributes);
    session.change(changes);
    await settled();
    await settled();
    return asked.states;
  };
  // Docked: another corporation or another ship is no change of place.
  assert.equal(await after({ corpid: [1000044, 98000001] }, { corpid: 98000001 }), 1);
  assert.equal(await after({ shipid: [SHIP, SHIP + 1] }, { shipid: SHIP + 1 }), 1);
  // Undocking: the place changes (ProcessSessionChange), and the pilot is in space in another system than none (OnSessionChanged).
  assert.equal(await after({ stationid: [STATION, null], locationid: [STATION, SYSTEM], solarsystemid: [null, SYSTEM] }, { stationid: null, locationid: SYSTEM, solarsystemid: SYSTEM }), 3);
  assert.deepEqual(session.crimewatch.at(-1).params, [SYSTEM, 5]);
  // In space, another ship: once, for the safety level.
  assert.equal(await after({ shipid: [SHIP + 1, SHIP + 2] }, { shipid: SHIP + 2 }), 4);
  // Docking: the place changes, and the pilot is not in space.
  assert.equal(await after({ stationid: [null, STATION], locationid: [SYSTEM, STATION], solarsystemid: [SYSTEM, null] }, { stationid: STATION, locationid: STATION, solarsystemid: null }), 5);
  // The security status was asked once, at the choosing, and never again.
  assert.equal(asked.status, 1);
});

// ── the clone's grade ────────────────────────────────────────────────────────
//
// gameui.OnSessionChanged (449): an account come onto the session has its clone grade asked,
// sm.RemoteSvc('subscriptionMgr').GetCloneGrade(), and the client's clone grade service keeps it
// (clone_grade_svc.py 125). OnSubscriptionChangedServer(new_state) is the grade from then on (243). In this
// server's log of a retail client's login it is the call before the character selection's first.

const GRADE_PAIRS = { allowed: new Set(["subscriptionMgr.GetCloneGrade"]) };

test("an account logged in has its clone's grade asked once, by name and with nothing, before the character selection, and it is kept", async () => {
  const { pilots, session, handle } = await selected({ answers: { "subscriptionMgr.GetCloneGrade": 0 } }, GRADE_PAIRS);
  // Before the first of the selection's calls, and once.
  assert.deepEqual(session.gradeAsks, [{ args: [], kwargs: null, before: 0 }]);
  assert.deepEqual(ledgerOf(pilots, "subscriptionMgr.GetCloneGrade"), [{ same: 1 }, "omega/client/clone_grade_svc.py:125"]);
  // What is read of it after is what was answered then, with nothing asked.
  const grade = async () => (await pilots.callMethod("subscriptionMgr", "GetCloneGrade", [], null, FIELDS, handle)).result;
  assert.deepEqual([await grade(), await grade(), session.gradeAsks.length], [0, 0, 1]);
  // clone_grade_svc.OnSubscriptionChangedServer(new_state): what it says is the grade from then on.
  session.notify("OnSubscriptionChangedServer", [1]);
  assert.deepEqual([await grade(), session.gradeAsks.length], [1, 1]);
  session.notify("OnSubscriptionChangedServer", [0]);
  assert.deepEqual([await grade(), session.gradeAsks.length], [0, 1]);
  // A notice that says no number leaves it as it was, and so does another notice.
  session.notify("OnSubscriptionChangedServer", []);
  session.notify("OnSubscriptionChangedServer", ["1"]);
  session.notify("OnSubscriptionChangedServer", [null, 1]);
  session.notify("OnSecurityStatusUpdate", [1]);
  assert.deepEqual([await grade(), session.gradeAsks.length], [0, 1]);
  // With something beside it the read is no call of the client's: it is sent each time, and what is kept stays.
  await pilots.callMethod("subscriptionMgr", "GetCloneGrade", [1], null, FIELDS, handle);
  await pilots.callMethod("subscriptionMgr", "GetCloneGrade", [], { fresh: true }, FIELDS, handle);
  assert.deepEqual([session.gradeAsks.slice(1).map((asked) => [asked.args, asked.kwargs]), await grade(), session.gradeAsks.length], [[[[1], null], [[], { fresh: true }]], 0, 3]);
});

test("a grade that could not be read at login does not fail the choosing, and is asked for when it is wanted", async () => {
  let refuse = true;
  const answers = { "subscriptionMgr.GetCloneGrade": () => { if (refuse) throw refusedBy("NotNow"); return 1; } };
  const { pilots, session, handle, outcome } = await selected({ answers }, GRADE_PAIRS);
  assert.deepEqual([typeof outcome.bridgeSessionID, session.gradeAsks.length], ["string", 1]);
  // Still refused: the read fails for who asked, and nothing is kept of it.
  await assert.rejects(pilots.callMethod("subscriptionMgr", "GetCloneGrade", [], null, FIELDS, handle));
  refuse = false;
  const grade = async () => (await pilots.callMethod("subscriptionMgr", "GetCloneGrade", [], null, FIELDS, handle)).result;
  assert.deepEqual([await grade(), await grade(), session.gradeAsks.length], [1, 1, 3]);
  // A server that answers nothing for the grade has answered: nothing is kept, and it is not asked again.
  const none = await selected({ answers: { "subscriptionMgr.GetCloneGrade": null } }, GRADE_PAIRS);
  const read = async () => (await none.pilots.callMethod("subscriptionMgr", "GetCloneGrade", [], null, FIELDS, none.handle)).result;
  assert.deepEqual([await read(), await read(), none.session.gradeAsks.length], [null, null, 1]);
  // The login asks it whatever the page may ask: where the pair is not one the page may call, the page's read is refused.
  const closed = await selected({ answers: { "subscriptionMgr.GetCloneGrade": 0 } }, { allowed: new Set(["crimewatch.GetClientStates"]) });
  await rejects(closed.pilots.callMethod("subscriptionMgr", "GetCloneGrade", [], null, FIELDS, closed.handle), "CALL_NOT_ALLOWED");
  assert.equal(closed.session.gradeAsks.length, 1);
});

/** A Python set and a dict as the wire has them, and as the bridge hands them on. */
const aWireSet = (...items) => ({ type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items }]], list: [], dict: [] });
const aWireDict = (...entries) => ({ type: "dict", entries });
const IDLE_TIMERS = [[100, null], [200, null], [400, null], [300, null], [500, null]];

test("the server's word of a timer, of who is flagged or of an engagement is worked into the states kept, and crimewatch is asked nothing", async () => {
  let asked = 0;
  const answers = { "bound:GetClientStates": () => { asked += 1; return [IDLE_TIMERS, aWireDict(), [aWireSet(), aWireSet()], 2]; }, "bound:GetMySecurityStatus": 0.5 };
  const { pilots, session, handle } = await selected({ answers }, CRIME_PAIRS);
  const states = async () => (await pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle)).result;
  const timers = (changed) => IDLE_TIMERS.map((timer, place) => changed[place] ?? timer);
  // crimewatchSvc.OnNpcTimerUpdate(state, expiryTime), 234: that timer, and no other.
  session.notify("OnNpcTimerUpdate", [402, 5000n]);
  assert.deepEqual([await states(), await states(), asked], [[timers({ 2: [402, 5000] }), aWireDict(), [aWireSet(), aWireSet()], 2], [timers({ 2: [402, 5000] }), aWireDict(), [aWireSet(), aWireSet()], 2], 1]);
  session.notify("OnWeaponsTimerUpdate", [101, null]);
  session.notify("OnNpcTimerUpdate", [400, null]);
  assert.deepEqual([(await states())[0], asked], [timers({ 0: [101, null] }), 1]);
  // OnSystemCriminalFlagUpdates(newIdles, newSuspects, newCriminals), 252, as this server sends it and as Tranquility does.
  session.notify("OnSystemCriminalFlagUpdates", [[], [PILOT], []]);
  session.notify("OnSystemCriminalFlagUpdates", [aWireSet(), aWireSet(), aWireSet(7)]);
  assert.deepEqual([(await states())[2], asked], [[aWireSet(7), aWireSet(PILOT)], 1]);
  session.notify("OnSystemCriminalFlagUpdates", [[PILOT], [], []]);
  assert.deepEqual([(await states())[2], asked], [[aWireSet(7), aWireSet()], 1]);
  // The engagements, 263 to 288.
  session.notify("OnCrimewatchEngagementCreated", [7, 6000n]);
  session.notify("OnCrimewatchEngagementStopTimeout", [7]);
  session.notify("OnCrimewatchEngagementStartTimeout", [8, 7000n]);
  assert.deepEqual([(await states())[1], asked], [aWireDict([7, -1], [8, 7000]), 1]);
  session.notify("OnCrimewatchEngagementEnded", [7]);
  assert.deepEqual([(await states())[1], asked], [aWireDict([8, 7000]), 1]);
  // Who is disapproved of is no part of the states: the notice changes nothing, and nothing is asked.
  session.notify("OnSystemDisapprovalFlagUpdates", [[], [PILOT]]);
  // Nor does a notice that is none of crimewatch's.
  session.notify("OnSecurityStatusUpdate", [1.5]);
  session.notify("OnItemChange", hangarItemChange());
  assert.deepEqual([await states(), asked], [[timers({ 0: [101, null] }), aWireDict([8, 7000]), [aWireSet(7), aWireSet()], 2], 1]);
  // A notice that cannot be worked in (the client's handler takes two) lets the states go, and the next read asks.
  session.notify("OnWeaponsTimerUpdate", [102]);
  assert.deepEqual([await states(), await states(), asked], [[IDLE_TIMERS, aWireDict(), [aWireSet(), aWireSet()], 2], [IDLE_TIMERS, aWireDict(), [aWireSet(), aWireSet()], 2], 2]);
});

test("a notice that comes while the states are being asked for is worked into the answer once it is in", async () => {
  let release;
  let asked = 0;
  const held = new Promise((resolve) => { release = resolve; });
  const answers = { "bound:GetClientStates": async () => { asked += 1; if (asked === 2) await held; return [IDLE_TIMERS, aWireDict(), [aWireSet(), aWireSet()], 2]; }, "bound:GetMySecurityStatus": 0.5 };
  const { pilots, session, handle } = await selected({ answers }, CRIME_PAIRS);
  const read = () => pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle).then((answer) => answer.result[0][2]);
  // Let go, so that the next read asks; the answer is kept back, and a timer's notice comes meanwhile.
  session.notify("OnNpcTimerUpdate", [402]);
  const asking = read();
  await settled();
  session.notify("OnNpcTimerUpdate", [402, 5000n]);
  release();
  // Who asked is answered as the server answered; what is kept from then on has the notice in it.
  assert.deepEqual([await asking, await read(), asked], [[400, null], [402, 5000], 2]);
});

test("states kept in a form that is not read are let go at the server's word of a timer, a flag or an engagement", async () => {
  const { asked, answers } = crimewatchAnswers();
  const { pilots, session, handle } = await selected({ answers: { ...answers, "bound:SetSafetyLevel": () => 1 } }, CRIME_PAIRS);
  const states = async () => (await pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle)).result.items[1];
  let expected = 1;
  for (const notice of ["OnWeaponsTimerUpdate", "OnPvpTimerUpdate", "OnNpcTimerUpdate", "OnCriminalTimerUpdate", "OnDisapprovalTimerUpdate", "OnSystemCriminalFlagUpdates",
    "OnCrimewatchEngagementCreated", "OnCrimewatchEngagementEnded", "OnCrimewatchEngagementStartTimeout", "OnCrimewatchEngagementStopTimeout"]) {
    session.notify(notice, [100, null]);
    expected += 1;
    assert.deepEqual([await states(), await states(), asked.states], [expected, expected, expected], notice);
  }
  // Another notice leaves them kept, and so does the one of who is disapproved of, which changes nothing they say.
  session.notify("OnSecurityStatusUpdate", [1.5]);
  session.notify("OnItemChange", hangarItemChange());
  session.notify("OnSystemDisapprovalFlagUpdates", [[], [PILOT]]);
  assert.deepEqual([await states(), asked.states], [expected, expected]);
  // crimewatchSvc.SetSafetyLevel lets nothing go: the client keeps the level it set and asks nothing (the next test).
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [1], null, FIELDS, handle);
  assert.deepEqual([await states(), await states(), asked.states], [expected, expected, expected]);
  // With something beside it the read is no call of the client's: sent each time, on a Moniker of its own.
  await pilots.callMethod("crimewatch", "GetClientStates", [1], null, FIELDS, handle);
  await pilots.callMethod("crimewatch", "GetClientStates", [1], null, FIELDS, handle);
  assert.equal(asked.states, expected + 2);
  // And so with a keyword beside it; what is kept is left as it is.
  await pilots.callMethod("crimewatch", "GetClientStates", [], { all: true }, FIELDS, handle);
  await pilots.callMethod("crimewatch", "GetClientStates", [], { all: true }, FIELDS, handle);
  assert.deepEqual([asked.states, await states(), asked.states], [expected + 4, expected, expected + 4]);
});

/** Crimewatch's states in the four places the client reads (crimewatchSvc.py 96), with the safety level given, and a count of the asking. */
function statesOfFour(level) {
  const asked = { states: 0, sets: [] };
  const timers = [[100, null], [200, null], [400, null], [300, null], [500, null]];
  const of = (safetyLevel) => [timers, "engagements", "flagged", safetyLevel];
  const refusing = { now: false };
  const answers = {
    "bound:GetClientStates": () => { asked.states += 1; return of(level); },
    "bound:GetMySecurityStatus": 0.5,
    "bound:SetSafetyLevel": (args) => { if (refusing.now) throw refusedBy("NotNow"); asked.sets.push(args[0]); return args[0]; },
  };
  return { asked, answers, of, refusing };
}

test("a safety level that is none of the client's three is sent as it came, and what was kept is let go: the next reading asks the server", async () => {
  const { asked, answers, of } = statesOfFour(2);
  const { pilots, handle } = await selected({ answers }, CRIME_PAIRS);
  const states = async () => (await pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle)).result;
  assert.deepEqual([await states(), asked.states], [of(2), 1]);
  // Sent as it came, and counted as differing from the client's, which sets one of the three.
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [7], null, FIELDS, handle);
  assert.deepEqual([asked.sets, ledgerOf(pilots, "crimewatch.SetSafetyLevel")[0]], [[7], { differs: 1 }]);
  // Nothing of it is kept as the level: the states are asked for again, and what the server says is the level.
  assert.deepEqual([await states(), await states(), asked.states], [of(2), of(2), 2]);
  // One of the three is kept as before, with nothing asked after it.
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [0], null, FIELDS, handle);
  assert.deepEqual([await states(), asked.states, asked.sets], [of(0), 2, [7, 0]]);
  // A level said with something more beside it is not the client's either.
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [1, 1], null, FIELDS, handle);
  assert.deepEqual([await states(), asked.states], [of(2), 3]);
});

test("a safety level the pilot set is the level the states kept say from then on, and crimewatch is asked nothing after it", async () => {
  const { asked, answers, of, refusing } = statesOfFour(2);
  const { pilots, session, handle } = await selected({ answers }, CRIME_PAIRS);
  const states = async () => (await pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle)).result;
  assert.deepEqual(await states(), of(2));
  // crimewatchSvc.SetSafetyLevel (343 to 345): set at the server, then kept as the level the client has.
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [1], null, FIELDS, handle);
  assert.deepEqual([await states(), await states(), asked], [of(1), of(1), { states: 1, sets: [1] }]);
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [0], null, FIELDS, handle);
  assert.deepEqual([await states(), asked], [of(0), { states: 1, sets: [1, 0] }]);
  // Each was sent on a Moniker of its own, as the choosing's two reads were, and no read was sent after either.
  assert.deepEqual(carriedByCrimewatch(session), ["GetClientStates", "GetMySecurityStatus", "SetSafetyLevel", "SetSafetyLevel"]);
  // A level the server refused is not the level: the client keeps it on the line after the call, which a refusal never reaches.
  refusing.now = true;
  await assert.rejects(pilots.callMethod("crimewatch", "SetSafetyLevel", [2], null, FIELDS, handle));
  assert.deepEqual([await states(), asked], [of(0), { states: 1, sets: [1, 0] }]);
  refusing.now = false;
  // With nothing kept there is nothing to amend: the next read asks, and what the server says then is what is kept.
  // (A timer's notice with no expiry beside its state cannot be worked in, and lets the states go.)
  session.notify("OnWeaponsTimerUpdate", [100]);
  await pilots.callMethod("crimewatch", "SetSafetyLevel", [1], null, FIELDS, handle);
  assert.deepEqual([await states(), await states(), asked], [of(2), of(2), { states: 2, sets: [1, 0, 1] }]);
});

test("states kept in another form than the client's four places say no level, and are left as they are when one is set", async () => {
  for (const kept of [[1, 2, 2], [1, 2, 3, 2, 5], { type: "list", items: [1, 2, 3, 2] }, "states", null]) {
    let asked = 0;
    const { pilots, handle } = await selected({ answers: { "bound:GetClientStates": () => { asked += 1; return kept; }, "bound:GetMySecurityStatus": 0.5, "bound:SetSafetyLevel": 1 } }, CRIME_PAIRS);
    await pilots.callMethod("crimewatch", "SetSafetyLevel", [1], null, FIELDS, handle);
    assert.deepEqual([(await pilots.callMethod("crimewatch", "GetClientStates", [], null, FIELDS, handle)).result, asked], [kept, 1], JSON.stringify(kept));
  }
});

test("the security status is what the server last said of it, and is asked for where none is had", async () => {
  const { asked, answers } = crimewatchAnswers();
  const { pilots, session, handle } = await selected({ answers }, CRIME_PAIRS);
  const status = async () => (await pilots.callMethod("crimewatch", "GetMySecurityStatus", [], null, FIELDS, handle)).result;
  // crimewatchSvc.OnSecurityStatusUpdate(newSecurityStatus): what it says is the status from then on.
  session.notify("OnSecurityStatusUpdate", [-1.25]);
  assert.deepEqual([await status(), await status(), asked.status], [-1.25, -1.25, 1]);
  session.notify("OnSecurityStatusUpdate", [0]);
  assert.deepEqual([await status(), asked.status], [0, 1]);
  // A notice that says no number leaves it as it was.
  session.notify("OnSecurityStatusUpdate", []);
  session.notify("OnSecurityStatusUpdate", ["x"]);
  session.notify("OnSecurityStatusUpdate", [null, 2.5]);
  assert.deepEqual([await status(), asked.status], [0, 1]);
  // A status that could not be read at the choosing is asked for when it is wanted, and then kept.
  let refuse = true;
  const other = { status: 0 };
  const later = await selected({ answers: { "bound:GetMySecurityStatus": () => { other.status += 1; if (refuse) throw refusedBy("NotNow"); return 4.5; } } }, CRIME_PAIRS);
  refuse = false;
  const read = async () => (await later.pilots.callMethod("crimewatch", "GetMySecurityStatus", [], null, FIELDS, later.handle)).result;
  assert.deepEqual([await read(), await read(), other.status], [4.5, 4.5, 2]);
});

test("crimewatch's reads at a choosing fail each for itself, and the choosing does not fail with them", async () => {
  const refusing = await selected({ answers: { "bound:GetClientStates": () => { throw refusedBy("NotNow"); }, "bound:GetMySecurityStatus": 0.5 } }, CRIME_PAIRS);
  assert.deepEqual([typeof refusing.outcome.bridgeSessionID, carriedByCrimewatch(refusing.session)], ["string", ["GetClientStates", "GetMySecurityStatus"]]);
  const other = await selected({ answers: { "bound:GetClientStates": "states", "bound:GetMySecurityStatus": () => { throw refusedBy("NotNow"); } } }, CRIME_PAIRS);
  assert.deepEqual([typeof other.outcome.bridgeSessionID, carriedByCrimewatch(other.session)], ["string", ["GetClientStates", "GetMySecurityStatus"]]);
});

// ── what a client asks once, asked once however many want it together ────────
//
// The page asks the BFF many things at once (on the tab's socket, thirty at a login), and several of them want
// the same thing of the server underneath. A retail client has one godma and one account service: each asks once.

test("godma is primed once for a ship in a place however many want the ship's readings at once", async () => {
  let asking = 0;
  let fails = false;
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => { asking += 1; if (fails) throw new Error("not now"); return shipAllInfo(); } } });
  const asked = () => session.boundCalls.filter((call) => call.method === "GetAllInfo").length;
  // Five at once, of three kinds: one asking, and each has what it wanted.
  const together = await Promise.all([pilots.shipInfo(FIELDS, handle), pilots.shipInfo(FIELDS, handle), pilots.readFlightStatus(handle), pilots.readFlightStatus(handle), pilots.shipInfo(FIELDS, handle)]);
  assert.deepEqual([asked(), asking], [1, 1]);
  assert.deepEqual(together.map((each) => (each.row ? "row" : each.flight ? "flight" : "nothing")), ["row", "row", "flight", "flight", "row"]);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "dogmaIM.GetAllInfo").calls, 1);
  // And none after, while the ship and the place are the same.
  await Promise.all([pilots.shipInfo(FIELDS, handle), pilots.readFlightStatus(handle)]);
  assert.equal(asked(), 1);

  // Another ship: once more, for however many.
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  await Promise.all([pilots.shipInfo(FIELDS, handle), pilots.shipInfo(FIELDS, handle), pilots.readFlightStatus(handle)]);
  assert.equal(asked(), 2);

  // Dogma not answering for a ship: each of those who asked together is told there is nothing, of the one asking;
  // and it is asked again when next wanted, since nothing was primed.
  session.attributes.shipid = 555;
  session.change({ shipid: [77, 555] });
  fails = true;
  const nothing = await Promise.all([pilots.shipInfo(FIELDS, handle), pilots.shipInfo(FIELDS, handle), pilots.shipInfo(FIELDS, handle)]);
  assert.deepEqual(nothing, Array.from({ length: 3 }, () => ({ shipID: 555, row: null, online: [] })));
  assert.equal(asked(), 3);
  fails = false;
  assert.ok((await pilots.shipInfo(FIELDS, handle)).row === null || asked() === 4);
  assert.equal(asked(), 4);
});

test("a ship that changes while godma is being primed is primed for itself, and those who asked of each wait for their own", async () => {
  const waiting = [];
  const { pilots, session, handle } = await selected({ answers: { "bound:GetAllInfo": () => new Promise((resolve) => waiting.push(() => resolve(shipAllInfo()))) } });
  const asked = () => session.boundCalls.filter((call) => call.method === "GetAllInfo").length;
  /** Waits, for a bounded while, until this many askings are out. */
  const out = async (count) => {
    for (let turn = 0; turn < 500 && waiting.length < count; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    return waiting.length;
  };
  const first = [pilots.shipInfo(FIELDS, handle), pilots.shipInfo(FIELDS, handle)];
  assert.equal(await out(1), 1);
  // The pilot is in another ship before the first asking is answered: what is out is of the old one.
  session.attributes.shipid = 77;
  session.change({ shipid: [SHIP, 77] });
  const second = [pilots.shipInfo(FIELDS, handle), pilots.shipInfo(FIELDS, handle)];
  // The old ship's is answered; the new ship's goes out then, once for the two that want it.
  waiting[0]();
  assert.equal(await out(2), 2);
  // One more wants the new ship's while its priming is out, the old one's having just ended: it waits for the same.
  const third = pilots.shipInfo(FIELDS, handle);
  await new Promise((resolve) => setImmediate(resolve));
  waiting[1]();
  await Promise.all([...first, ...second, third]);
  assert.equal(asked(), 2);
  // Primed for the ship the pilot is in now: nothing more is asked.
  await pilots.shipInfo(FIELDS, handle);
  assert.equal(asked(), 2);
});

test("the names of a wallet entry's kinds are asked of the account service once, however many want them and however many at once", async () => {
  const pairs = { allowed: new Set(["account.GetEntryTypes", "account.GetCashBalance"]) };
  let fails = false;
  const { pilots, session, handle } = await selected({ answers: {
    "account.GetEntryTypes": () => { if (fails) throw sessionError("CALL_TIMEOUT", "account.GetEntryTypes got no answer"); return { type: "list", items: [["a kind"]] }; },
    "account.GetCashBalance": 12,
  } }, pairs);
  const asked = (method) => session.calls.filter((call) => call.service === "account" && call.method === method).length;
  const ask = (method, args = []) => pilots.callMethod("account", method, args, null, WHOSE, handle);
  const three = await Promise.all([ask("GetEntryTypes"), ask("GetEntryTypes"), ask("GetEntryTypes")]);
  assert.equal(asked("GetEntryTypes"), 1);
  assert.deepEqual(three.map((each) => each.result), Array.from({ length: 3 }, () => ({ type: "list", items: [["a kind"]] })));
  await ask("GetEntryTypes");
  assert.equal(asked("GetEntryTypes"), 1);
  assert.equal(pilots.callLedger().find((row) => row.pair === "account.GetEntryTypes").calls, 1);
  // What the service does not keep is asked each time.
  await Promise.all([ask("GetCashBalance", [0]), ask("GetCashBalance", [0])]);
  assert.equal(asked("GetCashBalance"), 2);

  // An asking that fails is kept as nothing: each who asked is told, and the next asks again.
  const other = await selected({ answers: { "account.GetEntryTypes": () => { if (fails) throw sessionError("CALL_TIMEOUT", "account.GetEntryTypes got no answer"); return { type: "list", items: [] }; } } }, pairs);
  fails = true;
  const failed = await Promise.allSettled([other.pilots.callMethod("account", "GetEntryTypes", [], null, WHOSE, other.handle), other.pilots.callMethod("account", "GetEntryTypes", [], null, WHOSE, other.handle)]);
  assert.deepEqual(failed.map((each) => each.status), ["rejected", "rejected"]);
  fails = false;
  assert.deepEqual((await other.pilots.callMethod("account", "GetEntryTypes", [], null, WHOSE, other.handle)).result, { type: "list", items: [] });
});

test("where godma cannot be primed again, the snapshot is still given and the ship's readings say unknown: never the ones from before", async () => {
  const hand = handTicked();
  let fails = false;
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetAllInfo": () => { if (fails) throw new Error("not now"); return shipAllInfo(50, SYSTEM); } } },
    { ...hand.options, now: () => DOGMA_T_MS, effectCategory: () => null });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const asked = () => built.session.boundCalls.filter((call) => call.method === "GetAllInfo").length;
  const ship = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship;
  const primed = await ship();
  assert.ok(Math.abs(primed.capacitorRatio - 0.4) < 1e-12);
  assert.equal(primed.shieldCapacity, 175);
  // The server says the ship anew (the same one), and dogma does not answer for it: three ask at once, of one asking.
  built.session.change({ shipid: [SHIP, SHIP] });
  fails = true;
  const unknown = await Promise.all([ship(), ship(), ship()]);
  assert.equal(asked(), 2);
  for (const each of unknown) assert.deepEqual([each.capacitorRatio, each.shieldCapacity, each.armorCapacity, each.hullCapacity], [null, null, null, null]);
  // Answered when next wanted: the readings are back.
  fails = false;
  assert.equal((await ship()).shieldCapacity, 175);
  assert.equal(asked(), 3);
  assert.deepEqual(hand.errors, []);
});

// ── the standings' two lists, asked for by name ──────────────────────────────
//
// The page shows the standings by asking for them itself (web/src/bridge/standingsReads.ts). The client's panel
// reads its standings service, which asked when the character was chosen and does not ask again.

test("the NPCs' standings, the character's and its corporation's, asked for by name, are answered from what is kept: nothing is sent", async () => {
  const pairs = { allowed: new Set(["standingMgr.GetNPCNPCStandings", "standingMgr.GetCharStandings", "standingMgr.GetCorpStandings"]) };
  const { pilots, session, handle } = await selected({ answers: STANDING_ANSWERS, corpid: PLAYER_CORP }, pairs);
  const ask = (method, args = []) => pilots.callMethod("standingMgr", method, args, null, WHOSE, handle);
  assert.deepEqual(standingCalls(session), ["GetNPCNPCStandings", "GetCharStandings", "GetCorpStandings"]);
  const kept = await pilots.standingsKept(WHO, handle);
  const [char, corp] = [await ask("GetCharStandings"), await ask("GetCorpStandings")];
  // The same thing the route is handed, in the same form; and three at once are three answers of one keeping.
  assert.deepEqual([char.result, corp.result], [kept.char, kept.corp]);
  assert.deepEqual([char.service, char.method, standingRows(char.result), standingRows(corp.result)], ["standingMgr", "GetCharStandings", CHAR_ROWS, CORP_ROWS]);
  await Promise.all([ask("GetCharStandings"), ask("GetCharStandings"), ask("GetCorpStandings")]);
  assert.deepEqual(standingCalls(session), ["GetNPCNPCStandings", "GetCharStandings", "GetCorpStandings"]);
  // The NPCs' standings with each other, as an owner's Standings tab asks for them (panelStandings), are of the same
  // keeping: nothing more is sent.
  assert.equal((await ask("GetNPCNPCStandings")).method, "GetNPCNPCStandings");
  assert.deepEqual(standingCalls(session), ["GetNPCNPCStandings", "GetCharStandings", "GetCorpStandings"]);
  assert.deepEqual(["GetCharStandings", "GetCorpStandings"].map((method) => ledgerOf(pilots, `standingMgr.${method}`)[0]), [{ same: 1 }, { same: 1 }]);
  // What the server has said since is in the answer, with nothing asked.
  session.notify("OnStandingSet", [1000125, PILOT, 3.5]);
  const after = await ask("GetCharStandings");
  assert.equal(new Map(standingRows(after.result)).get(1000125), 3.5);
  assert.equal(standingCalls(session).length, 3);
  // And what it said is handed on with the answer, as with any call's.
  assert.deepEqual(after.notifications.map((notification) => notification.method), ["OnStandingSet"]);
  // Asked with anything, it is not the service's own asking: sent, as any call is.
  await ask("GetCharStandings", [1]);
  await pilots.callMethod("standingMgr", "GetCorpStandings", [], { anything: 1 }, WHOSE, handle);
  assert.deepEqual(standingCalls(session).slice(3), ["GetCharStandings", "GetCorpStandings"]);

  // A pilot in an NPC corporation: its corporation's are none, and are not asked of the server by this either.
  const npc = await selected({ answers: STANDING_ANSWERS }, pairs);
  assert.equal((await npc.pilots.callMethod("standingMgr", "GetCorpStandings", [], null, WHOSE, npc.handle)).result, null);
  assert.deepEqual(standingCalls(npc.session), ["GetNPCNPCStandings", "GetCharStandings"]);
  // It joins a player's corporation, and the standings are read again: asked for meanwhile, the answer waits for
  // that reading and is of it.
  npc.session.attributes.corpid = PLAYER_CORP;
  npc.session.change({ corpid: [1000044, PLAYER_CORP] });
  assert.deepEqual(standingRows((await npc.pilots.callMethod("standingMgr", "GetCorpStandings", [], null, WHOSE, npc.handle)).result), CORP_ROWS);
  assert.deepEqual(standingCalls(npc.session).slice(2), ["GetNPCNPCStandings", "GetCharStandings", "GetCorpStandings"]);
});

test("where nothing of the standings is kept, they are asked of the server as any call is", async () => {
  const pairs = { allowed: new Set(["standingMgr.GetCharStandings", "standingMgr.GetCorpStandings"]) };
  let fails = true;
  const { pilots, session, handle } = await selected({ answers: { ...STANDING_ANSWERS, "standingMgr.GetCharStandings": (...given) => { if (fails) throw sessionError("CALL_TIMEOUT", "standingMgr.GetCharStandings got no answer"); return typeof STANDING_ANSWERS["standingMgr.GetCharStandings"] === "function" ? STANDING_ANSWERS["standingMgr.GetCharStandings"](...given) : STANDING_ANSWERS["standingMgr.GetCharStandings"]; } } }, pairs);
  // The reading at the choosing failed: nothing is kept.
  assert.equal(await pilots.standingsKept(WHO, handle), null);
  const before = standingCalls(session).length;
  fails = false;
  const asked = await pilots.callMethod("standingMgr", "GetCharStandings", [], null, WHOSE, handle);
  assert.deepEqual(standingRows(asked.result), CHAR_ROWS);
  assert.equal(standingCalls(session).length, before + 1);
});

// ── the queue, asked for by name; and the pilot's clock ──────────────────────
//
// The page makes the Skills window's sheet itself (the plan's Phase 6b), and for that asks for the queue as the
// client's queue service does (skillQueueSvc.PrimeSkillQueue). That service asks once and keeps the queue.

const QUEUE_PAIRS = { allowed: new Set([...SKILL_PAIRS.allowed, "skillHandler.GetSkillQueueAndFreePoints"]) };
/** A kept queue's entries as [type, to level], out of the gateway's form. */
const queueEntries = (answer) => answer[0].items.map((entry) => { const fields = new Map(entry.args.entries); return [fields.get("trainingTypeID"), fields.get("trainingToLevel")]; });

test("the queue, asked for by name, is answered from what the queue service keeps, with the free points as they are kept", async () => {
  const first = queuedSkill(3300, 5, 0, QUEUE_START, QUEUE_START + 36_000_000_000n);
  const { pilots, session, handle } = await selected({ answers: handlerAnswers({ "bound:GetSkillQueueAndFreePoints": [{ type: "list", items: [first] }, 5000] }) }, QUEUE_PAIRS);
  const asked = session.boundCalls.length;
  const kept = await skillRead(pilots, handle, "GetSkillQueueAndFreePoints");
  // In the form the handler answers in: (the queue, the free points).
  assert.deepEqual([kept.length, kept[0].type, queueEntries(kept), kept[1]], [2, "list", [[3300, 5]], 5000]);
  // Three at once, and again: nothing is sent, and nothing more is counted than the choosing's own asking.
  await Promise.all([1, 2, 3].map(() => skillRead(pilots, handle, "GetSkillQueueAndFreePoints")));
  assert.deepEqual([handlerCalls(session, asked), ledgerOf(pilots, "skillHandler.GetSkillQueueAndFreePoints")[0]], [[], { same: 1 }]);
  // What the server says afterwards is in the answer.
  session.notify("OnNewSkillQueueSaved", [{ type: "list", items: [queuedSkill(3327, 4, 0, QUEUE_START, QUEUE_START + 1n), first] }]);
  session.notify("OnFreeSkillPointsChanged", [7]);
  const after = await skillRead(pilots, handle, "GetSkillQueueAndFreePoints");
  assert.deepEqual([queueEntries(after), after[1], handlerCalls(session, asked)], [[[3327, 4], [3300, 5]], 7, []]);
  // Asked with anything, it is not the queue service's asking: sent, as any call is, and counted as made by name.
  await skillRead(pilots, handle, "GetSkillQueueAndFreePoints", [1]);
  await pilots.callMethod("skillHandler", "GetSkillQueueAndFreePoints", [], { anything: 1 }, FIELDS, handle);
  assert.deepEqual(session.boundCalls.slice(asked).map((call) => [call.method, call.args, call.kwargs]), [["GetSkillQueueAndFreePoints", [1], null], ["GetSkillQueueAndFreePoints", [], { anything: 1 }]]);
  assert.deepEqual(ledgerOf(pilots, "skillHandler.GetSkillQueueAndFreePoints")[0], { same: 1, reshaped: 2 });

  // No free points came with the queue, and none are kept: none is what is answered.
  const none = await selected({ answers: handlerAnswers() }, QUEUE_PAIRS);
  assert.deepEqual(await skillRead(none.pilots, none.handle, "GetSkillQueueAndFreePoints"), [{ type: "list", items: [] }, 0]);
  assert.equal(handlerCalls(none.session).filter((call) => call === "GetSkillQueueAndFreePoints").length, 1);
});

test("where no queue is kept, the queue asked for by name is asked of the handler, as the queue service would, and then kept", async () => {
  let refuse = true;
  const answers = handlerAnswers({ "bound:GetSkillQueueAndFreePoints": () => { if (refuse) throw refusedBy("NotNow"); return [{ type: "list", items: [queuedSkill(3300, 5, 0, QUEUE_START, QUEUE_START + 1n)] }, 3]; } });
  const { pilots, session, handle } = await selected({ answers }, QUEUE_PAIRS);
  // The choosing's own asking was refused: the rest of the login's reads were left, and no queue is kept.
  await rejects(skillRead(pilots, handle, "GetSkillQueueAndFreePoints"), "CALL_REFUSED");
  refuse = false;
  const asked = session.boundCalls.length;
  // Three want it together: one asking, and the other two find it kept.
  const [answered, second, third] = await Promise.all([1, 2, 3].map(() => skillRead(pilots, handle, "GetSkillQueueAndFreePoints")));
  assert.deepEqual([queueEntries(answered), answered[1], queueEntries(second), third[1]], [[[3300, 5]], 3, [[3300, 5]], 3]);
  assert.deepEqual(handlerCalls(session, asked), ["GetSkillQueueAndFreePoints"]);
  // Kept now: asked for again, nothing is sent, and the free points that came with it are kept too.
  assert.deepEqual((await skillRead(pilots, handle, "GetSkillQueueAndFreePoints"))[1], 3);
  assert.deepEqual(handlerCalls(session, asked), ["GetSkillQueueAndFreePoints"]);
});

test("the pilot's clock is the server's as its session has it, in whole milliseconds, and its own account's alone", async () => {
  const { pilots, session, handle } = await selected({ answers: handlerAnswers(), serverNow: QUEUE_START_MS + 120_000.75 }, QUEUE_PAIRS);
  assert.equal(pilots.serverNowMs(WHO, handle), QUEUE_START_MS + 120_000);
  session.serverNowMs += 60_000;
  assert.equal(pilots.serverNowMs(WHO, handle), QUEUE_START_MS + 180_000);
  assert.throws(() => pilots.serverNowMs({ userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
  assert.throws(() => pilots.serverNowMs(WHO, "gp:nobody"), (error) => error.code === "SESSION_NOT_FOUND");
});

// ── the home station, as the client's home station service keeps it ──────────
//
// homestation/client/service.py: the service asks the server's for the home station once (67) and keeps it, until
// OnHomeStationChanged (163) or OnHomeStationMovedFromStructure (168), or 'corpid' in a session change (173).
// Recorded on Tranquility: asked at a login, and again at once after OnHomeStationChanged.

const HOME_PAIRS = { allowed: new Set(["home_station.get_home_station", "home_station.get_next_remote_change_time"]) };
const stationData = (id) => ({ type: "objectex2", header: [[{ type: "token", value: "homestation.types.StationData" }], { type: "dict", entries: [[Buffer.from("is_fallback"), false], [Buffer.from("solar_system_id"), 30000142], [Buffer.from("id"), id], [Buffer.from("type_id"), 52678]] }], list: [], dict: [] });
const homeCalls = (session) => session.calls.filter((call) => call.service === "home_station").map((call) => [call.method, call.args, call.kwargs]);
const homeOf = (answer) => Object.fromEntries(answer.result.header[1].entries).id;

test("the home station is asked of its service once and kept, and let go when the server says it is another", async () => {
  let home = 60003760;
  const { pilots, session, handle } = await selected({ answers: { "home_station.get_home_station": () => stationData(home), "home_station.get_next_remote_change_time": null } }, HOME_PAIRS);
  const ask = (args = [], kwargs = null) => pilots.callMethod("home_station", "get_home_station", args, kwargs, FIELDS, handle);
  // Nothing of it is asked at the choosing: it is asked when something first wants it.
  assert.deepEqual(homeCalls(session), []);
  const first = await ask();
  // In the gateway's form: an object of the service's own class, its fields by name.
  assert.deepEqual([first.service, first.method, first.result.type, first.result.header[0][0].value, homeOf(first)], ["home_station", "get_home_station", "objectex2", "homestation.types.StationData", 60003760]);
  // (Its fields' names are text, as JSON has them, and not the bytes they came as.)
  assert.deepEqual(first.result.header[1].entries, [["is_fallback", false], ["solar_system_id", 30000142], ["id", 60003760], ["type_id", 52678]]);
  // Three at once, and again: one call, by the service's name and with nothing, counted once as the client's own.
  await Promise.all([ask(), ask(), ask()]);
  assert.deepEqual([homeCalls(session), ledgerOf(pilots, "home_station.get_home_station")], [[["get_home_station", [], null]], [{ same: 1 }, "homestation/client/service.py:67"]]);

  // The server says the home station is another: what is kept is let go, and the next asking asks.
  home = 60014779;
  session.notify("OnHomeStationChanged", [60014779]);
  const changed = await ask();
  assert.equal(homeOf(changed), 60014779);
  // And what the server said is handed on with the answer, as with any call's.
  assert.deepEqual(changed.notifications.map((notification) => notification.method), ["OnHomeStationChanged"]);
  await ask();
  assert.equal(homeCalls(session).length, 2);
  // Moved from its structure: the same.
  home = 60003760;
  session.notify("OnHomeStationMovedFromStructure", []);
  assert.deepEqual([homeOf(await ask()), homeOf(await ask()), homeCalls(session).length], [60003760, 60003760, 3]);
  // The pilot's corporation changes, to another or to none: the same. Any other change of the session: kept.
  home = 60014779;
  session.change({ fleetrole: [null, 1], wingid: [null, 7] });
  assert.deepEqual([homeOf(await ask()), homeCalls(session).length], [60003760, 3]);
  session.attributes.corpid = PLAYER_CORP;
  session.change({ corpid: [1000044, PLAYER_CORP] });
  assert.deepEqual([homeOf(await ask()), homeCalls(session).length], [60014779, 4]);
  home = 60003760;
  session.attributes.corpid = null;
  session.change({ corpid: [PLAYER_CORP, null] });
  assert.deepEqual([homeOf(await ask()), homeCalls(session).length], [60003760, 5]);
  // Another notice is not the service's: kept.
  session.notify("OnStandingSet", [1000125, PILOT, 3.5]);
  await ask();
  assert.equal(homeCalls(session).length, 5);
  // Asked with anything, it is not the service's own asking: sent, and not kept.
  await ask([60003760]);
  await ask([], { anything: 1 });
  await ask();
  assert.deepEqual(homeCalls(session).slice(5), [["get_home_station", [60003760], null], ["get_home_station", [], { anything: 1 }]]);
  // Another call of the same service, were the game port to carry one, is not this one: asked each time.
  for (let asking = 0; asking < 2; asking += 1) await pilots.callMethod("home_station", "get_next_remote_change_time", [], null, FIELDS, handle);
  assert.deepEqual(homeCalls(session).slice(7).map(([method]) => method), ["get_next_remote_change_time", "get_next_remote_change_time"]);
});

test("a home station that could not be read is not kept, and another account's session cannot read it", async () => {
  let refuse = true;
  const { pilots, session, handle } = await selected({ answers: { "home_station.get_home_station": () => { if (refuse) throw refusedBy("NotNow"); return stationData(60003760); } } }, HOME_PAIRS);
  await rejects(pilots.callMethod("home_station", "get_home_station", [], null, FIELDS, handle), "CALL_REFUSED");
  refuse = false;
  assert.equal(homeOf(await pilots.callMethod("home_station", "get_home_station", [], null, FIELDS, handle)), 60003760);
  await pilots.callMethod("home_station", "get_home_station", [], null, FIELDS, handle);
  assert.equal(homeCalls(session).length, 2);
  await assert.rejects(pilots.callMethod("home_station", "get_home_station", [], null, { userid: 9 }, handle), (error) => error.code === "SESSION_NOT_FOUND");
});

test("free points put into a skill by the handler's name: the free points had first, the call on the handler, and what it answers kept as the points left", async () => {
  const APPLIES = { ...SHEET, allowed: new Set([...SHEET.allowed, "skillHandler.ApplyFreeSkillPoints"]) };
  let free = 5000;
  let refusal = null;
  const answers = handlerAnswers({
    "bound:GetFreeSkillPoints": () => free,
    "bound:ApplyFreeSkillPoints": ([, points]) => { if (refusal) throw refusedBy(refusal); free -= points; return free; },
  });
  const { pilots, session, handle } = await selected({ answers }, APPLIES);
  const sentOf = (from) => session.boundCalls.slice(from).map((call) => [call.objectID, call.method, call.args, call.kwargs]);
  const asked = session.boundCalls.length;
  const applied = await pilots.callMethod("skillHandler", "ApplyFreeSkillPoints", [3327, 1200], null, FIELDS, handle);
  assert.deepEqual([applied.service, applied.method, applied.result], ["skillHandler", "ApplyFreeSkillPoints", 3800]);
  // skillsvc.ApplyFreeSkillPoints: the free points where none are kept (868), then the call (886), on the handler's own object.
  assert.deepEqual(sentOf(asked), [["N=1:1", "GetFreeSkillPoints", [], null], ["N=1:1", "ApplyFreeSkillPoints", [3327, 1200], null]]);
  assert.deepEqual(session.calls.filter((call) => call.method === "ApplyFreeSkillPoints"), [], "not by name, on any service");
  // Asked of the handler by its name and made on its moniker: the client's call, reshaped.
  assert.deepEqual(ledgerOf(pilots, "skillHandler.ApplyFreeSkillPoints"), [{ reshaped: 1 }, "eve/client/script/ui/services/skillsvc.py:886"]);
  // What the handler answered is the free points the service has (887): asked for by name, nothing more is sent.
  free = 99;
  const then = session.boundCalls.length;
  assert.deepEqual([await skillRead(pilots, handle, "GetFreeSkillPoints"), session.boundCalls.length], [3800, then]);
  // Again: the points are kept now, and are not asked for first.
  free = 3800;
  await pilots.callMethod("skillHandler", "ApplyFreeSkillPoints", [3327, 800], null, FIELDS, handle);
  assert.deepEqual([sentOf(then).map((sent) => sent.slice(1)), await skillRead(pilots, handle, "GetFreeSkillPoints")], [[["ApplyFreeSkillPoints", [3327, 800], null]], 3000]);
  // The last of them spent: none left is kept as none, and is not asked for again.
  await pilots.callMethod("skillHandler", "ApplyFreeSkillPoints", [3327, 3000], null, FIELDS, handle);
  const spent = session.boundCalls.length;
  assert.deepEqual([await skillRead(pilots, handle, "GetFreeSkillPoints"), session.boundCalls.length], [0, spent]);
  // A refusal is the server's word, and what is kept stays as it was.
  refusal = "CannotApplyFreePointsWhileTrainingSkill";
  const refused = await pilots.callMethod("skillHandler", "ApplyFreeSkillPoints", [3300, 5], null, FIELDS, handle).then(() => null, (error) => error);
  assert.deepEqual([refused.code, refused.message, await skillRead(pilots, handle, "GetFreeSkillPoints")], ["CALL_REFUSED", "CannotApplyFreePointsWhileTrainingSkill", 0]);
  // What is not the client's call goes as it came, and is counted as differing.
  refusal = null;
  await pilots.callMethod("skillHandler", "ApplyFreeSkillPoints", [3327, 0], null, FIELDS, handle);
  assert.deepEqual([session.boundCalls.at(-1).args, ledgerOf(pilots, "skillHandler.ApplyFreeSkillPoints")[0]], [[3327, 0], { reshaped: 4, differs: 1 }]);
  // Where the list of calls has not got it, it is not made, and nothing is read for it.
  const without = await selected({ answers }, { ...SHEET, allowed: new Set([...SHEET.allowed].filter((pair) => pair !== "skillHandler.ApplyFreeSkillPoints")) });
  const before = without.session.boundCalls.length + without.session.calls.length;
  await rejects(without.pilots.callMethod("skillHandler", "ApplyFreeSkillPoints", [3327, 5], null, FIELDS, without.handle), "CALL_NOT_ALLOWED");
  assert.equal(without.session.boundCalls.length + without.session.calls.length, before);
});

// ── the account's training slots, as the client's queue service reads them ───

test("the selection screen's data is kept from the choosing and answered by name with nothing sent; the training slots are asked of the user service", async () => {
  const ROWS = [characterRow(), characterRow({ characterID: 140000003, characterName: Buffer.from("Another"), skillTypeID: 3300 })];
  const answers = { "charUnboundMgr.GetCharacterSelectionData": selectionData(ROWS), "userSvc.GetMultiCharactersTrainingSlots": { type: "dict", entries: [] } };
  const LISTED = { allowed: new Set(["charUnboundMgr.GetCharacterSelectionData", "charUnboundMgr.GetCharacterLockType", "userSvc.GetMultiCharactersTrainingSlots"]) };
  const { pilots, session, handle } = await selected({ answers }, LISTED);
  const sent = () => session.calls.length + session.boundCalls.length;
  const field = (row, name) => (row.args.entries.find(([key]) => key === name) ?? [])[1];
  // ccSvc.GetCharacterSelectionData: what the choosing was answered, whole, in the form a call's answer has.
  const before = sent();
  for (const turn of [1, 2]) {
    const kept = await pilots.callMethod("charUnboundMgr", "GetCharacterSelectionData", [], null, FIELDS, handle);
    assert.deepEqual([kept.service, kept.method, kept.result.length, kept.result[2].items.map((row) => [field(row, "characterID"), field(row, "skillTypeID") ?? null])], ["charUnboundMgr", "GetCharacterSelectionData", 4, [[PILOT, null], [140000003, 3300]]], `turn ${turn}`);
  }
  assert.equal(sent(), before);
  // The choosing's own asking is the one in the ledger.
  assert.deepEqual(ledgerOf(pilots, "charUnboundMgr.GetCharacterSelectionData")[0], { same: 1 });
  // Asked with anything, it is not the client's kept reading: it goes to the server.
  await pilots.callMethod("charUnboundMgr", "GetCharacterSelectionData", [], { force: true }, FIELDS, handle);
  assert.deepEqual([sent(), session.calls.at(-1).method, session.calls.at(-1).kwargs], [before + 1, "GetCharacterSelectionData", { force: true }]);
  await pilots.callMethod("charUnboundMgr", "GetCharacterSelectionData", [1], null, FIELDS, handle);
  assert.deepEqual([sent(), session.calls.at(-1).method, session.calls.at(-1).args], [before + 2, "GetCharacterSelectionData", [1]]);
  // Another call of the service's with nothing is not this one: it is asked.
  await pilots.callMethod("charUnboundMgr", "GetCharacterLockType", [], null, FIELDS, handle).catch(() => {});
  assert.deepEqual([sent(), session.calls.at(-1).method], [before + 3, "GetCharacterLockType"]);
  // skillQueueSvc.GetMultipleCharacterTraining: by the user service's name, with nothing, every time it is asked.
  const from = sent();
  const slots = await pilots.callMethod("userSvc", "GetMultiCharactersTrainingSlots", [], null, FIELDS, handle);
  const asked = session.calls.at(-1);
  assert.deepEqual([slots.result, sent(), asked.service, asked.method, asked.args, asked.kwargs], [{ type: "dict", entries: [] }, from + 1, "userSvc", "GetMultiCharactersTrainingSlots", [], null]);
  assert.deepEqual(ledgerOf(pilots, "userSvc.GetMultiCharactersTrainingSlots"), [{ same: 1 }, "eve/client/script/ui/services/skillQueueSvc.py:851"]);
  // Where the list of calls has not got them, neither is answered: not from what is kept either.
  const without = await selected({ answers }, { allowed: new Set(["station.GetGuests"]) });
  const then = without.session.calls.length;
  await rejects(without.pilots.callMethod("charUnboundMgr", "GetCharacterSelectionData", [], null, FIELDS, without.handle), "CALL_NOT_ALLOWED");
  await rejects(without.pilots.callMethod("userSvc", "GetMultiCharactersTrainingSlots", [], null, FIELDS, without.handle), "CALL_NOT_ALLOWED");
  assert.equal(without.session.calls.length, then);
});

// ── what is no call ──────────────────────────────────────────────────────────

test("a call whose service or method is not text is not on any list, whatever it would spell", async () => {
  const { pilots, session, handle } = await selected({ answers: { "station.GetGuests": { type: "list", items: [] } } }, { allowed: new Set(["station.GetGuests", "skillHandler.AbortTraining"]) });
  const before = session.calls.length + session.boundCalls.length;
  for (const [service, method] of [[["station"], "GetGuests"], ["station", ["GetGuests"]], [["skillHandler"], "AbortTraining"], [{ toString: () => "station" }, "GetGuests"], [null, "GetGuests"], ["station", undefined]]) {
    await rejects(pilots.callMethod(service, method, [], null, FIELDS, handle), "CALL_NOT_ALLOWED");
    await rejects(pilots.bindObject(service, method, [], null, FIELDS, handle), "CALL_NOT_ALLOWED");
  }
  assert.equal(session.calls.length + session.boundCalls.length, before);
  // Two names on the list are a call.
  assert.equal((await pilots.callMethod("station", "GetGuests", [], null, FIELDS, handle)).service, "station");
});

// ── the journal, asked for by name ───────────────────────────────────────────
//
// The page reads the journal by asking for it itself (web/src/bridge/journalReads.ts). Every window of the
// client's that wants it reads the journal service, which asks once and keeps it (journal.py 290).

test("the journal, asked for by name, is answered from the journal as it is kept, made right first: nothing is sent for what is kept", async () => {
  const { pilots, session, handle } = await selected({ answers: { "agentMgr.GetMyJournalDetails": journalWith(missionOf(3008416), missionOf(3008417, 2, 7)), "bound:GetMyJournalDetails": journalWith(missionOf(3008416, 2, 1)) } }, JOURNAL_PAIRS);
  const ask = (args = [], kwargs = null) => pilots.callMethod("agentMgr", "GetMyJournalDetails", args, kwargs, FIELDS, handle);
  assert.deepEqual(journalAsked(session), ["GetMyJournalDetails"]);
  const first = await ask();
  // In the form the call answers in, which is the form the route is handed: (the missions, the research).
  assert.deepEqual([first.service, first.method, journalStates(first.result), first.result[1], first.result], ["agentMgr", "GetMyJournalDetails", [[1, 3008416, 1], [2, 3008417, 7]], { type: "list", items: [] }, await pilots.journalKept(WHO, handle)]);
  assert.deepEqual(first.result[0].items[0][5], { type: "long", value: "134365346460600000" });
  // Three at once, and again: nothing is sent, and nothing more is counted than the choosing's own asking.
  await Promise.all([ask(), ask(), ask()]);
  assert.deepEqual([journalAsked(session), session.binds, ledgerOf(pilots, "agentMgr.GetMyJournalDetails")[0]], [["GetMyJournalDetails"], [], { same: 1 }]);
  // A mission changes: the next asking has its agent asked for its own part, on the agent's own moniker, and
  // what it answers is in the answer. The whole is not asked for again.
  session.notify("OnAgentMissionChange", ["accepted", 3008416]);
  const after = await ask();
  assert.deepEqual([journalStates(after.result), journalAsked(session), session.boundCalls.map((call) => call.method)], [[[2, 3008417, 7], [2, 3008416, 1]], ["GetMyJournalDetails"], ["GetMyJournalDetails"]]);
  // And what the server said is handed on with the answer, as with any call's.
  assert.deepEqual(after.notifications.map((notification) => notification.method), ["OnAgentMissionChange"]);
  // Asked with anything, it is not the journal service's asking: sent by name, as any call is.
  await ask([3008416]);
  await ask([], { anything: 1 });
  assert.deepEqual(session.calls.filter((call) => call.service === "agentMgr" && call.method === "GetMyJournalDetails").slice(1).map((call) => [call.args, call.kwargs]), [[[3008416], null], [[], { anything: 1 }]]);

  // A call of that name on another service is that service's own, and is not answered with the journal.
  const other = await selected({ answers: { "agentMgr.GetMyJournalDetails": journalWith(missionOf(3008416)), "someService.GetMyJournalDetails": "someone else's" } }, { allowed: new Set([...JOURNAL_PAIRS.allowed, "someService.GetMyJournalDetails"]) });
  assert.equal((await other.pilots.callMethod("someService", "GetMyJournalDetails", [], null, FIELDS, other.handle)).result, "someone else's");
  assert.equal(other.session.calls.filter((call) => call.service === "someService").length, 1);
});

test("where no journal is kept the journal asked for by name is asked of the server, and what cannot be read fails the asking", async () => {
  // What the server answers is no journal: nothing is kept, the service's own reading has asked once, and the
  // call goes on as any call does, handing on what the server says.
  const odd = await selected({ answers: { "agentMgr.GetMyJournalDetails": "no journal" } }, JOURNAL_PAIRS);
  const before = journalAsked(odd.session).length;
  assert.equal((await odd.pilots.callMethod("agentMgr", "GetMyJournalDetails", [], null, FIELDS, odd.handle)).result, "no journal");
  assert.equal(journalAsked(odd.session).length, before + 2);
  // A journal that cannot be read: the asking fails as the reading fails, and the next one asks again.
  let refuse = true;
  const late = await selected({ answers: { "agentMgr.GetMyJournalDetails": () => { if (refuse) throw refusedBy("NotNow"); return journalWith(missionOf(3008416)); } } }, JOURNAL_PAIRS);
  await rejects(late.pilots.callMethod("agentMgr", "GetMyJournalDetails", [], null, FIELDS, late.handle), "CALL_REFUSED");
  refuse = false;
  assert.deepEqual(journalStates((await late.pilots.callMethod("agentMgr", "GetMyJournalDetails", [], null, FIELDS, late.handle)).result), [[1, 3008416, 1]]);
  await assert.rejects(late.pilots.callMethod("agentMgr", "GetMyJournalDetails", [], null, { userid: 9 }, late.handle), (error) => error.code === "SESSION_NOT_FOUND");
});

// ── a ship sent to a point ───────────────────────────────────────────────────
//
// movementFunctions._Ship_GoToPoint (320 to 324): bp = michelle.GetRemotePark(), and bp.CmdGotoPoint(*position),
// the point's three, from the positional control's drag (positionalControl.py 199 to 213: the ballpark's own
// position of the ship added to where the pilot dragged to, so three floats). In no Tranquility recording.

test("a ship sent to a point by beyonce's name is sent on the ballpark's own object, the point's three as floats; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdGotoPoint"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdGotoPoint");
  const real = (value) => ({ type: "real", value });
  // A whole number among the three is a float all the same: a client's point is three floats.
  const sent = await built.pilots.callMethod("beyonce", "CmdGotoPoint", [1000, -2500.5, 300000000000], null, WHOSE, handle);
  assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdGotoPoint", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdGotoPoint", args: [real(1000), real(-2500.5), real(300000000000)], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdGotoPoint"), false, "nothing was asked of the service by name");
  assert.deepEqual(row().statuses, { reshaped: 1 });
  // What is not a point goes as it came, and is counted as not the client's.
  for (const args of [[1, 2], [1, 2, 3, 4], [1, "2", 3], [1, 2, null], [1, Number.POSITIVE_INFINITY, 3]]) {
    await built.pilots.callMethod("beyonce", "CmdGotoPoint", args, null, WHOSE, handle);
    assert.deepEqual(session.boundCalls.at(-1).args, args, JSON.stringify(args));
  }
  // Nor is a point with a keyword beside it.
  await built.pilots.callMethod("beyonce", "CmdGotoPoint", [1, 2, 3], { speed: 1 }, WHOSE, handle);
  assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [[1, 2, 3], { speed: 1 }]);
  assert.deepEqual(row().statuses, { reshaped: 1, differs: 6 });
  assert.deepEqual(hand.errors, []);

  // Docked: GoToPoint finds no park and does nothing. Asked all the same, the call is refused here and not sent.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdGotoPoint", [1, 2, 3], null, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdGotoPoint"), false, "and what was not sent is not counted");
});

test("a ship sent to a point is the pilot's last order: an approach its ball still shows is not held back after it; and a tag is no order to the ship", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, { ...hand.options, allowed: new Set(["beyonce.MachoBindObject", "beyonce.CmdFollowBall", "beyonce.CmdGotoPoint", "beyonce.CmdFleetTagTarget"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  built.session.attributes.fleetid = 654500010000;
  const already = (...order) => built.pilots.alreadyFollowing(handle, WHOSE, ...order);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  Object.assign(park.ballpark.ball(park.ego), { mode: BALL_MODES.FOLLOW, followId: 9001, followRange: Math.fround(50) });
  const parkHandle = (await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle)).boundHandle;
  await built.pilots.callBoundMethod("beyonce", "CmdFollowBall", [9001, 50], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdFollowBall", 9001, 50), true);
  // A tag set on something, asked by name and asked on the handle: the ship's order stands.
  await built.pilots.callMethod("beyonce", "CmdFleetTagTarget", [9001, "A"], null, WHOSE, handle);
  assert.equal(already("CmdFollowBall", 9001, 50), true, "a tag by name is no order to the ship");
  await built.pilots.callBoundMethod("beyonce", "CmdFleetTagTarget", [9001, "B"], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdFollowBall", 9001, 50), true, "nor is a tag on the handle");
  // Sent to a point, which the ballpark has not heard of yet: the approach that follows is sent.
  await built.pilots.callMethod("beyonce", "CmdGotoPoint", [1, 2, 3], null, WHOSE, handle);
  assert.equal(already("CmdFollowBall", 9001, 50), false);
  assert.deepEqual(hand.errors, []);
});

// ── a colony's network changed ───────────────────────────────────────────────
//
// clientPlanet._SubmitChanges (171 to 180): self.remoteHandler.UserUpdateNetwork(self.changes.Serialize()), on the
// planet's own object. Serialize (commandStream.py 185 to 232) answers a LIST of (command's number, its arguments as
// a tuple). A route's path is a list. Recorded on Tranquility so: the restart of an extractor from the planets
// window was one call of [(7, (routeID,)), (7, (routeID,)), (13, (pinID, typeID, headRadius)), (6, ((2, 1),
// [pinID, pinID], typeID, quantity)), (6, ((2, 2), [pinID, pinID], typeID, quantity))].

test("a colony's network changed goes as the client serializes it: a list of commands, each its number and a tuple, and a route's path a list", async () => {
  const { answers } = planetAnswers({ "bound:UserUpdateNetwork": () => null });
  const { pilots, session, handle } = await selected({ answers }, PLANET_PAIRS);
  const { boundHandle } = await pilots.bindObject("planetMgr", "MachoBindObject", [40176368], null, FIELDS, handle);
  const listOf = (...items) => ({ type: "list", items });
  const change = (changes, ...more) => pilots.callBoundMethod("planetMgr", "UserUpdateNetwork", [changes, ...more], null, FIELDS, handle, boundHandle);
  const [ECU, STORE] = [1054656331535, 1054656331531];
  // The recorded restart, in the page's own JSON: arrays throughout.
  await change([[7, [1620230403]], [7, [1620204024]], [13, [ECU, 2267, 0.0101]], [6, [[2, 1], [ECU, STORE], 2267, 3000]], [6, [[2, 2], [ECU, STORE], 2267, 414.5]]]);
  assert.deepEqual(session.boundCalls.at(-1).args, [listOf(
    [7, [1620230403]], [7, [1620204024]], [13, [ECU, 2267, 0.0101]],
    [6, [[2, 1], listOf(ECU, STORE), 2267, 3000]], [6, [[2, 2], listOf(ECU, STORE), 2267, 414.5]],
  )]);
  assert.deepEqual(ledgerOf(pilots, "planetMgr.UserUpdateNetwork")[0], { reshaped: 1 });
  // The client's other commands are tuples of plain things, and go so: a pin made, a link, a head.
  await change([[1, [[1, 1], 2848, 1.5, 0.25]], [3, [[1, 1], STORE, 0]], [10, [ECU, 0, 1.5, 0.3]], [2, [STORE]]]);
  assert.deepEqual(session.boundCalls.at(-1).args, [listOf([1, [[1, 1], 2848, 1.5, 0.25]], [3, [[1, 1], STORE, 0]], [10, [ECU, 0, 1.5, 0.3]], [2, [STORE]])]);
  // No changes at all is a list too.
  await change([]);
  assert.deepEqual(session.boundCalls.at(-1).args, [listOf()]);
  assert.deepEqual(ledgerOf(pilots, "planetMgr.UserUpdateNetwork")[0], { reshaped: 3 });

  // What is not the client's goes as it came, and is counted so: no list of changes; a command that is no pair;
  // a number that is no command's; arguments that are not that command's count; a route whose path is no list;
  // and anything beside the changes.
  const notTheClients = [
    ["changes"], [[7, [5]], "and"], [[null]], [[7]], [[{ length: 2, 0: 7, 1: [5] }]], [[[7]]], [[[7, [5], 1]]], [[[0, [5]]]], [[[14, [5]]]], [[[7.5, [5]]]], [[["7", [5]]]],
    [[[7, 5]]], [[[7, "5"]]], [[[7, [5, 6]]]], [[[13, [ECU, 2267]]]], [[[6, [[2, 1], "path", 2267, 1]]]], [[[6, [[2, 1], [ECU, STORE], 2267]]]],
  ];
  for (const args of notTheClients) {
    await pilots.callBoundMethod("planetMgr", "UserUpdateNetwork", args, null, FIELDS, handle, boundHandle);
    assert.deepEqual(session.boundCalls.at(-1).args, args, JSON.stringify(args));
  }
  await change([[7, [5]]], "more");
  assert.deepEqual(session.boundCalls.at(-1).args, [[[7, [5]]], "more"]);
  await pilots.callBoundMethod("planetMgr", "UserUpdateNetwork", [[[7, [5]]]], { force: true }, FIELDS, handle, boundHandle);
  assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [[[[7, [5]]]], { force: true }]);
  assert.deepEqual(ledgerOf(pilots, "planetMgr.UserUpdateNetwork")[0], { reshaped: 3, differs: notTheClients.length + 2 });
});

// ── a programme's yield asked of the planet ──────────────────────────────────
//
// clientPlanet.InstallProgram: self.remoteHandler.GetProgramResultInfo(pinID, typeID, pin.heads, headRadius), on the
// planet's own object. Recorded on Tranquility just before a restart: (pinID, 2267, [(0, latitude, longitude), (1,
// ..), (5, ..), (6, ..)], 0.0101...), the heads a list of tuples, each angle and the radius a float; answered
// (1897, 9000000000L, 8): what a cycle yields, a cycle's length, and how many cycles.

test("a programme's yield is asked of the planet's object as the client asks it: the heads a list of (head, latitude, longitude), the angles and the radius floats", async () => {
  const { answers } = planetAnswers({ "bound:GetProgramResultInfo": () => [1897, 9000000000, 8] });
  const { pilots, session, handle } = await selected({ answers }, { allowed: new Set([...PLANET_PAIRS.allowed, "planetMgr.GetProgramResultInfo"]) });
  const { boundHandle } = await pilots.bindObject("planetMgr", "MachoBindObject", [40176368], null, FIELDS, handle);
  const listOf = (...items) => ({ type: "list", items });
  const real = (value) => ({ type: "real", value });
  const ECU = 1054656331536;
  const ask = (args, kwargs = null) => pilots.callBoundMethod("planetMgr", "GetProgramResultInfo", args, kwargs, FIELDS, handle, boundHandle);
  // An angle that is a whole number is a float all the same.
  await ask([ECU, 2267, [[0, 1.05, 1.44], [5, 1, 1.45]], 0.0101]);
  assert.deepEqual(session.boundCalls.at(-1).args, [ECU, 2267, listOf([0, real(1.05), real(1.44)], [5, real(1), real(1.45)]), real(0.0101)]);
  // No heads is a list too.
  await ask([ECU, 2267, [], 1]);
  assert.deepEqual(session.boundCalls.at(-1).args, [ECU, 2267, listOf(), real(1)]);
  assert.deepEqual(ledgerOf(pilots, "planetMgr.GetProgramResultInfo")[0], { reshaped: 2 });

  // What is not the client's goes as it came, and is counted so.
  const notTheClients = [
    [ECU, 2267, [[0, 1.05, 1.44]]], [ECU, 2267, [[0, 1.05, 1.44]], 0.01, "more"], [ECU, 2267, "heads", 0.01], [ECU, 2267, [null], 0.01], [ECU, 2267, [{ length: 3, 0: 0, 1: 1.05, 2: 1.44 }], 0.01],
    [ECU, 2267, [[0, 1.05]], 0.01], [ECU, 2267, [[0, 1.05, 1.44, 2]], 0.01], [ECU, 2267, [[0, "1.05", 1.44]], 0.01], [ECU, 2267, [[0, 1.05, null]], 0.01],
    [ECU, 2267, [[0.5, 1.05, 1.44]], 0.01], [ECU, 2267, [[-1, 1.05, 1.44]], 0.01], [ECU, 2267, [["0", 1.05, 1.44]], 0.01],
    [ECU, 2267, [[0, 1.05, 1.44]], "0.01"], [ECU, 2267, [[0, 1.05, 1.44]], Number.POSITIVE_INFINITY],
    [0, 2267, [], 0.01], [1.5, 2267, [], 0.01], [ECU, 0, [], 0.01], [ECU, "2267", [], 0.01],
  ];
  for (const args of notTheClients) {
    await ask(args);
    assert.deepEqual(session.boundCalls.at(-1).args, args, JSON.stringify(args));
  }
  await ask([ECU, 2267, [], 0.01], { why: 1 });
  assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [[ECU, 2267, [], 0.01], { why: 1 }]);
  assert.deepEqual(ledgerOf(pilots, "planetMgr.GetProgramResultInfo")[0], { reshaped: 2, differs: notTheClients.length + 1 });
});

// ── a ship aligned ───────────────────────────────────────────────────────────
//
// menusvc._AlignTo (2778 to 2793): bp = michelle.GetRemotePark(), and bp.CmdAlignTo(dstID=targetID,
// bookmarkID=bookmarkID): nothing by position, a thing and no bookmark or a bookmark and no thing. Tranquility's two
// recordings have it so, on the ballpark's bound object.

test("a ship aligned by beyonce's name is aligned on the ballpark's own object, its two by name, and kept as an align on a handle is; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdAlignTo"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  for (const update of recordedUpdates.slice(0, 5)) session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const ship = async () => (await built.pilots.readSpaceSnapshot(handle)).space.ship;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdAlignTo");
  assert.deepEqual([(await ship()).mode, (await ship()).alignTarget], ["GOTO", null]);

  const toAThing = { dstID: 40009089, bookmarkID: null };
  const sent = await built.pilots.callMethod("beyonce", "CmdAlignTo", [], toAThing, WHOSE, handle);
  assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdAlignTo", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdAlignTo", args: [], kwargs: toAThing });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdAlignTo"), false, "nothing was asked of the service by name");
  assert.deepEqual(row().statuses, { same: 1 });
  // menusvc.StoreAlignTarget: what was aligned to is kept, for the HUD to name while the ship flies that course.
  assert.deepEqual((await ship()).alignTarget, { itemID: 40009089, bookmark: false });

  // A bookmark instead: the client's call too, and kept as one.
  const toABookmark = { dstID: null, bookmarkID: 777 };
  await built.pilots.callMethod("beyonce", "CmdAlignTo", [], toABookmark, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdAlignTo", args: [], kwargs: toABookmark });
  assert.deepEqual((await ship()).alignTarget, { itemID: null, bookmark: true });
  assert.deepEqual(row().statuses, { same: 2 });

  // What is not the client's goes as it came, and is counted as not the client's.
  await built.pilots.callMethod("beyonce", "CmdAlignTo", [40009089], null, WHOSE, handle);
  assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [[40009089], null]);
  assert.deepEqual(row().statuses, { same: 2, differs: 1 });
  assert.deepEqual(hand.errors, []);

  // Docked: _AlignTo finds no park and does nothing. Asked all the same, the call is refused here and not sent.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdAlignTo", [], toAThing, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdAlignTo"), false, "and what was not sent is not counted");
});

// ── a follow, and the throttle ───────────────────────────────────────────────
//
// movementFunctions.py 302 and 229: bp.CmdFollowBall(targetID, range), the menu's approach and keep at range.
// autopilot.py 434 to 437: park.CmdSetSpeedFraction(1.0), then park.CmdFollowBall(destID, 0.0). Tranquility's
// recordings (168 follows, 10 throttles): the menu's ranges are whole numbers (50, 5000, 7500), the autopilot's
// range is a float of nought, and every fraction is a float.

test("a follow and the throttle asked of beyonce by name go on the ballpark's own object: a range of nought and the throttle's fraction as the floats the recordings have; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdFollowBall", "beyonce.CmdSetSpeedFraction"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const real = (value) => ({ type: "real", value });
  const rows = (pair) => built.pilots.callLedger().find((each) => each.pair === pair)?.statuses;
  const ask = (method, args, kwargs = null) => built.pilots.callMethod("beyonce", method, args, kwargs, WHOSE, handle);
  // The menu's approach and keep at range: the thing and a whole range, as they stand.
  for (const range of [50, 5000]) {
    const sent = await ask("CmdFollowBall", [9001, range]);
    assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdFollowBall", null]);
    assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdFollowBall", args: [9001, range], kwargs: null });
  }
  assert.deepEqual(rows("beyonce.CmdFollowBall"), { same: 2 });
  // The autopilot's two.
  const throttle = await ask("CmdSetSpeedFraction", [1]);
  assert.deepEqual([throttle.service, throttle.method, throttle.result], ["beyonce", "CmdSetSpeedFraction", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdSetSpeedFraction", args: [real(1)], kwargs: null });
  await ask("CmdFollowBall", [9001, 0]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdFollowBall", args: [9001, real(0)], kwargs: null });
  assert.deepEqual([rows("beyonce.CmdSetSpeedFraction"), rows("beyonce.CmdFollowBall")], [{ reshaped: 1 }, { same: 2, reshaped: 1 }]);
  assert.equal(session.calls.some((call) => call.service === "beyonce" && /^Cmd/.test(call.method)), false, "nothing was asked of the service by name");
  // A fraction the ship's own panel sends (activeShipController.py 227) is a float too.
  await ask("CmdSetSpeedFraction", [0.25]);
  assert.deepEqual(session.boundCalls.at(-1).args, [real(0.25)]);
  // What is not the client's goes as it came, and is counted so.
  for (const [method, args, kwargs] of [["CmdFollowBall", [9001], null], ["CmdFollowBall", [9001, "50"], null], ["CmdSetSpeedFraction", [2], null], ["CmdSetSpeedFraction", [1], { why: 1 }]]) {
    await ask(method, args, kwargs);
    assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [args, kwargs], JSON.stringify([method, args]));
  }
  assert.deepEqual([rows("beyonce.CmdSetSpeedFraction"), rows("beyonce.CmdFollowBall")], [{ reshaped: 2, differs: 2 }, { same: 2, reshaped: 1, differs: 2 }]);
  assert.deepEqual(hand.errors, []);

  // Docked, there is no park: asked all the same, each is refused here, not sent, and not counted.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  for (const [method, args] of [["CmdFollowBall", [9001, 50]], ["CmdSetSpeedFraction", [1]]]) {
    await assert.rejects(docked.pilots.callMethod("beyonce", method, args, null, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message), method);
  }
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => /^beyonce\.Cmd/.test(each.pair)), false, "and what was not sent is not counted");
});

test("a follow by name is the pilot's last order, its range of nought read out of the float it goes as; and a throttle opened since is another order", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, { ...hand.options, allowed: new Set(["beyonce.MachoBindObject", "beyonce.CmdFollowBall", "beyonce.CmdSetSpeedFraction", "beyonce.CmdStop"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const already = (...order) => built.pilots.alreadyFollowing(handle, WHOSE, ...order);
  const ask = (method, args) => built.pilots.callMethod("beyonce", method, args, null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  const ship = park.ballpark.ball(park.ego);
  const flying = (followRange) => Object.assign(ship, { mode: BALL_MODES.FOLLOW, followId: 9001, followRange: Math.fround(followRange) });
  const parkHandle = (await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle)).boundHandle;
  // A stop sent since the ball began to follow: the ballpark has not heard of it, and the approach is not held back.
  flying(50);
  await built.pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdFollowBall", 9001, 50), false);
  // The menu's approach by name is the last order from then on.
  await ask("CmdFollowBall", [9001, 50]);
  assert.deepEqual([already("CmdFollowBall", 9001, 50), already("CmdFollowBall", 9001, 51)], [true, false]);
  // The autopilot's, by name: its range is nought, whatever form it went in.
  flying(0);
  await ask("CmdFollowBall", [9001, 0]);
  assert.deepEqual([already("CmdFollowBall", 9001, 0), already("CmdFollowBall", 9001, 50)], [true, false]);
  // The throttle opened by name is an order to the ship, as it is on a handle.
  await ask("CmdSetSpeedFraction", [1]);
  assert.equal(already("CmdFollowBall", 9001, 0), false);
  assert.deepEqual(hand.errors, []);
});

// ── an orbit ─────────────────────────────────────────────────────────────────
//
// movementFunctions.Orbit (243) and _Ship_Orbit (260): the range is float(range) under ten metres and int(range)
// from there, and then bp.CmdOrbit(targetID, range). Tranquility's 79 recordings are all of whole numbers (1000,
// 5000, 7500, 10000): none is of an orbit under ten metres.

test("an orbit asked of beyonce by name goes on the ballpark's own object: a range under ten metres as a float, a larger one whole, as the client makes them; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdOrbit"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const real = (value) => ({ type: "real", value });
  const rows = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdOrbit")?.statuses;
  const ask = (args, kwargs = null) => built.pilots.callMethod("beyonce", "CmdOrbit", args, kwargs, WHOSE, handle);
  // A whole range of ten metres or more: as it stands.
  for (const range of [1000, 5000, 10]) {
    const sent = await ask([9001, range]);
    assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdOrbit", null]);
    assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdOrbit", args: [9001, range], kwargs: null }, String(range));
  }
  assert.deepEqual(rows(), { same: 3 });
  // Under ten metres: a float, whole or not.
  for (const range of [5, 0, 9]) {
    await ask([9001, range]);
    assert.deepEqual(session.boundCalls.at(-1).args, [9001, real(range)], String(range));
  }
  await ask([9001, 2.5]);
  assert.deepEqual(session.boundCalls.at(-1).args, [9001, real(2.5)]);
  assert.deepEqual(rows(), { same: 4, reshaped: 3 });
  // Ten metres or more and not whole: the client's int() of it.
  await ask([9001, 2500.7]);
  assert.deepEqual(session.boundCalls.at(-1).args, [9001, 2500]);
  assert.deepEqual(rows(), { same: 4, reshaped: 4 });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdOrbit"), false, "nothing was asked of the service by name");
  // What is not the client's goes as it came, and is counted so.
  for (const [args, kwargs] of [[[9001], null], [[9001, "1000"], null], [[9001, 1000], { why: 1 }]]) {
    await ask(args, kwargs);
    assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [args, kwargs], JSON.stringify(args));
  }
  assert.deepEqual(rows(), { same: 4, reshaped: 4, differs: 3 });
  assert.deepEqual(hand.errors, []);

  // Docked, there is no park: asked all the same, it is refused here, not sent, and not counted.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdOrbit", [9001, 1000], null, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdOrbit"), false, "and what was not sent is not counted");
});

test("an orbit by name is the pilot's last order, a range under ten metres read out of the float it goes as", async () => {
  const hand = handTicked();
  const built = build(IN_SPACE, { ...hand.options, allowed: new Set(["beyonce.MachoBindObject", "beyonce.CmdOrbit", "beyonce.CmdStop"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const already = (...order) => built.pilots.alreadyFollowing(handle, WHOSE, ...order);
  const ask = (args) => built.pilots.callMethod("beyonce", "CmdOrbit", args, null, WHOSE, handle);
  for (const update of recordedUpdates.slice(0, 5)) built.session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  const ship = park.ballpark.ball(park.ego);
  const orbiting = (followRange) => Object.assign(ship, { mode: BALL_MODES.ORBIT, followId: 9001, followRange: Math.fround(followRange) });
  const parkHandle = (await built.pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle)).boundHandle;
  orbiting(1000);
  await built.pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, handle, parkHandle);
  assert.equal(already("CmdOrbit", 9001, 1000), false, "a stop was sent since");
  await ask([9001, 1000]);
  assert.deepEqual([already("CmdOrbit", 9001, 1000), already("CmdOrbit", 9001, 5), already("CmdFollowBall", 9001, 1000)], [true, false, false]);
  orbiting(5);
  await ask([9001, 5]);
  assert.deepEqual([already("CmdOrbit", 9001, 5), already("CmdOrbit", 9001, 1000)], [true, false]);
  assert.deepEqual(hand.errors, []);
});

// ── a stop ───────────────────────────────────────────────────────────────────
//
// eveCommands.CmdStopShip (1104): bp.CmdStop(), with nothing, on the ballpark's object. Tranquility's 24
// recordings have it so.

test("a stop asked of beyonce by name goes on the ballpark's own object with nothing, and is the pilot's last order; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdStop", "beyonce.CmdFollowBall"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const rows = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdStop")?.statuses;
  const already = (...order) => built.pilots.alreadyFollowing(handle, WHOSE, ...order);
  for (const update of recordedUpdates.slice(0, 5)) session.notify("DoDestinyUpdate", update.args);
  hand.parks[0].tick();
  const park = hand.parks[0].space.park;
  Object.assign(park.ballpark.ball(park.ego), { mode: BALL_MODES.FOLLOW, followId: 9001, followRange: Math.fround(50) });
  await built.pilots.callMethod("beyonce", "CmdFollowBall", [9001, 50], null, WHOSE, handle);
  assert.equal(already("CmdFollowBall", 9001, 50), true);

  const sent = await built.pilots.callMethod("beyonce", "CmdStop", [], null, WHOSE, handle);
  assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdStop", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdStop", args: [], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdStop"), false, "nothing was asked of the service by name");
  assert.deepEqual(rows(), { same: 1 });
  // The stop is the pilot's last order: the ballpark has not heard of it yet, and the approach that follows is sent.
  assert.equal(already("CmdFollowBall", 9001, 50), false);
  // What is not the client's goes as it came, and is counted so.
  for (const [args, kwargs] of [[[1], null], [[], { now: true }]]) {
    await built.pilots.callMethod("beyonce", "CmdStop", args, kwargs, WHOSE, handle);
    assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [args, kwargs], JSON.stringify([args, kwargs]));
  }
  assert.deepEqual(rows(), { same: 1, differs: 2 });
  assert.deepEqual(hand.errors, []);

  // Docked: CmdStopShip does nothing out of space. Asked all the same, the call is refused here, not sent, and not counted.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdStop", [], null, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdStop"), false, "and what was not sent is not counted");
});

// ── a fleet formed from within a fleet ───────────────────────────────────────
//
// fleetSvc.CreateFleet (332): `if session.fleetid: raise UserError('FleetError')`, before anything is asked.

test("a session in a fleet forms no other: nothing is asked of the server, and nothing is counted as asked", async () => {
  const built = await formed();
  const { pilots, session, handle } = built;
  intoFleet(session, FLEET);
  const before = [session.sent.length, fleetCalls(session).length, JSON.stringify(pilots.callLedger())];
  const held = pilots.fleet(FIELDS, handle);
  await assert.rejects(pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle), (error) => error.code === "CALL_REFUSED" && error.message === "FleetError");
  assert.deepEqual([session.sent.length, fleetCalls(session).length, JSON.stringify(pilots.callLedger())], before);
  // The fleet it is in is still the one it holds.
  assert.deepEqual(pilots.fleet(FIELDS, handle), held);
  // Out of that fleet, it forms another as before.
  intoFleet(session, null);
  const again = await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
  assert.equal(typeof again.boundHandle, "string");
  assert.deepEqual(session.calls.at(-1), { service: "fleetObjectHandler", method: "CreateFleet", args: [], kwargs: null });
});

test("a pilot that holds a fleet's object and is in no fleet yet may form again: the client goes by its session, not by what it holds", async () => {
  const built = await selected({ answers: { "fleetObjectHandler.CreateFleet": boundObject("N=1:500") } }, FLEET_PAIRS);
  const { pilots, handle } = built;
  await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
  assert.deepEqual(pilots.fleet(FIELDS, handle), { fleetID: null, holdsObject: true });
  const again = await pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, handle);
  assert.equal(typeof again.boundHandle, "string");
});

// ── an invitation accepted from within a fleet ───────────────────────────────
//
// fleetSvc.OnFleetInvite (1171): `if session.fleetid is not None: __fleetMoniker.RejectInvite(True)`, and the
// client asks no acceptance of it.

test("a session in a fleet accepts no invitation: nothing is asked of the server, and nothing is counted as asked", async () => {
  const built = await formed({ "bound:AcceptInvite": true });
  const { pilots, session, handle } = built;
  intoFleet(session, FLEET);
  const invite = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, handle);
  const before = [session.sent.length, fleetCalls(session).length, fleetBinds(session).length, JSON.stringify(pilots.callLedger())];
  const held = pilots.fleet(FIELDS, handle);
  await assert.rejects(pilots.callBoundMethod("fleetObjectHandler", "AcceptInvite", [null], null, WHO, handle, invite.boundHandle), (error) => error.code === "CALL_REFUSED" && error.message === "FleetError");
  assert.deepEqual([session.sent.length, fleetCalls(session).length, fleetBinds(session).length, JSON.stringify(pilots.callLedger())], before);
  // The fleet it is in is still the one it holds.
  assert.deepEqual(pilots.fleet(FIELDS, handle), held);
  // Out of that fleet, the same invitation is accepted as before.
  intoFleet(session, null);
  const again = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, handle);
  await pilots.callBoundMethod("fleetObjectHandler", "AcceptInvite", [null], null, WHO, handle, again.boundHandle);
  assert.deepEqual(onObjects(session, "AcceptInvite").map(([, , args]) => args), [[588]]);

  // The client goes by its session's fleet, not by what it holds: a pilot whose CreateFleet has been answered and
  // whose session is in no fleet yet accepts an invitation all the same.
  const early = await selected({ answers: { "fleetObjectHandler.CreateFleet": boundObject("N=1:500"), "bound:AcceptInvite": true, "bound:GetInitState": "the state" } }, FLEET_PAIRS);
  await early.pilots.bindObject("fleetObjectHandler", "CreateFleet", [], null, WHO, early.handle);
  assert.deepEqual(early.pilots.fleet(FIELDS, early.handle), { fleetID: null, holdsObject: true });
  const invited = await early.pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, early.handle);
  await early.pilots.callBoundMethod("fleetObjectHandler", "AcceptInvite", [null], null, WHO, early.handle, invited.boundHandle);
  assert.deepEqual(onObjects(early.session, "AcceptInvite").map(([, , args]) => args), [[588]]);
});

// ── a pilot invited ──────────────────────────────────────────────────────────
//
// fleetSvc.Invite (361): `if charID != session.charid:`, and for the pilot's own character the client asks nothing.

test("a pilot invites another on its fleet's object as the client does, and never itself: nothing is asked of the server, and nothing is counted as asked", async () => {
  const built = await formed({ "bound:Invite": true, "bound:KickMember": null }, { allowed: new Set([...FLEET_PAIRS.allowed, "fleetObjectHandler.Invite"]) });
  const { pilots, session, handle, made } = built;
  const invite = (invitee) => pilots.callBoundMethod("fleetObjectHandler", "Invite", [invitee, null, null, null], null, WHO, handle, made.boundHandle);
  const before = [session.sent.length, fleetCalls(session).length, JSON.stringify(pilots.callLedger())];
  for (const own of [PILOT, String(PILOT)]) {
    await assert.rejects(invite(own), (error) => error.code === "CALL_REFUSED" && error.message === "A pilot does not invite itself to its own fleet.", String(typeof own));
  }
  assert.deepEqual([session.sent.length, fleetCalls(session).length, JSON.stringify(pilots.callLedger())], before);
  // fleetSvc.Invite (357): `if IsNPC(charID) or not IsCharacter(charID):`, the client's own word for it, and
  // nothing asked. By the number alone: an agent, a corporation, nothing at all.
  for (const none of [3000001, 98000000, 0, null, "a pilot", 2130000000]) {
    await assert.rejects(invite(none), (error) => error.code === "CALL_REFUSED" && error.message === "That is no pilot to invite.", String(none));
  }
  assert.deepEqual([session.sent.length, fleetCalls(session).length, JSON.stringify(pilots.callLedger())], before);
  // Only the invitation is held back so: the fleet's other calls that name the pilot's own character go as they went.
  await pilots.callBoundMethod("fleetObjectHandler", "KickMember", [PILOT], null, WHO, handle, made.boundHandle);
  assert.deepEqual(onObjects(session, "KickMember").map(([, , args]) => args), [[PILOT]]);
  // Another pilot: asked on the fleet's object, as it was given, and counted as the client's own call.
  const asked = await invite(PILOT + 2);
  assert.equal(asked.result, true);
  assert.deepEqual(onObjects(session, "Invite").map(([, , args, kwargs]) => [args, kwargs]), [[[PILOT + 2, null, null, null], null]]);
  const row = pilots.callLedger().find((each) => each.pair === "fleetObjectHandler.Invite");
  assert.deepEqual([row.calls, row.statuses], [1, { same: 1 }]);
});

// ── an invitation turned down ────────────────────────────────────────────────
//
// fleetSvc.OnFleetInvite (1179 to 1198): RejectInvite(True) from a session in a fleet, and from no other;
// RejectInvite(False) or RejectInvite() from one in none.

test("an invitation turned down is counted by the session's own fleet: True from within one is the client's, and so is nothing from none", async () => {
  const built = await formed({ "bound:RejectInvite": true });
  const { pilots, session, handle } = built;
  const turnDown = async (said) => {
    const moniker = await pilots.bindObject("fleetObjectHandler", "MachoBindObject", [[FLEET + 1]], null, WHO, handle);
    return pilots.callBoundMethod("fleetObjectHandler", "RejectInvite", said, null, WHO, handle, moniker.boundHandle);
  };
  const counted = () => { const row = pilots.callLedger().find((each) => each.pair === "fleetObjectHandler.RejectInvite"); return [row.calls, row.statuses]; };
  // In the fleet it formed.
  assert.equal((await turnDown([true])).result, true);
  assert.deepEqual(counted(), [1, { same: 1 }]);
  await turnDown([]);
  await turnDown([false]);
  assert.deepEqual(counted(), [3, { same: 1, differs: 2 }]);
  // Out of it: the session's fleet is none, whatever object is still held.
  intoFleet(session, null);
  await turnDown([]);
  await turnDown([false]);
  assert.deepEqual(counted(), [5, { same: 3, differs: 2 }]);
  await turnDown([true]);
  assert.deepEqual(counted(), [6, { same: 3, differs: 3 }]);
  // Each went as it was said, on the invitation's own Moniker.
  assert.deepEqual(onObjects(session, "RejectInvite").map(([, , args, kwargs]) => [args, kwargs]), [[[true], null], [[], null], [[false], null], [[], null], [[false], null], [[true], null]]);
});

// ── a place in space bookmarked ──────────────────────────────────────────────
//
// bookmarkSvc.ACLBookmarkLocation (614 to 617): bp = michelle.GetRemotePark(); with none, UserError
// BkmMustBeInFlight and nothing asked; otherwise bp.BookmarkLocation(itemID, folderID, name, comment, expiry,
// subfolderID=subfolderID). In no Tranquility recording.

test("a place bookmarked by beyonce's name is bookmarked on the ballpark's own object, the subfolder by keyword; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.BookmarkLocation"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:BookmarkLocation": [900001, null, 5, 1.5, 2.5, 3.5, 30000142, null] } }, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.BookmarkLocation");
  const plain = [1000000012345, 7000001, "A spot", "a note", 2];
  // The name and the note as the client's edits give them, unicode (bookmarkLocationWindow.py Confirm, 212 to 219:
  // the label field's text and the notes editor's); in all else as it came.
  const typed = [1000000012345, 7000001, { type: "wstring", value: "A spot" }, { type: "wstring", value: "a note" }, 2];
  const sent = await built.pilots.callMethod("beyonce", "BookmarkLocation", plain, { subfolderID: null }, WHOSE, handle);
  assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "BookmarkLocation", [900001, null, 5, 1.5, 2.5, 3.5, 30000142, null]]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "BookmarkLocation", args: typed, kwargs: { subfolderID: null } });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "BookmarkLocation"), false, "nothing was asked of the service by name");
  assert.deepEqual(row().statuses, { reshaped: 1 });
  // With no subfolder said, None is said for it by keyword, as the client says it.
  await built.pilots.callMethod("beyonce", "BookmarkLocation", plain, null, WHOSE, handle);
  assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [typed, { subfolderID: null }]);
  assert.deepEqual(row().statuses, { reshaped: 2 });
  // What is not the client's form is counted as not the client's; its note is still the editor's.
  await built.pilots.callMethod("beyonce", "BookmarkLocation", [1000000012345, 7000001, "", "a note", 2], null, WHOSE, handle);
  assert.deepEqual([session.boundCalls.at(-1).args, session.boundCalls.at(-1).kwargs], [[1000000012345, 7000001, "", { type: "wstring", value: "a note" }, 2], null]);
  assert.deepEqual(row().statuses, { reshaped: 2, differs: 1 });
  assert.deepEqual(hand.errors, []);

  // Docked: the client says it must be in flight, and asks nothing. Asked all the same, the call is refused here and not sent.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "BookmarkLocation", plain, { subfolderID: null }, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.BookmarkLocation"), false, "and what was not sent is not counted");
});

// ── a lock and a letting go, counted by what the ship has locked ─────────────
//
// targetMgr.TryLockTarget (1307) asks no lock of a thing it has locked, UnlockTarget (1384) lets go only of one
// it has, and CancelAddTarget (1298) is of a lock still being made.

test("a lock asked of a thing the ship has locked, a letting go of one it has not, and a made lock called off are counted as not the client's", async () => {
  const hand = handTicked();
  const allowed = new Set([...TARGET_PAIRS, "dogmaIM.CancelAddTarget"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetTargets": idsOf(9001), "bound:GetTargeters": idsOf(), "bound:AddTarget": [1, idsOf(9001)], "bound:RemoveTarget": null, "bound:CancelAddTarget": null } },
    { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { pilots, session } = built;
  arriveOnGrid(hand, 9001, 9002);
  const ask = (method, id) => pilots.callMethod("dogmaIM", method, [id], null, WHOSE, handle);
  const counted = () => Object.fromEntries(pilots.callLedger().filter((row) => /Target$/.test(row.pair) && !/Get/.test(row.pair)).map((row) => [row.pair.replace("dogmaIM.", ""), row.statuses]));
  // The ship has 9001 locked, by the server's own list.
  assert.deepEqual((await pilots.callMethod("dogmaIM", "GetTargets", [], null, WHOSE, handle)).result.items, [9001]);
  await ask("AddTarget", 9002);
  await ask("RemoveTarget", 9001);
  await ask("CancelAddTarget", 9002);
  assert.deepEqual(counted(), { AddTarget: { reshaped: 1 }, RemoveTarget: { reshaped: 1 }, CancelAddTarget: { reshaped: 1 } });
  // Each of the three where the client asks none. They go all the same, as they came.
  await ask("AddTarget", 9001);
  await ask("RemoveTarget", 9003);
  await ask("CancelAddTarget", 9001);
  assert.deepEqual(counted(), { AddTarget: { reshaped: 1, differs: 1 }, RemoveTarget: { reshaped: 1, differs: 1 }, CancelAddTarget: { reshaped: 1, differs: 1 } });
  assert.deepEqual(session.boundCalls.filter((call) => /Target$/.test(call.method) && !/Get/.test(call.method)).map((call) => [call.method, call.args]),
    [["AddTarget", [9002]], ["RemoveTarget", [9001]], ["CancelAddTarget", [9002]], ["AddTarget", [9001]], ["RemoveTarget", [9003]], ["CancelAddTarget", [9001]]]);
  // The server's word of a lock lost is gone by at once.
  session.notify("OnTarget", [Buffer.from("lost"), 9001, null]);
  await ask("AddTarget", 9001);
  assert.deepEqual(counted().AddTarget, { reshaped: 2, differs: 1 });
});

test("Unlock all sends one list to the current ship's dogma object", async () => {
  const hand = handTicked();
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, "bound:GetTargets": idsOf(9001, 9002), "bound:RemoveTargets": null } },
    { ...hand.options, allowed: new Set([...TARGET_PAIRS, "dogmaIM.RemoveTargets"]) });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  arriveOnGrid(hand, 9001, 9002, 9003);
  await built.pilots.callMethod("dogmaIM", "GetTargets", [], null, WHOSE, handle);
  const args = [{ type: "list", items: [9001, 9002] }];
  await built.pilots.callMethod("dogmaIM", "RemoveTargets", args, null, WHOSE, handle);
  const releases = built.session.boundCalls.filter(call => call.method === "RemoveTargets");
  assert.deepEqual(releases.map(call => [call.args, call.kwargs]), [[args, null]]);
  assert.deepEqual(built.pilots.callLedger().find(row => row.pair === "dogmaIM.RemoveTargets").statuses, { reshaped: 1 });
});

// ── a job's dump on the game port ────────────────────────────────────────────
//
// industrySvc.InstallJob (141) and ConnectJob (307) send job.dump(). The BFF's routes hold the job as a plain
// object, which no marshal can write: until 2026-10-11 the game port answered both with "an argument that cannot
// be sent".

test("a job installed, and a job previewed, each go to the server as the client's dict, and not as the object a route holds", async () => {
  const { pilots, session, handle } = await selected(
    { answers: { "industryManager.InstallJob": 970000000000005, "industryMonitor.ConnectJob": [7, { type: "dict", entries: [] }] } },
    { allowed: new Set(["industryManager.InstallJob", "industryMonitor.ConnectJob", "industryMonitor.DisconnectJob"]) },
  );
  const place = { itemID: 60003760, typeID: 52678, ownerID: PILOT, flagID: 4, canView: true, canTake: true };
  const job = {
    blueprintID: 9988400109051, blueprintTypeID: 811, activityID: 1, facilityID: 60003760, solarSystemID: 30000142, characterID: PILOT, corporationID: 1000044,
    account: [PILOT, 1000], runs: 3, licensedRuns: 1, cost: 0, tax: 0, time: 0, materials: { 20410: 6 }, inputLocation: place, outputLocation: null, productTypeID: 0,
  };
  for (const [service, method, answer] of [["industryMonitor", "ConnectJob", [7, { type: "dict", entries: [] }]], ["industryManager", "InstallJob", 970000000000005]]) {
    const outcome = await pilots.callMethod(service, method, [job], null, FIELDS, handle);
    assert.deepEqual(outcome.result, answer, method);
    const sent = session.calls.at(-1);
    assert.deepEqual([sent.service, sent.method, sent.kwargs, sent.args.length, sent.args[0].type, sent.args[0].entries.length], [service, method, null, 1, "dict", 17], method);
    const named = Object.fromEntries(sent.args[0].entries);
    assert.deepEqual([named.blueprintID, named.account, named.materials, named.time, named.outputLocation], [9988400109051, [PILOT, 1000], { type: "dict", entries: [[20410, 6]] }, { type: "real", value: 0 }, null], method);
    assert.deepEqual([named.inputLocation.type, named.inputLocation.header[0], Object.fromEntries(named.inputLocation.header[1].entries), named.solarSystemID], ["objectex2", [{ type: "token", value: "industry.job.Location" }], place, 30000142], method);
    assert.deepEqual(pilots.callLedger().find((row) => row.pair === `${service}.${method}`).statuses, { reshaped: 1 }, method);
  }
  // The object the route held is not changed by the sending.
  assert.deepEqual([job.materials, job.time, job.inputLocation], [{ 20410: 6 }, 0, place]);
  // What is not a job's dump goes as it came, and is counted so.
  await pilots.callMethod("industryManager", "InstallJob", [{ type: "dict", entries: [] }], null, FIELDS, handle);
  assert.deepEqual(session.calls.at(-1).args, [{ type: "dict", entries: [] }]);
  assert.deepEqual(pilots.callLedger().find((row) => row.pair === "industryManager.InstallJob").statuses, { reshaped: 1, differs: 1 });
  // The monitor let go of: the client's call as it stands.
  await pilots.callMethod("industryMonitor", "DisconnectJob", [7], null, FIELDS, handle);
  assert.deepEqual([session.calls.at(-1).args, pilots.callLedger().find((row) => row.pair === "industryMonitor.DisconnectJob").statuses], [[7], { same: 1 }]);
});

// The warps on the wire: what the game port sends for each thing a route warps to, whatever keywords the route
// gave. (The ledger's own tests say why each is so: gamePortRetailCalls.test.js.)

test("a warp goes on the ballpark's object with the client's keywords for what it is to, and is counted as it was made", async () => {
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.GetFormations", "beyonce.CmdWarpToStuff"]);
  const built = build({ ...IN_SPACE }, { ...handTicked().options, allowed });
  const handle = (await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS)).bridgeSessionID;
  const { pilots, session } = built;
  const park = await pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  const fly = (args, kwargs = null) => pilots.callBoundMethod("beyonce", "CmdWarpToStuff", args, kwargs, WHOSE, handle, park.boundHandle);
  const real = (value) => ({ type: "real", value });
  // As the routes send them: an item's range every time, the others' only above nought, a launch's never.
  await fly(["item", 40000001], { minRange: 0 });
  await fly(["char", 140000002]);
  await fly(["bookmark", 900000008]);
  await fly(["bookmark", 900000009], { minRange: 20000 });
  await fly(["scan", "QEE-288"]);
  await fly(["launch", 1000001]);
  assert.deepEqual(session.boundCalls.slice(-6).map((call) => [call.args, call.kwargs]), [
    [["item", 40000001], { minRange: 0 }],
    [["char", 140000002], { minRange: real(0) }],
    [["bookmark", 900000008], { minRange: real(0), fleet: false }],
    [["bookmark", 900000009], { minRange: real(20000), fleet: false }],
    [["scan", "QEE-288"], { minRange: null, fleet: false }],
    [["launch", 1000001], null],
  ]);
  // Two as the client sends them, four made so here.
  assert.deepEqual(ledgerOf(pilots, "beyonce.CmdWarpToStuff"), [{ same: 2, reshaped: 4 }, "eve/client/script/remote/michelle.py:737"]);
  // A warp that is none of a client's goes as it was given, and is counted as differing.
  await fly(["item", 40000001], { minRange: 0, fleet: true });
  assert.deepEqual([session.boundCalls.at(-1).kwargs, ledgerOf(pilots, "beyonce.CmdWarpToStuff")[0]], [{ minRange: 0, fleet: true }, { same: 2, reshaped: 4, differs: 1 }]);
  // So does a warp to the ship the session is flying, which the client's menu sends nothing for.
  await fly(["item", SHIP], { minRange: 0 });
  assert.deepEqual([session.boundCalls.at(-1).args, ledgerOf(pilots, "beyonce.CmdWarpToStuff")[0]], [["item", SHIP], { same: 2, reshaped: 4, differs: 2 }]);
});

// ── a warp asked by the page itself ──────────────────────────────────────────
//
// The page asks beyonce.CmdWarpToStuff by its name (bridge/movementWrites.ts), with what the client's caller sends.
// The client makes it on the ballpark's own object (michelle.py 737): so does the transport.

test("a warp asked by beyonce's name is made on the ballpark's own object as it was sent, counted the client's, and remembered as a warp on a handle is; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdWarpToStuff"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdWarpToStuff");

  // menusvc.py 1427 and 1428: a scan result's own site, as an item, with no range and fleet=False.
  const asASite = { minRange: null, fleet: false };
  const sent = await built.pilots.callMethod("beyonce", "CmdWarpToStuff", ["item", 5380000140002], asASite, WHOSE, handle);
  assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdWarpToStuff", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdWarpToStuff", args: ["item", 5380000140002], kwargs: asASite });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdWarpToStuff"), false, "nothing was asked of the service by name");
  assert.deepEqual(row().statuses, { same: 1 });

  // By the result's label, where the client's suite has no site of its own for it: the client's too.
  await built.pilots.callMethod("beyonce", "CmdWarpToStuff", ["scan", "QEE-288"], asASite, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdWarpToStuff", args: ["scan", "QEE-288"], kwargs: asASite });
  assert.deepEqual(row().statuses, { same: 2 });

  // With nothing said of a range, it is given the client's keywords, as a warp on a handle is.
  await built.pilots.callMethod("beyonce", "CmdWarpToStuff", ["scan", "QEE-288"], null, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1).kwargs, asASite);
  assert.deepEqual(row().statuses, { same: 2, reshaped: 1 });
  assert.deepEqual(hand.errors, []);

  // Docked: the client finds no park and does nothing. Asked all the same, the call is refused here and not sent.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdWarpToStuff", ["item", 5380000140002], asASite, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdWarpToStuff"), false, "and what was not sent is not counted");
});

test("a bookmark's warp asked by name with a range the page can say goes with the client's float, counted the client's; a launch's goes with nothing", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdWarpToStuff"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdWarpToStuff");

  // movementFunctions.py 419: minRange a float from the bookmark's menu, and fleet=False. The page's JSON says 0.
  await built.pilots.callMethod("beyonce", "CmdWarpToStuff", ["bookmark", 900001732], { minRange: 0, fleet: false }, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdWarpToStuff", args: ["bookmark", 900001732], kwargs: { minRange: { type: "real", value: 0 }, fleet: false } });
  assert.deepEqual(row().statuses, { same: 1 });

  // journal.py 453: the launch's number, and nothing else.
  await built.pilots.callMethod("beyonce", "CmdWarpToStuff", ["launch", 910000001], null, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdWarpToStuff", args: ["launch", 910000001], kwargs: null });
  assert.deepEqual(row().statuses, { same: 2 });
  assert.deepEqual(hand.errors, []);
});

test("the autopilot's warp asked by beyonce's name is made on the ballpark's own object, counted the client's with the one thing, and remembered as a warp on a handle is; docked, nothing is sent", async () => {
  const hand = handTicked();
  const allowed = new Set(["beyonce.MachoBindObject", "beyonce.CmdWarpToStuffAutopilot"]);
  const built = build(IN_SPACE, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { session } = built;
  const row = () => built.pilots.callLedger().find((each) => each.pair === "beyonce.CmdWarpToStuffAutopilot");

  // autopilot.py 465: GetRemotePark().CmdWarpToStuffAutopilot(destinationID).
  const sent = await built.pilots.callMethod("beyonce", "CmdWarpToStuffAutopilot", [50000001], null, WHOSE, handle);
  assert.deepEqual([sent.service, sent.method, sent.result], ["beyonce", "CmdWarpToStuffAutopilot", null]);
  assert.deepEqual(session.boundCalls.at(-1), { objectID: "N=1:1", method: "CmdWarpToStuffAutopilot", args: [50000001], kwargs: null });
  assert.equal(session.calls.some((call) => call.service === "beyonce" && call.method === "CmdWarpToStuffAutopilot"), false, "nothing was asked of the service by name");
  assert.deepEqual(row().statuses, { same: 1 });

  // What is not the client's goes as it came, and is counted as not the client's.
  await built.pilots.callMethod("beyonce", "CmdWarpToStuffAutopilot", [50000001, 10000], null, WHOSE, handle);
  assert.deepEqual(session.boundCalls.at(-1).args, [50000001, 10000]);
  assert.deepEqual(row().statuses, { same: 1, differs: 1 });
  assert.deepEqual(hand.errors, []);

  // Docked: the client's autopilot has no park to ask. Asked all the same, the call is refused here and not sent.
  const docked = await selected({}, { allowed });
  const sentBefore = docked.session.sent.length;
  await assert.rejects(docked.pilots.callMethod("beyonce", "CmdWarpToStuffAutopilot", [50000001], null, WHOSE, docked.handle), (error) => error.code === "CALL_REFUSED" && /in space/.test(error.message));
  assert.equal(docked.session.sent.length, sentBefore, "nothing was sent");
  assert.equal(docked.pilots.callLedger().some((each) => each.pair === "beyonce.CmdWarpToStuffAutopilot"), false, "and what was not sent is not counted");
});

test("a mission's location warped to on the agent's bound object goes as the client sends it: its six, the formation's settings a dict in the client's order, counted the client's", async () => {
  const allowed = new Set(["agentMgr.MachoBindObject", "agentMgr.WarpToLocation"]);
  const { pilots, session, handle } = await selectedInSpace({ allowed });
  const agent = (await pilots.bindObject("agentMgr", "MachoBindObject", [3018920], null, WHOSE, handle)).boundHandle;
  const row = () => pilots.callLedger().find((each) => each.pair === "agentMgr.WarpToLocation");

  // movementFunctions.py 416, as Tranquility has it. The page writes the settings' names in an order of its own.
  await pilots.callBoundMethod("agentMgr", "WarpToLocation", ["dungeon", 0, 0, false, null, { formationSize: 10000, formationSpacing: 1000, formationType: 0 }], null, WHOSE, handle, agent);
  const sent = session.boundCalls.at(-1);
  assert.deepEqual([sent.method, sent.args.slice(0, 5), sent.kwargs], ["WarpToLocation", ["dungeon", 0, 0, false, null], null]);
  assert.deepEqual(sent.args[5], { type: "dict", entries: [["formationType", 0], ["formationSpacing", 1000], ["formationSize", 10000]] });
  assert.deepEqual([row().statuses, row().source], [{ same: 1 }, "eve/client/script/ui/services/menuSvcExtras/movementFunctions.py:416"]);

  // What is none of the client's goes as it came, and is counted so: a fleet's warp.
  await pilots.callBoundMethod("agentMgr", "WarpToLocation", ["dungeon", 0, 0, true, null, { formationType: 0, formationSpacing: 1000, formationSize: 10000 }], null, WHOSE, handle, agent);
  assert.deepEqual(session.boundCalls.at(-1).args[3], true);
  assert.deepEqual(row().statuses, { same: 1, differs: 1 });
});

// ── a pilot's bookmarks, asked for as its character is chosen and kept ───────
//
// bookmarkSvc.ACLPrimeBookmarks (157 to 177): folders, bookmarks, subfolders =
// self.accessGroupBookmarkMgr.GetMyActiveBookmarks(), once, and the three kept. The service works its own writes
// and the server's four notices of a shared folder into what it keeps, and takes out a bookmark whose time has run
// out by its own clock (RemoveExpiredBookmarks, 186 to 192). Here what is kept is let go at a write or a notice, and
// asked for when it is next wanted (keptReads.js); the clock's part is done as the client does it. Each of
// Tranquility's three recordings of a login has the asking once, and this server's log of a retail client's login
// has it once, after the journal's.

const BOOKMARKS = "accessGroupBookmarkMgr.GetMyActiveBookmarks";
/** Every call of the manager's by which the client's bookmark service changes a bookmark, a folder or a subfolder (bookmarkSvc.py). */
const BOOKMARK_WRITES = ["AddFolder", "UpdateFolder", "DeleteFolder", "AddToKnownFolders", "RemoveFromKnownFolders", "UpdateKnownFolderState", "BookmarkStaticLocation",
  "UpdateBookmark", "DeleteBookmarks", "MoveBookmarksToFolderAndSubfolder", "CopyBookmarksToFolderAndSubfolder", "CreateSubfolder", "UpdateSubfolder", "DeleteSubfolder"];
const BOOKMARK_PAIRS = { allowed: new Set([BOOKMARKS, "accessGroupBookmarkMgr.GetFolderInfo", "accessGroupBookmarkMgr.SearchFoldersWithAdminAccess", "someService.GetMyActiveBookmarks",
  ...BOOKMARK_WRITES.map((method) => `accessGroupBookmarkMgr.${method}`)]) };
/** A time as the server's clock counts it, off the wire. */
const filetimeOf = (ms) => BigInt(ms) * 10000n + 116444736000000000n;
const aKeyVal = (fields) => ({ type: "object", name: "util.KeyVal", args: { type: "dict", entries: Object.entries(fields) } });
/** A bookmark as this server answers one: a KeyVal, the time it runs out among its names. */
const aBookmark = (bookmarkID, expiry = null) => aKeyVal({ bookmarkID, folderID: 500001, itemID: null, typeID: 5, flag: null, memo: "A spot", expiry, locationID: 30000142, subfolderID: null, creatorID: PILOT });
/** The manager's three lists: one folder, the bookmarks given, no subfolder. */
const threeLists = (...bookmarks) => [{ type: "list", items: [aKeyVal({ folderID: 500001, isPersonal: true, isActive: true, accessLevel: 1 })] }, { type: "list", items: bookmarks }, { type: "list", items: [] }];
/** The bookmarks in the three lists as the transport hands them on, each by its ID; a row that is no KeyVal by what it is. */
const bookmarkIDs = (result) => result[1].items.map((row) => (row && row.type === "object" ? row.args.entries.find(([name]) => name === "bookmarkID")[1] : "no KeyVal"));
/** A pilot whose bookmark manager answers one bookmark, numbered by which asking it is the answer of. */
async function withBookmarks(more = {}) {
  const asked = { times: 0 };
  const chosen = await selected({ answers: { [BOOKMARKS]: () => { asked.times += 1; return threeLists(aBookmark(900000 + asked.times)); }, ...more } }, BOOKMARK_PAIRS);
  /** Which asking the bookmarks handed on are the answer of. */
  const bookmarks = async (args = [], kwargs = null) => bookmarkIDs((await chosen.pilots.callMethod("accessGroupBookmarkMgr", "GetMyActiveBookmarks", args, kwargs, FIELDS, chosen.handle)).result)[0] - 900000;
  return { ...chosen, asked, bookmarks };
}

test("a pilot's bookmarks are asked for as its character is chosen, once, and kept, as the client's bookmark service keeps them", async () => {
  const { pilots, session, handle, asked, bookmarks } = await withBookmarks({ "accessGroupBookmarkMgr.SearchFoldersWithAdminAccess": "the folders administered" });
  // bookmarkSvc.ACLPrimeBookmarks (163): by name, with nothing, after the journal's asking and the fighters', as a
  // client asks this server (its own login has them in that order).
  const chosen = session.calls.map((call) => `${call.service}.${call.method}`);
  const journal = chosen.lastIndexOf("agentMgr.GetMyJournalDetails");
  assert.ok(journal >= 0);
  assert.deepEqual(chosen.slice(journal + 1, journal + 4), [
    "monolithTaskTrackerMgr.GetCompletedAchievementsAndClientEventCount", "fighterMgr.GetFightersForShip", BOOKMARKS,
  ]);
  assert.deepEqual(session.calls.filter((call) => call.service === "accessGroupBookmarkMgr").map((call) => [call.method, call.args, call.kwargs]), [["GetMyActiveBookmarks", [], null]]);
  // Read as often as it is wanted, by name and with nothing: what was answered at the choosing, and nothing sent.
  assert.deepEqual([await bookmarks(), await bookmarks(), await bookmarks(), asked.times], [1, 1, 1, 1]);
  assert.deepEqual(ledgerOf(pilots, BOOKMARKS), [{ same: 1 }, "eve/client/script/ui/shared/bookmarks/bookmarkSvc.py:163"]);
  // Two at once that find nothing kept ask once.
  session.notify("OnSharedBookmarksFolderDeleted", [500002]);
  assert.deepEqual([...(await Promise.all([bookmarks(), bookmarks()])), asked.times], [2, 2, 2]);
  // A read of the same name on another service is that service's own, each time.
  await pilots.callMethod("someService", "GetMyActiveBookmarks", [], null, FIELDS, handle);
  await pilots.callMethod("someService", "GetMyActiveBookmarks", [], null, FIELDS, handle);
  assert.equal(session.calls.filter((call) => call.service === "someService").length, 2);
  // And another read of the manager's, with nothing too, is its own: asked each time, and answered as it is answered.
  const administered = async () => (await pilots.callMethod("accessGroupBookmarkMgr", "SearchFoldersWithAdminAccess", [], null, FIELDS, handle)).result;
  assert.deepEqual([await administered(), await administered()], ["the folders administered", "the folders administered"]);
  assert.equal(session.calls.filter((call) => call.method === "SearchFoldersWithAdminAccess").length, 2);
  // The client asks with nothing. An asking with something beside it is no call of its: sent each time, with
  // nothing kept of it and what is kept left as it is.
  assert.deepEqual([await bookmarks([500001]), await bookmarks([500001]), await bookmarks([], { all: true }), await bookmarks(), asked.times], [3, 4, 5, 2, 5]);
  assert.deepEqual(ledgerOf(pilots, BOOKMARKS)[0], { same: 2, differs: 3 });
});

test("the bookmarks kept are let go at the server's word of a shared folder, and at the pilot's own write of a bookmark, a folder or a subfolder, done or refused", async () => {
  let refuse = false;
  const writes = Object.fromEntries(BOOKMARK_WRITES.map((method) => [`accessGroupBookmarkMgr.${method}`, () => { if (refuse) throw refusedBy("NotNow"); return null; }]));
  const { pilots, session, handle, asked, bookmarks } = await withBookmarks(writes);
  assert.equal(await bookmarks(), 1);
  const forgets = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([await bookmarks(), await bookmarks(), asked.times], [before + 1, before + 1, before + 1], what);
  };
  const keeps = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([await bookmarks(), asked.times], [before, before], what);
  };
  // bookmarkSvc.py 232, 322, 332 and 343: the four notices the service has of a shared folder.
  for (const [notice, args] of [
    ["OnSharedBookmarksFolderUpdated", [[[[500002], "bookmarksAdded", { type: "list", items: [] }]]]],
    ["OnSharedBookmarksFolderDeleted", [500002]],
    ["OnSharedBookmarksFoldersAccessLost", [[500002]]],
    ["OnSharedBookmarksFoldersAccessChanged", [{ type: "dict", entries: [[500002, 2]] }]],
  ]) await forgets(notice, () => session.notify(notice, args));
  // Each of the service's own writes on the manager, done;
  for (const method of BOOKMARK_WRITES) await forgets(method, () => pilots.callMethod("accessGroupBookmarkMgr", method, [500001], null, FIELDS, handle));
  // and refused, since a refusal may come after the server changed something.
  refuse = true;
  for (const method of BOOKMARK_WRITES) await forgets(`${method}, refused`, () => rejects(pilots.callMethod("accessGroupBookmarkMgr", method, [500001], null, FIELDS, handle), "CALL_REFUSED"));
  // A read of the manager's and another service's notices leave them kept.
  await keeps("a folder read", () => pilots.callMethod("accessGroupBookmarkMgr", "GetFolderInfo", [500001], null, FIELDS, handle));
  await keeps("other notices", () => { session.notify("OnOfficeRentalChange", [1000044, 7]); session.notify("OnSharedBookmarksSomethingElse", [500002]); session.notify("OnNewCalendarEvent", [1, 7]); });
});

// bookmarkSvc.ACLBookmarkLocation (617 to 619) and NewBookmarkCreated (634 to 640): the park answers the bookmark's
// ID, its item, its type, its place, its system and when it runs out; with an ID among them the client makes a
// bookmark of the eight and of what it sent, keeps it beside the rest, and asks nothing.

/** A pilot in space whose bookmark manager answers one bookmark, numbered by the asking, and whose park answers a bookmarking as the test says. */
async function inSpaceWithBookmarks(saved, initial = n => threeLists(aBookmark(900000 + n))) {
  const hand = handTicked();
  const asked = { times: 0 };
  const allowed = new Set([BOOKMARKS, "beyonce.MachoBindObject", "beyonce.BookmarkLocation", "beyonce.BookmarkScanResult", "beyonce.CmdStop"]);
  const built = build({ ...IN_SPACE, answers: { ...IN_SPACE.answers, [BOOKMARKS]: () => { asked.times += 1; return initial(asked.times); }, "bound:BookmarkLocation": saved, "bound:BookmarkScanResult": [900077, null, 5, 1.5, 2.5, 3.5, 30000142, null] } }, { ...hand.options, allowed });
  const { bridgeSessionID: handle } = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const read = async () => (await built.pilots.callMethod("accessGroupBookmarkMgr", "GetMyActiveBookmarks", [], null, WHOSE, handle)).result;
  const bookmark = (args, kwargs = { subfolderID: null }) => built.pilots.callMethod("beyonce", "BookmarkLocation", args, kwargs, WHOSE, handle);
  return { ...built, hand, handle, asked, read, bookmark };
}
/** The client's five for a place bookmarked: the item, the folder, the name, the comment, and how long it lasts. */
const A_PLACE = [1000000012345, 7000001, "A spot", "a note", 2];
/** A bookmark as the transport hands one on, by its names in order. */
const namesAndValues = (row) => row.args.entries;

test("packed bookmarks survive expiry, local park additions, ID replacement and shared-folder invalidation", async () => {
  const rows = (...list) => ({ type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }],
    { type: "dict", entries: [] }], list, dict: [] });
  const location = (bookmarkID, expiry) => ({ type: "packedrow", fields: { bookmarkID, expiry, folderID: 500001, locationID: 30000142 } });
  const initial = n => [threeLists()[0], rows(location(42, null), location(44, null), location(50 + n, filetimeOf(0))), rows()];
  let id = 45;
  const { read, asked, bookmark, session } = await inSpaceWithBookmarks(() => [id, null, 5, 1, 2, 3, 30000142, null], initial);
  const active = await read();
  assert.equal(active[1].type, "objectex2");
  assert.deepEqual(active[1].list.map(row => row.fields.bookmarkID), [42, 44]);
  await bookmark(A_PLACE);
  id = 42;
  await bookmark(A_PLACE);
  const updated = await read();
  assert.deepEqual(updated[1].items.map(row => row.fields?.bookmarkID ?? Object.fromEntries(row.args.entries).bookmarkID), [44, 45, 42]);
  assert.equal(asked.times, 1);
  session.notify("OnSharedBookmarksFolderDeleted", [500002]);
  assert.equal((await read())[1].type, "objectex2");
  assert.equal(asked.times, 2);
});

test("a place bookmarked on the ballpark's object is kept beside the rest as the client keeps it, and nothing is asked for it", async () => {
  const NOW = 1_700_000_000_000;
  const runsOut = filetimeOf(NOW + 172_800_000);
  let answer = [7000042, null, 5, 1.5, 2.5, 3.5, 30000142, runsOut];
  const { session, asked, read, bookmark, hand, pilots, handle } = await inSpaceWithBookmarks(() => answer);
  assert.deepEqual([bookmarkIDs(await read()), asked.times], [[900001], 1]);
  // By beyonce's name, as the client asks it.
  await bookmark(A_PLACE);
  const after = await read();
  assert.deepEqual([bookmarkIDs(after), bookmarkIDs(await read()), asked.times], [[900001, 7000042], [900001, 7000042], 1], "kept beside the rest, and nothing asked");
  // The client's own fifteen, in its order: what the park answered, what was sent (the name and the note unicode, as
  // the client's edits give them), the pilot, and the clock.
  assert.deepEqual([after[1].items[1].type, after[1].items[1].name], ["object", "util.KeyVal"]);
  assert.deepEqual(namesAndValues(after[1].items[1]), [
    ["bookmarkID", 7000042], ["folderID", 7000001], ["itemID", null], ["typeID", 5], ["flag", null], ["memo", { type: "wstring", value: "A spot" }],
    ["created", { type: "long", value: String(filetimeOf(NOW)) }], ["expiry", { type: "long", value: String(runsOut) }],
    ["x", 1.5], ["y", 2.5], ["z", 3.5], ["locationID", 30000142], ["note", { type: "wstring", value: "a note" }], ["subfolderID", null], ["creatorID", PILOT],
  ]);
  // The folders and the subfolders are as they were answered.
  assert.deepEqual([after.length, after[0].items.length, after[2].items.length], [3, 1, 0]);
  // On a handle of the park's, into a subfolder: kept the same way, the subfolder with it.
  const { boundHandle } = await pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  answer = [7000043, null, 5, 4.5, 5.5, 6.5, 30000142, null];
  await pilots.callBoundMethod("beyonce", "BookmarkLocation", [1000000012345, 7000001, "Another", "", 0], { subfolderID: 7000009 }, WHOSE, handle, boundHandle);
  const withThird = await read();
  assert.deepEqual([bookmarkIDs(withThird), asked.times], [[900001, 7000042, 7000043], 1]);
  const third = Object.fromEntries(namesAndValues(withThird[1].items[2]));
  assert.deepEqual([third.memo, third.note, third.subfolderID, third.expiry, third.x], [{ type: "wstring", value: "Another" }, "", 7000009, null, 4.5]);
  // The one that runs out is gone by the clock, as any is; the rest stay, and nothing is asked.
  session.serverNowMs = NOW + 172_800_001;
  assert.deepEqual([bookmarkIDs(await read()).includes(7000042), asked.times], [false, 1]);
  assert.deepEqual(hand.errors, []);
});

test("a bookmark answered with the ID of one that is kept takes its place, one answered with no ID changes nothing, and a refusal changes nothing", async () => {
  let answer = [900001, null, 5, 9.5, 9.5, 9.5, 30000142, null];
  let refuse = false;
  const { asked, read, bookmark, hand } = await inSpaceWithBookmarks(() => { if (refuse) throw refusedBy("BkmNotAvailable"); return answer; });
  assert.deepEqual([bookmarkIDs(await read()), asked.times], [[900001], 1]);
  // The client keeps its bookmarks by their IDs: one of the same ID is the one kept from then on.
  await bookmark(A_PLACE);
  const kept = await read();
  assert.deepEqual([bookmarkIDs(kept), Object.fromEntries(namesAndValues(kept[1].items[0])).x, asked.times], [[900001], 9.5, 1]);
  // `if bookmarkID:` (618). With none, nothing is made.
  for (const none of [0, null]) {
    answer = [none, null, 5, 1.5, 2.5, 3.5, 30000142, null];
    await bookmark(A_PLACE);
    assert.deepEqual([bookmarkIDs(await read()), asked.times], [[900001], 1], String(none));
  }
  // A refusal reaches the client as an error, and its bookmarks are as they were.
  refuse = true;
  await rejects(bookmark(A_PLACE), "CALL_REFUSED");
  assert.deepEqual([bookmarkIDs(await read()), asked.times], [[900001], 1]);
  assert.deepEqual(hand.errors, []);
});

test("a bookmarking that is not the client's, or is answered with what is not the eight, lets the bookmarks kept go; a scan result's does; an order to the ship does not", async () => {
  let answer = [7000042, null, 5, 1.5, 2.5, 3.5, 30000142, null];
  const { asked, read, bookmark, hand, pilots, handle } = await inSpaceWithBookmarks(() => answer);
  const lettingGo = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([bookmarkIDs(await read()), bookmarkIDs(await read()), asked.times], [[900000 + before + 1], [900000 + before + 1], before + 1], what);
  };
  assert.deepEqual([bookmarkIDs(await read()), asked.times], [[900001], 1]);
  // No name: the client names every bookmark it makes, and this is none of its calls (retailCalls.js, bookmarking).
  await lettingGo("not the client's form", () => bookmark([1000000012345, 7000001, "", "a note", 2], null));
  // What is not the eight is nothing to make a bookmark of.
  for (const odd of [null, "saved", [7000042, null, 5], { type: "list", items: [] }]) {
    answer = odd;
    await lettingGo(`answered ${JSON.stringify(odd)}`, () => bookmark(A_PLACE));
  }
  // bookmarkSvc.ACLBookmarkScanResult (629): a scan result's place is the client's to work in too, and is not worked in here.
  const { boundHandle } = await pilots.bindObject("beyonce", "MachoBindObject", [], null, WHOSE, handle);
  await lettingGo("a scan result's place", () => pilots.callBoundMethod("beyonce", "BookmarkScanResult", [30000142, "A site", "", "ABC-123", 7000001, 0], { subfolderID: null }, WHOSE, handle, boundHandle));
  // An order to the ship changes no bookmark.
  const before = asked.times;
  await pilots.callMethod("beyonce", "CmdStop", [], null, WHOSE, handle);
  await pilots.callBoundMethod("beyonce", "CmdStop", [], null, WHOSE, handle, boundHandle);
  assert.deepEqual([bookmarkIDs(await read()), asked.times], [[900000 + before], before]);
  assert.deepEqual(hand.errors, []);
});

test("a bookmark whose time has run out by the server's clock is not handed on, and nothing is asked for that", async () => {
  const NOW = 1_700_000_000_000;
  let asked = 0;
  const lists = () => {
    asked += 1;
    return threeLists(aBookmark(1), aBookmark(2, filetimeOf(NOW + 60_000)), aBookmark(3, 0), aBookmark(4, filetimeOf(NOW + 120_000)), { type: "list", items: [5] });
  };
  const { pilots, session, handle } = await selected({ serverNow: NOW, answers: { [BOOKMARKS]: lists } }, BOOKMARK_PAIRS);
  const read = async () => (await pilots.callMethod("accessGroupBookmarkMgr", "GetMyActiveBookmarks", [], null, FIELDS, handle)).result;
  // bookmarkSvc.RemoveExpiredBookmarks (188): `if bookmark.expiry and bookmark.expiry < now`. None has run out yet.
  assert.deepEqual(bookmarkIDs(await read()), [1, 2, 3, 4, "no KeyVal"]);
  // At its own tick a bookmark is there still; a millisecond on, it is not. One with no time, or with nought for
  // one, never runs out, and a row whose time cannot be read is left.
  session.serverNowMs = NOW + 60_000;
  assert.deepEqual(bookmarkIDs(await read()), [1, 2, 3, 4, "no KeyVal"]);
  session.serverNowMs = NOW + 60_001;
  assert.deepEqual(bookmarkIDs(await read()), [1, 3, 4, "no KeyVal"]);
  session.serverNowMs = NOW + 500_000;
  const late = await read();
  assert.deepEqual(bookmarkIDs(late), [1, 3, "no KeyVal"]);
  // The folders and the subfolders are as they were answered, and nothing was asked again.
  assert.deepEqual([late.length, late[0].items.length, late[2].items.length, asked], [3, 1, 0, 1]);
});

test("a manager that refuses fails no choosing, an answer that is not its three lists is handed on and not kept, and a refusal keeps nothing", async () => {
  let answer = null;
  let refuse = true;
  let asked = 0;
  const { pilots, handle } = await selected({ answers: { [BOOKMARKS]: () => { asked += 1; if (refuse) throw refusedBy("NotNow"); return answer; } } }, BOOKMARK_PAIRS);
  const read = async () => (await pilots.callMethod("accessGroupBookmarkMgr", "GetMyActiveBookmarks", [], null, FIELDS, handle)).result;
  // Refused at the choosing, which went on; and refused where it is next wanted, for who wanted it.
  assert.equal(asked, 1);
  await rejects(read(), "CALL_REFUSED");
  refuse = false;
  // Nothing: asked for at each reading.
  assert.deepEqual([await read(), await read(), asked], [null, null, 4]);
  // Two lists, and three of which one is no list: neither is the manager's answer, and neither is kept.
  answer = [{ type: "list", items: [] }, { type: "list", items: [] }];
  assert.deepEqual([(await read()).length, (await read()).length, asked], [2, 2, 6]);
  answer = [{ type: "list", items: [] }, "no list", { type: "list", items: [] }];
  assert.deepEqual([(await read())[1], (await read())[1], asked], ["no list", "no list", 8]);
  // The three lists: kept from then on.
  answer = threeLists(aBookmark(7));
  assert.deepEqual([bookmarkIDs(await read()), bookmarkIDs(await read()), bookmarkIDs(await read()), asked], [[7], [7], [7], 9]);
});

// ── a structure's services, as the client's structure services service keeps them ────────────────────────────
//
// eve/client/script/ui/services/structure/structureServices.py, whole. Tranquility's recordings of a client that
// docks in a citadel, and of one that logs in docked in one, each have structureSettings::CharacterGetServices
// args=(structureID,) once, answered a dict of each service to what it charges.

const STRUCTURE_SERVICES = "structureSettings.CharacterGetServices";
const OTHER_STRUCTURE = STRUCTURE + 7;
const SERVICES_PAIRS = { allowed: new Set([STRUCTURE_SERVICES, "structureSettings.CharacterHasSetting"]) };

/**
 * A pilot chosen docked in a structure (the server's session change names the structure, and no station), or one
 * chosen as the stand-in's is (`chosenIn`: null). Every asking of a structure's services is counted and listed,
 * and answered a dict whose one service charges the count, so that one answer is told from another.
 */
async function withStructureServices({ chosenIn = STRUCTURE, refuses = () => false } = {}, pilotOptions = SERVICES_PAIRS) {
  const asked = { times: 0, of: [] };
  const answers = {
    [STRUCTURE_SERVICES]: (args) => {
      asked.times += 1;
      asked.of.push(args[0]);
      if (refuses(asked.times)) throw refusedBy("NotNow");
      return { type: "dict", entries: [[8, asked.times]] };
    },
  };
  let built = null;
  if (chosenIn !== null) {
    answers["charUnboundMgr.SelectCharacterID"] = (args) => {
      const session = built.session;
      Object.assign(session.attributes, { charid: BigInt(args[0]), corpid: 1000044, solarsystemid2: SYSTEM, solarsystemid: SYSTEM, shipid: SHIP, structureid: chosenIn });
      session.change({ charid: [null, args[0]], corpid: [null, 1000044], solarsystemid: [null, SYSTEM], structureid: [null, chosenIn] });
      return null;
    };
  }
  built = build({ answers }, pilotOptions);
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { pilots, session } = built;
  const handle = outcome.bridgeSessionID;
  /** What the services of a structure are answered: the count their one service charges. */
  const services = async (structureID = STRUCTURE) => (await pilots.callMethod("structureSettings", "CharacterGetServices", [structureID], null, FIELDS, handle)).result.entries[0][1];
  /** The pilot docks in a structure, leaves one, or goes from one to another, as the server's session change says it. */
  const moves = async (from, to) => {
    if (to === null) delete session.attributes.structureid;
    else session.attributes.structureid = to;
    session.change({ structureid: [from, to] });
    await settled();
  };
  return { pilots, session, handle, asked, services, moves };
}

test("a structure's services are asked once as its pilot is chosen docked in it, and answered from what is kept", async () => {
  const { pilots, session, handle, asked, services } = await withStructureServices();
  // structureServices._FetchOnlineServices (54 to 58), at the session change that has the structure: by name, with the structure's ID.
  assert.deepEqual([asked.times, asked.of], [1, [STRUCTURE]]);
  assert.deepEqual(session.calls.filter((call) => call.service === "structureSettings").map((call) => [call.method, call.args, call.kwargs]), [["CharacterGetServices", [STRUCTURE], null]]);
  // Among a choosing's reads it comes where the lobby's come, before the pilot's applications are asked for.
  assert.ok(session.sent.indexOf("CharacterGetServices") > session.sent.indexOf("GetInitialState"));
  assert.ok(session.sent.indexOf("CharacterGetServices") < session.sent.indexOf("GetMyApplications"));
  // structureServices.CharacterGetServices (29 to 33): the docked structure's are what is kept.
  assert.deepEqual([await services(), await services(), await services(), asked.times], [1, 1, 1, 1]);
  assert.deepEqual(ledgerOf(pilots, STRUCTURE_SERVICES), [{ same: 1 }, "eve/client/script/ui/services/structure/structureServices.py:56"]);
  // Two at once that find nothing kept ask once.
  session.notify("OnStructureServiceChanged", [STRUCTURE]);
  assert.deepEqual([...(await Promise.all([services(), services()])), asked.times], [2, 2, 2]);
  // Another structure's are asked for each time, and are not kept (35); nor do they take the place of what is.
  assert.deepEqual([await services(OTHER_STRUCTURE), await services(OTHER_STRUCTURE), asked.of.slice(-2), await services()], [3, 4, [OTHER_STRUCTURE, OTHER_STRUCTURE], 2]);
  assert.equal(asked.times, 4);
  // Another read of the structure settings', of the same structure, is asked each time, and is not the services kept.
  const setting = async () => (await pilots.callMethod("structureSettings", "CharacterHasSetting", [STRUCTURE], null, FIELDS, handle)).result;
  assert.deepEqual([await setting(), await setting(), session.calls.filter((call) => call.method === "CharacterHasSetting").length, asked.times], [null, null, 2, 4]);
});

test("the services kept are let go when the server says that structure's changed, and in another structure or in none", async () => {
  const { session, asked, services, moves } = await withStructureServices();
  assert.equal(await services(), 1);
  const forgets = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([await services(), await services(), asked.times], [before + 1, before + 1, before + 1], what);
  };
  const keeps = async (what, change) => {
    const before = asked.times;
    await change();
    assert.deepEqual([await services(), asked.times], [before, before], what);
  };
  // structureServices.OnStructureServiceChanged (48 to 52): of the structure the session is in, asked afresh.
  await forgets("the structure's own services changed", () => session.notify("OnStructureServiceChanged", [STRUCTURE]));
  await forgets("its ID as the wire has a big one", () => session.notify("OnStructureServiceChanged", [BigInt(STRUCTURE)]));
  await forgets("told twice", () => { session.notify("OnStructureServiceChanged", [STRUCTURE]); session.notify("OnStructureServiceChanged", [STRUCTURE]); });
  await keeps("another structure's services changed", () => session.notify("OnStructureServiceChanged", [OTHER_STRUCTURE]));
  await keeps("a notice that names no structure", () => { session.notify("OnStructureServiceChanged", []); session.notify("OnStructureServiceChanged", [null]); });
  await keeps("another notice", () => { session.notify("OnOfficeRentalChange", [STRUCTURE, 7]); session.notify("OnStructureSomethingElse", [STRUCTURE]); });
  await keeps("another ship, in the same structure", async () => { session.change({ shipid: [SHIP, 77] }); await settled(); });

  // structureServices.OnSessionChanged (21 to 24): docked in another structure, its services are asked for at
  // once, and are what is kept from then on; the first structure's are another structure's now.
  const before = asked.times;
  await moves(STRUCTURE, OTHER_STRUCTURE);
  assert.deepEqual([asked.times, asked.of.at(-1)], [before + 1, OTHER_STRUCTURE]);
  assert.deepEqual([await services(OTHER_STRUCTURE), await services(OTHER_STRUCTURE), asked.times], [before + 1, before + 1, before + 1]);
  assert.deepEqual([await services(STRUCTURE), await services(STRUCTURE), asked.times], [before + 2, before + 3, before + 3]);
  // The notice is now of the structure the pilot is in.
  const now = asked.times;
  session.notify("OnStructureServiceChanged", [STRUCTURE]);
  assert.deepEqual([await services(OTHER_STRUCTURE), asked.times], [before + 1, now]);
  session.notify("OnStructureServiceChanged", [OTHER_STRUCTURE]);
  assert.deepEqual([await services(OTHER_STRUCTURE), asked.times], [now + 1, now + 1]);

  // Out of every structure nothing is asked for, and nothing is kept: a structure's are asked for each time.
  const undocked = asked.times;
  await moves(OTHER_STRUCTURE, null);
  assert.equal(asked.times, undocked);
  assert.deepEqual([await services(OTHER_STRUCTURE), await services(OTHER_STRUCTURE), asked.times], [undocked + 1, undocked + 2, undocked + 2]);
  // Docked again, they are asked for as the pilot docks, once.
  await moves(null, STRUCTURE);
  assert.deepEqual([asked.times, asked.of.at(-1), await services(), asked.times], [undocked + 3, STRUCTURE, undocked + 3, undocked + 3]);
});

test("a pilot chosen in a station, or in space, is asked no structure's services, until it docks in one", async () => {
  const docked = await withStructureServices({ chosenIn: null });
  assert.deepEqual([docked.asked.times, docked.session.attributes.stationid], [0, STATION]);
  // Out of the station and into a structure: asked as it docks.
  delete docked.session.attributes.stationid;
  docked.session.change({ stationid: [STATION, null] });
  await settled();
  assert.equal(docked.asked.times, 0);
  await docked.moves(null, STRUCTURE);
  assert.deepEqual([docked.asked.times, docked.asked.of, await docked.services(), docked.asked.times], [1, [STRUCTURE], 1, 1]);
});

test("a choosing does not fail for a structure's services that could not be asked, and the page's read of them is held to what the page may call", async () => {
  // Refused as the character is chosen: the choosing goes on, nothing is kept, and the next read asks.
  const refused = await withStructureServices({ refuses: (times) => times === 1 });
  assert.equal(refused.asked.times, 1);
  assert.deepEqual([await refused.services(), await refused.services(), refused.asked.times], [2, 2, 2]);
  // Refused as it is read: the read fails for who asked, and the next asks again.
  const later = await withStructureServices({ refuses: (times) => times === 2 });
  later.session.notify("OnStructureServiceChanged", [STRUCTURE]);
  await assert.rejects(later.services());
  assert.deepEqual([await later.services(), later.asked.times], [3, 3]);
  // The docking asks them whatever the page may ask: where the pair is not one the page may call, the page's read is refused.
  const closed = await withStructureServices({}, { allowed: new Set(["crimewatch.GetClientStates"]) });
  assert.equal(closed.asked.times, 1);
  await rejects(closed.pilots.callMethod("structureSettings", "CharacterGetServices", [STRUCTURE], null, FIELDS, closed.handle), "CALL_NOT_ALLOWED");
  assert.equal(closed.asked.times, 1);
});

// ── the reprocessing plant's quote, asked with each item's own row ────────────────────────────────────────────
//
// reprocessing/ui/quotes.py 20: GetReprocessingSvc().GetQuotes(itemIDs, activeShipID), the items being the window's
// own dict of them, each row by its item's ID. The rows are the inventory cache's. The BFF's route names the items
// alone: the transport hands each one's row in from what the pilot's listings hold, read as the server listed it.

const PLANT_PAIRS = new Set([...LIST_PAIRS, "reprocessingSvc.MachoBindObject", "reprocessingSvc.GetQuotes", "reprocessingSvc.Reprocess"]);

test("the reprocessing plant's quote goes with each item's own row from what the pilot's listings hold, and with the ship; its reprocessing with the items a list", async () => {
  const rows = (...items) => ({ type: "list", items: items.map((fields) => ({ type: "packedrow", header: Buffer.from("a descriptor"), columns: [], fields, rleData: Buffer.from([1, 2, 3]) })) });
  const held = rows({ itemID: 501, typeID: 1230, quantity: 5000, flagID: 4 }, { itemID: 502, typeID: 1228, quantity: 300, flagID: 4 }, { itemID: 9988400109051n, typeID: 34, quantity: 7, flagID: 4 });
  // (And in the same listing something that is no row at all, and a row that is no packed row: neither is one the codec could write.)
  held.items.unshift(7, { fields: { itemID: 503, typeID: 1224, quantity: 9, flagID: 4 } });
  const { pilots, session, handle } = await selected({ answers: {
    "bound:List": () => held,
    "bound:GetQuotes": () => [0.05, { type: "dict", entries: [] }, { type: "dict", entries: [] }],
    "bound:Reprocess": () => [{ type: "list", items: [501] }, { type: "dict", entries: [] }],
  } }, { allowed: PLANT_PAIRS });
  const hangar = (await pilots.bindObject("invbroker", "GetInventory", [STATION], null, WHO, handle)).boundHandle;
  const plant = (await pilots.bindObject("reprocessingSvc", "MachoBindObject", [STATION], null, WHO, handle)).boundHandle;
  const listed = () => pilots.callBoundMethod("invbroker", "List", [4], null, WHO, handle, hangar);
  const quoted = async (itemIDs) => {
    await pilots.callBoundMethod("reprocessingSvc", "GetQuotes", [itemIDs], null, WHO, handle, plant);
    return session.boundCalls.findLast((call) => call.method === "GetQuotes").args;
  };
  // Nothing listed yet: the items are in no listing held, and go named alone.
  assert.deepEqual(await quoted([501, 502]), [[501, 502]]);
  // The plant is the reprocessing service's Moniker for where the pilot is docked, bound with its first call.
  assert.deepEqual(session.binds.filter((bind) => bind.service === "reprocessingSvc"), [{ service: "reprocessingSvc", params: STATION }]);
  assert.equal(session.carried.at(-1), "GetQuotes");

  await listed();
  const [items, ship] = await quoted([501, 502, 9988400109051]);
  assert.equal(ship, SHIP);
  assert.equal(items.type, "dict");
  // Each row as the server listed it, its text read as text and its packed bytes left: the codec writes it again from its fields.
  assert.deepEqual(items.entries.map(([itemID, row]) => [itemID, row.type, row.header, row.fields.typeID, row.fields.quantity, "rleData" in row]),
    [[501, "packedrow", "a descriptor", 1230, 5000, false], [502, "packedrow", "a descriptor", 1228, 300, false], [9988400109051, "packedrow", "a descriptor", 34, 7, false]]);
  assert.equal(items.entries[2][1].fields.itemID, 9988400109051);
  // The Moniker is kept: no second bind.
  assert.equal(session.binds.filter((bind) => bind.service === "reprocessingSvc").length, 1);
  // One item in no listing held: every item goes named alone.
  assert.deepEqual(await quoted([501, 777]), [[501, 777]]);
  // Nor is an item whose row is no packed row one the quote can be handed the row of.
  assert.deepEqual(await quoted([503]), [[503]]);
  // An unrelated change to item 1 leaves item 501 in the inventory cache.
  session.notify("OnItemChange", hangarItemChange());
  assert.deepEqual(await quoted([501]), [{ type: "dict", entries: [items.entries[0]] }, SHIP]);
  await listed();
  assert.equal((await quoted([501]))[0].type, "dict");
  assert.deepEqual(ledgerOf(pilots, "reprocessingSvc.GetQuotes"), [{ reshaped: 3, differs: 3 }, "reprocessing/ui/quotes.py:20"]);

  // The reprocessing: the items a list, the rest as the route names it.
  await pilots.callBoundMethod("reprocessingSvc", "Reprocess", [[501], STATION, PILOT, STATION, 4], null, WHO, handle, plant);
  assert.deepEqual(session.boundCalls.findLast((call) => call.method === "Reprocess"), { objectID: session.boundCalls.findLast((call) => call.method === "GetQuotes").objectID, method: "Reprocess", args: [{ type: "list", items: [501] }, STATION, PILOT, STATION, 4], kwargs: null });
  assert.deepEqual(ledgerOf(pilots, "reprocessingSvc.Reprocess"), [{ reshaped: 1 }, "reprocessing/ui/itemReprocessor.py:71"]);
});

// marketsvc.GetBrokersFeeCommissionFromStationID (161) for what is no station: the base is the structure's own
// market tax for the pilot, which marketsvc.GetMarketTaxAtStructure (237 to 239) asks of the structure's settings and
// keeps two minutes by the structure; no skill applies (242), and no standing does (745). No Tranquility recording
// has the call: the answers below are made up, in the kinds this server sends (a number, True, None).

const MARKET_TAX = "structureSettings.CharacterGetService";
const ANOTHER_STRUCTURE = 1030000000009;
const taxAskings = (session) => session.calls.filter((call) => call.service === "structureSettings").map((call) => [call.method, call.args, call.kwargs]);

test("an order in a structure names the structure's own market tax as its rate: asked of its settings as the client's market service asks it, kept two minutes by the structure, with no skill and no standing in it", async () => {
  let clockMs = 5_000_000;
  let tax = 2.5;
  // Broker Relations at five, and a station's owner with standings to the pilot: neither is in a structure's rate.
  const answers = { ...STANDING_ANSWERS, ...handlerAnswers({ "bound:GetSkills": skillsOf(skillOf(BROKER_RELATIONS, 5, 256000, 2)) }), [MARKET_TAX]: () => tax,
    "marketProxy.GetOldPriceHistory": pricesRowset(), "marketProxy.GetNewPriceHistory": pricesRowset() };
  const { pilots, session, handle } = await selected({ answers }, { allowed: FEE_PAIRS, stationOwner: ownedStation, now: () => clockMs });
  const buy = (structureID, fee = null) => pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(structureID, fee), null, WHO, handle);
  session.sent.length = 0;
  await buy(A_STRUCTURE);
  assert.deepEqual(lastMarketCall(session).args, buyOrder(A_STRUCTURE, 0.025));
  assert.equal(brokersFeeRateInStructure({ marketTax: 2.5 }), 0.025);
  // marketsvc.py 239: CharacterGetService(structureID, structures.SERVICE_MARKET), by the service's name, and
  // before the order goes.
  assert.deepEqual(taxAskings(session), [["CharacterGetService", [A_STRUCTURE, 5], null]]);
  assert.deepEqual(session.sent, ["CharacterGetService", "PlaceBuyOrder"]);
  const ledger = () => Object.fromEntries(pilots.callLedger().filter((row) => row.pair === MARKET_TAX || row.pair === "marketProxy.PlaceBuyOrder").map((row) => [row.pair, row.statuses]));
  assert.deepEqual(ledger(), { [MARKET_TAX]: { same: 1 }, "marketProxy.PlaceBuyOrder": { reshaped: 1 } });
  // Kept: two minutes on, an order asks nothing, whatever the tax is by then.
  tax = 7.3;
  clockMs += 120_000;
  await buy(A_STRUCTURE);
  assert.deepEqual([lastMarketCall(session).args[8], taxAskings(session).length], [0.025, 1]);
  // A millisecond more than two minutes since it was answered: asked again.
  clockMs += 1;
  await buy(A_STRUCTURE);
  assert.deepEqual([lastMarketCall(session).args[8], taxAskings(session).length], [0.073, 2]);
  // Another structure's is its own, asked for by itself; the first one's stays kept.
  tax = 10;
  await buy(ANOTHER_STRUCTURE);
  await buy(A_STRUCTURE);
  assert.deepEqual([lastMarketCall(session).args[8], taxAskings(session).slice(2)], [0.073, [["CharacterGetService", [ANOTHER_STRUCTURE, 5], null]]]);
  // An order that names its rate has it from its own asking: nothing is asked here, and it goes as it came.
  clockMs += 500_000;
  await buy(A_STRUCTURE, 0.05);
  assert.deepEqual([lastMarketCall(session).args[8], taxAskings(session).length], [0.05, 3]);
  // A sale in a structure: its item carries the rate, and the call names it, as a station's does.
  tax = 4;
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: A_STRUCTURE, price: 5.5, quantity: 2 }], false, 1, null], null, WHO, handle);
  assert.deepEqual([lastMarketCall(session).args[3], fieldOfSaleItem(lastMarketCall(session), "rawBrokerFeePercentage"), taxAskings(session).length], [0.04, 0.04, 4]);
  // Two items of a sale in two structures: each carries its own structure's rate (the first is kept; the other's
  // was let go long since, and is asked for), and the call names the first's (sellMulti.py 444).
  tax = 6;
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: A_STRUCTURE, price: 5.5, quantity: 2 }, { itemID: 9002, typeID: 34, stationID: ANOTHER_STRUCTURE, price: 5.5, quantity: 1 }], false, 1, null], null, WHO, handle);
  assert.deepEqual([lastMarketCall(session).args[3], lastMarketCall(session).args[0].items.map((item) => item.args.entries.find(([name]) => name === "rawBrokerFeePercentage")[1]), taxAskings(session).slice(4)],
    [0.04, [0.04, 0.06], [["CharacterGetService", [ANOTHER_STRUCTURE, 5], null]]]);
  // A sale whose item has its rate asks for none.
  clockMs += 500_000;
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[{ itemID: 9001, typeID: 34, stationID: A_STRUCTURE, price: 5.5, quantity: 2, rawBrokerFeePercentage: 0.02 }], false, 1, null], null, WHO, handle);
  assert.deepEqual([fieldOfSaleItem(lastMarketCall(session), "rawBrokerFeePercentage"), taxAskings(session).length], [0.02, 5]);
  // What is no item of a sale asks for nothing, and the sale goes as it came.
  await pilots.callMethod("marketProxy", "PlaceMultiSellOrder", [[null], false, 1, null], null, WHO, handle);
  assert.deepEqual([lastMarketCall(session).args[0], taxAskings(session).length], [[null], 5]);
});

test("what a structure answers for its market tax makes the rate as the client's Python makes it; a tax that could not be asked, or is no tax, names no rate and is not kept", async () => {
  const rateFor = async (answer) => {
    const { pilots, session, handle } = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers(), [MARKET_TAX]: answer } }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
    await pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(A_STRUCTURE), null, WHO, handle);
    return [lastMarketCall(session).args[8], Object.keys(pilots.callLedger().find((row) => row.pair === "marketProxy.PlaceBuyOrder").statuses)];
  };
  // True: a structure that names no tax of its own answers so on this server, and True over a hundred is one percent.
  assert.deepEqual(await rateFor(true), [0.01, ["reshaped"]]);
  // A whole number as the wire's long, and a real.
  assert.deepEqual(await rateFor(3n), [0.03, ["reshaped"]]);
  assert.deepEqual(await rateFor(11.5), [0.115, ["reshaped"]]);
  // None is no market there for the pilot, and False and nought no tax: a rate of nothing (marketsvc.py 165).
  // (A rate of nought goes as the client's rate goes, a float: retailCalls.js, asFloat.)
  for (const none of [null, false, 0]) assert.deepEqual(await rateFor(none), [{ type: "real", value: 0 }, ["reshaped"]], String(none));
  // What is no tax, and a tax that could not be asked: no rate is made of a guess, and the order goes as it came.
  for (const unknown of ["2.5", { type: "list", items: [] }, NaN, Infinity, () => { throw refusedBy("NotNow"); }]) {
    assert.deepEqual(await rateFor(unknown), [null, ["differs"]], String(unknown));
  }
  // What is no tax is no rate to whoever shows one either: null, and not a number that is none.
  const shown = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers(), [MARKET_TAX]: NaN } }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  assert.equal(await shown.pilots.brokersFeeRate(A_STRUCTURE, WHO, shown.handle), null);
  // A tax that could not be asked is not kept: the next order asks again.
  let asked = 0;
  const late = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers(), [MARKET_TAX]: () => { asked += 1; if (asked === 1) throw refusedBy("NotNow"); return 4; } } }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  await late.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(A_STRUCTURE), null, WHO, late.handle);
  assert.equal(lastMarketCall(late.session).args[8], null);
  await late.pilots.callMethod("marketProxy", "PlaceBuyOrder", buyOrder(A_STRUCTURE), null, WHO, late.handle);
  assert.deepEqual([lastMarketCall(late.session).args[8], asked], [0.04, 2]);
});

test("the broker's fee rate in a structure is answered for whoever shows it as an order there would name it: the tax asked first, once for two at once, and kept", async () => {
  let asked = 0;
  let answer = () => {};
  const waiting = () => { asked += 1; return new Promise((resolve) => { answer = () => resolve(2.5); }); };
  const { pilots, session, handle } = await selected({ answers: { ...STANDING_ANSWERS, ...handlerAnswers(), [MARKET_TAX]: waiting } }, { allowed: FEE_PAIRS, stationOwner: ownedStation });
  const both = Promise.all([pilots.brokersFeeRate(A_STRUCTURE, WHO, handle), pilots.brokersFeeRate(A_STRUCTURE, WHO, handle)]);
  // Both wait on the one asking.
  await new Promise((resolve) => { setImmediate(resolve); });
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(asked, 1);
  answer();
  assert.deepEqual(await both, [0.025, 0.025]);
  assert.equal(await pilots.brokersFeeRate(A_STRUCTURE, WHO, handle), 0.025);
  assert.deepEqual([asked, taxAskings(session)], [1, [["CharacterGetService", [A_STRUCTURE, 5], null]]]);
});

// ── a structure's guests, as the client's structure guests service keeps them ────────────────────────────────
//
// eve/client/script/ui/services/structure/structureGuests.py, whole. Tranquility's recordings of a client that
// docks in a citadel, and of one that logs in docked in one, each have structureGuests::GetGuests
// args=(structureID,) after the structure's services, answered a dict of each guest's three by its character; and
// OnCharacterEnteredStructure with (characterID, corporationID, None, None), OnCharacterLeftStructure with
// (characterID,). The numbers here are made up.

const STRUCTURE_GUESTS = "structureGuests.GetGuests";
const GUESTS_PAIRS = { allowed: new Set([STRUCTURE_GUESTS, STRUCTURE_SERVICES]) };

/**
 * A pilot chosen docked in a structure, or one chosen as the stand-in's is (`chosenIn`: null). Every asking of a
 * structure's guests is counted and listed, and answered a dict of the pilot alone, in a corporation that is the
 * count, so that one answer is told from another.
 */
async function withStructureGuests({ chosenIn = STRUCTURE, refuses = () => false, answers: more = {} } = {}, pilotOptions = GUESTS_PAIRS) {
  const asked = { times: 0, of: [] };
  const answers = {
    [STRUCTURE_GUESTS]: (args) => {
      asked.times += 1;
      asked.of.push(Number(args[0]));
      if (refuses(asked.times)) throw refusedBy("NotNow");
      return { type: "dict", entries: [[BigInt(PILOT), [asked.times, null, null]]] };
    },
    ...more,
  };
  let built = null;
  if (chosenIn !== null) {
    answers["charUnboundMgr.SelectCharacterID"] = (args) => {
      const session = built.session;
      Object.assign(session.attributes, { charid: BigInt(args[0]), corpid: 1000044, solarsystemid2: SYSTEM, solarsystemid: SYSTEM, shipid: SHIP, structureid: chosenIn });
      session.change({ charid: [null, args[0]], corpid: [null, 1000044], solarsystemid: [null, SYSTEM], structureid: [null, chosenIn] });
      return null;
    };
  }
  built = build({ answers }, pilotOptions);
  const outcome = await built.pilots.selectCharacter([PILOT, null, true], null, FIELDS);
  const { pilots, session } = built;
  const handle = outcome.bridgeSessionID;
  /** The guests of a structure as the page reads them: each character with its three. */
  const guests = async (structureID = STRUCTURE) => (await pilots.callMethod("structureGuests", "GetGuests", [structureID], null, FIELDS, handle)).result.entries;
  const moves = async (from, to) => {
    if (to === null) delete session.attributes.structureid;
    else session.attributes.structureid = to;
    session.change({ structureid: [from, to] });
    await settled();
  };
  return { pilots, session, handle, asked, guests, moves };
}

test("a structure's guests are asked once as its pilot is chosen docked in it, after its services, and answered from what is kept", async () => {
  const { pilots, session, asked, guests } = await withStructureGuests();
  // structureGuests.GetGuests (25): by name, with the structure the session is in.
  assert.deepEqual([asked.times, asked.of], [1, [STRUCTURE]]);
  assert.deepEqual(session.calls.filter((call) => call.service === "structureGuests").map((call) => [call.method, call.args, call.kwargs]), [["GetGuests", [STRUCTURE], null]]);
  // As the recordings have it: after the structure's services, and among the lobby's reads.
  assert.ok(session.sent.indexOf("GetGuests") > session.sent.indexOf("CharacterGetServices"));
  assert.ok(session.sent.indexOf("GetGuests") < session.sent.indexOf("GetMyApplications"));
  // The page's read is answered what is kept: a dict, each character with its three.
  assert.deepEqual([await guests(), await guests(), await guests(), asked.times], [[[PILOT, [1, null, null]]], [[PILOT, [1, null, null]]], [[PILOT, [1, null, null]]], 1]);
  assert.deepEqual(ledgerOf(pilots, STRUCTURE_GUESTS), [{ same: 1 }, "eve/client/script/ui/services/structure/structureGuests.py:25"]);
});

test("a pilot who enters the structure or leaves it changes the guests kept, and nothing is asked", async () => {
  const { session, asked, guests } = await withStructureGuests();
  session.notify("OnCharacterEnteredStructure", [140000003n, 98000000, 99000001, null]);
  assert.deepEqual([await guests(), asked.times], [[[PILOT, [1, null, null]], [140000003, [98000000, 99000001, null]]], 1]);
  session.notify("OnCharacterLeftStructure", [BigInt(PILOT)]);
  assert.deepEqual([await guests(), asked.times], [[[140000003, [98000000, 99000001, null]]], 1]);
  // A station's notices are not a structure's.
  session.notify("OnCharNowInStation", [[140000004, 1000044, null, null]]);
  session.notify("OnCharNoLongerInStation", [[140000003, 98000000, 99000001, null]]);
  assert.deepEqual([await guests(), asked.times], [[[140000003, [98000000, 99000001, null]]], 1]);
});

test("the guests kept are let go in another structure or in none, and asked for as the pilot docks in one", async () => {
  const { session, asked, guests, moves } = await withStructureGuests();
  assert.equal((await guests()).length, 1);
  // Another ship in the same structure: what is kept stays.
  session.change({ shipid: [SHIP, 77] });
  await settled();
  assert.deepEqual([(await guests())[0][1][0], asked.times], [1, 1]);
  // structureGuests.DoSessionChanging (31): another structure, and its guests are asked for as the pilot docks there.
  await moves(STRUCTURE, OTHER_STRUCTURE);
  assert.deepEqual([asked.times, asked.of.at(-1)], [2, OTHER_STRUCTURE]);
  assert.deepEqual([(await guests(OTHER_STRUCTURE))[0][1][0], (await guests(OTHER_STRUCTURE))[0][1][0], asked.times], [2, 2, 2]);
  // The first structure's are not the docked structure's now: asked each time, as it was sent, and nothing kept of it.
  assert.deepEqual([(await guests(STRUCTURE))[0][1][0], (await guests(STRUCTURE))[0][1][0], asked.times, asked.of.slice(-2)], [3, 4, 4, [STRUCTURE, STRUCTURE]]);
  assert.deepEqual([(await guests(OTHER_STRUCTURE))[0][1][0], asked.times], [2, 4]);
  // Out of every structure nothing is asked for, nothing is kept, and a notice changes nothing.
  await moves(OTHER_STRUCTURE, null);
  assert.equal(asked.times, 4);
  session.notify("OnCharacterEnteredStructure", [140000003, 98000000, null, null]);
  assert.deepEqual([(await guests(OTHER_STRUCTURE)).length, asked.times], [1, 5]);
  // Docked again: asked for as the pilot docks, once, and the page is answered that.
  await moves(null, STRUCTURE);
  assert.deepEqual([asked.times, asked.of.at(-1), (await guests())[0][1][0], asked.times], [6, STRUCTURE, 6, 6]);
  // Out of the structure and into the same one: what was kept was let go at the leaving, and the docking asks.
  await moves(STRUCTURE, null);
  await moves(null, STRUCTURE);
  assert.deepEqual([asked.times, (await guests())[0][1][0], asked.times], [7, 7, 7]);
});

test("a pilot chosen in a station, or in space, is asked no structure's guests, until it docks in one", async () => {
  const docked = await withStructureGuests({ chosenIn: null });
  assert.deepEqual([docked.asked.times, docked.session.attributes.stationid], [0, STATION]);
  delete docked.session.attributes.stationid;
  docked.session.change({ stationid: [STATION, null] });
  await settled();
  assert.equal(docked.asked.times, 0);
  await docked.moves(null, STRUCTURE);
  assert.deepEqual([docked.asked.times, docked.asked.of, (await docked.guests())[0][1][0], docked.asked.times], [1, [STRUCTURE], 1, 1]);
  // As a pilot docks the services are asked first, then the guests.
  assert.ok(docked.session.sent.lastIndexOf("GetGuests") > docked.session.sent.lastIndexOf("CharacterGetServices"));
});

test("a choosing does not fail for guests that could not be asked; an answer that is no dict is handed on and not kept; and the page's read is held to what the page may call", async () => {
  // Refused as the character is chosen: the choosing goes on, nothing is kept, and the next read asks.
  const refused = await withStructureGuests({ refuses: (times) => times === 1 });
  assert.equal(refused.asked.times, 1);
  assert.deepEqual([(await refused.guests())[0][1][0], (await refused.guests())[0][1][0], refused.asked.times], [2, 2, 2]);
  // Two at once that find nothing kept ask once.
  const twice = await withStructureGuests({ refuses: (times) => times === 1 });
  assert.deepEqual([...(await Promise.all([twice.guests(), twice.guests()])).map((entries) => entries[0][1][0]), twice.asked.times], [2, 2, 2]);
  // An answer that is no dict is what the page is answered, each time it asks.
  let times = 0;
  const odd = await withStructureGuests({ answers: { [STRUCTURE_GUESTS]: () => { times += 1; return null; } } });
  const read = async () => (await odd.pilots.callMethod("structureGuests", "GetGuests", [STRUCTURE], null, FIELDS, odd.handle)).result;
  assert.deepEqual([await read(), await read(), times], [null, null, 3]);
  // The docking asks them whatever the page may ask: where the pair is not one the page may call, the page's read is refused.
  const closed = await withStructureGuests({}, { allowed: new Set(["crimewatch.GetClientStates"]) });
  assert.equal(closed.asked.times, 1);
  await rejects(closed.pilots.callMethod("structureGuests", "GetGuests", [STRUCTURE], null, FIELDS, closed.handle), "CALL_NOT_ALLOWED");
  assert.equal(closed.asked.times, 1);
});

test("a claim of redeem tokens is the client's, and the tokens are fetched afresh before it is answered", async () => {
  // redeemsvc.py ClaimRedeemTokens (99 to 131): the claim, then OnRedeemingQueueUpdated's fetch (127), whatever the claim made.
  let left = { type: "list", items: ["two tokens"] };
  const { pilots, session, handle } = await selected({ answers: {
    "userSvc.GetRedeemTokens": () => left,
    "userSvc.ClaimRedeemTokens": () => { left = { type: "list", items: [] }; return { type: "dict", entries: [["errors", { type: "list", items: [] }]] }; },
  } }, { allowed: new Set(["userSvc.GetRedeemTokens", "userSvc.ClaimRedeemTokens"]) });
  const asked = () => session.calls.filter((call) => call.service === "userSvc").map((call) => [call.method, call.args, call.kwargs]);
  assert.deepEqual(asked(), [["GetRedeemTokens", [], null]]);
  const claimed = await pilots.callMethod("userSvc", "ClaimRedeemTokens", [[[101, null]], PILOT], { useHomeStation: false }, WHO, handle);
  assert.deepEqual(asked(), [
    ["GetRedeemTokens", [], null],
    ["ClaimRedeemTokens", [list([[101, null]]), PILOT], { useHomeStation: false }],
    ["GetRedeemTokens", [], null],
  ]);
  assert.equal(claimed.method, "ClaimRedeemTokens");
  // What is read next is what was fetched after the claim, from what is kept.
  const read = await pilots.callMethod("userSvc", "GetRedeemTokens", [], null, WHO, handle);
  assert.deepEqual(read.result, { type: "list", items: [] });
  assert.equal(asked().length, 3);
});

test("a failed post-claim redeem refresh is retried by the next read, without retrying the claim", async () => {
  const queued = { type: "list", items: ["token 101"] };
  const empty = { type: "list", items: [] };
  const outcome = { type: "dict", entries: [["errors", { type: "list", items: [] }]] };
  let reads = 0;
  let claims = 0;
  const { pilots, handle } = await selected({ answers: {
    "userSvc.GetRedeemTokens": () => {
      reads += 1;
      if (reads === 2) throw new Error("temporary post-claim read failure");
      return reads === 1 ? queued : empty;
    },
    "userSvc.ClaimRedeemTokens": () => { claims += 1; return outcome; },
  } }, { allowed: new Set(["userSvc.GetRedeemTokens", "userSvc.ClaimRedeemTokens"]) });
  const claimed = await pilots.callMethod("userSvc", "ClaimRedeemTokens", [[[101, null]], PILOT], { useHomeStation: false }, WHO, handle);
  assert.deepEqual(claimed.result, outcome, "the successful claim survives its failed follow-up read");
  const read = () => pilots.callMethod("userSvc", "GetRedeemTokens", [], null, WHO, handle);
  assert.deepEqual((await read()).result, empty, "Refresh must not return already-redeemed tokens");
  assert.deepEqual((await read()).result, empty);
  assert.deepEqual([reads, claims], [3, 1], "only the failed read is retried, then its result is kept");
});

test("an older redeem fetch cannot restore stale tokens after a failed post-claim refresh", async () => {
  const queued = { type: "list", items: ["token 101"] };
  const empty = { type: "list", items: [] };
  let finishOlder;
  let olderStarted;
  const older = new Promise((resolve) => { finishOlder = resolve; });
  const started = new Promise((resolve) => { olderStarted = resolve; });
  let reads = 0;
  let claims = 0;
  let activeReads = 0;
  let maximumReads = 0;
  const { pilots, session, handle } = await selected({ answers: {
    "userSvc.GetRedeemTokens": async () => {
      const number = ++reads;
      maximumReads = Math.max(maximumReads, ++activeReads);
      try {
        if (number === 2) { olderStarted(); await older; return queued; }
        if (number === 3) throw new Error("post-claim fetch failed after the older snapshot arrived");
        return number === 1 ? queued : empty;
      } finally {
        activeReads -= 1;
      }
    },
    "userSvc.ClaimRedeemTokens": () => { claims += 1; return { type: "dict", entries: [] }; },
  } }, { allowed: new Set(["userSvc.GetRedeemTokens", "userSvc.ClaimRedeemTokens"]) });
  session.notify("OnRedeemingQueueUpdated");
  await started;
  const claimed = pilots.callMethod("userSvc", "ClaimRedeemTokens", [[[101, null]], PILOT], { useHomeStation: false }, WHO, handle);
  await new Promise((resolve) => setImmediate(resolve));
  let answered = false;
  const reading = pilots.callMethod("userSvc", "GetRedeemTokens", [], null, WHO, handle).then((answer) => { answered = true; return answer; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answered, false, "the page's read waits for the queued refreshes");
  finishOlder();
  await claimed;
  assert.deepEqual((await reading).result, empty);
  assert.deepEqual([reads, claims, maximumReads], [4, 1, 1], "fetches remain serialized across a claim and an explicit read");
});

test("a failed redeem refresh preserves the original claim refusal and lets a later read recover", async () => {
  const queued = { type: "list", items: ["token 101"] };
  let reads = 0;
  let claims = 0;
  const { pilots, handle } = await selected({ answers: {
    "userSvc.GetRedeemTokens": () => {
      if (++reads === 2) throw new Error("temporary refresh failure");
      return queued;
    },
    "userSvc.ClaimRedeemTokens": () => { claims += 1; throw refusedBy("RedeemNoDestination"); },
  } }, { allowed: new Set(["userSvc.GetRedeemTokens", "userSvc.ClaimRedeemTokens"]) });
  await rejects(pilots.callMethod("userSvc", "ClaimRedeemTokens", [[[101, null]], PILOT], { useHomeStation: false }, WHO, handle),
    "CALL_REFUSED", /RedeemNoDestination/);
  const read = await pilots.callMethod("userSvc", "GetRedeemTokens", [], null, WHO, handle);
  assert.deepEqual(read.result, queued, "a refused claim did not consume the token");
  assert.deepEqual([reads, claims], [3, 1], "recovery refetches instead of silently serving the old cache");
});

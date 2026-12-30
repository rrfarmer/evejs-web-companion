import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";

register("./svelteSsrHook.ts", import.meta.url);

const { render } = await import("svelte/server");
const { createClientStore } = await import("../store/clientStore.ts");
const { decodeFleetCenter } = await import("../bridge/fleetCenter.ts");
const { default: FleetCenter } = await import("./FleetCenter.svelte");
const { default: FleetRespawn } = await import("./FleetRespawn.svelte");
const { default: PanelHost } = await import("./PanelHost.svelte");

function fakeFlow(): unknown {
  return new Proxy({}, { get: () => async () => {} });
}

const READ_NAMES = [
  "GetInitState",
  "GetWings",
  "GetMotd",
  "GetJoinRequests",
  "GetFleetComposition",
] as const;

function keyVal(entries: readonly (readonly [string, unknown])[]) {
  return { type: "object", name: "util.KeyVal", args: { type: "dict", entries } };
}

function noFleet(message = "FleetNotFound") {
  return decodeFleetCenter({
    ok: true,
    characterID: 140000005,
    fleetID: null,
    reads: Object.fromEntries(
      READ_NAMES.map((name) => [name, { error: "CALL_REFUSED", message }]),
    ),
  } as never);
}

function populatedFleet() {
  const squad = keyVal([["squadID", 700001], ["name", "Logistics"]]);
  const wing = keyVal([
    ["wingID", 800001],
    ["name", "Support Wing"],
    ["squads", { type: "dict", entries: [[700001, squad]] }],
  ]);
  const leader = keyVal([
    ["charID", 140000005],
    ["wingID", null],
    ["squadID", null],
    ["role", 1],
    ["job", 2],
    ["shipTypeID", 670],
    ["stationID", 60003760],
    ["solarSystemID", 30000142],
  ]);
  const member = keyVal([
    ["charID", 140000002],
    ["wingID", 800001],
    ["squadID", 700001],
    ["role", 4],
    ["job", 0],
    ["shipTypeID", 587],
    ["stationID", null],
    ["solarSystemID", 30000144],
  ]);
  const emptyDict = { type: "dict", entries: [] };
  return decodeFleetCenter({
    ok: true,
    characterID: 140000005,
    fleetID: null,
    reads: {
      GetInitState: {
        result: keyVal([
          ["motd", "Anchor on the support wing."],
          ["fleetID", 654500010000],
          ["members", { type: "dict", entries: [[140000005, leader], [140000002, member]] }],
          ["squads", { type: "dict", entries: [[700001, squad]] }],
          ["wings", { type: "dict", entries: [[800001, wing]] }],
        ]),
      },
      GetWings: { result: { type: "dict", entries: [[800001, wing]] } },
      GetMotd: { result: "Anchor on the support wing." },
      GetJoinRequests: { result: emptyDict },
      GetFleetComposition: { result: { type: "list", items: [] } },
    },
  } as never);
}

function loadSnapshot(
  store: ReturnType<typeof createClientStore>,
  snapshot: ReturnType<typeof decodeFleetCenter>,
): void {
  store.apply({
    type: "fleet/loaded",
    ...snapshot,
    readError: snapshot.availability === "unavailable" ? "Fleet membership could not be read just now." : null,
    refreshedAtMs: 100,
  });
}

test("flight fleet menus work in both rosters and the pilot moves before the composition cache expires", () => {
  const store = createClientStore();
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000005, characterName: "Fleet Boss", stationID: null, structureID: null,
    solarSystemID: 30000142, corporationID: 98000001,
  } });
  store.apply({ type: "names/resolved", entries: {
    "type:23911": "Thanatos", "station:60003760": "Former station", "system:30002249": "Ruchy", "system:30000144": "Perimeter",
  } });
  loadSnapshot(store, populatedFleet());
  store.apply({ type: "flight/status", status: {
    shipID: 1990000520, shipTypeID: 23911, inSpace: true, docked: false, solarSystemID: 30002249, stationID: null,
  } as never });
  const renderRoster = (fleetRosterFlat: boolean, retail: boolean) => render(FleetCenter as never, {
    props: { store, flow: fakeFlow(), fleetRosterFlat },
    context: new Map<string, unknown>([["retailChrome", retail], ["fleetRosterMenu", () => []]]),
  } as never).body;
  for (const flat of [false, true]) {
    const html = renderRoster(flat, true);
    assert.match(html, /data-fleet-pilot="140000005"/);
    assert.match(html, /data-fleet-pilot="140000002"/);
    assert.match(html, /Thanatos\s*·\s*Ruchy/);
    assert.match(html, /Perimeter/);
    assert.doesNotMatch(html, /Former station/);
  }
  assert.doesNotMatch(renderRoster(false, false), /data-fleet-pilot/);
});

test("Fleet Center has honest loading, fleetless and unavailable states", () => {
  const initial = render(FleetCenter as never, {
    props: { store: createClientStore(), flow: fakeFlow() },
  } as never).body;
  assert.match(initial, /Reading your fleet membership/);
  assert.doesNotMatch(initial, /You are not in a fleet/);

  const fleetlessStore = createClientStore();
  loadSnapshot(fleetlessStore, noFleet());
  const fleetless = render(FleetCenter as never, {
    props: { store: fleetlessStore, flow: fakeFlow() },
  } as never).body;
  assert.match(fleetless, /You are not in a fleet/);
  assert.match(fleetless, /Form fleet/);
  assert.match(fleetless, /No pending invitation/);

  const failedStore = createClientStore();
  loadSnapshot(failedStore, noFleet("Gateway unavailable"));
  const failed = render(FleetCenter as never, {
    props: { store: failedStore, flow: fakeFlow() },
  } as never).body;
  assert.match(failed, /Fleet status unavailable/);
  assert.doesNotMatch(failed, /Form fleet/);
});

test("fleet respawn lists the pilot, system and jumps from the current character's location", () => {
  const store = createClientStore();
  const display = () => render(FleetRespawn as never, { props: { store, flow: fakeFlow() } } as never).body;
  assert.match(display(), /No respawn points available/);
  store.apply({ type: "character/online", station: null, character: {
    characterID: 140000005, characterName: "Fleet Boss", stationID: 60003760, structureID: null,
    solarSystemID: 30000142, corporationID: 98000001,
  } });
  store.apply({ type: "names/resolved", entries: { "character:140000002": "Logi Pilot", "system:30000144": "Perimeter" } });
  store.apply({ type: "names/autopilot-jumps", jumps: { "30000142:30000144": 1 } });
  store.apply({ type: "fleet/respawn-points", points: [{ characterID: 140000002, solarSystemID: 30000144 }] });
  const body = display();
  assert.match(body, /Logi Pilot[\s\S]*Perimeter[\s\S]*>1<\/td>/);
  assert.doesNotMatch(body, /140000002|30000144|No respawn points/);
});

test("Fleet Center renders resolved roster hierarchy and never primary raw IDs", () => {
  const store = createClientStore();
  store.apply({
    type: "names/resolved",
    entries: {
      "character:140000005": "Fleet Boss",
      "character:140000002": "Logi Pilot",
      "type:670": "Capsule",
      "type:587": "Rifter",
      "station:60003760": "Jita IV - Moon 4",
      "system:30000144": "Perimeter",
    },
  });
  loadSnapshot(store, populatedFleet());

  const body = render(FleetCenter as never, {
    props: { store, flow: fakeFlow() },
  } as never).body;
  for (const text of [
    "2 members",
    "Fleet hierarchy",
    "Fleet command",
    "Support Wing",
    "Logistics",
    "Fleet Boss",
    "Logi Pilot",
    "Rifter",
    "Perimeter",
    "Anchor on the support wing",
  ]) {
    assert.match(body, new RegExp(text));
  }
  for (const rawID of [
    "654500010000",
    "140000005",
    "140000002",
    "800001",
    "700001",
    "60003760",
    "30000144",
  ]) {
    assert.equal(body.includes(rawID), false, `${rawID} leaked into the rendered Fleet Center`);
  }
});

test("Fleet Center names an observed invitation and PanelHost routes the Fleet tab", () => {
  const store = createClientStore();
  loadSnapshot(store, noFleet());
  store.apply({
    type: "names/resolved",
    entries: { "character:140000002": "Wing Commander" },
  });
  store.apply({
    type: "fleet/pending-invite",
    invite: { fleetID: 654500010000, inviterID: 140000002, receivedAtMs: 200 },
  });

  const body = render(PanelHost as never, {
    props: { store, flow: fakeFlow(), tab: "fleet" },
  } as never).body;
  assert.match(body, /Fleet Center/);
  assert.match(body, /Wing Commander/);
  assert.match(body, /Accept invitation/);
  // An invitation can be turned down, beside where it is accepted.
  assert.match(body, />\s*Decline\s*</);
  assert.equal(body.includes("654500010000"), false);
  assert.equal(body.includes("140000002"), false);
});

test("only the explicit Fleet Center controls may submit one action for the current membership and invitation", () => {
  // fleetSvc.CreateFleet, Invite and LeaveFleet have no browser confirmation.
  // The accept and decline controls themselves answer OnFleetInvite.
  const source = readFileSync(new URL("./FleetCenter.svelte", import.meta.url), "utf8");
  const guardedCalls = [
    ["formFleet", "formFleet", "activeSetup?.name ?? null", '$fleet.availability !== "not-in-fleet"'],
    ["acceptInvite", "acceptFleetInvite", "invite.fleetID", "inFleet || !invite"],
    ["declineInvite", "declineFleetInvite", "invite.fleetID", "inFleet || !invite"],
    ["inviteMember", "inviteFleetMember", "inviteeID", "!inFleet || inviteeID === null"],
    ["leaveFleet", "leaveFleet", "", "!inFleet"],
  ] as const;
  assert.match(source, /onclick=\{\(\) => void acceptInvite\(\)\}>\s*Accept invitation\s*<\/button>/);
  assert.match(source, /onclick=\{\(\) => void declineInvite\(\)\}>\s*Decline\s*<\/button>/);
  for (const [handler, mutation, args, guard] of guardedCalls) {
    const body = source.split("async function " + handler + "(): Promise<void> {")[1]?.split("\n  }")[0];
    assert.ok(body, handler);
    const action = "await flow." + mutation + "(" + args + ");";
    const check = "if (busy || " + guard + ") return;";
    assert.ok(body.includes(check) && body.indexOf(action) > body.indexOf(check), mutation);
    assert.equal(source.split("flow." + mutation + "(").length - 1, 1, mutation);
    const callers = source.split("\n").filter(line => line.includes(handler + "()") && !line.includes("async function") && !line.includes("flow."));
    assert.ok(callers.length, handler);
    for (const line of callers) {
      assert.match(line, handler === "inviteMember" ? /<form onsubmit=/ : /<button .*disabled=\{busy\} onclick=/);
    }
  }
});

test("Fleet Center shows a member's ship and place from the fleet's composition, where its record no longer has them", () => {
  const record = (charID: number, more: readonly (readonly [string, unknown])[] = []) => keyVal([["charID", charID], ["wingID", null], ["squadID", null], ["role", 1], ["job", 0], ...more]);
  const entry = (characterID: number, shipTypeID: number, stationID: number | null, solarSystemID: number) =>
    keyVal([["characterID", characterID], ["shipTypeID", shipTypeID], ["stationID", stationID], ["solarSystemID", solarSystemID], ["skills", { type: "list", items: [] }], ["skillIDs", { type: "list", items: [] }]]);
  const snapshot = decodeFleetCenter({
    ok: true,
    characterID: 140000005,
    fleetID: null,
    reads: {
      GetInitState: { result: keyVal([
        ["motd", ""],
        ["fleetID", 654500010000],
        // The first has changed since it joined (six fields); the second's record is as it joined, in another ship.
        ["members", { type: "dict", entries: [[140000005, record(140000005)], [140000002, record(140000002, [["shipTypeID", 670], ["stationID", 60003760], ["solarSystemID", 30000142]])]] }],
        ["wings", { type: "dict", entries: [] }],
      ]) },
      GetWings: { result: { type: "dict", entries: [] } },
      GetMotd: { result: "" },
      GetJoinRequests: { result: { type: "dict", entries: [] } },
      GetFleetComposition: { result: { type: "list", items: [entry(140000005, 587, null, 30000144), entry(140000002, 648, 60000004, 30002780)] } },
    },
  } as never);
  const store = createClientStore();
  store.apply({
    type: "names/resolved",
    entries: {
      "character:140000005": "Fleet Boss", "character:140000002": "Logi Pilot",
      "type:587": "Rifter", "type:648": "Badger", "type:670": "Capsule",
      "system:30000144": "Perimeter", "station:60000004": "Muvolailen X - Moon 3", "station:60003760": "Jita IV - Moon 4",
    },
  });
  loadSnapshot(store, snapshot);
  const body = render(FleetCenter as never, { props: { store, flow: fakeFlow() } } as never).body;
  for (const text of ["Rifter", "Perimeter", "Badger", "Muvolailen X - Moon 3"]) assert.match(body, new RegExp(text));
  for (const stale of ["Capsule", "Jita IV", "Ship unavailable", "Location unavailable"]) assert.equal(body.includes(stale), false, stale);
});

// (The Fleet window said what the pilot was told of an invitation it sent until 2026-10-15. The client's fleet window
// says nothing of it: the client puts it up as a strip (fleetSvc.OnFleetJoinReject, 1217 to 1223).)

// What the server tells the player unasked, put up as the client puts it up (gameui.py OnRemoteMessage:
// prompt_player_fsd_dialog(msgID, dict)): the dialog it names, with its dict, among the flow's dialogs said.

import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { render } from "svelte/server";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import type { Session } from "./sessions.ts";

register("../ui/svelteSsrHook.ts", import.meta.url);

const PILOT = 90000001;

interface PushSource {
  onmessage: ((event: { data: string }) => void) | null;
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

async function online(tacticalMessagesEnabled?: () => boolean) {
  const store = createClientStore();
  const fetchImpl = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
    const path = String(input);
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    let answer: unknown = { ok: true };
    if (path === "/api/bridge/select") {
      answer = { ok: true, character: { characterID: body.characterID, characterName: "Test Pilot", stationID: 60003760, structureID: null, solarSystemID: 30000142, corporationID: 1000044 }, droneRecoveryCheckID: "check-1" };
    } else if (path === "/api/bridge/call") {
      answer = { ok: true, service: body.service, method: body.method, result: null, notifications: [] };
    }
    return { ok: true, status: 200, async json() { return answer; } };
  }) as unknown as typeof fetch;
  const sources: PushSource[] = [];
  const eventSource = (): PushSource => {
    const source: PushSource = { onmessage: null, onopen: null, onerror: null, close() {} };
    sources.push(source);
    return source;
  };
  const flow = createAppFlow(store, { fetch: fetchImpl, eventSource, gamePortStreamOnly: true, tacticalMessagesEnabled });
  await flow.selectCharacter(PILOT);
  await new Promise((resolve) => setTimeout(resolve, 25));
  const source = sources[0];
  assert.ok(source, "coming online opens the live channel");
  source.onopen?.();
  let sequence = 0;
  const push = async (method: string, args: readonly unknown[], replay = false) => {
    sequence += 1;
    const data = JSON.stringify({
      source: "game-port", apiVersion: 1, type: "event", cursor: { epoch: "epoch-1", sequence },
      event: { kind: "notification", notification: { kind: "client", service: null, method, args, kwargs: null } },
    });
    source.onmessage?.({ data });
    if (replay) source.onmessage?.({ data });
    await new Promise((resolve) => setTimeout(resolve, 25));
  };
  const said = () => flow.dialogsSaid.get().map(({ dialog, values, fallback }) => ({ dialog, values, fallback }));
  return { store, flow, push, said };
}

const FORCED = "OnCloakModuleForceDeactivated";
const proximity = { type: "dict", entries: [["proximityTypeID", 1932]] };
test("forced decloaks keep the cause and arguments and sound once per game-port notice", async () => {
  const pilot = await online();
  const heard: string[] = [];
  const off = pilot.flow.notificationCue.subscribe(cue => { if (cue) heard.push(cue); });
  try {
    for (const [dialog, values] of [
      ["CloakDeactivatedByProximityToType", proximity],
      ["CloakDeactivatedByDecloakEmitter", { type: "dict", entries: [["emitterTypeID", 58904], ["emitterOwnerID", PILOT + 1]] }],
      ["CloakDeactivatedByTrap", { type: "dict", entries: [["trapTypeID", 58904]] }],
      ["CloakingDisengagedPolicePursuit", { type: "dict", entries: [] }],
    ] as const) {
      await pilot.push(FORCED, [dialog, values], true);
      const shown = pilot.flow.dialogsSaid.get().at(-1)!;
      assert.equal(shown.dialog, dialog);
      assert.deepEqual(shown.values, values);
      assert.equal(shown.fallbackType, "notify");
      assert.doesNotMatch(shown.fallback, /no words/);
    }
    await pilot.push(FORCED, [null]);
    assert.equal(pilot.said().length, 4);
    await pilot.push("OnRemoteMessage", ["CloakDeactivatedByProximityToType", proximity]);
    assert.equal(pilot.said().length, 5);
    assert.deepEqual(heard, Array(4).fill("ui_forced_decloak_play"));
  } finally { off(); await pilot.flow.logout(); }
});

test("each live notification uses its own cue, including consecutive sounds of the same type", async () => {
  const pilot = await online();
  const heard: string[] = [];
  const off = pilot.flow.notificationCue.subscribe(cue => { if (cue) heard.push(cue); });
  try {
    await pilot.push("OnChallengeCompleted", []);
    await pilot.push(FORCED, ["CloakDeactivatedByProximityToType", proximity]);
    await pilot.push("OnSeasonalGoalCompleted", []);
    await pilot.push("OnSeasonalGoalCompleted", []);
    assert.deepEqual(heard, ["scope_complete_task_play", "ui_forced_decloak_play", "scope_earn_rewards_play", "scope_earn_rewards_play"]);
  } finally { off(); await pilot.flow.logout(); }
});

test("Tactical Messages only filters nearby self-destruct notices and follows changes during flight", async () => {
  let enabled = false;
  const pilot = await online(() => enabled);
  try {
    const nearby = ["SelfDestructInitiatedOther", "SelfDestructAbortedOther2", "SelfDestructImmediateOther"];
    const own = ["SelfDestructInitiated", "SelfDestructAborted2", "SelfDestructImmediate", "SelfDestructCancelledWarp"];
    const values = { type: "dict", entries: [["charID", PILOT + 1], ["shipTypeID", 621]] };
    const send = (key: string) => pilot.push("OnRemoteMessage", [key, values], true);
    const names = () => pilot.said().map(s => s.dialog);
    for (const key of nearby) await send(key);
    assert.deepEqual(names(), []);
    for (const key of own) await send(key);
    await pilot.push("__MultiEvent", [
      ["OnRemoteMessage", [nearby[0], values]], ["OnRemoteMessage", ["ShipInWarp", null]],
    ], true);
    assert.deepEqual(names(), [...own, "ShipInWarp"]);
    enabled = true;
    for (const key of nearby) await send(key);
    enabled = false;
    await send("SelfDestructInitiatedOther");
    assert.deepEqual(names(), [...own, "ShipInWarp", ...nearby]);
    for (const message of pilot.flow.dialogsSaid.get()) {
      assert.equal(message.fallbackType, "notify");
      assert.deepEqual(message.values, message.dialog === "ShipInWarp" ? null : values);
    }
  } finally { await pilot.flow.logout(); }
});

test("a nearby pilot's self-destruct is a transient notice by default without installed words", async () => {
  const pilot = await online();
  try {
    await pilot.push("OnRemoteMessage", ["SelfDestructInitiatedOther", null]);
    const shown = pilot.flow.dialogsSaid.get().at(-1)!;
    assert.equal(shown.dialog, "SelfDestructInitiatedOther");
    assert.equal(shown.fallbackType, "notify");
    assert.match(shown.fallback, /nearby/);
  } finally { await pilot.flow.logout(); }
});

test("the server's message is put up as the dialog it names, with its dict and the page's words beside it", async () => {
  const pilot = await online();
  try {
    const notify = { type: "dict", entries: [["notify", "Test server notice."]] };
    await pilot.push("OnRemoteMessage", ["CustomNotify", notify]);
    await pilot.push("OnRemoteMessage", ["ShipInWarp", null]);
    assert.deepEqual(pilot.said(), [
      { dialog: "CustomNotify", values: notify, fallback: "Test server notice." },
      { dialog: "ShipInWarp", values: null, fallback: "You cannot do that while warping." },
    ]);
    // What names no dialog, and a Custom* with nothing to say, put nothing up.
    await pilot.push("OnRemoteMessage", ["has spaces", null]);
    await pilot.push("OnRemoteMessage", ["CustomNotify", { type: "dict", entries: [["notify", ""]] }]);
    assert.equal(pilot.said().length, 2);
  } finally { await pilot.flow.logout(); }
});

async function renderRemote(dialog: string, values: unknown, localType: string | null | undefined, available = false): Promise<string> {
  const pilot = await online();
  try {
    await pilot.push("OnRemoteMessage", [dialog, values]);
    pilot.store.apply({ type: "words/loaded", available, templates: localType === undefined ? {} : {
      [`dialog:${dialog}/type`]: localType,
      [`dialog:${dialog}/title`]: null,
      [`dialog:${dialog}/body`]: null,
    } });
    const ClientDialogs = (await import("../ui/ClientDialogs.svelte")).default;
    return render(ClientDialogs, { props: {
      session: { id: "remote-dialog-test", store: pilot.store, flow: pilot.flow } satisfies Session,
      inFront: true,
    } }).body;
  } finally { await pilot.flow.logout(); }
}

test("a forced decloak keeps the short warning while its station name is being read", async () => {
  const pilot = await online();
  try {
    const dialog = "CloakDeactivatedByProximityToType";
    await pilot.push(FORCED, [dialog, proximity]);
    pilot.store.apply({ type: "words/loaded", available: true, templates: {
      [`dialog:${dialog}/type`]: "notify",
      [`dialog:${dialog}/body`]: "Cloak interrupted by {[item]proximityTypeID.name}.",
    } });
    const ClientDialogs = (await import("../ui/ClientDialogs.svelte")).default;
    const show = () => render(ClientDialogs, { props: {
      session: { id: "proximity", store: pilot.store, flow: pilot.flow } satisfies Session, inFront: true,
    } }).body;
    const waiting = show();
    assert.doesNotMatch(waiting, /type 1932/);
    assert.match(waiting, /A nearby object disrupted your cloak/);
    pilot.store.apply({ type: "names/resolved", entries: { "type:1932": "Amarr Trade Post" } });
    assert.match(show(), /Cloak interrupted by Amarr Trade Post/);
  } finally { await pilot.flow.logout(); }
});

test("a cloak refusal uses a strip before either its local dialog or its nearby type has loaded", async () => {
  const store = createClientStore();
  const dialog = "CantCloakProximity";
  const values = { type: "dict", entries: [["item", { type: "tuple", items: [4, 1932] }], ["distance", 2000]] };
  const fetch = (async (url: string) => {
    if (url.endsWith("/flight/status")) {
      return { status: 200, ok: true, json: async () => ({ ok: true, flight: { inSpace: true, shipID: 9001, solarSystemID: 30000142 }, notifications: [] }) };
    }
    assert.ok(url.endsWith("/bridge/call"));
    return { status: 409, ok: false, json: async () => ({ ok: false, error: "CALL_REFUSED", refusal: { key: dialog, values } }) };
  }) as unknown as typeof globalThis.fetch;
  const flow = createAppFlow(store, { fetch });
  await flow.activateModule(7700001, { effect: "cloakingWarpSafe", repeat: 0 });
  const ClientDialogs = (await import("../ui/ClientDialogs.svelte")).default;
  const show = () => render(ClientDialogs, { props: {
    session: { id: "cloak-activation", store, flow } satisfies Session, inFront: true,
  } }).body;
  assert.match(show(), /class="client-strip/);
  assert.doesNotMatch(show(), /role="alertdialog"/);
  store.apply({ type: "words/loaded", available: true, templates: {
    [`dialog:${dialog}/type`]: "notify",
    [`dialog:${dialog}/body`]: "Too close to the {item}.",
  } });
  const cold = show();
  assert.match(cold, /nearby object/);
  assert.doesNotMatch(cold, /1932|\{item\}/);
  store.apply({ type: "names/resolved", entries: { "type:1932": "Amarr Trade Post" } });
  assert.match(show(), /Too close to the Amarr Trade Post/);
});

test("a known remote notification is visible as a strip even when the dialog-type read never answered", async () => {
  const body = await renderRemote("CustomNotify", { type: "dict", entries: [["notify", "Test unread notification."]] }, undefined);
  assert.match(body, /class="client-strip/);
  assert.ok(body.includes("Test unread notification."));
  assert.doesNotMatch(body, /role="alertdialog"/);
});

for (const [dialog, values, text] of [
  ["CustomNotify", { type: "dict", entries: [["notify", "Test notification."]] }, "Test notification."],
  ["FleetWarp", null, "Following your fleet in warp."],
  ["ShipInWarp", null, "You cannot do that while warping."],
  ["CloakDeactivatedByProximityToType", proximity, "A nearby object disrupted your cloak."],
] as const) {
  test(`${dialog} without local dialog data renders a transient status strip rather than an OK modal`, async () => {
    const body = await renderRemote(dialog, values, null);
    assert.match(body, /class="client-strip/);
    assert.match(body, /role="status"/);
    assert.ok(body.includes(text));
    assert.doesNotMatch(body, /role="alertdialog"/);
  });
}

for (const [dialog, key] of [["CustomInfo", "info"], ["CustomError", "error"], ["CustomWarning", "warning"]] as const) {
  test(`${dialog} without local dialog data remains an acknowledged message box`, async () => {
    const body = await renderRemote(dialog, { type: "dict", entries: [[key, "Test message box."]] }, null);
    assert.match(body, /role="alertdialog"/);
    assert.ok(body.includes("Test message box."));
    assert.doesNotMatch(body, /class="client-strip/);
  });
}

test("an installed dialog's box type overrides a remote notification's fallback", async () => {
  const body = await renderRemote("CustomNotify", { type: "dict", entries: [["notify", "Test installed box."]] }, "info", true);
  assert.match(body, /role="alertdialog"/);
  assert.doesNotMatch(body, /class="client-strip/);
});

test("an installed dialog's strip type overrides a remote information box fallback", async () => {
  const body = await renderRemote("CustomInfo", { type: "dict", entries: [["info", "Test installed strip."]] }, "notify", true);
  assert.match(body, /class="client-strip/);
  assert.doesNotMatch(body, /role="alertdialog"/);
});

for (const type of ["audio", "", "UnknownTestType"]) {
  test(`an installed type ${JSON.stringify(type)} suppresses a notification's visual fallback`, async () => {
    const body = await renderRemote("CustomNotify", { type: "dict", entries: [["notify", "Test suppressed message."]] }, type, true);
    assert.doesNotMatch(body, /class="client-strip|role="alertdialog"|Test suppressed message/);
  });
}

test("an unknown remote dialog without local data conservatively remains a box", async () => {
  const body = await renderRemote("UnknownTestDialog", null, null);
  assert.match(body, /role="alertdialog"/);
  assert.ok(body.includes("UnknownTestDialog"));
  assert.doesNotMatch(body, /class="client-strip/);
});

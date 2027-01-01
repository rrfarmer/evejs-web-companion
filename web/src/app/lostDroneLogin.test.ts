import test from "node:test";
import assert from "node:assert/strict";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

function browserPilot(config: { docked?: boolean; drones?: unknown; reconnectFails?: boolean;
  refusal?: { command: string; result: unknown };
  holdDroneRead?: Promise<void>; unreadableReads?: number; recallInert?: boolean;
  /** The BFF's proof refuses every plain "ready"; and how many "leave them behind" it refuses first. */
  refuseReady?: boolean; refuseLeaveBehind?: number; leftBehind?: number | null;
  /** The pilot is in its capsule: the ship whose drones these are is gone. */
  capsule?: boolean } = {}) {
  let leaveBehindRefusals = config.refuseLeaveBehind ?? 0;
  const readyBodies: Array<Record<string, unknown>> = [];
  let unreadable = config.unreadableReads ?? 0;
  const paths: string[] = [];
  let drones = config.drones ?? [];
  const fetcher = (async (input: unknown, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as Record<string, unknown> : {};
    // The reconnection is the page's own call since 2026-10-13, and the sending home since 2026-10-14 (each of entity
    // through the generic call), where each was a route: each is named here by the call, and every other request by
    // its path.
    const path = String(input) === "/api/bridge/call" && (body.service === "entity" || body.service === "beyonce")
      ? `${String(body.service)}.${String(body.method)}` : String(input);
    paths.push(path);
    const answer = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value });
    if (path === "/api/bridge/select" && body.characterID !== 42)
      return answer({ ok: false, error: "DRONE_RECOVERY_PENDING" }, 409);
    if (path === "/api/bridge/select") return answer({ ok: true,
      character: { characterID: 42, characterName: "Pilot", stationID: config.docked ? 6001 : null,
        solarSystemID: 3001, corporationID: 99 }, station: null, droneRecoveryCheckID: "check-42" });
    if (path === "/api/bridge/flight/status") return answer({ ok: true,
      flight: { inSpace: !config.docked, docked: !!config.docked, ...(config.capsule ? { shipID: 51, shipIsCapsule: true } : {}) } });
    if (path === "/api/bridge/drones") {
      await config.holdDroneRead;
      if (unreadable > 0) {
        unreadable--;
        return answer({ ok: true, activeShipID: 50, inSpace: null, bay: [], shipInfo: null, errors: { inSpace: "SPACE_SNAPSHOT_UNREADABLE" } });
      }
      return answer({ ok: true, activeShipID: 50, inSpace: drones, bay: [], shipInfo: null, errors: {} });
    }
    if (config.refusal && path === "entity." + config.refusal.command) {
      return answer({ ok: true, service: "entity", method: config.refusal.command, result: config.refusal.result, notifications: [] });
    }
    if (path === "entity.CmdReconnectToDrones") {
      if (config.reconnectFails) return answer({ ok: false, error: "CALL_REFUSED", message: "Reconnect refused" }, 409);
      const ids = (body.args as number[][])[0]!;
      drones = (drones as Array<Record<string, unknown>>).map(row =>
        ids.includes(row.itemID as number) ? { ...row, controlled: true, reconnectCandidate: false } : row);
      return answer({ ok: true, service: "entity", method: "CmdReconnectToDrones", result: null, notifications: [] });
    }
    if (path === "entity.CmdReturnBay") {
      if (!config.recallInert) drones = [];
      return answer({ ok: true, service: "entity", method: "CmdReturnBay", result: null, notifications: [] });
    }
    if (path === "/api/bridge/drone-recovery/ready") {
      assert.equal(body.checkID, "check-42");
      readyBodies.push(body);
      if (body.leaveBehind === true) {
        if (leaveBehindRefusals > 0) {
          leaveBehindRefusals--;
          return answer({ ok: false, error: "DRONE_RECOVERY_UNCONFIRMED", message: "Nearby lost drones have not been confirmed back in the bay." }, 409);
        }
        return answer({ ok: true, leftBehind: config.leftBehind === undefined ? 1 : config.leftBehind });
      }
      if (config.refuseReady)
        return answer({ ok: false, error: "DRONE_RECOVERY_UNCONFIRMED", message: "Nearby lost drones have not been confirmed back in the bay." }, 409);
      return answer({ ok: true });
    }
    if (path === "/api/logout") return answer({ ok: false, error: "DRONE_RECOVERY_PENDING" }, 409);
    // The station panel's independent reads are irrelevant to this in-space
    // login test; their ordinary non-session errors are reported in that panel.
    return answer({ ok: false, error: "READ_FAILED" }, 500);
  }) as unknown as typeof fetch;
  const store = createClientStore();
  const flow = createAppFlow(store, { fetch: fetcher, browserPilotRecovery: true });
  return { flow, paths, store, readyBodies };
}

const lost = { itemID: 7, controlled: false, reconnectCandidate: true, activity: "idle" };

test("browser pilot selection starts recovery before bot, script and travel work", async () => {
  const { flow, paths } = browserPilot({ drones: [lost] });
  assert.throws(() => flow.requireAutomationReady(), /recovery/i);
  await flow.selectCharacter(42);
  await flow.retryDroneRecovery();
  assert.equal(flow.droneRecovery.get().phase, "ready");
  assert.doesNotThrow(() => flow.requireAutomationReady());
  assert.ok(paths.includes("entity.CmdReconnectToDrones"), "the reconnection was asked");
  assert.ok(paths.indexOf("entity.CmdReconnectToDrones") < paths.indexOf("entity.CmdReturnBay"));
  assert.ok(paths.indexOf("entity.CmdReturnBay") < paths.indexOf("/api/bridge/drone-recovery/ready"));
  const flightReads = paths.filter(path => path === "/api/bridge/flight/status").length;
  await flow.retryDroneRecovery();
  assert.equal(paths.filter(path => path === "/api/bridge/flight/status").length, flightReads);
});

test("docked pilot skips drone reads; failed reconnect blocks all automation, never the pilot's own flying", async () => {
  const docked = browserPilot({ docked: true });
  await docked.flow.selectCharacter(42);
  await docked.flow.retryDroneRecovery();
  assert.equal(docked.flow.droneRecovery.get().phase, "ready");
  assert.equal(docked.paths.includes("/api/bridge/drones"), false);

  const refused = browserPilot({ drones: [lost], reconnectFails: true });
  await refused.flow.selectCharacter(42);
  await refused.flow.retryDroneRecovery();
  assert.equal(refused.flow.droneRecovery.get().phase, "blocked");
  assert.throws(() => refused.flow.requireAutomationReady(), /Reconnect refused/);
  await assert.rejects(refused.flow.startCustomBot({} as never), /Reconnect refused/);
  await assert.rejects(refused.flow.startMiningBot({} as never), /Reconnect refused/);
  // Warping off and docking are the pilot's to do whatever the drones (seen 2026-11-29: capsules that could not dock).
  await refused.flow.warpTo(6001).catch((error: unknown) => assert.doesNotMatch(String(error), /Reconnect refused|recovery/i));
  assert.ok(refused.paths.some(path => path.startsWith("beyonce.CmdWarpTo")), refused.paths.join(" "));
  const route = await refused.flow.startRoute(6001);
  assert.doesNotMatch(route.started ? "" : route.reason, /Reconnect refused|recovery/i);
  assert.equal(refused.paths.includes("/api/bridge/drone-recovery/ready"), false);
});

test("repeated recovery initialization shares one pending check", async () => {
  let release!: () => void;
  const holdDroneRead = new Promise<void>(resolve => { release = resolve; });
  const { flow, paths } = browserPilot({ holdDroneRead });
  await flow.selectCharacter(42);
  const first = flow.retryDroneRecovery();
  const second = flow.retryDroneRecovery();
  assert.equal(first, second);
  assert.throws(() => flow.requireAutomationReady(), /recovery/i);
  release();
  await first;
  assert.equal(flow.droneRecovery.get().phase, "ready");
  assert.equal(paths.filter(path => path === "/api/bridge/flight/status").length, 1);
});

test("refused pilot switch and logout preserve the held pilot's recovery proof", async () => {
  let release!: () => void;
  const holdDroneRead = new Promise<void>(resolve => { release = resolve; });
  const { flow, paths, store } = browserPilot({ drones: [lost], holdDroneRead });
  await flow.selectCharacter(42);
  await assert.rejects(flow.selectCharacter(43), /HTTP 409/);
  await assert.rejects(flow.logout(), /HTTP 409/);
  assert.equal(flow.droneRecovery.get().phase, "checking");
  assert.equal(store.station.get().online?.characterID, 42);
  release();
  await flow.retryDroneRecovery();
  assert.equal(flow.droneRecovery.get().phase, "ready");
  assert.equal(paths.filter(path => path === "/api/bridge/drone-recovery/ready").length, 1);
});

test("a recovery that could not look tries again by itself, says why, and opens once the read works", async (t) => {
  // Seen 2026-11-29: pilots signed in with no drones out stayed blocked on "could not be read" until a Retry.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  // Sixteen unreadable answers: all fifteen looks of the first try, and the first of the second.
  const { flow, paths } = browserPilot({ unreadableReads: 16 });
  await flow.selectCharacter(42);
  await settle();
  for (let i = 0; i < 14; i++) { t.mock.timers.tick(2000); await settle(); }
  const blocked = flow.droneRecovery.get();
  assert.equal(blocked.phase, "blocked");
  assert.match(blocked.reason ?? "", /could not be read \(the BFF answered SPACE_SNAPSHOT_UNREADABLE\)\. Trying again in 10 s\./);
  assert.throws(() => flow.requireAutomationReady(), /could not be read/);
  assert.equal(paths.includes("/api/bridge/drone-recovery/ready"), false, "unreadable never opens the gate");
  // Ten seconds on it looks again; the second look of that try reads an empty flight, and the pilot is ready.
  t.mock.timers.tick(10_000);
  await settle();
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(flow.droneRecovery.get().phase, "ready");
  assert.doesNotThrow(() => flow.requireAutomationReady());
  assert.equal(paths.filter(path => path === "/api/bridge/drone-recovery/ready").length, 1);
});

test("login stops at an in-band EveSharper refusal without a second order or an unconfirmed recall", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const values = { type: "dict", entries: [["targetTypeName", [4, 2454]]] };
  for (const command of ["CmdReconnectToDrones", "CmdReturnBay"]) {
    const key = "EntityNotYoursToCommand";
    const reply = command === "CmdReconnectToDrones" ? [[key, values]] : [[lost.itemID, [key, values]]];
    const pilot = browserPilot({ drones: [lost], refusal: { command, result: { type: "dict", entries: reply } } });
    await pilot.flow.selectCharacter(42);
    const finish = async () => { for (let i = 0; i < 16; i++) await new Promise(resolve => setImmediate(resolve)); };
    await finish();
    t.mock.timers.tick(8000);
    await finish();
    assert.equal(pilot.flow.droneRecovery.get().phase, "blocked");
    assert.deepEqual(pilot.flow.dialogsSaid.get().map(d => [d.dialog, d.values]), [[key, values]]);
    assert.equal(pilot.paths.filter(path => path === "entity.CmdReconnectToDrones").length, 1);
    assert.equal(pilot.paths.filter(path => path === "entity.CmdReturnBay").length, command === "CmdReturnBay" ? 1 : 0);
    assert.equal(pilot.readyBodies.length, 0);
  }
});

test("a refusal that is a finding is not tried again, and 60 s on the drones are left so the ship can be flown", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const refused = browserPilot({ drones: [lost], reconnectFails: true });
  await refused.flow.selectCharacter(42);
  await settle();
  const asked = refused.paths.filter(path => path === "entity.CmdReconnectToDrones").length;
  t.mock.timers.tick(59_000);
  await settle();
  assert.equal(refused.flow.droneRecovery.get().phase, "blocked");
  assert.doesNotMatch(refused.flow.droneRecovery.get().reason ?? "", /Trying again/);
  assert.equal(refused.paths.filter(path => path === "entity.CmdReconnectToDrones").length, asked);
  assert.equal(refused.readyBodies.length, 0, "the gate holds for the whole of its time limit");
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(refused.readyBodies, [{ checkID: "check-42", leaveBehind: true }]);
  const state = refused.flow.droneRecovery.get();
  assert.equal(state.phase, "ready");
  assert.equal("leftBehind" in state && state.leftBehind,
    "1 lost drone was left in space (they could not be brought home within 60 s), so the pilot can be flown.");
  assert.doesNotThrow(() => refused.flow.requireAutomationReady());
  assert.equal(refused.paths.filter(path => path === "entity.CmdReconnectToDrones").length, asked, "no second reconnect");
});

test("a BFF that never accepts the proof cannot keep the ship unflown: seen 2026-11-29 after a server restart", async (t) => {
  // The page saw nothing left to bring home, the BFF still listed lost drones, and every start was refused with its
  // words until the NPCs killed the idle ship.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const pilot = browserPilot({ drones: [], refuseReady: true, refuseLeaveBehind: 1, leftBehind: 2 });
  await pilot.flow.selectCharacter(42);
  await settle();
  assert.equal(pilot.flow.droneRecovery.get().phase, "blocked");
  assert.throws(() => pilot.flow.requireAutomationReady(), /Nearby lost drones have not been confirmed back in the bay/);
  t.mock.timers.tick(60_000);
  await settle();
  // The BFF's own clock may be a little behind: refused, it is asked again ten seconds on.
  assert.match(pilot.flow.droneRecovery.get().reason ?? "", /Trying again in 10 s\./);
  assert.throws(() => pilot.flow.requireAutomationReady());
  t.mock.timers.tick(10_000);
  await settle();
  const state = pilot.flow.droneRecovery.get();
  assert.equal(state.phase, "ready");
  assert.match("leftBehind" in state ? state.leftBehind : "", /^2 lost drones were left in space \(they could not be brought home within 60 s\)/);
  assert.doesNotThrow(() => pilot.flow.requireAutomationReady());
  assert.deepEqual(pilot.readyBodies.map(body => body.leaveBehind === true), [false, true, true]);
});

test("a recall still waiting when the time runs out stops sending orders once the drones are left", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const pilot = browserPilot({ drones: [lost], recallInert: true, leftBehind: 0 });
  await pilot.flow.selectCharacter(42);
  await settle();
  for (let i = 0; i < 30; i++) { t.mock.timers.tick(2000); await settle(); }
  assert.equal(pilot.flow.droneRecovery.get().phase, "ready");
  // Reconnected and controlled, they are the ship's own flight now: nothing is said of drones left in space.
  assert.equal("leftBehind" in pilot.flow.droneRecovery.get(), false);
  const recalls = pilot.paths.filter(path => path === "entity.CmdReturnBay").length;
  assert.ok(recalls > 0);
  for (let i = 0; i < 60; i++) { t.mock.timers.tick(2000); await settle(); }
  assert.equal(pilot.paths.filter(path => path === "entity.CmdReturnBay").length, recalls, "the closed recovery recalls nothing more");
  assert.equal(pilot.readyBodies.length, 1);
});

test("a pilot in its capsule leaves the lost drones at once, says so, and may be flown home", async (t) => {
  // Seen 2026-11-29: both ships destroyed, their capsules could not be docked from the page.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const pod = browserPilot({ drones: [lost], capsule: true, leftBehind: 1 });
  await pod.flow.selectCharacter(42);
  await settle();
  assert.deepEqual(pod.readyBodies, [{ checkID: "check-42", leaveBehind: true }], "at once, not after the time limit");
  assert.equal(pod.paths.includes("entity.CmdReconnectToDrones"), false, "a pod reconnects nothing");
  const state = pod.flow.droneRecovery.get();
  assert.equal(state.phase, "ready");
  assert.match("leftBehind" in state ? state.leftBehind : "", /^1 lost drone was left in space \(the pilot no longer flies the ship they belong to\)/);
  assert.doesNotThrow(() => pod.flow.requireAutomationReady());
});

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";
import { ROLE_QA } from "../bridge/gmWrites.ts";
import type { EventSourceLike } from "./api.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const emptyDict = { type: "dict", entries: [] } as const;
const SYSTEM_A = 30000142;
const SYSTEM_B = 30000144;

/** Where the page's own calls go. */
const CALL = "/api/bridge/call";
/**
 * sensorSuiteService (718, 722): scanSvc.GetScanMan().GetFullState(), as a pilot's read. It names no object: the
 * scan manager is the one for the system the session is in, and the BFF asks that one.
 */
const THE_SCAN = { service: "scanMgr", method: "GetFullState", args: [], kwargs: null, pilot: true };
/** The generic call's answer to it: the four parts, as the server sends them. */
function scanAnswer(result: unknown = [emptyDict, emptyDict, emptyDict, emptyDict]) {
  return { ok: true, service: "scanMgr", method: "GetFullState", result, notifications: [] };
}

function operationsEnvelope(solarSystemID = SYSTEM_A) {
  return {
    ok: true,
    scanner: {
      inSpace: true,
      solarSystemID,
      shipID: 9001,
      maxActiveProbes: 8,
      launcher: null,
      probes: [],
    },
  };
}

function flightIn(solarSystemID: number) {
  return {
    ok: true,
    flight: {
      inSpace: true,
      docked: false,
      solarSystemID,
      stationID: null,
      structureID: null,
      shipID: 9001,
      shipMode: "STOP",
      shipSpeedFraction: 0,
    },
    notifications: [],
  };
}

test("loadScanner asks the scan manager by the page's own call, and keeps a successful empty scan distinct from unavailable", async () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const fetch: typeof globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
    if (url === CALL) return json(scanAnswer());
    if (url === "/api/bridge/scanner/state") return json(operationsEnvelope());
    throw new Error(`unexpected fetch: ${url}`);
  };

  const store = createClientStore();
  await createAppFlow(store, { fetch }).loadScanner();

  // The one call and the probes' state, and nothing of the route that read the sites before.
  assert.deepEqual(calls.map((call) => call.url).sort(), [CALL, "/api/bridge/scanner/state"]);
  assert.deepEqual(calls.find((call) => call.url === CALL)!.body, THE_SCAN);
  const scanner = store.get().scanner;
  assert.equal(scanner.loaded, true);
  assert.equal(scanner.loading, false);
  assert.equal(scanner.solarSystemID, SYSTEM_A);
  assert.equal(scanner.scan.status, "ready");
  if (scanner.scan.status === "ready") {
    assert.deepEqual(scanner.scan.value.anomalies, []);
    assert.deepEqual(scanner.scan.value.signatures, []);
  }
  // The client's scanner asks nothing of the ballpark's formations, and neither does this: a request of the
  // route that read them, or a call for them, would have been an unexpected fetch above.
  assert.equal("formations" in scanner, false);
});

test("a scan the server refuses stays unavailable while the probes' state remains useful", async () => {
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === CALL) return json({ ok: false, error: "CALL_REFUSED", message: "scanner offline" }, 409);
    if (url === "/api/bridge/scanner/state") return json(operationsEnvelope());
    throw new Error(`unexpected fetch: ${url}`);
  };

  const store = createClientStore();
  await createAppFlow(store, { fetch }).loadScanner();

  const scanner = store.get().scanner;
  assert.deepEqual(scanner.scan, { status: "unavailable", reason: "Scanner data could not be read from the live session." });
  assert.equal(scanner.operations.status, "ready");
});

// The scanner's four orders (launch, analyze, recover, reconnect) were asked of four routes until 2026-10-13, and
// two tests here held the flow to those routes. The routes are gone: the flow makes the client's own calls
// (bridge/scannerWrites.ts), by the client's own rules, with what the scanner's read says.

test("a system change clears the old scan and automatically reads the new system", async () => {
  let solarSystemID = SYSTEM_A;
  let scanReads = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === CALL) {
      const { service, method } = JSON.parse(String(init?.body));
      if (service === "keeper" && method === "GetCurrentDungeonForCharacter") return json({ ok: true, result: null, notifications: [] });
      assert.equal(`${service}.${method}`, "scanMgr.GetFullState");
      scanReads += 1;
      return json(scanAnswer());
    }
    if (url === "/api/bridge/formations") return json({ ok: true, formations: null });
    if (url === "/api/bridge/scanner/state") return json(operationsEnvelope(solarSystemID));
    if (url === "/api/bridge/flight/status") return json(flightIn(solarSystemID));
    if (url === "/api/names") return json({ ok: true, names: {} });
    throw new Error(`unexpected fetch: ${url}`);
  };

  const store = createClientStore();
  const flow = createAppFlow(store, { fetch });
  await flow.loadFlightStatus();
  await flow.loadScanner();
  assert.equal(store.get().scanner.solarSystemID, SYSTEM_A);

  solarSystemID = SYSTEM_B;
  await flow.loadFlightStatus();
  for (let attempt = 0; attempt < 20 && store.get().scanner.solarSystemID !== SYSTEM_B; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  assert.equal(store.get().scanner.solarSystemID, SYSTEM_B);
  assert.equal(store.get().scanner.scan.status, "ready");
  assert.equal(scanReads, 2, "the old system and the new system are each read once");
});

test("sites asked for in one system are not shown as another's: the page pairs the answer with the system it was in when it asked", async () => {
  // sensorSuiteService (718): OnSignalTrackerFullState(session.solarsystemid2, ...GetFullState(), ...), the
  // session's system read before the call is made. The route said the BFF's word for the system beside the
  // sites; the page's own call has only the page's.
  let probesIn = SYSTEM_A;
  let refused = false;
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === CALL) return refused ? json({ ok: false, error: "CALL_REFUSED", message: "scanner offline" }, 409) : json(scanAnswer());
    if (url === "/api/bridge/scanner/state") return json(operationsEnvelope(probesIn));
    if (url === "/api/bridge/flight/status") return json(flightIn(SYSTEM_A));
    if (url === "/api/names") return json({ ok: true, names: {} });
    throw new Error(`unexpected fetch: ${url}`);
  };

  const store = createClientStore();
  const flow = createAppFlow(store, { fetch });
  await flow.loadFlightStatus();
  await flow.loadScanner();
  assert.deepEqual([store.get().scanner.solarSystemID, store.get().scanner.scan.status], [SYSTEM_A, "ready"]);

  // The ship jumps while the page still has it in the system before: the probes' state is the new system's.
  probesIn = SYSTEM_B;
  await flow.loadScanner();
  assert.deepEqual(store.get().scanner.scan, { status: "unavailable", reason: "The ship changed systems while scanner data was refreshing." });
  assert.equal(store.get().scanner.solarSystemID, SYSTEM_B);

  // A read that failed is a read that failed, there too: nothing was answered to pair with a system.
  refused = true;
  await flow.loadScanner();
  assert.deepEqual(store.get().scanner.scan, { status: "unavailable", reason: "Scanner data could not be read from the live session." });
});

test("with the pilot's flight not read yet, the sites go with the system the probes' state names", async () => {
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === CALL) return json(scanAnswer());
    if (url === "/api/bridge/scanner/state") return json(operationsEnvelope(SYSTEM_B));
    throw new Error(`unexpected fetch: ${url}`);
  };

  const store = createClientStore();
  await createAppFlow(store, { fetch }).loadScanner();

  assert.deepEqual([store.get().scanner.solarSystemID, store.get().scanner.scan.status], [SYSTEM_B, "ready"]);
});

test("game-port signal updates beat a slower probe rack and never make an extra scan request", async () => {
  const source: EventSourceLike = { onmessage: null, onopen: null, onerror: null, close() {} };
  const store = createClientStore();
  let reads = 0, sequence = 0;
  const warps: unknown[] = [];
  const registrations: unknown[] = [];
  let finishRack!: (response: Response) => void;
  const rack = new Promise<Response>(resolve => { finishRack = resolve; });
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input).split("?")[0];
    if (url === "/api/bridge/select") return json({
      ok: true, character: { characterID: 140000005, characterName: "Surveyor", stationID: null,
        structureID: null, solarSystemID: SYSTEM_A, corporationID: 98000001 }, station: null, notifications: [],
    });
    if (url === "/api/bridge/flight/status") return json(flightIn(SYSTEM_A));
    if (url === "/api/bridge/scanner/state") return rack;
    if (url === CALL) {
      const { service, method } = JSON.parse(String(init?.body));
      if (method === "SignalTrackerRegister") registrations.push(JSON.parse(String(init?.body)));
      if (method === "CmdWarpToStuff") warps.push(JSON.parse(String(init?.body)));
      if (method === "GetFullState") { reads++; return json(scanAnswer()); }
      return json({ ok: true, service, method, result: null, notifications: [] });
    }
    if (url === "/api/names") return json({ ok: true, names: {} });
    if (url === "/api/bridge/formations") return json({ ok: true, formations: null });
    throw new Error("unexpected read " + url);
  };
  const flow = createAppFlow(store, { fetch, gamePortStreamOnly: true, eventSource: () => source });
  await flow.selectCharacter(140000005);
  flow.flightSensors.enter(SYSTEM_A);
  await flow.loadFlightStatus();
  const emit = (method: string, args: unknown[]) => source.onmessage!({ data: JSON.stringify({
    source: "game-port", apiVersion: 1, type: "event", cursor: { epoch: "tracker", sequence: ++sequence },
    event: { kind: "notification", notification: { kind: "client", service: null, method, args, kwargs: null } },
  }) });
  const pending = flow.loadScanner();
  const changed = { type: "dict", entries: [[1990026318, { type: "object", name: "util.KeyVal",
    args: { type: "dict", entries: [["targetID", "ZVM-318"], ["position", [1, 2, 3]]] } }]] };
  const removed = { type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items: [1990026318] }]] };
  const structures = () => {
    const scan = store.scanner.get().scan;
    return scan.status === "ready" ? scan.value.structures.map(row => row.targetID) : null;
  };
  emit("OnSignalTrackerFullState", [SYSTEM_A, [emptyDict, emptyDict, emptyDict, changed]]);
  assert.deepEqual(structures(), ["ZVM-318"]);
  assert.equal(store.scanner.get().loading, true);
  finishRack(json(operationsEnvelope()));
  await pending;
  assert.deepEqual(structures(), ["ZVM-318"]);
  const ops = store.scanner.get().operations;
  assert.equal(ops.status, "ready");
  emit("OnSignalTrackerStructureUpdate", [SYSTEM_B, emptyDict, removed]);
  await flow.warpToProbeResult("ZVM-318", 10000);
  assert.deepEqual(structures(), ["ZVM-318"]);
  emit("OnSignalTrackerStructureUpdate", [SYSTEM_A, emptyDict, removed]);
  assert.deepEqual(structures(), []);
  await flow.warpToProbeResult("ZVM-318", 30000);
  assert.deepEqual(warps, [
    { service: "beyonce", method: "CmdWarpToStuff", args: ["item", 1990026318],
      kwargs: { minRange: 10000, fleet: false }, pilot: true, confirm: true },
    { service: "beyonce", method: "CmdWarpToStuff", args: ["scan", "ZVM-318"],
      kwargs: { minRange: 30000, fleet: false }, pilot: true, confirm: true },
  ]);
  await new Promise<void>(done => setImmediate(done));
  assert.equal(store.scanner.get().operations, ops);
  assert.equal(flow.probeSiteArrival.get(), null);
  const arrivals: unknown[] = [];
  const unsubscribe = flow.probeSiteArrival.subscribe(event => { if (event) arrivals.push(event); });
  const none = { type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items: [] }]] };
  emit("OnSignalTrackerSignatureUpdate", [SYSTEM_B, changed, none]);
  emit("OnSignalTrackerSignatureUpdate", [SYSTEM_A, changed, none]);
  emit("OnSignalTrackerSignatureUpdate", [SYSTEM_A, changed, none]);
  emit("OnSignalTrackerSignatureUpdate", [SYSTEM_A, emptyDict, removed]);
  assert.deepEqual(arrivals, [{ solarSystemID: SYSTEM_A, ids: ["ZVM-318"] }]);
  unsubscribe();
  assert.equal(reads, 1);
  assert.deepEqual(registrations, [{ service: "scanMgr", method: "SignalTrackerRegister", args: [], kwargs: null, pilot: true, confirm: true }]);
  // Movement and idle notices do not start an analysis. Only the server's
  // analysis phase carries the duration for the probe sweep.
  const phases: (number | null)[] = [];
  const stop = flow.probeAnalysis.subscribe(event => phases.push(event?.duration ?? null));
  emit("OnProbeStateChanged", [9002, 3]);
  emit("OnSystemScanStarted", [0, 4800, emptyDict]);
  assert.equal(flow.probeAnalysis.get()?.solarSystemID, SYSTEM_A);
  emit("OnSystemScanStopped", [emptyDict, { type: "list", items: [] }, { type: "list", items: [] }]);
  emit("OnSystemScanStarted", [0, 5700, emptyDict]);
  emit("OnScannerInfoRemoved", []);
  stop();
  assert.deepEqual(phases, [null, 4800, null, 5700, null]);
  await new Promise<void>(done => setImmediate(done));
});

test("probe recovery uses live surface distance for both the palette and an individual probe", async () => {
  const launch = operationsEnvelope().scanner;
  const probe = (probeID: number) => ({
    probeID, typeID: 30013, state: 1, pos: [0, 0, 0], destination: [1e12, 0, 0],
    scanRange: 4 * 149_597_870_700, rangeStep: 5, expiry: "0",
  });
  const distances = new Map([[11, 1999.9], [12, 2000]]);
  let rackRead = 0;
  const recoveries: number[][] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "/api/bridge/scanner/state") {
      // A second read refreshes the rack after each command.
      const probes = rackRead++ % 2 === 0 ? [probe(11), probe(12)] : [];
      return json({ ok: true, scanner: { ...launch, probes } });
    }
    if (url === CALL) {
      const { service, method, args } = JSON.parse(String(init?.body));
      if (method === "GetFullState") return json(scanAnswer());
      if (service === "scanMgr" && method === "RecoverProbes") {
        recoveries.push(args[0]);
        return json({ ok: true, service, method, result: args[0], notifications: [] });
      }
    }
    throw new Error(`Unexpected scanner request ${url}`);
  };
  const flow = createAppFlow(createClientStore(), { fetch, liveProbeDistance: id => distances.get(id) ?? null });
  const cues: string[] = [];
  const stop = flow.notificationCue.subscribe(cue => { if (cue) cues.push(cue); });
  await assert.rejects(flow.recoverScannerProbes(), /too close/i);
  await assert.rejects(flow.recoverChosenProbes([11]), /too close/i);
  assert.deepEqual(recoveries, []);
  assert.deepEqual(cues, [], "no recovery sound before a valid order");
  await flow.recoverChosenProbes([12]);
  assert.deepEqual(recoveries, [[12]]);
  distances.delete(11);
  await flow.recoverScannerProbes();
  assert.deepEqual(recoveries, [[12], [11, 12]]);
  stop();
  assert.deepEqual(cues, ["msg_newscan_probe_recover_play", "msg_newscan_probe_recover_play"]);
});

test("probe duration accepts seconds only for the current QA pilot and hull", async () => {
  const writes: unknown[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (String(input) === "/api/bridge/scanner/state") return json(operationsEnvelope());
    if (String(input) === CALL) {
      const { service, method, args } = JSON.parse(String(init?.body));
      if (method === "GetFullState") return json(scanAnswer());
      if (service === "scanMgr" && method === "QAOverrideProbeExpiry") {
        writes.push(args);
        return json({ ok: true, service, method, result: null, notifications: [] });
      }
    }
    throw new Error(`Unexpected scanner request ${input}`);
  };
  const store = createClientStore();
  const board = (shipID = 9001, system = SYSTEM_A) => store.apply({
    type: "flight/status", status: { ...flightIn(system).flight, shipID, shipTypeID: 601, shipIsCapsule: false, shipMode: null },
  });
  const enter = (role: string) => {
    store.apply({ type: "character/online", character: {
      characterID: 90000001, characterName: "Synthetic Pilot", stationID: null, structureID: null,
      solarSystemID: SYSTEM_A, corporationID: 98000001, role,
    }, station: null });
    board();
  };
  const flow = createAppFlow(store, { fetch });
  enter("0");
  await flow.setProbeLifetime();
  assert.equal(flow.quantityAsked.get(), null);
  for (const invalidate of [() => board(9002), () => board(9001, SYSTEM_B), () => enter("0"), null]) {
    enter(String(ROLE_QA));
    const action = flow.setProbeLifetime();
    const prompt = flow.quantityAsked.get();
    assert.ok(prompt);
    assert.deepEqual([prompt.min, prompt.max, prompt.value], [30, 7200, 30]);
    if (invalidate) {
      invalidate();
      assert.equal(flow.quantityAsked.get(), null);
      flow.answerQuantity(prompt.n, 45);
    } else flow.answerQuantity(prompt.n, null);
    await action;
    flow.answerQuantity(prompt.n, 45);
    assert.equal(flow.quantityAsked.get(), null);
    assert.deepEqual(writes, []);
  }
  const action = flow.setProbeLifetime();
  flow.answerQuantity(flow.quantityAsked.get()!.n, 45);
  await action;
  assert.deepEqual(writes, [[45_000]]);
});

test("Pinpoint launch plays once after a successful debit and stays quiet on refusal", async () => {
  const launcher = { moduleID: 42, typeID: 28758, loadedCount: 8, chargeTypeID: 30488, launchCount: 8, online: true };
  const cues: string[] = [];
  let refuse = true;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "/api/bridge/scanner/state") {
      return json({ ok: true, scanner: { ...operationsEnvelope().scanner, launcher } });
    }
    if (url === CALL) {
      const { service, method, args } = JSON.parse(String(init?.body));
      if (method === "GetFullState") return json(scanAnswer());
      if (service === "dogmaIM" && method === "LaunchProbes") {
        assert.deepEqual(args, [42, 8]);
        assert.deepEqual(cues, []);
        if (refuse) throw new Error("launch refused");
        return json({ ok: true, service, method, result: null, notifications: [] });
      }
    }
    throw new Error(`Unexpected scanner request ${url}`);
  };
  const flow = createAppFlow(createClientStore(), { fetch });
  const stop = flow.notificationCue.subscribe(cue => { if (cue) cues.push(cue); });
  await assert.rejects(flow.launchScannerProbes());
  assert.deepEqual(cues, []);
  refuse = false;
  await flow.launchScannerProbes();
  stop();
  assert.deepEqual(cues, ["msg_newscan_probe_launch_play"]);
});

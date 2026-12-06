import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { BackendRequest, PluginRunContext, PluginRunReport } from "../../../web/src/plugin-api/backend.ts";
import { decodeFlightStatus } from "../../../web/src/plugin-api/flying.ts";
import { createMiningDefinitionStore } from "../operations/miningStore.ts";
import { createFleetLaunchJournal } from "../operations/miningLaunchJournal.ts";
import { createMiningOperationRoutes } from "../operations/miningRoutes.ts";
import { setupHash } from "../operations/miningRecovery.ts";
import { operationHasController } from "../runControl.ts";
import type { UocBackendRequest } from "../shared/backendScope.ts";
import { memoryFleetDocuments } from "./operationStoreFixture.ts";
import { createMiningFleetRuntime, type FleetSetup, type MiningPilotAction } from "./runtime.ts";

async function operation(
  t: TestContext,
  operationID: string,
  previouslyDelivered = 0,
  firstRole: "MINER" | "COMMAND" = "MINER",
) {
  t.mock.timers.enable({
    apis: firstRole === "COMMAND" ? ["Date", "setInterval", "setTimeout"] : ["Date", "setInterval"],
    now: Date.now(),
  });
  const operationRunID = "shift";
  const shiftEndsAt = Date.now() + 4 * 60 * 60 * 1000;
  const roster = [1, 2].map((characterID) => ({
    characterID, shipID: characterID + 10, role: characterID === 1 ? firstRole : "MINER" as const,
  }));
  const members = roster.map(({ characterID, role }) => ({
    characterID, role, accountName: "account-" + characterID, characterName: "Miner " + characterID,
    automationID: "",
  }));
  const storage = memoryFleetDocuments(), definitions = memoryFleetDocuments();
  if (previouslyDelivered) {
    const identity = JSON.stringify([operationID, operationRunID, 1, roster[0]!.shipID]);
    storage.document("mining-fleet-self-unload:" + identity).write({
      version: 1, identity, nextOrdinal: 2, pending: null,
      totals: { trips: 1, unitsByType: { 1230: previouslyDelivered }, volumeM3: previouslyDelivered / 10 },
    });
  }
  const world = JSON.stringify(["test"]);
  const receiptKey = "mining-launch:" + JSON.stringify([world, operationID]);
  const launch = createFleetLaunchJournal(definitions.document(receiptKey));
  const docked = new Set<number>(), missing = new Set<string>();
  const mining = new Map<number, number>(), reports = new Map<number, PluginRunReport[]>();
  const depleted = new Set<number>(), miningTargets = new Map<number, string>();
  const deadReads = new Map<string, number>();
  const parkCalls: number[] = [];
  const commandWarps: number[] = [];
  const supportPolicy = firstRole === "COMMAND" ? {
    maintainBursts: false, useIndustrialCore: false, coreRequirement: "continueWithoutCore",
    enableCompression: false, selfMining: false, tractor: false, collection: "TRACTOR_ONLY",
    compressCollectedOre: false, supportLoss: "CONTINUE_UNSUPPORTED",
  } as const : undefined;
  const transition = {
    phase: "ready", sessionStable: true, locationReady: true, sceneReady: true,
    egoReady: true, shipReady: true, boundContextReady: true,
  };
  const flight = (id: number) => ({
    shipID: id + 10, shipTypeID: 483, solarSystemID: 300, stationID: docked.has(id) ? 600 : null,
    docked: docked.has(id), inSpace: !docked.has(id), shipIsCapsule: false,
    shipMode: docked.has(id) ? null : "STOP", transition,
  });
  const runtime = createMiningFleetRuntime({
    storage,
    launchJournal: () => launch,
    attach: async ({ held }) => {
      const id = held.characterID;
      return {
        store: { station: { get: () => ({ online: { characterID: id, corporationID: 77 } }) } },
        flow: {
          requestOptions: () => ({}), setLivePush() {},
          flying: {
            sessionGeneration: () => 1, isSessionClosing: () => false,
            readFlightNow: async () => decodeFlightStatus(flight(id)),
            async warpAsTheAutopilot(beltID: number) {
              assert.equal(id, 1);
              assert.equal(firstRole, "COMMAND");
              commandWarps.push(beltID);
            },
            bridgeDo: async (_service: string, method: string) => {
              if (method === "Undock") { docked.delete(id); return; }
              assert.equal(method, "InvalidateLocationCache");
            },
            bridgeAsk: async (_service: string, method: string) => {
              assert.equal(method, "GetLayerDamageValuesByItems");
              return { type: "dict", entries: [[id + 10, {
                type: "object", name: "util.KeyVal",
                args: { type: "dict", entries: [["hullMax", 100], ["hullRatio", 1]] },
              }]] };
            },
          },
        },
      } as any;
    },
    createCycle: async ({ characterID, setup: cycleSetup }) => ({
      tick: async (target) => {
        assert.ok(!docked.has(characterID));
        assert.equal(target.name, (cycleSetup as unknown as FleetSetup).beltName);
        if (depleted.delete(characterID)) return "depleted";
        mining.set(characterID, (mining.get(characterID) ?? 0) + 1);
        miningTargets.set(characterID, target.name);
        return "yield";
      },
      stop: async () => {},
      release: async () => {},
      getFreightStatus: () => ({
        source: "native-ship-holds", observedAt: Date.now(), primaryHoldFlagID: 134,
        holds: [{ flagID: 134, capacityM3: 500, usedM3: 37, rawM3: 37, compressedM3: 0,
          rawQuantity: 37, compressedQuantity: 0 }],
        pendingCompression: null, facility: null,
      }),
    }),
    settle: async (_run, _session, current) => {
      current();
      return { modulesInactive: true, dronesSafe: true, observedAt: Date.now() };
    },
    park: async (_run, session, _progress, current) => {
      current();
      const characterID = session.store.station.get().online?.characterID;
      assert.ok(characterID);
      parkCalls.push(characterID);
      docked.add(characterID);
      return { kind: "station", systemID: 300, destinationID: 600 };
    },
  });
  t.after(() => runtime.shutdown());
  const checked = await runtime.runs.MINER.check({
    operationID, operationRunID, systemID: 300, destinationID: 600,
    corporationID: 77, division: 1, beltID: 99, beltName: "Ore",
    canCapacityM3: 100, haulMode: "SELF_UNLOAD", members: roster,
    ...(supportPolicy ? { supportPolicy, command: {}, fleetPolicy: "MANAGED" } : {}),
  });
  assert.ok(checked.ok);
  const setup = checked.setup as unknown as FleetSetup;
  const definition = createMiningDefinitionStore(
    definitions.document("mining-definitions:" + world),
    () => "saved",
    () => operationID,
  ).save({
    name: "Test fleet",
    area: { anchorSystemID: 300, anchorSystemName: "System", reach: "CURRENT_SYSTEM", targetClasses: ["BELT"] },
    targetPolicy: "ANY_ELIGIBLE", unloadPolicy: "SELF_UNLOAD",
    unloadDestination: { stationID: 600, stationName: "Home", corporationID: 77, corporationDivision: 1 },
    members,
    ...(supportPolicy ? { support: { ...supportPolicy, characterID: 1, fleetPolicy: "MANAGED", version: 1 } } : {}),
  });
  launch.begin({
    operationID, operationRunID, revision: definition.revision, planHash: "approved",
    setupHash: setupHash(setup), shiftEndsAt,
    members: members.map((m) => ({ ...m, kind: m.role === "COMMAND" ? "mcc-command" : "mcc-miner", beforeIDs: [] })),
  });
  const group = runtime.getOrCreate(setup);
  const leaderID = roster.find((member) => member.role === "MINER")!.characterID;
  const claim = group.op.reserve(leaderID, { kind: "BELT", name: "Ore", systemID: 300 })!;
  assert.ok(group.op.activate(leaderID));
  const context = (characterID: number, botID = "bot-" + characterID, extras: Partial<PluginRunContext> = {}) => ({
    botID, characterID, setup, resumed: false, resumeData: null, held: { characterID },
    baseUrl: "http://pilot.test",
    report: (update: PluginRunReport) => {
      const list = reports.get(characterID) ?? [];
      list.push(update);
      reports.set(characterID, list);
    },
    fetch: async (input: URL | string) => {
      const { pathname } = new URL(String(input));
      if (missing.has(botID)) {
        deadReads.set(botID, (deadReads.get(botID) ?? 0) + 1);
        return Response.json({
          ok: false, error: "SESSION_NOT_FOUND", message: "Unknown, expired, or released bridge session.",
        }, { status: 404 });
      }
      switch (pathname) {
        case "/api/pilot-training/characters":
          return Response.json({ ok: true, account: "account-" + characterID, characters: [{ characterID }] });
        case "/api/bots":
          return Response.json({ ok: true, bots: [{
            botID, characterID, status: "running", endedAt: null,
            expiresAt: new Date(shiftEndsAt).toISOString(),
          }] });
        case "/api/bridge/flight/status":
          return Response.json({ ok: true, flight: flight(characterID) });
        case "/api/bridge/space/snapshot": {
          const commandPilot = characterID === 1 && firstRole === "COMMAND";
          const nextBeltX = commandPilot ? 1_000_000 : 0;
          const shipX = commandWarps.at(-1) === 100 ? nextBeltX : 0;
          return Response.json({ ok: true, space: {
            inSpace: true, stateValid: true, shipID: characterID + 10, solarSystemID: 300,
            sampledAtMs: Date.now(),
            ship: { itemID: characterID + 10, characterID, mode: "STOP", radius: 5, position: { x: shipX, y: 0, z: 0 } },
            entities: [99, 100].map(itemID => ({
              itemID, groupID: 9, radius: 1000, position: { x: itemID === 100 ? nextBeltX : 0, y: 0, z: 0 },
            })),
          } });
        }
        case "/api/client-data/system-objects/300":
          return Response.json({ ok: true, available: true, objects: [99, 100].map(itemID => ({ itemID, groupID: 9 })) });
        case "/api/names":
          return Response.json({ ok: true, names: { "evelocation:99": "Ore", "evelocation:100": "Next Ore" } });
        case "/api/bridge/drones":
          return Response.json({ ok: true, activeShipID: characterID + 10, bay: [], inSpace: [],
            errors: { bay: null, shipInfo: null, inSpace: null } });
        default:
          throw Error("Unexpected request " + pathname);
      }
    },
    ...extras,
  } as unknown as PluginRunContext);
  const handles = new Map();
  for (const { characterID, role } of members) {
    launch.dispatch(characterID);
    launch.accept(characterID, "bot-" + characterID);
    handles.set(characterID, await runtime.runs[role].start(context(characterID)));
    // Both pilots were admitted to the operation before these tests begin.
    group.entries.get(characterID)!.startupManaged = false;
  }
  const routes = createMiningOperationRoutes({
    document: definitions.document, getWorldScope: () => "test",
    isOperationActive: operationHasController, operationSnapshot: runtime.operationSnapshot,
    retainedSetup: runtime.retainedSetup, requestStop: runtime.requestOperationStop,
    pilotAction: runtime.requestPilotAction, telemetrySnapshot: runtime.telemetrySnapshot,
  }, definitions, { discardGeneration: runtime.discardGeneration });
  const action = (action: MiningPilotAction, username = "account-1", botID = "bot-1") =>
    routes["POST /mining-operations/:operationID/pilots/:characterID"]!({
      account: { accountID: 1, username }, method: "POST", path: "",
      params: { operationID, characterID: "1" }, query: {},
      body: { operationRunID, botID, action },
    });
  const observe = async (secondOffline = true, nativeObservations = true) => {
    const result = await routes["POST /mining-operations/observe"]!({
      account: { accountID: 1, username: "operator" }, method: "POST", path: "", params: {}, query: {},
      body: { generations: [{ operationID, operationRunID, endStopped: secondOffline }] },
      pilotObservations: nativeObservations ? members.map(({ characterID, accountName }) => ({
        characterID, accountName, owner: characterID === 1 || secondOffline ? "OFF" : "BOT",
        online: characterID === 2 && !secondOffline, observedAt: Date.now(), dock: null,
      })) : undefined,
    } as UocBackendRequest);
    return (result.body as any).operations[0].runtime;
  };
  const turn = async (count = 1) => {
    for (let i = 0; i < count; i++) {
      t.mock.timers.tick(1500);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  };
  await turn();
  return {
    claim, setup, operationRunID, group, runtime, turn, action, observe, context, handles,
    reports, mining, depleted, miningTargets, docked, missing, deadReads, parkCalls, commandWarps, launch,
    pilot: () => group.entries.get(1)!,
    async stop() {
      return routes["POST /mining-operations/:operationID/stop"]!({
        account: { accountID: 1, username: "operator" }, method: "POST", path: "",
        params: { operationID }, query: {}, body: { operationRunID, mode: "RETURN_HOME" },
      } as BackendRequest);
    },
  };
}

for (const missingCallback of [false, true])
  test(
    missingCallback
      ? "a retired bridge session is detected during fleet Stop without repeatedly polling it"
      : "Pilot Hangar Stop followed by fleet Stop archives only the unverified SELF_UNLOAD member",
    async (t) => {
      const f = await operation(t, missingCallback ? "stale-session" : "pilot-hangar-stop");
      f.pilot().failed = "Native module shutdown is unknown.";
      f.missing.add("bot-1");
      if (!missingCallback) await f.handles.get(1).stop();
      assert.equal((await f.stop()).status, 202);
      await f.turn(12);
      assert.equal(f.deadReads.get("bot-1") ?? 0, missingCallback ? 1 : 0);
      assert.equal(f.pilot().active, false);
      assert.equal(operationHasController(f.setup.operationID), false, JSON.stringify(f.reports.get(2)?.slice(-4)));
      assert.deepEqual(f.parkCalls, [2]);
      assert.deepEqual(f.group.op.snapshot().parked, [2]);
      assert.deepEqual(f.group.op.snapshot().settled, [2]);
      assert.equal((await f.observe(false)).state, "PARKING_FAILED");
      const archived = await f.observe(true, !missingCallback);
      assert.equal(archived.state, "DRAFT");
      assert.deepEqual(archived.unverifiedStop.unverifiedPilots, [1]);
      assert.equal(archived.unverifiedStop.unconfirmedDeliveries, 0);
      assert.match(archived.unverifiedStop.pilotDetails[0].reason, /Last observed in space.*37 units/);
      assert.deepEqual(f.runtime.operationSnapshot(f.setup.operationID, f.operationRunID)?.parked, [2]);
    },
  );

test("Pilot Hangar Stop during automatic belt relocation leaves the other Miner free to move", async (t) => {
  const f = await operation(t, "pilot-hangar-stop-during-relocation");
  assert.equal(f.miningTargets.get(2), "Ore");
  assert.ok(f.pilot().lastFlight?.flight.inSpace);
  const unload = f.group.entries.get(2)!.selfUnload!;
  t.mock.method(unload, "trip", async () => ({ deposited: false, rawRemaining: [], observedAt: Date.now() }));
  f.depleted.add(2);
  await f.turn();
  assert.equal(f.group.op.snapshot().relocation?.phase, "PREPARING");
  assert.deepEqual(f.group.op.movingMembers().map(m => m.characterID), [1, 2]);

  await f.handles.get(1).stop();
  f.missing.add("bot-1");
  await f.turn(12);
  const snapshot = f.group.op.snapshot();
  assert.equal(snapshot.state, "ACTIVE");
  assert.equal(snapshot.claim?.key, "BELT:300:Next Ore");
  assert.equal(f.miningTargets.get(2), "Next Ore");
  assert.equal(f.deadReads.get("bot-1") ?? 0, 0);
  assert.deepEqual(snapshot.parked, []);
  assert.match(f.pilot().telemetry?.reason ?? "", /Last observed in space.*37 units/);
  assert.equal(f.pilot().ownerEnded, true);
});

test("a released SELF_UNLOAD owner with a pending inventory transfer does not hold the peer's session", async (t) => {
  const f = await operation(t, "released-owner-pending-unload");
  const unload = f.pilot().selfUnload!;
  const sample = unload.snapshot()!;
  t.mock.method(unload, "snapshot", () => ({
    ...sample, pending: { ordinal: 1, movement: { routeIssuedAt: 1 } },
  }));
  await f.handles.get(1).stop();
  assert.equal((await f.stop()).status, 202);
  await f.turn(12);
  assert.equal(operationHasController(f.setup.operationID), false);
  assert.deepEqual(f.parkCalls, [2]);
  const retained = await f.observe();
  assert.equal(retained.state, "PARKING_FAILED");
  assert.equal(retained.operationRunID, f.operationRunID);
  assert.ok(!retained.unverifiedStop);
  assert.deepEqual(f.group.op.snapshot().parked, [2]);
  assert.equal(unload.snapshot()!.pending?.ordinal, 1);
});

test("Retry pilot and Dock & wait act on the exact held pilot and keep the peer mining", async (t) => {
  const f = await operation(t, "held-pilot-controls");
  assert.ok((f.mining.get(1) ?? 0) > 0, JSON.stringify(f.reports.get(1)?.slice(-4)));
  f.pilot().failed = "Temporary refusal";
  assert.equal((await f.action("RETRY", "account-2")).status, 400);
  assert.equal((await f.action("RETRY", "account-1", "wrong-bot")).status, 400);
  const unchangedCycle = f.pilot().cycle;
  assert.equal((await f.action("RETRY")).status, 202);
  await f.turn();
  assert.equal(f.pilot().cycle, unchangedCycle);
  const before = f.mining.get(1)!;
  assert.ok(before > 1);
  f.pilot().failed = "New module refusal";
  assert.equal((await f.action("DOCK_WAIT")).status, 202);
  await f.turn(3);
  assert.deepEqual(f.parkCalls, [1]);
  assert.equal(f.pilot().dockWait, "PARKED");
  assert.equal(f.pilot().active, true);
  assert.equal(f.mining.get(1), before);
  assert.ok(f.mining.get(2)! > before);
  assert.deepEqual(f.group.op.snapshot().parked, []);
  const paused = f.reports.get(1)?.at(-1);
  assert.equal(paused?.phase, "Docked & waiting");
  assert.deepEqual(paused?.resumeData, { mccDockAndWait: true });
  // Host reconnect uses the same durable wait intent and a new observation of the dock.
  await f.handles.get(1).stop("reconnect");
  await f.runtime.runs.MINER.start(f.context(1, "bot-1", { resumed: true, resumeData: paused!.resumeData }));
  f.pilot().startupManaged = false;
  await f.turn(2);
  assert.equal(f.pilot().dockWait, "PARKED");
  assert.equal(f.mining.get(1), before);
  assert.equal((await f.action("RETRY")).status, 202);
  await f.turn(2);
  assert.equal(f.docked.has(1), false);
  assert.ok(f.mining.get(1)! > before);
  assert.equal(f.group.op.snapshot().claim?.generation, f.claim.generation);
});

test("Retry rebinds a docked Miner to the new belt in the same hosted session", async (t) => {
  const f = await operation(t, "held-pilot-retry-after-relocation", 37);
  const { cycle, native, selfUnload } = f.pilot();
  assert.ok(cycle?.release && selfUnload);
  const released = t.mock.fn(cycle.release);
  cycle.release = released;
  const unloadState = selfUnload.snapshot();
  assert.equal(unloadState.totals.trips, 1);
  const deposit = t.mock.method(selfUnload, "trip", async () => {
    assert.fail("Returning to the operation must not repeat a settled delivery.");
  });
  const peer = f.group.entries.get(2)!;
  t.mock.method(peer.selfUnload!, "trip", async () => ({
    deposited: false, rawRemaining: [], observedAt: Date.now(),
  }));
  assert.equal(f.miningTargets.get(1), "Ore");
  f.pilot().failed = "Temporary refusal";
  assert.equal((await f.action("DOCK_WAIT")).status, 202);
  await f.turn(3);
  assert.equal(f.pilot().dockWait, "PARKED");

  f.depleted.add(2);
  await f.turn(12);
  assert.equal(f.group.op.snapshot().claim?.key, "BELT:300:Next Ore");
  assert.equal(f.miningTargets.get(2), "Next Ore");
  assert.ok(f.docked.has(1));
  assert.equal(f.pilot().cycle, cycle);
  assert.equal(released.mock.callCount(), 0);

  const retry = await f.action("RETRY");
  assert.equal(retry.status, 202);
  assert.equal((retry.body as { disposition?: string }).disposition, "CURRENT");
  await f.turn(3);
  assert.equal(f.miningTargets.get(1), "Next Ore", JSON.stringify(f.reports.get(1)?.slice(-3)));
  assert.equal(f.pilot().targetSetup?.beltID, 100);
  assert.ok(!f.docked.has(1));
  assert.equal(f.pilot().run.botID, "bot-1");
  assert.notEqual(f.pilot().cycle, cycle);
  assert.notEqual(f.pilot().native, native);
  assert.equal(released.mock.callCount(), 1);
  assert.equal(f.pilot().selfUnload, selfUnload);
  assert.deepEqual(selfUnload.snapshot(), unloadState);
  assert.equal(deposit.mock.callCount(), 0);
});

test("Retry rebuilds a parked legacy COMMAND pilot's navigation after belt relocation", async (t) => {
  const f = await operation(t, "held-command-retry-after-relocation", 0, "COMMAND");
  const command = f.pilot(), navigation = command.navigation;
  assert.ok(navigation);
  assert.deepEqual(command.commandArrival, { key: f.claim.key, generation: f.claim.generation });
  assert.equal(command.startupManaged, false);
  const leftStartupDock = command.leftStartupDock;
  assert.notEqual(leftStartupDock, true);

  const peer = f.group.entries.get(2)!;
  t.mock.method(peer.selfUnload!, "trip", async () => ({
    deposited: false, rawRemaining: [], observedAt: Date.now(),
  }));
  command.failed = "Temporary refusal";
  assert.equal((await f.action("DOCK_WAIT")).status, 202);
  await f.turn(3);
  assert.equal(command.dockWait, "PARKED");

  f.depleted.add(2);
  // The saved support policy waits 30 seconds before continuing unsupported.
  await f.turn(20);
  await f.turn(12);
  const { claim, relocation, state } = f.group.op.snapshot();
  assert.equal(claim?.key, "BELT:300:Next Ore", JSON.stringify({
    state, relocation, recent: [1, 2].map((id) => f.reports.get(id)?.slice(-4)),
  }));
  assert.ok(claim);
  assert.equal(f.miningTargets.get(2), "Next Ore");
  assert.ok(f.docked.has(1));
  assert.equal(command.navigation, navigation);
  assert.equal(command.targetSetup?.beltID, 99);
  assert.deepEqual(f.commandWarps, []);

  const retry = await f.action("RETRY");
  assert.equal(retry.status, 202);
  assert.equal((retry.body as { disposition?: string }).disposition, "CURRENT");
  await f.turn(3);
  assert.equal(command.targetSetup?.beltID, 100, JSON.stringify(f.reports.get(1)?.slice(-3)));
  assert.ok(command.navigation && command.navigation !== navigation);
  assert.deepEqual(f.commandWarps, [100]);
  assert.deepEqual(command.commandArrival, { key: claim.key, generation: claim.generation });
  assert.equal(command.leftStartupDock, leftStartupDock);
  assert.equal(command.run.botID, "bot-1");
  assert.equal(command.failed, null);
});

for (const action of ["RETRY", "DOCK_WAIT"] as const)
  test("a released pilot can request " + action + " through a new Bot Host grant", async (t) => {
    const f = await operation(t, "new-host-" + action);
    await f.handles.get(1).stop();
    const planned = await f.action(action);
    const plan = planned.body as any;
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.disposition, "REHOST");
    const before = f.mining.get(1)!,
      checked = await f.runtime.runs.MINER.check(plan.setup);
    assert.ok(checked.ok);
    await f.runtime.runs.MINER.start(f.context(1, "new-bot", { setup: checked.setup }));
    f.pilot().startupManaged = false;
    await f.turn(2);
    assert.equal(f.launch.read()?.members[0]?.botID, "new-bot");
    assert.equal(f.launch.read()?.members[1]?.botID, "bot-2");
    assert.equal((await f.action(action)).status, 400, "A stale action cannot replace the new owner");
    assert.equal(f.group.op.snapshot().runID, f.operationRunID);
    assert.equal(f.pilot().dockWait, action === "DOCK_WAIT" ? "PARKED" : undefined);
    assert.equal(f.mining.get(1)! > before, action === "RETRY");
  });

test("only a sustained failure without a freight fence parks a healthy idle ship automatically", async (t) => {
  const f = await operation(t, "automatic-idle-parking");
  for (const e of f.group.entries.values()) {
    e.failed = "Persistent module refusal";
    e.telemetry = { phase: "Needs attention", reason: e.failed, reportedAt: Date.now() };
  }
  const pendingHaul = f.group.entries.get(2)!.selfUnload!;
  const sample = pendingHaul.snapshot()!;
  t.mock.method(pendingHaul, "snapshot", () => ({
    ...sample, pending: { ordinal: 1, movement: { routeIssuedAt: 1 } },
  }));
  await f.turn(35);
  assert.deepEqual(f.parkCalls, []);
  await f.turn(12);
  assert.deepEqual(f.parkCalls, [1], JSON.stringify(f.reports.get(1)?.slice(-4)));
  assert.equal(f.pilot().dockWait, "PARKED");
  assert.equal(pendingHaul.snapshot()?.pending?.ordinal, 1);
  assert.equal(f.group.entries.get(2)?.failed, "Persistent module refusal");
});

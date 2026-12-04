import assert from "node:assert/strict";
import test from "node:test";
import type { PluginRunContext, PluginRunReport } from "../../../web/src/plugin-api/backend.ts";
import type { PilotSession } from "../../../web/src/plugin-api/pilotSession.ts";
import { createRelocationRun } from "./host.ts";
import type { RelocationDestination } from "./model.ts";

const station: RelocationDestination = { id: 60003760, kind: "station", systemID: 30000142 };
const system: RelocationDestination = { id: 30000142, kind: "system", systemID: 30000142 };
const structure: RelocationDestination = { id: 1_030_000_000_213, kind: "structure", systemID: 30000142 };
type Travel = ReturnType<PilotSession["store"]["travel"]["get"]>;
type Flight = { docked: boolean; stationID: number | null; structureID?: number; solarSystemID: number };

function fixture(
  setup = station,
  flight: Flight = { docked: true, stationID: 60000001, solarSystemID: 30000001 },
) {
  const destinations: number[] = [], reports: PluginRunReport[] = [];
  let travel = {} as Travel, listener: ((state: Travel) => void) | undefined;
  let cleaned = 0, held = false;
  let lostHold: (() => void) | undefined;
  let plan: () => Promise<{ started: true } | { started: false; reason: string }> =
    async () => ({ started: true });
  let routeStarted!: () => void, terminal!: () => void;
  const started = new Promise<void>((resolve) => { routeStarted = resolve; });
  const finished = new Promise<void>((resolve) => { terminal = resolve; });
  function tick(next: Partial<Travel>) {
    travel = { ...travel, ...next };
    listener?.(travel);
  }
  const run: PluginRunContext = {
    botID: "relocation-1",
    characterID: 1,
    setup,
    held: { characterID: 1 } as PluginRunContext["held"],
    resumed: false,
    resumeData: null,
    routeSettings: null,
    baseUrl: "http://fixture.invalid",
    fetch: async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/map/resolve/" + setup.id)
        return Response.json({
          ok: true,
          kind: setup.kind,
          solarSystemID: setup.systemID,
          stationID: setup.kind === "system" ? null : setup.id,
          structureID: setup.kind === "structure" ? setup.id : null,
        });
      assert.equal(path, "/api/bridge/flight/status");
      return Response.json({ ok: true, flight });
    },
    report(report) {
      reports.push(report);
      if (report.status === "stopped" || report.status === "error") terminal();
    },
  };
  const driver = createRelocationRun(async () => ({
    store: {
      station: { get: () => ({ online: { characterID: 1 } }) },
      travel: { subscribe(report: (state: Travel) => void) {
        listener = report;
        report(travel);
        return () => { listener = undefined; };
      } },
    },
    flow: {
      requestOptions: () => ({}),
      flying: { holdShip(_owner: string, _name: string, stop: () => void) {
        held = true;
        lostHold = stop;
        return { release() { held = false; lostHold = undefined; } };
      } },
      async startRoute(id: number) {
        destinations.push(id);
        tick({
          status: "running",
          destinationSystemID: setup.systemID,
          destinationStationID: setup.kind === "system" ? null : id,
          remainingJumps: 3,
          totalJumps: 3,
          action: "Undocking",
        });
        routeStarted();
        return plan();
      },
      setLivePush(enabled: boolean) {
        assert.equal(enabled, false);
        ++cleaned;
      },
    },
  }) as unknown as PilotSession);
  return {
    run, driver, destinations, reports, started, finished, tick,
    loseHold() {
      assert.ok(lostHold);
      const stop = lostHold;
      held = false;
      lostHold = undefined;
      stop();
    },
    setPlan: (fn: typeof plan) => { plan = fn; },
    cleanup: () => ({ held, cleaned, subscribed: listener !== undefined }),
  };
}

test("the plugin accepts stations, Upwell structures and matching solar systems", async () => {
  const { driver } = fixture();
  assert.equal((await driver.check(station)).ok, true);
  assert.equal((await driver.check(system)).ok, true);
  assert.equal((await driver.check(structure)).ok, true);
  assert.equal((await driver.check({ ...system, systemID: 30000001 })).ok, false);
  assert.equal((await driver.check({ ...station, kind: "gate" })).ok, false);
  assert.equal((await driver.check({ ...station, id: "60003760" })).ok, false);
});

for (const dock of [station, structure]) {
  test(`Travel uses the exact ${dock.kind} ID and waits for docking in the destination system`, { timeout: 2_000 }, async () => {
    const f = fixture(dock, { docked: true, stationID: 60000001, solarSystemID: dock.systemID });
    await f.driver.start(f.run);
    await f.started;
    f.tick({ remainingJumps: 0, action: "Docking" });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(f.destinations, [dock.id]);
    assert.equal(f.reports.at(-1)?.phase, "Docking");
    assert.equal(f.reports.at(-1)?.status, "running");
    f.tick({ status: "arrived" });
    await f.finished;
    assert.deepEqual(f.reports.at(-1), { status: "stopped", phase: "Docked", readout: { remainingJumps: 0 } });
    assert.deepEqual(f.cleanup(), { held: false, cleaned: 1, subscribed: false });
  });
}

test("a system-only arrival cannot complete relocation to an Upwell structure", { timeout: 2_000 }, async () => {
  const f = fixture(structure);
  await f.driver.start(f.run);
  await f.started;
  f.tick({ status: "arrived", destinationStationID: null });
  await f.finished;
  assert.equal(f.reports.at(-1)?.status, "error");
  assert.match(f.reports.at(-1)?.why ?? "", /selected destination/);
});

test("Travel's Upwell access refusal is reported without a successful arrival", { timeout: 2_000 }, async () => {
  const f = fixture(structure);
  f.setPlan(async () => ({ started: false, reason: "Structure access could not be confirmed." }));
  await f.driver.start(f.run);
  await f.finished;
  assert.deepEqual(f.destinations, [structure.id]);
  assert.equal(f.reports.at(-1)?.status, "error");
  assert.equal(f.reports.at(-1)?.why, "Structure access could not be confirmed.");
  assert.equal(f.cleanup().held, false);
});

test("a held pilot already at the destination does not start Travel", { timeout: 2_000 }, async () => {
  for (const setup of [station, structure, system]) {
    const f = fixture(setup, {
      docked: true,
      stationID: setup.kind === "structure" ? null : station.id,
      structureID: setup.kind === "structure" ? structure.id : undefined,
      solarSystemID: setup.systemID,
    });
    await f.driver.start(f.run);
    await f.finished;
    assert.deepEqual(f.destinations, []);
    assert.equal(f.reports.at(-1)?.phase, "Already there");
  }
});

test("Stop releases the Travel hold during route planning and reports no arrival", { timeout: 2_000 }, async () => {
  const f = fixture(system);
  let finishPlan!: (outcome: { started: true }) => void;
  f.setPlan(() => new Promise((resolve) => { finishPlan = resolve; }));
  const handle = await f.driver.start(f.run);
  await f.started;
  const stopped = handle.stop();
  assert.equal(f.cleanup().held, false);
  finishPlan({ started: true });
  await stopped;
  f.tick({ status: "arrived" });
  assert.ok(f.reports.every((row) => row.status === "running"));
  assert.deepEqual(f.cleanup(), { held: false, cleaned: 1, subscribed: false });
});

for (const arrivalPending of [false, true]) {
  test(`an external hold interruption ends the run ${arrivalPending ? "even when arrival is pending" : "during Travel"}`, { timeout: 2_000 }, async () => {
    const f = fixture(system);
    const handle = await f.driver.start(f.run);
    await f.started;
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(f.cleanup().subscribed, true);
    if (arrivalPending) f.tick({ status: "arrived" });
    f.loseHold();
    await f.finished;
    assert.deepEqual(f.reports.filter((row) => row.status !== "running"), [{
      status: "stopped", phase: "Relocation interrupted", why: "Fleet Relocation no longer holds the ship.",
    }]);
    assert.deepEqual(f.cleanup(), { held: false, cleaned: 1, subscribed: false });
    await handle.stop();
    f.tick({ status: "arrived" });
    assert.equal(f.reports.at(-1)?.phase, "Relocation interrupted");
  });
}

test("an unreachable route reports Travel's reason and releases the session", { timeout: 2_000 }, async () => {
  const f = fixture(system);
  f.setPlan(async () => ({ started: false, reason: "No gate route." }));
  await f.driver.start(f.run);
  await f.finished;
  assert.equal(f.reports.at(-1)?.status, "error");
  assert.equal(f.reports.at(-1)?.why, "No gate route.");
  assert.equal(f.cleanup().held, false);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createFlightSensors } from "../app/flightSensors.ts";
import { applySiteSignals } from "../bridge/scanFullState.ts";
import type { JsonValue } from "../bridge/wire.ts";

const system = 30002249;
const empty = { type: "dict", entries: [] };
const site = (id: number, x: number) => ({ type: "dict", entries: [[id, {
  type: "objectex2", header: [[{ type: "token", value: "explorationscanner.common.structureInfo.StructureInfo" }],
    { type: "dict", entries: [["position", [x, 0, 0]], ["typeID", 35835], ["targetID", "ZVM-318"]] }],
}]] });
const removed = (...items: number[]) => ({ type: "objectex1", header: [
  { type: "token", value: "__builtin__.set" }, [{ type: "list", items: items.map(id => ({ type: "long", value: String(id) })) }],
] });
const initial = applySiteSignals(null, system, "OnSignalTrackerFullState", [system, [empty, empty, empty, site(9, 11)]])!;

test("a moved structure is both removed and added, and delayed notices from another system cannot change it", () => {
  assert.equal(initial.structures[0]?.position?.[0], 11);
  const update = "OnSignalTrackerStructureUpdate";
  const next = applySiteSignals(initial, system, update, [system, site(9, 17), removed(9)])!;
  assert.deepEqual(next.structures.map(row => [row.siteID, row.targetID, row.position]), [[9, "ZVM-318", [17, 0, 0]]]);
  assert.equal(next.anomalies, initial.anomalies);
  assert.equal(applySiteSignals(next, system, update, [system + 1, empty, removed(9)]), null);
  assert.equal(applySiteSignals(next, system, update, [system, empty, null]), null);
  assert.equal(applySiteSignals(null, system, update, [system, site(9, 20), removed()]), null);
  assert.deepEqual(applySiteSignals(next, system, update, [system, empty, removed(9)])?.structures, []);
});

test("the tracker can merge another full state or explicitly replace all four slots", () => {
  const full = "OnSignalTrackerFullState";
  const parts = [empty, empty, empty, site(10, 12)];
  assert.deepEqual(applySiteSignals(initial, system, full, [system, parts])?.structures.map(row => row.siteID), [9, 10]);
  assert.deepEqual(applySiteSignals(initial, system, full, [system, parts, true])?.structures.map(row => row.siteID), [10]);
  assert.equal(applySiteSignals(initial, system, full, [system, [empty], true]), null);
});

test("register once per entry and ignore a docking access answer from a previous visit to the same system", async () => {
  const calls: unknown[][] = [];
  const answers: ((v: JsonValue) => void)[] = [];
  const sensors = createFlightSensors((svc, method, args) => {
    calls.push(["read", svc, method, args]);
    return new Promise(done => answers.push(done));
  }, async (svc, method, args) => {
    calls.push(["write", svc, method, args]);
    return null;
  });
  sensors.enter(system);
  sensors.enter(system);
  sensors.sites(system, { ...initial, structures: [] });
  sensors.sites(system, initial);
  sensors.sites(system, initial);
  assert.deepEqual(calls, [["write", "scanMgr", "SignalTrackerRegister", []],
    ["read", "structureDirectory", "GetMyDockableStructures", [system]]]);
  sensors.enter(null);
  sensors.enter(system);
  sensors.sites(system, initial);
  answers[1]!({ type: "list", items: [9] });
  answers[0]!({ type: "list", items: [] });
  await Promise.resolve();
  assert.deepEqual(sensors.dockable(system), new Set([9]));
  assert.equal(sensors.dockable(system + 1), null);
  sensors.refreshAccess();
  answers[2]!({ type: "list", items: [] });
  await Promise.resolve();
  assert.deepEqual(sensors.dockable(system), new Set());
  sensors.enter(null);
  assert.equal(sensors.dockable(system), null);
});

test("a warm system read checks access at entry and a failed lookup can recover on an access change", async () => {
  let lookups = 0;
  const sensors = createFlightSensors(async () => {
    if (++lookups === 1) throw new Error("session moving");
    return { type: "list", items: [9] };
  }, async () => null);
  sensors.enter(system, initial);
  await Promise.resolve();
  assert.equal(sensors.dockable(system), null);
  sensors.refreshAccess();
  await Promise.resolve();
  assert.deepEqual(sensors.dockable(system), new Set([9]));
  sensors.sites(system, { ...initial, structures: [] });
  sensors.refreshAccess();
  assert.equal(lookups, 2);
  assert.equal(sensors.dockable(system), null);
});

test("a delayed registration cannot act on a later visit, even when the pilot returns to the same system", async () => {
  const waiting: (() => Promise<unknown>)[] = [];
  let registered = 0;
  const sensors = createFlightSensors(async () => null, async () => { registered++; return null; },
    async register => { waiting.push(register); });
  sensors.enter(system);
  sensors.enter(null);
  sensors.enter(system);
  await waiting[0]!();
  assert.equal(registered, 0);
  await waiting[1]!();
  assert.equal(registered, 1);
});

test("the destination can appear during a gate order, but its tracker waits until the order completes", async () => {
  const calls: string[] = [];
  const sensors = createFlightSensors(async () => null, async (service, method) => {
    calls.push(service + "." + method);
    return null;
  });
  const done = await sensors.duringOrder(async () => {
    sensors.enter(system);
    sensors.enter(system);
    assert.deepEqual(calls, []);
    return sensors.duringOrder(async () => {
      sensors.enter(null);
      sensors.enter(system + 1);
      assert.deepEqual(calls, []);
      return true;
    });
  });
  assert.equal(done, true);
  assert.deepEqual(calls, ["scanMgr.SignalTrackerRegister"]);
  await sensors.duringOrder(async () => sensors.enter(system + 1));
  assert.equal(calls.length, 1);
});

test("docking cancels pending sensor work, and a refusal cannot stall the next visit", async () => {
  let calls = 0;
  const sensors = createFlightSensors(async () => null, async () => { ++calls; return null; });
  await sensors.duringOrder(async () => {
    sensors.enter(system);
    sensors.enter(null);
  });
  assert.equal(calls, 0);
  await assert.rejects(sensors.duringOrder(async () => {
    throw new Error("stargate refused");
  }), /stargate refused/);
  sensors.enter(system);
  assert.equal(calls, 1);
});

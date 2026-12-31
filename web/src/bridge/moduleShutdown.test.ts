import test from "node:test";
import assert from "node:assert/strict";
import { observeDeferredShutdown, currentStop } from "./moduleShutdown.ts";
import { createClientStore } from "../store/clientStore.ts";
import { decodeFlightStatus } from "./flight.ts";
import { decodeSpaceSnapshot } from "./space.ts";
import { requireModuleOutcome } from "../nav/moduleOutcome.ts";
import { activateModule, deactivateModule } from "./dogmaWrites.ts";
import { BridgeCallError } from "./callMethod.ts";
import type { JsonValue } from "./wire.ts";

test("EffectStillActive keeps a stopped button unavailable for the remaining simulation interval", () => {
  const stop = { shipID: 9, startedAtMs: 100, startedAtSimMs: 4000, durationMs: 3000 };
  assert.equal(currentStop(stop, 9, 13000, 4000)?.startedAtMs, 13000);
  assert.equal(currentStop(stop, 9, 14500, 4100)?.startedAtMs, 14400);
  assert.equal(currentStop(stop, 9, 20000, 6999)?.startedAtMs, 17001);
  assert.equal(currentStop(stop, 9, 400, 7000), null);
  assert.equal(currentStop(stop, 10, 400, 5000), null);
  assert.equal(currentStop(stop, 9, 400, 0)?.startedAtMs, 100);
  assert.equal(currentStop(stop, 9, 3100, NaN), null);
});

const initial = { itemID: 7, shipID: 9, stopped: false, remainingMs: 75680 };

test("an active module hold expires at its deadline and clears on a stop or ship change", () => {
  const store = createClientStore();
  const setShip = (id: number) => store.apply({ type: "flight/status", status: decodeFlightStatus({ inSpace: true, shipID: id, solarSystemID: 30000142 }) });
  const stop = { shipID: 9, startedAtMs: 100, durationMs: 3000 };
  const request = () => store.apply({ type: "targeting/module-stop", moduleID: 7, stop });
  const get = () => store.targeting.get().moduleStops?.[7];
  setShip(9);
  request();
  const sample = (ids: number[] | null) => store.apply({ type: "space/snapshot", snapshot: decodeSpaceSnapshot({
    inSpace: true, shipID: 9, solarSystemID: 30000142, ship: { itemID: 9, activeModuleIDs: ids },
  }) });
  sample([7]);
  assert.ok(get());
  sample(null);
  assert.ok(get());
  sample([]);
  assert.equal(get(), undefined);
  request();
  assert.deepEqual(currentStop(get(), 9, 3099), stop);
  assert.equal(currentStop(get(), 10, 200), null);
  assert.equal(currentStop(get(), 9, 3100), null);
  store.apply({ type: "targeting/cycle", moduleID: 7, durationMs: null, running: false, repeating: false, observedAtMs: 3011 });
  assert.equal(get(), undefined);
  request();
  assert.ok(get());
  setShip(11);
  assert.equal(get(), undefined);
  request();
  assert.equal(get(), undefined);
});

test("EffectStillActive reports the remaining server cycle without retrying or claiming the module has stopped", async () => {
  const response = (key: string, time: string, type = 23735) =>
    new BridgeCallError("CALL_REFUSED", "refused", 409, null, null, { key, values: { type: "dict", entries: [
      ["moduleTypeID", type], ["timeLeft", { type: "long", value: time }],
      ["duration", { type: "long", value: "3000000000" }],
    ] } });
  const deps = {
    flightNow: async () => ({ inSpace: true, shipID: 9, solarSystemID: 30000142 }),
    effects: { of: async () => "cloneJumpAccepting" },
    state: async (): Promise<never> => { throw Error("No polling while the cycle is winding down"); },
  };
  const refused = response("EffectStillActive", "2676549999");
  let attempts = 0;
  const result = await deactivateModule(async (service, method, args) => {
    attempts++;
    assert.deepEqual([service, method, args], ["dogmaIM", "Deactivate", [7, "cloneJumpAccepting"]]);
    throw refused;
  }, deps, 7, { typeID: 23735 }, { now: () => 5000 });
  assert.equal(attempts, 1);
  assert.equal(result.stopped, false);
  assert.deepEqual(result.windingDown, { shipID: 9, startedAtMs: 5000, durationMs: 267654 });
  for (const error of [response("EffectAlreadyActive2", "10000000"), response("EffectStillActive", "-1"),
    response("EffectStillActive", "bad"), response("EffectStillActive", "10000000", 10)]) {
    await assert.rejects(deactivateModule(async () => { throw error; }, deps, 7, { typeID: 23735 }), e => e === error);
  }
  const retired = new BridgeCallError("SESSION_REQUEST_RETIRED", "changed pilot", 0);
  await assert.rejects(deactivateModule(async () => { throw refused; },
    { ...deps, current: () => { throw retired; } }, 7, { typeID: 23735 }), e => e === retired);
});
const outcome = (r: Record<string, unknown>) => ({ itemID: Number(r.itemID), active: null,
  stopped: typeof r.stopped === "boolean" ? r.stopped : null });
test("accepted long-cycle OFF survives old 15s budget and confirms the exact module before derived deadline", async () => {
  let now = 15000, reads = 0;
  const result = await observeDeferredShutdown(initial, 7, { current() {}, now: () => now,
    sleep: async ms => { now += ms; }, read: async shipID => {
      assert.equal(shipID, 9); reads++; return { itemID: 7, shipID, stopped: now >= 85680 };
    } });
  assert.ok(now > 15000 && now < 90680 && reads > 1);
  requireModuleOutcome(outcome(result), 7, "deactivate");
});
test("module still active beyond cycle-derived deadline remains UNCERTAIN; remaining budget cannot renew", async () => {
  let now = 15000, reads = 0;
  const result = await observeDeferredShutdown(initial, 7, { current() {}, now: () => now,
    sleep: async ms => { now += ms; }, read: async () => { reads++; return { ...initial, remainingMs: 300000 }; } });
  assert.equal(now, 90680); assert.ok(reads < 80);
  assert.throws(() => requireModuleOutcome(outcome(result), 7, "deactivate"), { code: "MODULE_ACTION_UNCERTAIN" });
});
test("unknown authority, already OFF and invalid pending budgets do not invent extended observation", async () => {
  for (const row of [{ ...initial, stopped: null }, { ...initial, stopped: true },
    { ...initial, remainingMs: 0 }, { ...initial, remainingMs: 305001 }, { ...initial, shipID: null }]) {
    assert.equal(await observeDeferredShutdown(row, 7, { current() {}, read: async () => { throw Error("unexpected read"); } }), row);
  }
});
test("different requested module or ship is never OFF confirmation", async () => {
  for (const fresh of [{ itemID: 8, shipID: 9, stopped: true }, { itemID: 7, shipID: 10, stopped: true }]) {
    let now = 0;
    const result = await observeDeferredShutdown(initial, 7, { current() {}, now: () => now,
      sleep: async ms => { now += ms; }, read: async () => fresh });
    assert.throws(() => requireModuleOutcome(outcome(result), 7, "deactivate"), { code: "MODULE_ACTION_UNCERTAIN" });
  }
});
test("retired authority interrupts pending OFF without another read or mutation", async () => {
  let current = true;
  await assert.rejects(observeDeferredShutdown(initial, 7, {
    current: () => { if (!current) throw Object.assign(Error("retired"), { code: "SESSION_REQUEST_RETIRED" }); },
    sleep: async () => { current = false; }, read: async () => { throw Error("retired generation must not read"); },
  }), { code: "SESSION_REQUEST_RETIRED" });
});
// The page's own deactivate since 2026-10-14 (dogmaWrites.ts; its route went): godma.py 2101, Deactivate(itemID,
// effectName), the effect it is stopping named; then the module's own state read, its cycle with the first reading.
test("the page's deactivate makes exactly one Deactivate, its effect named, then only exact-module reads", async () => {
  const acts: unknown[] = [];
  const reads: string[] = [];
  let now = 0;
  const result = await deactivateModule(
    async (service, method, args) => { acts.push([service, method, args]); return null; },
    {
      flightNow: async () => ({ inSpace: true, shipID: 9, solarSystemID: 30000142 }),
      state: async (itemID, shipID, cycle): Promise<Record<string, JsonValue>> => {
        reads.push(`${itemID}@${shipID}${cycle ? " cycle" : ""}`);
        return reads.length === 1 ? { ok: true, itemID, shipID, stopped: false, cycleMs: 3000 } : { ok: true, itemID, shipID, stopped: true };
      },
      effects: { of: async () => "moduleBonusAfterburner" },
    },
    7, { typeID: 439 }, { now: () => now, sleep: async (ms) => { now += ms; } });
  requireModuleOutcome(result, 7, "deactivate");
  assert.deepEqual(acts, [["dogmaIM", "Deactivate", [7, "moduleBonusAfterburner"]]]);
  assert.deepEqual(reads, ["7@9 cycle", "7@9"]);
});

test("the last read is made at the deadline, so a stop that lands in the wait's last moment is seen", async () => {
  let now = 0;
  const result = await observeDeferredShutdown({ ...initial, remainingMs: 2500 }, 7, { current() {}, now: () => now,
    sleep: async ms => { now += ms; }, read: async shipID => ({ itemID: 7, shipID, stopped: now < 2500 ? false : true }) });
  assert.equal(now, 2500);
  requireModuleOutcome(outcome(result), 7, "deactivate");
});

/** A module of a 4 s cycle whose stop comes `stopsAt` ms after the Deactivate. */
async function stopOfFourSecondCycle(stopsAt: number) {
  const acts: unknown[] = [];
  let now = 0;
  const result = await deactivateModule(
    async (service, method, args) => { acts.push([service, method, args]); return null; },
    {
      flightNow: async () => ({ inSpace: true, shipID: 9, solarSystemID: 30000142 }),
      state: async (itemID, shipID): Promise<Record<string, JsonValue>> => ({ ok: true, itemID, shipID, stopped: now >= stopsAt, cycleMs: 4000 }),
      effects: { of: async () => "tractorBeamCan" },
    },
    7, { typeID: 24348 }, { now: () => now, sleep: async (ms) => { now += ms; } });
  return { result, acts, waited: now };
}

test("a stop held up by a frozen server is still confirmed: the wait outlasts the freeze", async () => {
  const { result, acts, waited } = await stopOfFourSecondCycle(15_000);
  requireModuleOutcome(result, 7, "deactivate");
  assert.equal(waited, 15_000);
  assert.equal(acts.length, 1);
});

test("a module that never stops is still reported unconfirmed, once the wait is over, and the stop is never asked again", async () => {
  const { result, acts, waited } = await stopOfFourSecondCycle(Number.POSITIVE_INFINITY);
  assert.throws(() => requireModuleOutcome(result, 7, "deactivate"), { code: "MODULE_ACTION_UNCERTAIN" });
  assert.equal(waited, 34_000);
  assert.equal(acts.length, 1);
});

test("the wait for a very long cycle stays within what the watch will take on", async () => {
  const acts: unknown[] = [];
  let now = 0, reads = 0;
  const result = await deactivateModule(
    async (service, method, args) => { acts.push([service, method, args]); return null; },
    {
      flightNow: async () => ({ inSpace: true, shipID: 9, solarSystemID: 30000142 }),
      state: async (itemID, shipID): Promise<Record<string, JsonValue>> => { reads++; return { ok: true, itemID, shipID, stopped: now >= 290_000, cycleMs: 290_000 }; },
      effects: { of: async () => "someEffect" },
    },
    7, { typeID: 1 }, { now: () => now, sleep: async (ms) => { now += ms; } });
  requireModuleOutcome(result, 7, "deactivate");
  assert.ok(reads > 1);
});

const gatewayTimeout = () => Object.assign(new Error("The gateway timed out."), { code: "EVE_GATEWAY_TIMEOUT" });

/** A stop whose state reads answer as `answer` says, at the clock's time, counting from zero. */
async function stopWith(answer: (now: number, read: number) => Record<string, JsonValue> | Error) {
  let now = 0, reads = 0;
  const result = await deactivateModule(
    async () => null,
    {
      flightNow: async () => ({ inSpace: true, shipID: 9, solarSystemID: 30000142 }),
      state: async () => { const said = answer(now, reads++); if (said instanceof Error) throw said; return said; },
      effects: { of: async () => "tractorBeamCan" },
    },
    7, { typeID: 24348 }, { now: () => now, sleep: async (ms) => { now += ms; } });
  return { result, waited: now };
}
const reading = (stopped: boolean): Record<string, JsonValue> => ({ itemID: 7, shipID: 9, stopped, cycleMs: 4000 });

test("a gateway timing out on a read in the wait is no verdict: the module's stop is still seen after it", async () => {
  const { result, waited } = await stopWith((now, read) => (read === 0 ? reading(false) : now < 12_000 ? gatewayTimeout() : reading(true)));
  requireModuleOutcome(result, 7, "deactivate");
  assert.equal(waited, 12_000);
});

test("a gateway timing out on the first read does not end the watch either, and the wait is for a cycle unread", async () => {
  const seen = await stopWith((now) => (now < 3000 ? gatewayTimeout() : reading(true)));
  requireModuleOutcome(seen.result, 7, "deactivate");
  const never = await stopWith(() => gatewayTimeout());
  assert.throws(() => requireModuleOutcome(never.result, 7, "deactivate"), { code: "MODULE_ACTION_UNCERTAIN" });
  assert.equal(never.waited, 40_000);
});

test("a read refused for any other reason still ends the wait as it fails", async () => {
  const lost = Object.assign(new Error("The session is gone."), { code: "SESSION_NOT_FOUND" });
  await assert.rejects(stopWith((_now, read) => (read === 0 ? reading(false) : lost)), { code: "SESSION_NOT_FOUND" });
  await assert.rejects(stopWith(() => lost), { code: "SESSION_NOT_FOUND" });
});

test("a first read as slow as the whole wait still gets a last read", async () => {
  let now = 0, reads = 0;
  const result = await deactivateModule(
    async () => null,
    {
      flightNow: async () => ({ inSpace: true, shipID: 9, solarSystemID: 30000142 }),
      state: async () => { reads++; if (reads === 1) { now += 60_000; return reading(false); } return reading(true); },
      effects: { of: async () => "tractorBeamCan" },
    },
    7, { typeID: 24348 }, { now: () => now, sleep: async (ms) => { now += ms; } });
  requireModuleOutcome(result, 7, "deactivate");
  assert.equal(reads, 2);
});

const fakeModule = (states: readonly (boolean | null)[], seen = { reads: 0, slept: 0 }) => ({
  counts: seen,
  deps: {
    flightNow: async () => ({ inSpace: true, shipID: 9 }) as never,
    effects: {} as never,
    state: async (): Promise<Record<string, JsonValue>> => {
      const stopped = states[Math.min(seen.reads, states.length - 1)] ?? null;
      seen.reads++;
      return { itemID: 7, stopped, notifications: [seen.reads] };
    },
  },
});
const clockOf = (counts: { slept: number }) => {
  let now = 0;
  return { now: () => now, sleep: async (ms: number) => { now += ms; counts.slept += ms; } };
};
const accepted = async () => null as never;

test("a docked gunner starts and stops a Standup launcher on its structure's grid", async () => {
  const structureID = 1990000004;
  const actions: unknown[] = [];
  let stopped = false;
  const deps = {
    flightNow: async () => ({ inSpace: false, shipID: structureID, structureID, solarSystemID: 30000142 }),
    effects: { of: async (typeID: number) => typeID === 35922 ? "useMissiles" : null },
    state: async (itemID: number, shipID: number) => {
      assert.equal(shipID, structureID);
      return { itemID, shipID, stopped, activeModuleIDs: stopped ? [] : [itemID] };
    },
  };
  const send = async (service: string, method: string, args: readonly unknown[]) => {
    actions.push([service, method, args]);
    stopped = method === "Deactivate";
    return null;
  };
  assert.equal((await activateModule(send, deps, 7, { typeID: 35922, targetID: 98, repeat: 0 })).active, true);
  assert.equal((await deactivateModule(send, deps, 7, { typeID: 35922 })).stopped, true);
  assert.deepEqual(actions, [
    ["dogmaIM", "Activate", [7, "useMissiles", 98, 0]],
    ["dogmaIM", "Deactivate", [7, "useMissiles"]],
  ]);
});

test("a docked ship cannot use a structure's weapons without taking the control seat", async () => {
  for (const structureID of [null, 1990000004]) {
    const deps = {
      flightNow: async () => ({ inSpace: false, shipID: 9, structureID, solarSystemID: 30000142 }),
      effects: { of: async () => assert.fail("read an effect while parked") },
      state: async () => assert.fail("read a module while parked"),
    };
    const send = async () => assert.fail("sent a command while parked");
    await assert.rejects(activateModule(send, deps, 7, { typeID: 35922 }), /undock first/);
    await assert.rejects(deactivateModule(send, deps, 7, { typeID: 35922 }), /undock first/);
  }
});
test("ON: a module that shows as running only after the call's answer is active, and nothing heard meanwhile is lost", async () => {
  const { deps, counts } = fakeModule([true, true, false]);
  const result = await activateModule(accepted, deps, 7, { effect: "salvaging" }, clockOf(counts));
  assert.equal(result.active, true);
  assert.deepEqual(result.notifications, [1, 2, 3]);
  requireModuleOutcome(result as never, 7, "activate");
});
test("ON: a module running at the first read is not waited for", async () => {
  const { deps, counts } = fakeModule([false]);
  assert.equal((await activateModule(accepted, deps, 7, { effect: "salvaging" }, clockOf(counts))).active, true);
  assert.equal(counts.slept, 0);
});
test("ON: a module that never shows as running is still refused, after the short wait and no longer", async () => {
  const { deps, counts } = fakeModule([true]);
  const result = await activateModule(accepted, deps, 7, { effect: "salvaging" }, clockOf(counts));
  assert.equal(result.active, false);
  assert.equal(counts.slept, 2000);
  assert.throws(() => requireModuleOutcome(result as never, 7, "activate"), { code: "CALL_REFUSED" });
});
test("ON: an unreadable state is not waited on: it is for the caller to call uncertain", async () => {
  const { deps, counts } = fakeModule([null]);
  assert.equal((await activateModule(accepted, deps, 7, { effect: "salvaging" }, clockOf(counts))).active, null);
  assert.equal(counts.slept, 0);
});

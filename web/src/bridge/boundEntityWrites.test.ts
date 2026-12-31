import test from "node:test";
import assert from "node:assert/strict";

import { abandonDrones, reconnectToDrones, returnDronesHome, returnDronesToBay, salvageWithDrones, scoopDrones } from "./boundEntityWrites.ts";
import type { JsonValue } from "./wire.ts";

test("orbit, recall and abandonment each send a list and preserve per-drone refusals", async () => {
  const ids = [9988400023500, 9988400023501];
  const result: JsonValue = { type: "dict", entries: [[ids[0]!, ["CustomNotify",
    { type: "dict", entries: [["notify", "That drone is not under this ship's control."]] }]]] };
  const calls: unknown[] = [];
  for (const order of [returnDronesHome, returnDronesToBay, abandonDrones]) {
    const value = await order(async (service, method, args) => { calls.push([service, method, args]); return result; }, ids);
    assert.equal(value, result);
  }
  assert.deepEqual(calls, ["CmdReturnHome", "CmdReturnBay", "CmdAbandonDrone"].map(method => ["entity", method, [ids]]));
});

test("a reconnect names at most 25 candidates on the bound entity service", async () => {
  const ids = Array.from({ length: 27 }, (_, index) => 9988400023500 + index);
  const calls: unknown[] = [];
  await reconnectToDrones(async (service, method, args) => { calls.push([service, method, args]); return null; }, ids);
  assert.deepEqual(calls, [["entity", "CmdReconnectToDrones", [ids.slice(0, 25)]]]);
});

test("no drones send no orders and a rejected command is never retried", async () => {
  for (const order of [returnDronesHome, returnDronesToBay, abandonDrones, reconnectToDrones]) {
    let calls = 0;
    const refuse = async () => { calls++; throw new Error("UnMachoDestination"); };
    assert.equal(await order(refuse, []), null);
    assert.equal(calls, 0);
    await assert.rejects(order(refuse, [9988400023500]), /UnMachoDestination/);
    assert.equal(calls, 1);
  }
});

// droneFunctions.py 156 to 161: Salvage(droneIDs) is eveMoniker.GetEntityAccess().CmdSalvage(droneIDs, targetID),
// the target the active one, or None where the pilot has nothing targeted.

test("drones are sent to salvage by the entity's CmdSalvage: the drones, and the wreck", async () => {
  const asked: unknown[] = [];
  await salvageWithDrones(async (service, method, args) => { asked.push([service, method, args]); return null; }, [9988400023500, 9988400023501], 9001);
  assert.deepEqual(asked, [["entity", "CmdSalvage", [[9988400023500, 9988400023501], 9001]]]);
});

test("with no wreck named it is the client's None, and nought is none", async () => {
  const asked: unknown[] = [];
  const act = async (service: string, method: string, args: readonly JsonValue[]) => { asked.push([service, method, args]); return null; };
  await salvageWithDrones(act, [9988400023500], null);
  await salvageWithDrones(act, [9988400023500], 0);
  assert.deepEqual(asked, [["entity", "CmdSalvage", [[9988400023500], null]], ["entity", "CmdSalvage", [[9988400023500], null]]]);
});

test("with no drones nothing is asked", async () => {
  // The client's own callers never order none: the menu names one drone, and the primary action only what it found.
  let asked = 0;
  assert.equal(await salvageWithDrones(async () => { asked += 1; return null; }, [], 9001), null);
  assert.equal(asked, 0);
});

test("what the server says of each drone is handed on as it came, and a refusal fails as the call fails", async () => {
  // The answer is the drones that could not do it, each with why: none where every drone went.
  const failures: JsonValue = { type: "dict", entries: [[9988400023500, ["No salvageable wreck owned by you or a fleet member is available.", { type: "dict", entries: [] }]]] };
  assert.deepEqual(await salvageWithDrones(async () => failures, [9988400023500], null), failures);
  await assert.rejects(() => salvageWithDrones(async () => { throw new Error("the pilot is docked"); }, [9988400023500], null), /docked/);
});

// --- a drone scooped ------------------------------------------------------------

test("drones are scooped by one call of the ship's service, the drones as one list; and what the server says of each comes back as it came", async () => {
  const asked: unknown[] = [];
  const said = { type: "dict", entries: [] } as unknown as JsonValue;
  const act = async (service: string, method: string, args: readonly JsonValue[], kwargs?: unknown, of?: unknown) => { asked.push([service, method, args, kwargs ?? null, of ?? null]); return said; };

  // droneFunctions.py 195: ship.ScoopDrone(objectIDs).
  assert.equal(await scoopDrones(act, [9988400023600, 9988400023601]), said);
  assert.deepEqual(asked, [["ship", "ScoopDrone", [[9988400023600, 9988400023601]], null, null]]);
});

test("nothing is asked for no drones, nor for what is no drone", async () => {
  let asked = 0;
  const act = async () => { asked += 1; return null; };
  // The client's scoop is never called with none (the menu's one drone, or the drones chosen).
  assert.equal(await scoopDrones(act, []), null);
  for (const drones of [[0], [9988400023600, -1], [1.5], [Number.NaN], [2 ** 53]]) {
    await assert.rejects(scoopDrones(act, drones), /^Error: That drone could not be identified\.$/, JSON.stringify(drones));
  }
  assert.equal(asked, 0);
  await assert.rejects(scoopDrones(async () => { throw new Error("DeniedShipChanged"); }, [9988400023600]), /DeniedShipChanged/);
});

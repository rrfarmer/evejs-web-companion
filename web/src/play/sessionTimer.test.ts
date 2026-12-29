import test from "node:test";
import assert from "node:assert/strict";
import { decodeFlightStatus } from "../bridge/flight.ts";
import { sessionTimeLeft } from "../bridge/sessionTimer.ts";
import { isSessionChangeSettling, refusalWords } from "../bridge/refusals.ts";
import { BridgeCallError } from "../bridge/callMethod.ts";
import { dock, dockAtStructure, enterWormhole, jump, jumpThroughJumpGate, undock } from "../bridge/placeChanges.ts";
import type { Ask } from "../bridge/ask.ts";

const sample = { durationMs: 10000, remainingMs: 7400, sampledAtMs: 2000, rate: 0.5 };

test("a session timer accounts for elapsed simulation time and cannot extend past its sampled duration", () => {
  const status = decodeFlightStatus({ sessionChange: sample });
  assert.deepEqual(status.sessionChange, sample);
  assert.equal(sessionTimeLeft(sample, 100), 7400);
  assert.equal(sessionTimeLeft(sample, 3400), 6700);
  assert.equal(sessionTimeLeft(sample, 16800), 0);
  assert.equal(sessionTimeLeft(sample, 20000), 0);
  assert.equal(sessionTimeLeft({ ...sample, rate: 0 }, 20000), 7400);
});

test("absent, malformed and expired samples show no session timer", () => {
  for (const sessionChange of [null, 0, [], "invalid", {}, { ...sample, remainingMs: 0 }, { ...sample, rate: -1 },
    { ...sample, sampledAtMs: "1" }, { ...sample, durationMs: 30 }, { ...sample, remainingMs: Infinity }]) {
    assert.equal(decodeFlightStatus({ sessionChange }).sessionChange, undefined);
  }
  assert.equal(decodeFlightStatus({ docked: true }).sessionChange, undefined);
});

test("only the native session-change refusal and transition response are treated as settling", () => {
  const key = "PerformSessionChangeInProgress";
  const wait = new BridgeCallError("CALL_REFUSED", key, 409, null, null, { key, values: null });
  assert.equal(isSessionChangeSettling(wait), true);
  assert.equal(isSessionChangeSettling({ code: "SESSION_CHANGE_IN_PROGRESS" }), true);
  assert.equal(isSessionChangeSettling(new BridgeCallError("CALL_REFUSED", key, 409)), false);
  assert.equal(isSessionChangeSettling({ code: "OTHER", refusal: { key } }), false);
  assert.match(refusalWords("CALL_REFUSED: " + key), /session timer/i);
});

test("travel observes PerformSessionChange before dispatch, while structure docking remains a direct call", async () => {
  const calls: string[] = [];
  const act: Ask = async (service, method) => { calls.push(service + "." + method); return null; };
  const sessionChange = { ...sample, sampledAtMs: Date.now() };
  const flight = { inSpace: true, shipID: 42, solarSystemID: 30002187, sessionChange };
  const here = async () => flight;
  const station = async () => ({ ...flight, inSpace: false });
  const structure = async () => ({ ...await station(), structureID: 1000000000001 });
  await assert.rejects(undock(act, station, false), isSessionChangeSettling);
  await assert.rejects(undock(act, structure, true), isSessionChangeSettling);
  await assert.rejects(dock(act, here, 60008494), isSessionChangeSettling);
  await assert.rejects(jump(act, here, 44), isSessionChangeSettling);
  await assert.rejects(enterWormhole(act, here, 46), isSessionChangeSettling);
  await assert.rejects(jumpThroughJumpGate(act, here, 47), isSessionChangeSettling);
  assert.deepEqual(calls, []);
  await dockAtStructure(act, here, 1000000000001);
  const elapsed = async () => ({ ...await station(), sessionChange: sample });
  await undock(act, elapsed, false);
  assert.deepEqual(calls, ["structureDocking.Dock", "ship.Undock"]);
});

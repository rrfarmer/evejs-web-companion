import assert from "node:assert/strict";
import { test } from "node:test";
import { entrySteps, runEntrySteps, untilReady, waitAtMost } from "./flightEntry.ts";

const load = { ship: async () => {}, sky: async () => {} };
const labels = (pilot: Parameters<typeof entrySteps>[0]) => entrySteps(pilot, load).map((step) => step.label);

test("a pilot in space needs the ship and the sky; a docked one the ship", () => {
  assert.deepEqual(labels({ shipTypeID: 587, solarSystemID: 30000142, stationID: null }), ["Loading your ship", "Loading the system"]);
  assert.deepEqual(labels({ shipTypeID: 587, solarSystemID: 30000142, stationID: 60003760 }), ["Loading your ship"]);
  assert.deepEqual(labels({ shipTypeID: null, solarSystemID: null, stationID: null }), []);
});

test("a step that fails does not stop the next one", async (t) => {
  t.mock.method(console, "warn", () => {});
  const ran: string[] = [];
  await runEntrySteps([
    { label: "one", run: async () => { throw new Error("no such model"); } },
    { label: "two", run: async () => { ran.push("two"); } },
  ], (label) => ran.push(`said ${label}`), () => false);
  assert.deepEqual(ran, ["said one", "said two", "two"]);
});

test("no step begins once the pilot has stopped waiting", async () => {
  let stopped = false;
  const said: string[] = [];
  await runEntrySteps([
    { label: "one", run: async () => { stopped = true; } },
    { label: "two", run: async () => { assert.fail("began"); } },
  ], (label) => said.push(label), () => stopped);
  assert.deepEqual(said, ["one"]);
});

test("a wait ends with its work, its limit or a skip", async () => {
  const never = new Promise<void>(() => {});
  await waitAtMost(Promise.resolve(), 60_000, new AbortController().signal);
  await waitAtMost(Promise.reject(new Error("failed")), 60_000, new AbortController().signal);
  await waitAtMost(never, 5, new AbortController().signal);
  const skip = new AbortController();
  const waited = waitAtMost(never, 60_000, skip.signal);
  skip.abort();
  await waited;
});

test("asking whether the game is drawn ends with the wait", async () => {
  let asked = 0;
  await untilReady(() => ++asked === 3, new AbortController().signal, 1);
  assert.equal(asked, 3);
  const skip = new AbortController();
  const waited = untilReady(() => false, skip.signal, 1);
  skip.abort();
  await waited;
});

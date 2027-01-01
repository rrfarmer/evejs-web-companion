import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createPocketTimerFlow } from "../app/pocketTimerFlow.ts";
import { pocketAfter, type Pocket, type PocketType } from "../bridge/pocketTimer.ts";
import type { JsonValue } from "../bridge/wire.ts";
import { flightTimers } from "./flightTimers.ts";
import { pocketWarningText } from "./pocketWarning.ts";

const start = 1_798_734_510_916;
const end = start + 1_200_000;
const deadline = (ms = end) => ({ type: "long", value: String(116444736000000000n + BigInt(ms) * 10000n) });
const room = (id: JsonValue, index = 1) => ({ type: "dict", entries: [["content_id", id], ["location_id", index]] });
const entered = "OnAbyssalLocationEntered";
const expiry = "OnAddExpiryDurationForAbyssalContent";
const finish = "OnAbyssalContentFinished";

function fixture(t: TestContext, read: () => Promise<Pocket> = async () => { throw Error("Unexpected read"); }) {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: start });
  const restored: JsonValue[] = [];
  let sim: number | undefined;
  const flow = createPocketTimerFlow({
    read, effectSimNow: () => sim, serverNow: () => Date.now(), restoreRoom: value => restored.push(value),
  });
  t.after(flow.reset);
  const set = (at: number, ms = 200) => { sim = at; t.mock.timers.tick(ms); };
  return { ...flow, restored, set };
}

test("a run notice arriving before a system change survives an unchanged flight read", t => {
  const run = fixture(t);
  run.enterSystem(30002187);
  run.hear(entered, [room("flight")]);
  run.hear(expiry, [deadline()]);
  run.enterSystem(30002187);
  assert.equal(run.timer.get()?.endMs, end);
  run.enterSystem(32000005);
  assert.equal(run.timer.get()?.endMs, end);
  run.enterSystem(30002187);
  assert.equal(run.timer.get(), null);
});

test("pocket warnings follow the simulation clock once and display for eight wall seconds", t => {
  const run = fixture(t);
  run.hear(entered, [room("alpha")]);
  run.hear(expiry, [deadline()]);
  assert.equal(run.timer.get()?.endMs, end);
  assert.equal(run.warning.get(), null);
  run.set(end - 300_001);
  run.set(end - 300_001, 9_000);
  assert.equal(run.warning.get(), null);
  run.set(end - 300_000);
  const first = run.warning.get();
  assert.deepEqual(first, { seconds: 300 });
  run.hear(expiry, [deadline()]);
  run.hear("OnAbyssalLocationExited", []);
  run.hear(entered, [room("alpha", 2)]);
  run.set(end - 300_000, 7999);
  assert.equal(run.warning.get(), first);
  run.set(end - 300_000, 1);
  assert.equal(run.warning.get(), null);
  run.set(end - 310_000);
  run.set(end - 298_000);
  assert.equal(run.warning.get(), null);
  run.set(end - 120_000);
  assert.deepEqual(run.warning.get(), { seconds: 120 });
  run.set(end - 29_999);
  assert.deepEqual(run.warning.get(), { seconds: 30 });
  run.set(end);
  assert.equal(run.timer.get(), null);
  assert.equal(run.warning.get(), null);
});

test("a finish clears only the matching run and timer, including opaque byte IDs", t => {
  const run = fixture(t);
  const key = { type: "Buffer", data: [255, 17, 0] };
  run.set(end - 71_000);
  run.hear(expiry, [deadline()]);
  run.hear(entered, [room(key)]);
  assert.equal(run.warning.get()?.seconds, 120);
  run.hear(finish, ["older", 11]);
  run.hear(finish, [key, 14]);
  run.hear("OnVoidSpaceContentFinished", [key, 16]);
  assert.equal(run.timer.get()?.endMs, end);
  run.hear(finish, [{ ...key }, 11]);
  assert.equal(run.timer.get(), null);
  assert.equal(run.warning.get(), null);
  run.set(end - 25_000);
  assert.equal(run.warning.get(), null);
});

test("new content or a changed deadline retires old warnings, invalid dates leave them alone", t => {
  const run = fixture(t);
  run.set(end - 10_000);
  run.hear(entered, [room("old")]);
  run.hear(expiry, [deadline()]);
  assert.equal(run.warning.get()?.seconds, 30);
  run.hear(entered, [room("new")]);
  assert.equal(run.timer.get(), null);
  assert.equal(run.warning.get(), null);
  run.hear(expiry, [deadline(end + 400_000)]);
  run.hear(expiry, [null]);
  run.hear(finish, ["old", 11]);
  assert.equal(run.timer.get()?.endMs, end + 400_000);
  run.set(end + 100_000);
  assert.equal(run.warning.get()?.seconds, 300);
  run.hear(expiry, [deadline(end + 700_000)]);
  assert.equal(run.warning.get(), null);
  run.enterSystem(30002187);
  assert.equal(run.timer.get(), null);
});

test("a late bridge read cannot revive an exited run or overwrite a newer notification", async t => {
  for (const reason of ["depart", "finish", "replace", "reset", "restore"]) {
    let resolve!: (p: Pocket) => void;
    const response = new Promise<Pocket>(r => { resolve = r; });
    const run = fixture(t, () => response);
    run.enterSystem(32000005);
    if (reason === "depart") run.enterSystem(30002187);
    if (reason === "finish") run.hear(finish, ["alpha", 11]);
    if (reason === "reset") run.reset();
    if (reason === "replace") run.hear(expiry, [deadline(end + 1)]);
    const saved = room("alpha", 2);
    resolve({ timerType: 11, endTime: deadline(), room: saved });
    await response;
    assert.equal(run.timer.get()?.endMs, reason === "restore" ? end : reason === "replace" ? end + 1 : undefined);
    assert.deepEqual(run.restored, reason === "restore" ? [saved] : []);
    run.reset();
    t.mock.timers.reset();
  }
});

test("a held room from another run cannot supply a deadline to a new room", async t => {
  const run = fixture(t, async () => ({ timerType: 11, room: room("past"), endTime: deadline() }));
  run.hear(entered, [room("next")]);
  run.enterSystem(32000001);
  await Promise.resolve();
  assert.equal(run.timer.get(), null);
  assert.deepEqual(run.restored, []);
});

test("a Void Space relog carries the end time in its room dict and cannot leak into an Abyssal system", t => {
  const run = fixture(t);
  const data = room("void");
  data.entries.push(["end_time", deadline()]);
  run.hear("OnVoidSpaceRelog", [data]);
  assert.equal(run.timer.get()?.timerType, 16);
  run.set(end - 29_000);
  assert.equal(run.warning.get()?.seconds, 30);
  run.hear("OnVoidSpaceContentFinished", ["void", 16]);
  assert.equal(run.timer.get(), null);
  run.hear("OnAddExpiryDurationForVoidSpaceContent", [deadline()]);
  run.enterSystem(32000001);
  assert.equal(run.timer.get(), null);
});

test("the three deadline dials start on a known simulation clock and retain their full durations", () => {
  const kinds: [PocketType, string, number, string][] = [
    [11, "abyssal", 20, expiry],
    [14, "abyssalPvp", 15, "OnAddExpiryDurationForAbyssalPvpContent"],
    [16, "voidSpace", 30, "OnAddExpiryDurationForVoidSpaceContent"],
  ];
  for (const [timerType, kind, minutes, notice] of kinds) {
    assert.equal(pocketAfter(null, notice, [deadline()])?.timerType, timerType);
    const source = { reading: null, jumps: null, boosters: [], protection: {}, pocket: { timerType, endMs: end, clockOffsetMs: 0 } };
    assert.deepEqual(flightTimers(source, start).views, []);
    assert.deepEqual(flightTimers(source, end + 60000, end - 42000).views, [
      { kind, remainingMs: 42000, maxMs: minutes * 60000, endMs: end },
    ]);
    assert.deepEqual(flightTimers(source, start, end).views, []);
  }
});

test("the collapse caption uses the two local labels and plain text", () => {
  assert.deepEqual(pocketWarningText(120, {
    "UI/Abyss/AbyssalCollapseWarningHeader": "<b>Collapse</b>",
    "UI/Abyss/AbyssalCollapseWarningSubject": "{time} seconds left",
  }), { header: "Collapse", sub: "120 seconds left" });
});

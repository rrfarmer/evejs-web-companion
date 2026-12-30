import test from "node:test";
import assert from "node:assert/strict";
import { createSafeLogoff, logoffSeconds } from "./safeLogoff.ts";
import { unixMsToFiletime } from "../bridge/activity.ts";

const deadline = 1_799_000_030_000;
const timer = (n = deadline) => [{ type: "long", value: String(unixMsToFiletime(n)) }];
const started = "OnSafeLogoffTimerStarted";
const activated = "OnSafeLogoffActivated";
const failed = "OnSafeLogoffFailed";
const interrupted = "OnSafeLogoffAborted";

function setup() {
  const calls: string[] = [], messages: unknown[] = [];
  let finish!: (reply: unknown) => void, reject!: (error: Error) => void;
  const service = createSafeLogoff(method => {
    calls.push(method);
    return new Promise((ok, bad) => { finish = ok; reject = bad; });
  }, async (labels, failure) => { messages.push([labels, failure]); });
  return { ...service, calls, messages, answer: (reply: unknown = null) => finish(reply), fail: () => reject(new Error("failed")) };
}

test("a safe logoff reply is separate from the timer and can explain several failed conditions", async () => {
  const s = setup(), pending = s.start();
  await s.start();
  assert.deepEqual(s.calls, ["SafeLogoff"]);
  s.answer({ type: "list", items: ["ShipInWarp", "", "InFleet"] });
  await pending;
  assert.deepEqual(s.messages, [[["ShipInWarp", "InFleet"], true]]);
  assert.equal(s.state.get(), null);
  const accepted = s.start();
  s.answer();
  await accepted;
  assert.equal(s.state.get(), null);
  s.notice(started, timer());
  s.notice(interrupted, ["ShipMovement"]);
  s.notice(interrupted, ["ShipMovement"]);
  assert.deepEqual(s.messages.at(-1), [["ShipMovement"], false]);
  assert.equal(s.messages.length, 2);
  assert.equal(s.state.get(), null);
  s.notice(started, timer());
  s.notice(failed, [["ShipTargeting", "ShipTargeted"]]);
  assert.deepEqual(s.messages.at(-1), [["ShipTargeting", "ShipTargeted"], true]);
  assert.equal(s.state.get(), null);
});

test("the clock stops at 0.1 until activation and repeated notices keep the pilot's choice", async () => {
  const s = setup();
  for (const bad of [null, 0, "not a date", { type: "long", value: "-1" }]) s.notice(started, [bad]);
  s.notice(activated, []);
  assert.equal(s.state.get(), null);
  s.notice(started, timer());
  s.choose(true);
  s.notice(started, timer());
  const t = s.state.get()!;
  assert.equal(t.deadlineMs, deadline);
  assert.equal(t.quitting, true);
  assert.deepEqual([30000, 3510, 0, -900, -5000].map(n => logoffSeconds(t, deadline - n)), ["31.0", "4.5", "1.0", "0.1", "0.1"]);
  s.notice(activated, []);
  s.choose(false);
  await s.abort();
  await s.start();
  s.notice(interrupted, ["ShipMovement"]);
  s.notice(started, timer(deadline + 500));
  assert.equal(logoffSeconds(s.state.get()!, deadline), "0.0");
  assert.equal(s.state.get()!.quitting, true);
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.messages, []);
});

test("a late Abort cannot remove a replacement countdown or override its completion", async () => {
  for (const complete of [false, true]) {
    const s = setup();
    s.notice(started, timer());
    s.choose(true);
    const pending = s.abort();
    await s.abort();
    assert.deepEqual(s.calls, ["AbortSafeLogoff"]);
    assert.equal(s.state.get()?.aborting, true);
    if (complete) s.notice(activated, []);
    else s.notice(started, timer(deadline + 5000));
    s.answer();
    await pending;
    assert.deepEqual(s.state.get(), {
      deadlineMs: complete ? deadline : deadline + 5000, quitting: complete, completed: complete, aborting: false,
    });
  }
});

test("an unsuccessful Abort restores the controls and a retry can end the timer", async () => {
  const s = setup();
  s.notice(started, timer());
  const first = s.abort();
  s.fail();
  await assert.rejects(first, /failed/);
  assert.equal(s.state.get()?.aborting, false);
  const next = s.abort();
  s.answer();
  await next;
  s.notice(activated, []);
  assert.equal(s.state.get(), null);
});

test("a session ending retires pending work and the next pilot starts with Log Off", async () => {
  const s = setup(), previous = s.start();
  s.reset();
  s.answer(["ShipMovement"]);
  await previous;
  assert.deepEqual(s.messages, []);
  s.notice(started, timer());
  s.choose(true);
  s.notice(activated, []);
  s.reset();
  s.notice(started, timer(deadline + 10_000));
  assert.equal(s.state.get()?.quitting, false);
  assert.equal(s.state.get()?.completed, false);
});

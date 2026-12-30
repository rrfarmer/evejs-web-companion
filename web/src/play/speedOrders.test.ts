import assert from "node:assert/strict";
import test from "node:test";
import { needsHeading, SpeedOrders } from "./speedOrders.ts";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test("starting a stopped ship respects autopilot and a moving ship's current order", () => {
  assert.ok(needsHeading("STOP"));
  assert.ok(needsHeading("STOP", false));
  assert.ok(!needsHeading("STOP", true));
  for (const mode of ["GOTO", "FOLLOW", "ORBIT", "WARP", null]) assert.ok(!needsHeading(mode));
});

test("a Stop or a gauge order supersedes the queued keypad adjustment", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const s = new SpeedOrders();
  const seen: (number | string)[] = [];
  const send = async (v: number) => { seen.push(v); };
  s.step(1, true, send);
  t.mock.timers.tick(299);
  assert.ok(await s.stop(async () => { seen.push("stop"); }));
  t.mock.timers.tick(2);
  assert.deepEqual(seen, ["stop"]);
  s.step(.25, false, send);
  assert.ok(await s.select(.5, .25, null, send, false));
  t.mock.timers.tick(310);
  assert.deepEqual(seen, ["stop", .5]);
});

test("only the latest keypad adjustment applies and a grid change clears it", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const s = new SpeedOrders();
  const seen: number[] = [], record = (v: number) => seen.push(v);
  s.step(.5, true, record);
  t.mock.timers.tick(200);
  s.step(.5, false, record);
  t.mock.timers.tick(299);
  assert.deepEqual(seen, []);
  t.mock.timers.tick(1);
  s.step(.96, true, record);
  t.mock.timers.tick(300);
  s.step(.06, false, record);
  t.mock.timers.tick(300);
  s.step(.5, true, record);
  s.cancel();
  t.mock.timers.tick(301);
  assert.deepEqual(seen, [.4, 1, 0]);
});

test("a late heading acknowledgement cannot restart a stopped ship", async () => {
  const s = new SpeedOrders();
  const seen: string[] = [];
  const ready = deferred();
  const send = async () => { seen.push("speed"); };
  const heading = () => { seen.push("heading"); return ready.promise; };
  const moving = s.select(.5, 1, heading, send, false);
  assert.equal(await s.select(.5, 1, heading, send, false), false);
  await s.stop(async () => { seen.push("stop"); });
  ready.resolve();
  assert.equal(await moving, false);
  assert.deepEqual(seen, ["heading", "stop"]);
});

test("duplicate fractions, full speed, rejected commands and returning to a changed speed", async () => {
  const s = new SpeedOrders();
  const seen: (number | string)[] = [];
  const send = async (v: number) => { seen.push(v); };
  const start = async () => { seen.push("heading"); };
  assert.ok(await s.select(.5, 0, start, send, false));
  assert.equal(await s.select(.5, .50001, null, send, false), false);
  assert.ok(await s.select(.5, .4, null, send, false));
  await assert.rejects(s.select(1, .5, null, async () => { throw Error("refused"); }, false));
  assert.ok(await s.select(1, 1, null, send, false));
  assert.ok(await s.select(1, 1, null, send, true));
  assert.deepEqual(seen, ["heading", .5, .5, 1, 1]);
});

test("late responses leave a newer speed indication in place", async () => {
  const s = new SpeedOrders();
  const ready = deferred();
  const stopping = s.stop(() => ready.promise);
  const first = s.select(.8, 1, null, () => ready.promise, false);
  assert.ok(await s.select(.25, .8, null, async () => {}, false));
  ready.resolve();
  assert.equal(await stopping, false);
  assert.equal(await first, false);
});

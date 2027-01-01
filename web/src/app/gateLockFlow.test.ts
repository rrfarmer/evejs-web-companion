import assert from "node:assert/strict";
import test from "node:test";
import { createGateLockFlow, GATE_LOCK_API as api, GATE_LOCK_DURATION_MS } from "./gateLockFlow.ts";
import { flightTimers } from "../play/flightTimers.ts";

const systemID = 30100000, other = 30002086, gateID = 50016566;
const solarsystem = { sequential: String(systemID) };
const gate = { sequential: String(gateID) };
const activation = { solarsystem, gate, expiry: { seconds: "1798999999", nanos: 781_900_000 } };
const expiresMs = 1_798_999_999_781;
const listed = { solarsystems: [solarsystem] };
const list = api + "GetRestrictedSystemsRequest", get = api + "GetRequest";
const added = api + "ActivatedNotice", removed = api + "DeactivatedNotice";
const update = api + "RestrictedSystemsNotice";

function setup(serverNow = () => expiresMs - 5000) {
  const calls: string[] = [];
  const pending: ((a: { statusCode: number; payload: unknown }) => void)[] = [];
  const flow = createGateLockFlow({
    serverNow,
    read: name => new Promise(resolve => { calls.push(name); pending.push(resolve); }),
  });
  return { ...flow, calls, async reply(payload: unknown, statusCode = 200, index = 0) {
    pending.splice(index, 1)[0]!({ statusCode, payload });
    await Promise.resolve();
  } };
}

test("discover the restricted set once, check only on entry and accept absence", async t => {
  const f = setup();
  t.after(f.reset);
  f.enterSystem(other);
  f.enterSystem(other);
  await f.reply(listed);
  assert.deepEqual(f.calls, [list]);
  f.enterSystem(systemID);
  f.enterSystem(systemID);
  assert.deepEqual(f.calls, [list, get]);
  await f.reply(null, 404);
  assert.equal(f.lock.get(), null);
  f.enterSystem(other);
  f.enterSystem(systemID);
  await f.reply({ gate, expiry: activation.expiry });
  assert.deepEqual(f.lock.get(), { systemID, gateID, expiresMs });
  f.enterSystem(other);
  assert.equal(f.lock.get(), null);
  assert.deepEqual(f.calls, [list, get, get]);
});

test("a live system list wins over discovery, including a new empty set", async t => {
  const f = setup();
  t.after(f.reset);
  f.enterSystem(systemID);
  f.notice(update, listed);
  f.notice(update, listed);
  await f.reply({});
  await f.reply({ gate, expiry: { seconds: "1798999999" } });
  assert.equal(f.lock.get()?.expiresMs, expiresMs - 781);
  f.notice(update, { solarsystems: [{ sequential: "wrong" }] });
  assert.equal(f.lock.get()?.gateID, gateID);
  f.notice(update, {});
  assert.equal(f.lock.get(), null);
  f.enterSystem(other);
  f.enterSystem(systemID);
  assert.deepEqual(f.calls, [list, get]);
});

test("entry, removal and replacement notices outrank in-flight reads and stale exits", async t => {
  const f = setup();
  t.after(f.reset);
  f.notice(update, listed);
  f.enterSystem(systemID);
  f.notice(added, activation);
  await f.reply(null, 404);
  assert.deepEqual(f.lock.get(), { systemID, gateID, expiresMs });
  f.notice(removed, { solarsystem, gate: { sequential: 50016569 } });
  f.notice(removed, { ...activation, solarsystem: { sequential: other } });
  assert.equal(f.lock.get()?.gateID, gateID);
  f.notice(removed, { solarsystem, gate });
  assert.equal(f.lock.get(), null);
  f.enterSystem(other);
  f.notice(added, activation);
  assert.equal(f.lock.get(), null);
  f.enterSystem(systemID);
  f.notice(removed, { solarsystem, gate });
  await f.reply(activation);
  assert.equal(f.lock.get(), null);
});

test("gate replies cannot follow the pilot to a later visit or a new login", async t => {
  const f = setup();
  t.after(f.reset);
  f.enterSystem(systemID);
  await f.reply(listed);
  f.enterSystem(other);
  f.enterSystem(systemID);
  await f.reply(activation);
  assert.equal(f.lock.get(), null);
  f.reset();
  f.enterSystem(systemID);
  await f.reply(activation);
  assert.equal(f.lock.get(), null);
  await f.reply({});
  assert.deepEqual(f.calls, [list, get, get, list]);
});

test("malformed identifiers, timestamps and expired notices do not create a dial", t => {
  const f = setup();
  t.after(f.reset);
  f.notice(update, {});
  f.enterSystem(systemID);
  for (const invalid of [
    { gate: { sequential: "9007199254740993" } }, { solarsystem: { sequential: true } },
    { expiry: { seconds: "1e15" } }, { expiry: { seconds: "1798999999", nanos: 1000000000 } },
    { expiry: { seconds: "1798999993" } }, { expiry: null },
  ]) {
    f.notice(added, { ...activation, ...invalid });
    assert.equal(f.lock.get(), null);
  }
});

test("the six-hour dial expires on server wall time even with a frozen simulation", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: expiresMs - 6200 });
  const f = setup(() => Date.now() + 1200);
  t.after(f.reset);
  f.notice(update, listed);
  f.enterSystem(systemID);
  f.notice(added, activation);
  const sources = {
    gateLock: f.lock.get(), boosters: null, jumps: null, protection: {},
    reading: { clockOffsetMs: 1200, states: { timers: [], engagements: [], safetyLevel: 2, criminals: { members: [] }, suspects: { members: [] } } },
  };
  const dials = () => flightTimers(sources, Date.now(), 123).views;
  assert.equal(GATE_LOCK_DURATION_MS, 21_600_000);
  assert.deepEqual(dials(), [{ kind: "emanation", remainingMs: 5000, maxMs: 21600000, word: "Emanation Lock", endMs: expiresMs }]);
  t.mock.timers.tick(4999);
  assert.equal(dials()[0]?.remainingMs, 1);
  assert.ok(f.lock.get());
  assert.equal(f.routes.get().exitGateID, gateID);
  t.mock.timers.tick(1);
  assert.equal(f.lock.get(), null);
  assert.equal(f.routes.get().exitGateID, null);
  assert.equal(f.routes.get().inside, systemID);
  assert.deepEqual(dials(), []);
});

test("route reads span discovery and entry without exposing a transient open exit", async t => {
  const f = setup();
  t.after(f.reset);
  const states: (number | null)[] = [];
  t.after(f.routes.subscribe(access => states.push(access.exitGateID)));
  f.enterSystem(systemID);
  let done = false;
  const access = f.ready().then(value => { done = true; return value; });
  await f.reply(listed);
  assert.equal(done, false);
  assert.deepEqual(states, [null]);
  await f.reply(activation);
  assert.deepEqual(await access, { inside: systemID, exitGateID: gateID, restricted: new Set([systemID]) });
  f.notice(added, { ...activation, expiry: { seconds: "1799000000" } });
  f.notice(update, listed);
  assert.deepEqual(states, [null, gateID], "refreshing the same exit retains the route");
  f.notice(update, { solarsystems: [solarsystem, { sequential: other }] });
  assert.equal((await f.ready()).restricted.has(other), true);
  f.enterSystem(other);
  await f.reply(null, 404);
  assert.deepEqual(await f.ready(), { inside: other, exitGateID: null, restricted: new Set([systemID, other]) });
});

test("notices, system changes and logout release route readers ahead of obsolete replies", async t => {
  const f = setup();
  t.after(f.reset);
  f.notice(update, listed);
  f.enterSystem(systemID);
  const entry = f.ready();
  f.notice(added, activation);
  assert.equal((await entry).exitGateID, gateID);
  f.enterSystem(other);
  f.enterSystem(systemID);
  const second = f.ready();
  f.enterSystem(other);
  assert.equal((await second).inside, null);
  f.enterSystem(systemID);
  const last = f.ready();
  f.reset();
  assert.equal((await last).restricted.size, 0);
  for (let i = 0; i < 3; i++) await f.reply(activation);
  assert.equal((await f.ready()).inside, null);
});

test("a missing gateway reply cannot strand planning, and the next visit retries", async t => {
  let fail = true;
  const f = createGateLockFlow({
    serverNow: () => expiresMs - 5000,
    read: async name => {
      if (fail) throw new Error("connection lost");
      return { statusCode: 200, payload: name === list ? listed : activation };
    },
  });
  t.after(f.reset);
  f.enterSystem(other);
  assert.equal((await f.ready()).restricted.size, 0);
  fail = false;
  f.enterSystem(systemID);
  assert.equal((await f.ready()).exitGateID, gateID);
});

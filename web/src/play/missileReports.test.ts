import assert from "node:assert/strict";
import test from "node:test";
import { MissileReports } from "./missileReports.ts";

const shot = { sourceShipID: 10, targetID: 20, typeID: 210 };
const dealt = { direction: "dealt", otherPartyID: 20, amount: 68.475, weaponTypeID: 210 } as const;
const taken = { ...dealt, direction: "taken", otherPartyID: 10 } as const;

test("a near launch can reach both damage logs before either grid has rendered it", async () => {
  for (const [own, report] of [[10, dealt], [20, taken]] as const) {
    const feedback = new MissileReports();
    const visible: boolean[] = [];
    const wait = feedback.wait(own, report, "missile", 2452);
    assert.ok(wait);
    void wait.then(show => visible.push(show));
    feedback.step(4596); // first frame of the missile
    feedback.step(5323); // ball removed
    await Promise.resolve();
    assert.deepEqual(visible, []);
    feedback.impact(own, shot, 6443); // warhead has reached the target
    assert.equal(await wait, true);
    assert.deepEqual(visible, [true]);
  }
});

test("only one matching hit releases the oldest volley and other pilots' fire never spends it", async () => {
  const q = new MissileReports();
  const order: number[] = [];
  for (const i of [1, 2]) void q.wait(20, taken, "missile", i)!.then(() => order.push(i));
  q.impact(20, { ...shot, sourceShipID: 30 }, 3);
  q.impact(20, { ...shot, targetID: 30 }, 4);
  q.impact(20, { ...shot, typeID: 211 }, 5);
  q.impact(20, { ...shot, sourceShipID: 20, targetID: 10 }, 6);
  await Promise.resolve();
  assert.deepEqual(order, []);
  q.impact(20, shot, 7);
  await Promise.resolve();
  assert.deepEqual(order, [1]);
  q.impact(20, shot, 8);
  await Promise.resolve();
  assert.deepEqual(order, [1, 2]);
});

test("a late combat message consumes a previous impact just once and old impacts expire", async () => {
  const q = new MissileReports();
  q.impact(10, shot, 0);
  assert.equal(q.wait(10, dealt, "missile", 100), undefined);
  const next = q.wait(10, dealt, "missile", 150);
  q.impact(10, shot, 300);
  assert.equal(await next, true);
  q.impact(10, shot, 400);
  const after = q.wait(10, dealt, "missile", 5400);
  assert.ok(after);
  q.reset();
  assert.equal(await after, false);
});

test("missing visuals cannot suppress damage, and a hull or grid reset cancels pending feedback", async () => {
  const q = new MissileReports();
  const fallback = q.wait(10, dealt, "missile", 20);
  const cancelled = q.wait(10, dealt, "missile", 42);
  q.step(5020);
  q.reset();
  assert.equal(await fallback, true);
  assert.equal(await cancelled, false);
  q.impact(10, shot, 8000);
  q.reset();
  const now = q.wait(10, dealt, "missile", 8100);
  assert.ok(now);
  q.reset();
  assert.equal(await now, false);
});

test("turrets, misses, hidden missiles and anonymous damage bypass synchronization", () => {
  const q = new MissileReports();
  for (const kind of ["ship", "fighter", "probe", "charge", null]) assert.equal(q.wait(10, dealt, kind, 100), undefined);
  assert.equal(q.wait(10, { ...dealt, amount: 0 }, "missile", 100), undefined);
  assert.equal(q.wait(10, { ...dealt, otherPartyID: null }, "missile", 100), undefined);
  assert.equal(q.wait(10, { ...dealt, weaponTypeID: null }, "missile", 100), undefined);
  assert.equal(q.wait(null, taken, "missile", 100), undefined);
});

test("a slow visible missile gets to finish after grid removal without blocking unrelated feedback", async () => {
  let flying = true;
  const q = new MissileReports(route => flying && route.typeID === shot.typeID);
  const shown: number[] = [];
  const ordered = q.wait(10, dealt, "missile", 79615)!;
  void ordered.then(() => shown.push(210));
  const missing = q.wait(10, { ...dealt, weaponTypeID: 211 }, "missile", 79620)!;
  void missing.then(() => shown.push(211));
  q.step(83464);
  q.step(84654);
  await Promise.resolve();
  assert.deepEqual(shown, [211]);
  flying = false;
  q.impact(10, shot, 85369);
  assert.equal(await ordered, true);
  assert.deepEqual(shown, [211, 210]);
  const next = q.wait(10, dealt, "missile", 85400);
  assert.ok(next);
  q.step(90400);
  assert.equal(await next, true);
});

test("a stalled warhead and a flood of pending reports have bounded lifetimes", async () => {
  const q = new MissileReports(() => true);
  const first = q.wait(10, dealt, "missile", 1);
  for (let i = 2; i <= 257; i++) void q.wait(10, dealt, "missile", i);
  assert.equal(await first, true);
  const final = q.wait(10, taken, "missile", 300);
  q.step(10300);
  assert.equal(await final, true);
});

test("switching off effects during flight releases HUD reports and forgets unused impacts", async () => {
  const q = new MissileReports();
  const wait = q.wait(20, taken, "missile", 1000);
  q.impact(20, { ...shot, typeID: 211 }, 1010);
  q.reset("display");
  assert.equal(await wait, true);
  const after = q.wait(20, { ...taken, weaponTypeID: 211 }, "missile", 1020);
  assert.ok(after);
  q.reset();
  assert.equal(await after, false);
});

import test from "node:test";
import assert from "node:assert/strict";
import { DamageDealers } from "./damageDealers.ts";

const incoming = (attackerID: number, amount: number) => ({
  direction: "taken" as const, otherPartyID: 999, attackerID, amount,
});
const all = () => true;

test("a single frame after a second refreshes damage even at low frame rates", () => {
  const tracker = new DamageDealers();
  assert.deepEqual(tracker.update(700, 0, true, all), []);
  tracker.record(incoming(13, 12), 25);
  assert.equal(tracker.update(1699, 500, true, all), null);
  assert.deepEqual(tracker.update(1700, 500, true, all), [{ id: 13, size: 100, opacity: .25 }]);
  for (let frame = 1; frame <= 240; frame++) assert.equal(tracker.update(1700 + frame * 4, 500, true, all), null);
});

test("ranking expires at 120 simulation seconds even if real time is paused or dilated", () => {
  const tracker = new DamageDealers();
  tracker.record(incoming(10, 14), 3499);
  tracker.record(incoming(20, 9), 4050);
  const ids = (now: number, simMs: number) => tracker.update(now, simMs, true, all)?.map(x => x.id);
  assert.deepEqual(ids(0, 6050), [10, 20]);
  assert.deepEqual(ids(300000, 6050), [10, 20]);
  assert.deepEqual(ids(600000, 122999), [10, 20]);
  assert.deepEqual(ids(601000, 123000), [20]);
  assert.deepEqual(ids(602000, 124000), []);
});

test("the five eligible brackets rank by truncated hits, descending ID breaks ties", () => {
  const tracker = new DamageDealers();
  for (const [id, amount] of [[11, 10.9], [12, 21], [13, 50], [14, 4], [15, 8], [16, 6], [17, 90]] as const) {
    assert.equal(tracker.record(incoming(id, amount), 100), id);
  }
  tracker.record(incoming(11, 11.9), 600);
  assert.deepEqual(tracker.update(1000, 800, true, id => id !== 17), [
    { id: 13, size: 100, opacity: .25 },
    { id: 12, size: 90, opacity: .20 },
    { id: 11, size: 80, opacity: .15 },
    { id: 15, size: 75, opacity: .12 },
    { id: 16, size: 70, opacity: .08 },
  ]);
  assert.deepEqual(tracker.update(2000, 1800, true, all)?.map(x => x.id), [17, 13, 12, 11, 15]);
});

test("the Overview toggle responds immediately and a new system clears the ledger", () => {
  const tracker = new DamageDealers();
  tracker.record(incoming(10, 14), 0);
  assert.equal(tracker.update(400, 420, true, all)?.length, 1);
  assert.deepEqual(tracker.update(410, 422, false, all), []);
  tracker.record(incoming(20, 22), 423);
  assert.deepEqual(tracker.update(445, 424, true, all)?.map(x => x.id), [20, 10]);
  tracker.clear();
  assert.deepEqual(tracker.update(450, 0, true, all), []);
});

test("use the attacker before the contact and ignore outgoing shots, misses and anonymous fire", () => {
  const tracker = new DamageDealers();
  assert.equal(tracker.record({ ...incoming(2, 10), direction: "dealt" }, 100), null);
  assert.equal(tracker.record(incoming(3, 0), 100), null);
  assert.equal(tracker.record({ direction: "taken", amount: 22, otherPartyID: null }, 100), null);
  tracker.record(incoming(4, .75), 100);
  assert.equal(tracker.record({ direction: "taken", amount: 3, otherPartyID: 5 }, 100), 5);
  assert.deepEqual(tracker.update(1000, 800, true, all)?.map(x => x.id), [5]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createClientStore } from "../store/clientStore.ts";
import { ModuleTargetOrders } from "./moduleTargetOrders.ts";

const guns = [1, 2, 3].map(itemID => ({ itemID, online: true, active: false }));

function harness() {
  const orders = new ModuleTargetOrders();
  const store = createClientStore();
  let locked = new Set<number>();
  let acquiring = new Map<number, number>();
  store.targeting.subscribe(t => {
    const next = new Set(t.lockedTargetIDs);
    const pending = new Map(t.acquiringTargetIDs.map(id => [id, 0]));
    orders.reconcile(locked, acquiring, next, pending);
    locked = next;
    acquiring = pending;
  });
  const acquire = (targetID: number) => store.apply({ type: "targeting/acquiring", targetID });
  const fail = (targetID: number) => store.apply({ type: "targeting/lock-failed", targetID });
  const event = (kind: "lost" | "locked", targetID: number) =>
    store.apply({ type: "targeting/lock-event", event: { kind, targetID, reason: null } });
  const ready = (active: number | null = null, onGrid = true) =>
    orders.takeReady(guns, active, id => onGrid && locked.has(id)).map(({ module, targetID }) => [module.itemID, targetID]);
  return { orders, store, acquire, fail, event, ready };
}

test("a failed lock between frames ends the order even when the same target is later locked", () => {
  const { orders, acquire, fail, event, ready } = harness();
  orders.prepare(1).mode = "lock";
  assert.equal(orders.waitingForClick, true);
  assert.deepEqual(orders.choose(42), { moduleID: 1, mode: "lock" });
  assert.equal(orders.waitingForClick, false);
  acquire(42);
  fail(42);
  assert.equal(orders.waiting(1), false);
  event("locked", 42);
  assert.deepEqual(ready(42), []);
});

test("a canceled lock releases its guns without interrupting another target or a new cursor", () => {
  const { orders, acquire, event, ready } = harness();
  orders.prepare(1).mode = "lock";
  orders.choose(42);
  acquire(42);
  orders.prepare(2).mode = "lock";
  orders.choose(43);
  acquire(43);
  orders.prepare(3).mode = "lock";
  event("lost", 42);
  assert.deepEqual(guns.map(g => orders.waiting(g.itemID)), [false, true, true]);
  assert.equal(orders.waitingForClick, true);
  orders.release(null);
  assert.equal(orders.waitingForClick, false);
  event("locked", 42);
  assert.deepEqual(ready(42), []);
  event("locked", 43);
  assert.deepEqual(ready(42), [[2, 43]]);
  assert.equal(orders.size, 0);
});

test("a confirmed lock consumes every armed module once and only on grid", () => {
  const { orders, store, acquire, fail, ready } = harness();
  orders.prepare(1).mode = "lock";
  orders.prepare(2).mode = "lock";
  orders.choose(42);
  acquire(42);
  store.apply({ type: "targeting/targets", targetIDs: [] });
  assert.deepEqual(ready(), []);
  store.apply({ type: "targeting/targets", targetIDs: [42] });
  fail(42); // the lock action also clears its acquisition note after a successful immediate reply
  assert.deepEqual(ready(42, false), []);
  assert.deepEqual(ready(), [[1, 42], [2, 42]]);
  assert.deepEqual(ready(42), []);
});

test("loss before the first on-grid frame or a targeting reset cannot revive the old order", () => {
  for (const clear of [false, true]) {
    const { orders, store, event, ready } = harness();
    orders.prepare(1).mode = "lock";
    orders.choose(42);
    event("locked", 42);
    if (clear) store.apply({ type: "targeting/cleared" });
    else event("lost", 42);
    event("locked", 42);
    assert.deepEqual(ready(42), []);
  }
});

test("a passive targeter is consumed separately, and an explicit unlock releases the remaining gun", () => {
  const { orders, acquire, event, ready } = harness();
  orders.prepare(1).mode = "passive";
  orders.prepare(2).mode = "lock";
  assert.deepEqual(orders.choose(42), { moduleID: 1, mode: "passive" });
  orders.cancel(1);
  acquire(42);
  orders.release(42);
  event("locked", 42);
  assert.deepEqual(ready(42), []);
});

test("ship changes invalidate unfinished lookups and lost, active or offline modules leave the queue", () => {
  const { orders } = harness();
  const old = orders.prepare(1);
  orders.clear();
  for (const gun of guns) orders.prepare(gun.itemID).mode = "lock";
  assert.equal(orders.current(1, old), false);
  assert.deepEqual(orders.takeReady([{ ...guns[0]!, online: false }, { ...guns[1]!, active: true }], 42, () => true), []);
  assert.equal(orders.size, 0);
});

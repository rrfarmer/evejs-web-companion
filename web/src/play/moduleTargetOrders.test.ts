import test from "node:test";
import assert from "node:assert/strict";
import { createClientStore } from "../store/clientStore.ts";
import { ModuleTargetOrders } from "./moduleTargetOrders.ts";

const guns = [1, 2, 3].map(itemID => ({ itemID, online: true, active: false }));

function arm(orders: ModuleTargetOrders, id: number, mode: "lock" | "passive" = "lock") {
  const finish = orders.prepare(id);
  assert.equal(finish(mode, true), "waiting");
}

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
  arm(orders, 1);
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
  arm(orders, 1);
  orders.choose(42);
  acquire(42);
  arm(orders, 2);
  orders.choose(43);
  acquire(43);
  arm(orders, 3);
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
  arm(orders, 1);
  arm(orders, 2);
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
    arm(orders, 1);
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
  arm(orders, 1, "passive");
  arm(orders, 2);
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
  for (const gun of guns) arm(orders, gun.itemID);
  assert.equal(old("lock", true), "canceled");
  assert.deepEqual(orders.takeReady([{ ...guns[0]!, online: false }, { ...guns[1]!, active: true }], 42, () => true), []);
  assert.equal(orders.size, 0);
});

test("a duplicate press during effect lookup differs from canceling the cursor or rearming after a right click", () => {
  const orders = new ModuleTargetOrders();
  const arm = orders.prepare(8);
  assert.equal(orders.preparing(8), true);
  assert.equal(orders.waiting(8), false);
  orders.release(null);
  assert.equal(orders.preparing(8), false);
  const next = orders.prepare(8);
  assert.equal(arm(null, false), "canceled");
  assert.equal(next("lock", true), "waiting");
  assert.equal(orders.preparing(8), false);
  assert.equal(orders.waiting(8), true);
  assert.equal(orders.cancel(8), true);
  assert.equal(orders.preparing(8), false);
});

test("right click during effect lookup cancels late targeted actions, even when a lock arrived in the meantime", () => {
  for (const canWait of [true, false]) for (const mode of ["lock", "passive"] as const) {
    const { orders } = harness();
    const finish = orders.prepare(1);
    orders.release(null);
    assert.equal(finish(mode, canWait), "canceled");
    assert.equal(orders.waitingForClick, false);
    assert.equal(orders.size, 0);
  }
});

test("right click leaves a loading afterburner alone and cannot cancel an assigned lock", () => {
  const { orders, acquire, event, ready } = harness();
  arm(orders, 1);
  orders.choose(42);
  acquire(42);
  const afterburner = orders.prepare(2);
  orders.release(null);
  assert.equal(afterburner(null, true), "use");
  assert.equal(afterburner(null, true), "canceled");
  event("locked", 42);
  assert.deepEqual(ready(), [[1, 42]]);
});

test("a new press after right click arms immediately and supersedes the unanswered lookup", () => {
  const { orders } = harness();
  const old = orders.prepare(1);
  orders.release(null);
  assert.equal(orders.cancel(1), false);
  arm(orders, 1);
  assert.equal(old("lock", true), "canceled");
  assert.equal(orders.waitingForClick, true);
  assert.equal(orders.cancel(1), true);
  assert.equal(orders.waitingForClick, false);
});

test("a lock acquired during lookup can be used without a new target order", () => {
  const { orders } = harness();
  const finish = orders.prepare(1);
  assert.equal(finish("lock", false), "use");
  assert.equal(orders.waitingForClick, false);
  assert.equal(orders.size, 0);
});

test("the button blinks immediately through acquisition and stops exactly once on completion or cancellation", () => {
  const changes: [number, boolean][] = [];
  const orders = new ModuleTargetOrders((id, on) => changes.push([id, on]));
  arm(orders, 1);
  arm(orders, 2);
  orders.choose(42);
  assert.equal(orders.waitingForClick, false);
  assert.deepEqual(changes, [[1, true], [2, true]]);
  orders.cancel(2);
  orders.takeReady(guns, 42, () => true);
  orders.release(42);
  assert.deepEqual(changes, [[1, true], [2, true], [2, false], [1, false]]);
});

test("an acquisition failure, loss of a fitted module and a grid change all clear their own blink", () => {
  const stopped: number[] = [];
  const orders = new ModuleTargetOrders((id, on) => { if (!on) stopped.push(id); });
  arm(orders, 1);
  orders.choose(42);
  arm(orders, 2);
  arm(orders, 3);
  orders.reconcile(new Set(), new Map([[42, 0]]), new Set(), new Map());
  assert.deepEqual(stopped, [1]);
  orders.takeReady([guns[2]!], null, () => false);
  assert.deepEqual(stopped, [1, 2]);
  orders.clear();
  assert.deepEqual(stopped, [1, 2, 3]);
});

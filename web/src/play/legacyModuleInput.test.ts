import test from "node:test";
import assert from "node:assert/strict";
import { LegacyModuleActivations } from "./legacyModuleInput.ts";

const drive = { itemID: 10, online: true, active: false };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test("a pending afterburner blocks a second press past 500 ms, independently of other buttons", async () => {
  const input = new LegacyModuleActivations();
  const reply = deferred();
  const sent: number[] = [];
  const first = input.activate(10, () => { sent.push(10); return reply.promise; }, 1500);
  const again = () => input.activate(10, async () => { sent.push(10); }, 2150);
  input.observe([drive], 2080);
  await again();
  await input.activate(11, async () => { sent.push(11); }, 2110);
  assert.deepEqual(sent, [10, 11]);
  assert.equal(input.pending(10), true);
  reply.resolve();
  await first;
  await again();
  assert.deepEqual(sent, [10, 11, 10]);
});

test("a fast refusal releases the effect and the button timer expires at 500 ms", async () => {
  const input = new LegacyModuleActivations();
  await assert.rejects(input.activate(10, async () => { throw Error("not enough capacitor"); }, 20));
  assert.equal(input.pending(10), false);
  input.observe([drive], 519);
  assert.equal(input.blocked(10, 519), true);
  assert.equal(input.blocked(10, 520), false);
});

test("an active reading clears the timer but does not finish an outstanding request", async () => {
  const input = new LegacyModuleActivations();
  const reply = deferred();
  const done = input.activate(10, () => reply.promise, 100);
  input.observe([{ ...drive, active: true }], 130);
  assert.equal(input.blocked(10, 130), true);
  reply.resolve();
  await done;
  assert.equal(input.blocked(10, 150), false);
});

test("removing a module, taking it offline and changing ships discard old activation attempts", async () => {
  for (const reset of [
    (a: LegacyModuleActivations) => a.observe([], 1),
    (a: LegacyModuleActivations) => a.observe([{ ...drive, online: false }], 1),
    (a: LegacyModuleActivations) => a.clear(),
  ]) {
    const input = new LegacyModuleActivations();
    const old = deferred(), fresh = deferred();
    const first = input.activate(10, () => old.promise, 0);
    reset(input);
    assert.equal(input.blocked(10, 2), false);
    const second = input.activate(10, () => fresh.promise, 10);
    old.resolve();
    await first;
    assert.equal(input.pending(10), true);
    fresh.resolve();
    await second;
    assert.equal(input.pending(10), false);
  }
});

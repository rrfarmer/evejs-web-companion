import test from "node:test";
import assert from "node:assert/strict";
import { waitForDeparture } from "./undock.ts";

test("departure offers three abortable steps and only commits at five seconds", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const steps: number[] = [];
  const leaving = waitForDeparture(new AbortController().signal, step => steps.push(step), () => null);
  let committed = false;
  void leaving.then(go => { committed = go; });
  assert.deepEqual(steps, [0]);
  t.mock.timers.tick(1667);
  t.mock.timers.tick(1666);
  assert.deepEqual(steps, [0, 1, 2]);
  t.mock.timers.tick(1666);
  await Promise.resolve();
  assert.equal(committed, false);
  t.mock.timers.tick(1);
  assert.equal(await leaving, true);
});

test("abort at any step, even before preflight, cannot leak a delayed departure", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const step of [-1, 0, 1, 2]) {
    const ctrl = new AbortController();
    if (step < 0) ctrl.abort();
    const steps: number[] = [];
    const leaving = waitForDeparture(ctrl.signal, index => steps.push(index), () => 1);
    for (let j = 0; j < step; j++) t.mock.timers.tick(1667);
    ctrl.abort();
    t.mock.timers.tick(10000);
    assert.deepEqual(steps, [0, 1, 2].slice(0, step + 1));
    assert.equal(await leaving, false);
  }
});

test("countdown follows the local simulation rate", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ctrl = new AbortController();
  const steps: number[] = [];
  const leaving = waitForDeparture(ctrl.signal, index => steps.push(index), () => 0.5);
  t.mock.timers.tick(3333);
  assert.deepEqual(steps, [0]);
  t.mock.timers.tick(1);
  assert.deepEqual(steps, [0, 1]);
  ctrl.abort();
  assert.equal(await leaving, false);
});

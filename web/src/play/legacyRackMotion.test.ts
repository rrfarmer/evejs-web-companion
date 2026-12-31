import assert from "node:assert/strict";
import test from "node:test";
import { RackReveal, rackExitDelay } from "./legacyRackMotion.ts";

test("first entry, a transient grid loss, a gate and refitting do not animate the rack", () => {
  const rack = new RackReveal();
  for (const id of [null, 1, 1, null, 1, 1]) {
    assert.equal(rack.step(id, true, 100, false), false);
    assert.equal(rack.opacity, 1);
  }
});

test("a replacement retires the previous controls once and waits for its own fitting", () => {
  const rack = new RackReveal();
  rack.step(1, true, 0, false);
  assert.equal(rack.step(2, false, 1000, false), true);
  for (const t of [1200, 2000, 3900]) {
    assert.equal(rack.step(2, false, t, false), false);
    assert.equal(rack.opacity, 0);
  }
  rack.step(2, true, 4000, false);
  rack.step(2, true, 4200, false);
  assert.equal(rack.opacity, .55);
  rack.step(2, true, 4400, false);
  assert.equal(rack.opacity, 1);
  assert.equal(rackExitDelay(() => .5), 450);
  assert.equal(rackExitDelay(() => 1) + 100, 1000);
});

test("even a slow redraw shows a partial frame after the one-second exit", () => {
  const rack = new RackReveal();
  rack.step(10, true, 0, false);
  rack.step(11, true, 100, false);
  for (const now of [100, 600, 1099, 1100]) {
    rack.step(11, true, now, false);
    assert.equal(rack.opacity, 0);
  }
  rack.step(11, true, 4100, false);
  assert.equal(rack.opacity, .55);
  rack.step(11, true, 4500, false);
  assert.equal(rack.opacity, 1);
});

test("an interrupted hidden rack never becomes a visible copy, and reduced motion skips both phases", () => {
  const rack = new RackReveal();
  rack.step(10, true, 0, false);
  assert.equal(rack.step(11, true, 500, false), true);
  assert.equal(rack.step(12, true, 750, false), false);
  rack.step(12, true, 1600, false);
  assert.equal(rack.opacity, 0);
  rack.step(12, true, 1950, false);
  assert.equal(rack.opacity, .55);
  assert.equal(rack.step(12, true, 1960, true), false);
  assert.equal(rack.opacity, 1);
  assert.equal(rack.step(13, true, 2100, true), false);
  assert.equal(rack.opacity, 1);
});

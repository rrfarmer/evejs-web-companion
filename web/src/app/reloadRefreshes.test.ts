import test from "node:test";
import assert from "node:assert/strict";

import { reloadRefreshes } from "./reloadRefreshes.ts";

test("the fitting waits through a slowed reload while notifications ready together share a read", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10000 });
  let reads = 0;
  const rack = reloadRefreshes(async () => { reads++; });
  let remaining = 8500;
  rack.start(10000, () => remaining);
  rack.start(10000, () => null);
  rack.start(1000);
  rack.start(1000, () => 0);
  t.mock.timers.tick(1750);
  assert.equal(reads, 1);
  t.mock.timers.tick(9000);
  assert.equal(reads, 1);
  remaining = 0;
  t.mock.timers.tick(9250);
  assert.equal(reads, 2);
});

test("cancelled loads and a closed rack leave no delayed read", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10000 });
  let reads = 0;
  const rack = reloadRefreshes(async () => { reads++; });
  rack.start(2500, () => null);
  rack.start(3000, () => 3000);
  t.mock.timers.tick(4100);
  rack.clear();
  t.mock.timers.tick(10000);
  assert.equal(reads, 0);
});

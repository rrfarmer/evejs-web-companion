import test from "node:test";
import assert from "node:assert/strict";
import type { DogmaTypeFacts } from "./dogma/location.ts";
import { unixMsToFiletime } from "./activity.ts";
import { ModuleReactivations } from "./moduleReactivation.ts";

const stabilizer: DogmaTypeFacts = {
  categoryID: 7, groupID: 315, requiredSkills: [], attributes: [[73, 10000], [669, 150000]],
  effects: [8121, 16, 3001, 23], defaultEffectID: 8121,
};
const clocks = (delayMs: number | null = null) => new ModuleReactivations(id =>
  id === 4 ? { shipID: 10, characterID: 8, delayMs } : null);
const long = (n: bigint | number) => ({ type: "long", value: String(n) });
const notice = (ms: number, active = 0, effect = 8121, env: unknown = { type: "list", items: [long(4), 8, long(10)] }) =>
  [long(4), effect, long(unixMsToFiletime(ms)), active, active, env, long(unixMsToFiletime(ms - 10000)), 10000, 0, null];

test("only a confirmed stop starts the fitted module's reactivation period", () => {
  const c = clocks(135000);
  c.observe(notice(10000, 1));
  assert.equal(c.period(4, stabilizer, 19999), null);
  c.observe(notice(20000));
  assert.equal(c.period(4, null, 21000), null);
  assert.deepEqual(c.period(4, stabilizer, 21000), [20000, 155000]);
  assert.equal(c.period(4, stabilizer, 155000), null);
  c.observe(notice(157000, 1));
  c.observe(notice(145000));
  assert.equal(c.period(4, stabilizer, 158000), null);
  c.observe(notice(167000));
  c.reset();
  assert.equal(c.period(4, stabilizer, 167600), null);
});

test("ignore online, heat, passive, unrelated and malformed notices, and keep the effective zero", () => {
  const c = clocks();
  for (const env of [null, [], [5, 8, 10], [4, 7, 10], [4, 8, 17]]) c.observe(notice(10000, 0, 8121, env));
  c.observe(notice(10000, 2));
  c.observe([4, 8121, 10000, 0, 0, [4, 8, 10]]);
  c.observe([5, 8121, long(unixMsToFiletime(10000)), 0, 0, [5, 8, 10]]);
  for (const effect of [16, 3001, 23]) c.observe(notice(14000, 0, effect));
  assert.equal(c.period(4, stabilizer, 15000), null);
  assert.equal(c.period(5, stabilizer, 15000), null);
  c.observe(notice(20000, 0, 8121, [4, 8, 10]));
  c.observe(notice(24000, 0, 23));
  assert.deepEqual(c.period(4, stabilizer, 25000), [20000, 170000]);
  const zero = clocks(0);
  zero.observe(notice(20000));
  assert.equal(zero.period(4, stabilizer, 25000), null);
});

test("a refusal recovers one missed stop in milliseconds and FILETIME ticks, without restarting an existing dial", () => {
  const c = clocks();
  const values = { type: "dict", entries: [["itemID", long(4)], ["timeSinceLastStop", 20000], ["delay", long(1300000000)]] };
  c.delayed(values, undefined);
  assert.equal(c.period(4, stabilizer, 50000), null);
  c.delayed(values, 50000);
  c.delayed(values, 51000);
  assert.deepEqual(c.period(4, null, 51000), [30000, 180000]);
  assert.equal(c.period(4, stabilizer, 180000), null);
  c.observe(notice(181000, 1));
  assert.equal(c.period(4, stabilizer, 182000), null);
  c.observe(notice(191000));
  c.delayed({ itemID: 4, timeSinceLastStop: 950, delay: 1490500000 }, 192000);
  assert.deepEqual(c.period(4, stabilizer, 192000), [191000, 341000]);
  assert.equal(c.period(4, stabilizer, 341000), null);
});

test("a malformed refusal or another module cannot place a dial on the selected slot", () => {
  const c = clocks();
  const good = { itemID: 4, timeSinceLastStop: 3000, delay: 12000000 };
  for (const bad of [{ itemID: 5 }, { delay: -1 }, { timeSinceLastStop: -1 }, { timeSinceLastStop: null }, { delay: NaN }]) {
    c.delayed({ ...good, ...bad }, 9000);
  }
  assert.equal(c.period(4, stabilizer, 9200), null);
  assert.equal(c.period(5, stabilizer, 9200), null);
  c.delayed(good, 9000);
  assert.deepEqual(c.period(4, stabilizer, 9200), [6000, 10200]);
  c.reset();
  assert.equal(c.period(4, stabilizer, 9400), null);
});

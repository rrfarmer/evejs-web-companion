import assert from "node:assert/strict";
import test from "node:test";
import { installedStance, ShipStances, stanceCommands, stanceName } from "./shipStance.ts";
import type { JsonValue } from "./wire.ts";

const row = (typeID: number, itemID = 20, locationID = 10, flagID = 156) => ({
  itemID, typeID, locationID, flagID, quantity: 1, singleton: true,
});
const inventory = (...rows: ReturnType<typeof row>[]) => ({
  type: "objectex2",
  header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], { type: "dict", entries: [] }],
  list: rows.map(fields => ({ type: "packedrow", fields })),
});
function hold() {
  let release!: (value: JsonValue) => void;
  const reply = new Promise<JsonValue>(resolve => { release = resolve; });
  return { reply, release };
}

test("all tactical hulls use their own hidden types, in command order 1, 3, 2", () => {
  for (const [type, a, b, c] of [
    [34317, 34319, 34321, 34323], [34562, 34564, 34570, 34566], [34828, 35676, 35678, 35677],
    [35683, 35686, 35688, 35687], [89808, 90060, 90064, 90062], [89807, 90061, 90063, 90065],
  ] as const) {
    const hull = { type, id: 10 };
    assert.deepEqual([a, b, c].map(id => installedStance(hull, [row(id)])), [1, 3, 2]);
    assert.equal(installedStance(hull, [row(a, 1, 30), row(c, 2, 10, 5), row(b, 8), row(c, 7), row(123, 3)]), 2);
  }
  assert.deepEqual(stanceCommands.map(mode => stanceName(89807, mode)), ["Primary", "Secondary", "Tertiary"]);
  assert.equal(installedStance({ id: 10, type: 601 }, [row(34319)]), null);
});

test("only an eligible active hull reads flag 156 and only its notice starts the simulation cooldown", async () => {
  let now = 2000;
  const calls: unknown[][] = [];
  const change = hold();
  const modes = new ShipStances(async (...args) => { calls.push(args); return inventory(row(34319)); },
    async (...args) => { calls.push(args); return change.reply; });
  await modes.attach(10, 601, () => now);
  await modes.change(2);
  assert.equal(calls.length, 0);
  await modes.attach(10, 34317, () => now);
  await modes.attach(10, 34317, () => now);
  assert.equal(modes.active, 1);
  await modes.change(1);
  const switching = modes.change(3);
  assert.equal(modes.pending, 3);
  await modes.change(2);
  assert.equal(modes.onActive([20, 2]), false);
  assert.equal(modes.onActive([10, 4]), false);
  assert.equal(modes.onActive([10, 2, 2]), false);
  assert.equal(modes.onActive([{ type: "long", value: "10" }, 3]), true);
  change.release(1);
  await switching;
  assert.equal(modes.active, 3);
  assert.equal(modes.remainingMs(), 10000);
  now += 9999;
  await modes.change(2);
  assert.equal(modes.remainingMs(), 1);
  assert.deepEqual(calls, [
    ["invbroker", "List", [], { flag: 156 }, 10],
    ["shipStanceMgr", "SetShipStance", [10, 3]],
  ]);
  now += 1;
  assert.equal(modes.remainingMs(), 0);
  await modes.attach(null, null, () => now);
  assert.equal(modes.active, null);
  assert.equal(modes.onActive([10, 2]), false);
});

test("late inventory reads cannot override a notice, switching ships retires outstanding commands", async () => {
  const read = hold(), act = hold();
  const modes = new ShipStances(async (s, m, a, k, id) => id === 10 ? read.reply : inventory(row(90064, 20, 11)),
    async () => act.reply);
  let now = 30000;
  const initial = modes.attach(10, 34317, () => now);
  modes.onActive([10, 3]);
  read.release(inventory(row(34319)));
  await initial;
  assert.equal(modes.active, 3);
  now += 10500;
  const prior = modes.change(1);
  await modes.attach(11, 89808, () => now);
  act.release(3);
  await prior;
  assert.equal(modes.pending, null);
  assert.equal(modes.active, 3);
  modes.onActive([11, 2]);
  assert.equal(modes.remainingMs(), 2000);
  await modes.attach(11, 89808, () => now, 1500);
  assert.equal(modes.remainingMs(), 1500);
});

test("a missing notice triggers a readback, and a refused switch clears its pending state", async () => {
  let count = 0;
  const modes = new ShipStances(async () => ++count === 1 ? null : inventory(row(34323)),
    async (_service, _method, args) => { if (args[1] === 1) throw new Error("server refused"); return 3; });
  await modes.attach(10, 34317, () => 2000);
  assert.equal(modes.readError, true);
  await modes.change(2);
  assert.equal(modes.active, 2);
  assert.equal(modes.readError, false);
  await assert.rejects(modes.change(1), /server refused/);
  assert.equal(modes.pending, null);
  assert.equal(modes.active, 2);
});

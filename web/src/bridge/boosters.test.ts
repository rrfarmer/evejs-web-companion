import test from "node:test";
import assert from "node:assert/strict";
import { boosterOrders, boosterTimer, readBoosters, type BoosterItem } from "./boosters.ts";
import { decodeBoosters, decodeImplants } from "./boundSkills.ts";
import { boostersAnswered } from "./skillReads.ts";
import type { JsonValue } from "./wire.ts";

const now = 1798593500000;
const ticks = (ms: number) => String(BigInt(ms) * 10000n + 116444736000000000n + 2345n);
const long = (value: string | number) => ({ type: "long", value });
const record = (typeID: number, slot: number, seconds = 55, durationMs = 60000, extras: Record<string, JsonValue> = {}): JsonValue =>
  [typeID, { type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: Object.entries<JsonValue>({
    boosterSlot: { type: "real", value: slot }, boosterID: long("1990000444"), boosterTypeID: typeID,
    expiryTime: long(ticks(now + seconds * 1000)), boosterDuration: long(durationMs),
    sideEffectIDs: { type: "list", items: [301, long(302)] }, ...extras,
  }) } }];
const response = (...entries: JsonValue[]) => ({ type: "dict", entries });

test("a booster type is the dictionary key, the real in its value is the occupied slot", () => {
  const answer = response(record(28674, 2));
  const [row] = decodeBoosters(answer);
  assert.equal(row?.typeID, 28674);
  assert.equal(row?.slot, 2);
  assert.equal(row?.expiryTime, ticks(now + 55000));
  assert.deepEqual(row?.fields.boosterID, long("1990000444"));
  assert.deepEqual(boostersAnswered(answer), [{ typeID: 28674, expiryMs: now + 55000 }]);
  assert.deepEqual(readBoosters(answer, now), [{ typeID: 28674, itemID: 1990000444, slot: 2, expiryMs: now + 55000,
    durationMs: 60000, sideEffectIDs: [301, 302] }]);
  assert.equal(decodeImplants(response([3, response(["typeID", 99])]))[0]?.slot, 3);
});

test("the longest dose sets the ring and duration, each countdown leaves on its own deadline", () => {
  const active = readBoosters(response(record(4, 1, 20, 50000), record(7, 3, 150, 300000),
    record(12, 2, 60, 0), record(90, 5, -4)), now);
  const timer = boosterTimer(active, now + 1250);
  assert.equal(timer?.count, 2);
  assert.equal(timer?.maxMs, 300000);
  assert.equal(timer?.remainingMs, 148750);
  assert.deepEqual(timer?.rows.map(row => [row.typeID, row.remainingMs]), [[7, 148750], [4, 18750]]);
  assert.equal(boosterTimer(active, now + 20000)?.count, 1);
  assert.equal(boosterTimer(active, now + 150000), null);
  assert.equal(boosterTimer(null, now), null);
  assert.deepEqual(active.map(dose => dose.typeID), [4, 7, 12]);
});

test("unknown and inconsistent answers cannot advertise open slots", () => {
  assert.deepEqual(readBoosters(response(), now), []);
  for (const invalid of [null, { type: "error" }, response(34), response(record(4, 0)),
    response(record(4, 1), record(7, 1)), response(record(4, 1, 55, 1000, { boosterTypeID: 20 })),
    response(record(4, 1, 50, 2000, { expiryTime: "tomorrow" })), response(record(4, 1, 50, -1))])
    assert.throws(() => readBoosters(invalid, now), /active boosters/);
});

const one = { itemID: 102, typeID: 4, groupID: 303, quantity: 8 };
const two = { ...one, itemID: 103, typeID: 7 };
const attributes = { 4: { 1087: 1 }, 7: { 1087: 2 } };
const source = { pilotID: 77, locationID: 60008494, bay: "itemHangar" as const, rows: [one, two] };
test("one dose per distinct slot and stack, with the source and owner retained for a later check", () => {
  const results = boosterOrders([one, two], source, [], attributes);
  assert.deepEqual(results.map(row => [row.itemID, row.locationID, row.pilotID, row.slot]),
    [[102, 60008494, 77, 1], [103, 60008494, 77, 2]]);
  assert.deepEqual(boosterOrders([one, two], source, readBoosters(response(record(999, 1)), now), attributes), []);
  assert.deepEqual(boosterOrders([one, one], source, [], attributes), []);
  assert.deepEqual(boosterOrders([one, two], source, [], { ...attributes, 7: { 1087: 1 } }), []);
});

test("mixed, stale, empty, moved and unowned inventory selections have no consume action", () => {
  for (const change of [{ ownerID: 78 }, { itemID: 500 }, { groupID: 304 }, { typeID: 45 },
    { quantity: 0 }, { locationID: 60008493 }] as Partial<BoosterItem>[]) {
    assert.deepEqual(boosterOrders([one, two], { ...source, rows: [{ ...one, ...change }, two] }, [], attributes), []);
  }
  assert.deepEqual(boosterOrders([one], source, [], {}), []);
  assert.deepEqual(boosterOrders([one], source, [], { 4: { 1087: 2.5 } }), []);
});

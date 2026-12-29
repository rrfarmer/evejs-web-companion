import assert from "node:assert/strict";
import test from "node:test";
import { checkedJumpClone, decodeJumpClones, prepareCloneJump, type CloneJumpQuote, decodeShipClones } from "./jumpClones.ts";
import type { JsonValue } from "./wire.ts";

const startQuote: CloneJumpQuote = {
  origin: 60002569, shipID: 456, leavesShip: true, price: 900000,
  clone: { id: 142, name: "", locationID: 60008494, implants: [] },
};
const capsule: CloneJumpQuote = { ...startQuote, shipID: 457, leavesShip: false };
const sample = (remainingMs: number, sampledAtMs: number, rate = 1) => ({
  remainingMs, durationMs: 10000, sampledAtMs, rate,
});

function journey(...reviews: CloneJumpQuote[]) {
  const events: string[] = [];
  let clock = 0;
  const pilot = { live: true };
  const io = {
    current: () => pilot.live,
    now: () => clock,
    wait: async (ms: number) => { clock += ms; },
    review: async () => {
      const next = reviews.shift();
      assert.ok(next, "unexpected additional review");
      events.push(`review ${next.shipID} at ${clock}`);
      return next;
    },
    disembark: async (id: number) => {
      events.push(`leave ${id} at ${clock}`);
      return capsule.shipID;
    },
  };
  return { events, io, pilot };
}

test("a jump from a ship waits before leaving and again in the capsule, and rechecks the quote each time", async () => {
  const { io, events } = journey(
    { ...startQuote, sessionChange: sample(800, 0) }, startQuote,
    { ...capsule, sessionChange: sample(9850, 1000) }, capsule,
  );
  const ready = await prepareCloneJump(startQuote, io);
  assert.deepEqual(ready, capsule);
  assert.deepEqual(events, ["review 456 at 0", "review 456 at 1000", "leave 456 at 1000", "review 457 at 1000", "review 457 at 11000"]);
});

test("a pilot already in a capsule waits in simulation time without a LeaveShip", async () => {
  const { io, events } = journey({ ...capsule, sessionChange: sample(1100, 0, 0.5) }, capsule);
  assert.equal(await prepareCloneJump(capsule, io), capsule);
  assert.deepEqual(events, ["review 457 at 0", "review 457 at 3000"]);
});

test("a different pilot, hull, facility, quote or destination ends the jump before the next write", async () => {
  const { io, pilot, events } = journey({ ...startQuote, sessionChange: sample(9000, 0) });
  io.wait = async () => { pilot.live = false; };
  await assert.rejects(prepareCloneJump(startQuote, io), /session changed/);
  assert.deepEqual(events, ["review 456 at 0"]);

  for (const changed of [{ price: 950000 }, { origin: 60008950 }, { shipID: 788 }, { leavesShip: true },
      { clone: { ...capsule.clone, locationID: 60008950 } }]) {
    const trip = journey(startQuote, { ...capsule, sessionChange: sample(5300, 0) }, { ...capsule, ...changed });
    await assert.rejects(prepareCloneJump(startQuote, trip.io), /changed/);
    assert.deepEqual(trip.events.filter(e => e.startsWith("leave")), ["leave 456 at 0"]);
  }
});

test("a paused timer cannot cause a busy loop or a premature disembark", async () => {
  const { io, events } = journey({ ...startQuote, sessionChange: sample(5000, 0, 0) });
  await assert.rejects(prepareCloneJump(startQuote, io), /paused/);
  assert.deepEqual(events, ["review 456 at 0"]);
});

const rows = (...entries: JsonValue[]): JsonValue => ({
  type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], {}],
  list: entries.map(fields => ({ type: "packedrow", fields })),
});
const roster = (clones: JsonValue, implants: JsonValue = null): JsonValue => ({
  type: "object", name: "utillib.KeyVal",
  args: { type: "dict", entries: [["clones", clones], ["implants", implants], ["timeLastJump", null]] },
});
const installed = { jumpCloneID: 142, ownerID: 140000001, locationID: 1990000516 };

test("a fresh jump clone roster may return None for implants, never for clones", () => {
  assert.deepEqual(decodeJumpClones(roster(rows())), { clones: [], lastJumpMs: null });
  assert.throws(() => decodeJumpClones(roster(null)), /roster/);
  assert.throws(() => decodeJumpClones(null), /roster/);
  assert.throws(() => decodeJumpClones(roster(rows(), 0)), /roster/);
});

test("packed clone and implant rows join by clone ID with Unicode names and unnamed clones", () => {
  const state = roster(rows({ ...installed, cloneName: { type: "wstring", value: "São" } },
    { ...installed, jumpCloneID: 143, locationID: 60008494, cloneName: null }),
    rows({ jumpCloneID: 143, typeID: 10212 }, { jumpCloneID: 143, typeID: 10213 }));
  assert.deepEqual(decodeJumpClones(state).clones, [
    { id: 142, locationID: 1990000516, name: "São", implants: [] },
    { id: 143, locationID: 60008494, name: "", implants: [10212, 10213] },
  ]);
});

test("read parked implant slots and reject a replacement after opening a confirmation", () => {
  const snapshot = (id: number) => decodeJumpClones(roster(rows(installed), rows(
    { jumpCloneID: 142, slot: 4, itemID: 322, typeID: 9943 },
    { jumpCloneID: 142, slot: 2, itemID: id, typeID: 9941 },
  )));
  const original = snapshot(321);
  const expected = original.clones[0]!;
  assert.deepEqual(expected.implants, [9941, 9943]);
  assert.deepEqual(expected.implantRows, [
    { typeID: 9941, slot: 2, itemID: 321 }, { typeID: 9943, slot: 4, itemID: 322 },
  ]);
  assert.equal(checkedJumpClone(expected, original), expected);
  assert.throws(() => checkedJumpClone(expected, snapshot(421)), /changed/);
  assert.throws(() => checkedJumpClone(expected, { clones: [], lastJumpMs: null }), /changed/);
  assert.throws(() => checkedJumpClone({ ...expected, name: "New name" }, original), /changed/);
  assert.throws(() => decodeJumpClones(roster(rows(installed), rows({ jumpCloneID: 142 }))), /implants/);
});

test("a ship clone roster must belong to the current ship and identify every owner", () => {
  assert.deepEqual(decodeShipClones(rows(installed), installed.locationID), [{ id: 142, ownerID: 140000001 }]);
  assert.throws(() => decodeShipClones(rows(installed), 42), /active ship/);
  assert.throws(() => decodeShipClones(rows({ ...installed, ownerID: null }), installed.locationID), /active ship/);
  assert.throws(() => decodeShipClones(null, installed.locationID), /roster/);
});

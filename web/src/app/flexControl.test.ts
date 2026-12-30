import test from "node:test";
import assert from "node:assert/strict";
import { decodeFlightStatus } from "../bridge/flight.ts";
import { createFlexControl } from "./flexControl.ts";

const id = 1990026300, typeID = 81826, origin = 1990025548;
const site = { structureID: id, typeID, solarSystemID: 30002249, ownerID: 98000001, itemName: "Workshop", inSpace: 1 };
const ready = () => true;

function setup(capsule = false) {
  const ship = decodeFlightStatus({ inSpace: true, shipID: origin, solarSystemID: site.solarSystemID, shipIsCapsule: capsule, shipMode: "STOP" });
  const seat = { ...ship, shipID: id, structureID: id, shipTypeID: typeID };
  const orders: unknown[] = [];
  const state = { flight: ship, permitted: true, confirm: true, prompts: 0, denied: 0, failed: 0,
    refuse: false, lost: false, refresh: 0, onPrompt: () => {} };
  const control = createFlexControl({
    guard: () => () => { if (state.lost) throw new Error("Session changed"); },
    flight: async () => state.flight,
    refresh: async () => { state.refresh++; },
    read: async (service, method, args) => {
      if (service === "structureDirectory" && method === "GetStructureInfo") {
        assert.deepEqual(args, [id]);
        return { type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: Object.entries(site) } };
      }
      assert.deepEqual([service, method, args], ["structureSettings", "CharacterHasSetting", [id, 17]]);
      return state.permitted;
    },
    write: async (service, method, args) => {
      orders.push([service, method, args]);
      if (state.refuse) throw new Error("Session change in progress");
      state.flight = method === "BoardStructure" ? seat : ship;
      return null;
    },
    confirmBoarding: async () => { state.prompts++; state.onPrompt(); return state.confirm; },
    denied: () => { state.denied++; },
    cannotBoard: () => { state.failed++; },
  });
  return { control, state, orders, ship, seat };
}

test("the arrow remembers the correct hull through a refused return and coalesces double clicks", async () => {
  const { control, state, orders, seat } = setup();
  const [first, second] = await Promise.all([control.board(id, typeID, ready), control.board(id, typeID, ready)]);
  assert.equal(first?.previousShipID, origin);
  assert.equal(second, null);
  assert.equal(state.prompts, 1);
  control.observe(seat);
  const leave = () => control.exit(id, { kind: "previous" }, target => target === origin);
  assert.equal(await control.exit(id, { kind: "previous" }, () => false), false);
  assert.equal(state.failed, 1);
  assert.equal(orders.length, 1);
  state.refuse = true;
  await assert.rejects(leave(), /Session change/);
  state.refuse = false;
  assert.deepEqual(await Promise.all([leave(), leave()]), [true, false]);
  assert.deepEqual(orders, [
    ["structureControl", "BoardStructure", [id]],
    ["structureControl", "EjectFromStructure", [origin]],
    ["structureControl", "EjectFromStructure", [origin]],
  ]);
  assert.equal(state.refresh, 2);
});

test("boarding from a capsule skips the ship warning and passes an explicit None when returning", async () => {
  const { control, state, orders } = setup(true);
  assert.equal((await control.board(id, typeID, ready))?.previousShipID, null);
  assert.equal(state.prompts, 0);
  assert.ok(await control.exit(id, { kind: "previous" }, () => false));
  assert.deepEqual(orders.at(-1), ["structureControl", "EjectFromStructure", [null]]);
});

test("a lost previous hull and a deliberate Eject are distinct commands", async () => {
  const { control, state, ship, orders } = setup();
  await control.board(id, typeID, ready);
  control.observe(ship);
  assert.equal(await control.exit(id, { kind: "previous" }, ready), false);
  assert.equal(state.failed, 1);
  assert.equal(orders.length, 1);
  assert.ok(await control.exit(id, { kind: "eject" }, ready));
  assert.deepEqual(orders.at(-1), ["structureControl", "ReleaseControl", []]);
});

test("selecting another nearby empty ship from a FLEX seat names that ship on exit", async () => {
  const { control, state, seat, orders } = setup();
  state.flight = seat;
  const order = { kind: "ship" as const, shipID: 42 };
  assert.equal(await control.exit(id + 1, order, ready), false);
  assert.equal(await control.exit(id, order, () => false), false);
  assert.ok(await control.exit(id, order, target => target === 42));
  assert.deepEqual(orders, [["structureControl", "EjectFromStructure", [42]]]);
});

test("permission, confirmation, seat, system and range are checked before leaving the ship", async () => {
  for (const change of ["denied", "declined", "moving", "range", "system", "ship", "seat", "session"]) {
    const { control, state, orders, ship, seat } = setup();
    let inRange = true;
    state.permitted = change !== "denied";
    state.confirm = change !== "declined";
    state.onPrompt = () => {
      if (change === "range") inRange = false;
      if (change === "ship") state.flight = { ...ship, shipID: 20 };
      if (change === "system") state.flight = { ...ship, solarSystemID: 30000142 };
      if (change === "moving") state.flight = { ...ship, shipMode: "WARP" };
      if (change === "seat") state.flight = seat;
      if (change === "session") state.lost = true;
    };
    const board = control.board(id, typeID, () => inRange);
    if (change === "session") await assert.rejects(board, /Session changed/);
    else assert.equal(await board, null, change);
    assert.equal(state.denied, change === "denied" ? 1 : 0);
    assert.deepEqual(orders, [], change);
  }
});

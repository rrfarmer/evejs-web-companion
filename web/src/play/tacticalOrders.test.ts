import assert from "node:assert/strict";
import test from "node:test";
import { slotKey } from "../bridge/fighterAbilities.ts";
import type { FighterPanel } from "../bridge/fighterControls.ts";
import { PendingMoves, tacticalOrders } from "./tacticalOrders.ts";

const at = (n: number) => ({ x: 1e12 + n, y: -3 * n, z: -1e12 - n });
const body = (itemID: number) => ({ itemID, categoryID: 87, typeID: 23059, radius: 35, position: at(1000 * itemID) });
const ship = { ...body(1), radius: 550, categoryID: 6 };
const a = body(2), b = body(3), enemy = body(4);
const active = (targetID: number) => ({ charges: null, cooldown: null, pending: null, cycle: { start: 0, duration: 40, targetID } });
const panel: FighterPanel = {
  shipID: ship.itemID, inSpace: true, structure: false, selected: new Set(), shipSelected: false,
  stock: [], slots: new Map(), abilities: new Map(), incoming: [],
  tubes: [a, b].map(({ itemID, typeID }, i) => ({
    task: "INSPACE", flag: 159 + i, squadron: { tubeFlagID: 159 + i, itemID, typeID, squadronSize: 6 },
  })),
  loading: false, busy: false, warning: null, error: null,
};

test("a shared point is marked once and confirmed separately for the ship and its fighters", () => {
  const pending = new PendingMoves(), goal = at(500), other = at(50);
  pending.indicate([1, 2, 3], [goal.x, goal.y, goal.z], 900);
  const grid = [{ ...a, mode: "GOTO", gotoPoint: { ...goal } }, b, enemy];
  const read = (time: number) => tacticalOrders({ ...ship, mode: "GOTO", gotoPoint: goal }, grid, false, panel,
    pending, time);
  assert.deepEqual(read(1150).points, [goal]);
  assert.deepEqual(read(1600).tracks.map(t => [t.actor, t.kind]), [[1, "move"], [2, "move"], [3, "pending"]]);
  pending.indicate([2], [other.x, other.y, other.z], 1750);
  assert.deepEqual(read(3800).points, [goal, other]);
  assert.deepEqual(read(3900).tracks.filter(t => t.kind === "pending").map(t => t.actor), [2]);
  assert.deepEqual(read(4750).points, [goal]);
  assert.equal(read(4750).tracks.length, 2);
});

test("a controlled structure never moves, but a returning squadron can orbit it and a second can follow", () => {
  const grid = [{ ...a, mode: "ORBIT", targetEntityID: 1, followRange: 1500 }, { ...b, mode: "FOLLOW", targetEntityID: 4 }, enemy];
  const returning: FighterPanel = { ...panel, tubes: [{ ...panel.tubes[0]!, task: "RECALLING" }, panel.tubes[1]!] };
  const { points, tracks } = tacticalOrders({ ...ship, mode: "GOTO", gotoPoint: at(500) }, grid, true,
    returning, new PendingMoves(), 1);
  assert.deepEqual(points, []);
  assert.deepEqual(tracks, [
    { actor: 2, kind: "orbit", from: a.position, to: ship.position, radius: 2085 },
    { actor: 3, kind: "move", from: b.position, to: enemy.position },
  ]);
});

test("a squadron gets one attack line per live target, suppressing a duplicate follow line", () => {
  const fighters = { ...panel, abilities: new Map([
    [slotKey(2, 0), active(4)], [slotKey(2, 1), active(4)], [slotKey(2, 2), active(5)],
  ]) };
  const following = { ...a, mode: "FOLLOW", targetEntityID: enemy.itemID };
  const state = (p: FighterPanel) => tacticalOrders(ship, [following, enemy, { ...body(5), isMoribund: true }], false, p, new PendingMoves(), 0);
  assert.deepEqual(state(fighters).tracks, [{ actor: 2, kind: "attack", from: a.position, to: enemy.position }]);
  assert.equal(state(panel).tracks[0]?.kind, "move");
  assert.deepEqual(state({ ...fighters, shipID: 9 }).tracks, []);
  assert.deepEqual(state({ ...fighters, inSpace: false }).tracks, []);
});

test("leaving the grid retires an unconfirmed move and closing the overlay drops the rest", () => {
  const pending = new PendingMoves();
  pending.indicate([1, 2, 4], [1, 2, 3], 0);
  const off = tacticalOrders(ship, [enemy], false, panel, pending, 1);
  assert.deepEqual(off.tracks.map(t => t.actor), [1]);
  assert.deepEqual(tacticalOrders(ship, [a, enemy], false, panel, pending, 2).tracks, off.tracks);
  pending.clear();
  assert.deepEqual(tacticalOrders(ship, [a], false, panel, pending, 3).tracks, []);
});

test("the ship's orbit combines the summary range with the target on its entity row", () => {
  const row = { ...ship, mode: "ORBIT", targetEntityID: enemy.itemID };
  const own = { ...ship, mode: "ORBIT", followRange: 1000 };
  const { tracks } = tacticalOrders(own, [row, enemy], false, undefined, new PendingMoves(), 900);
  assert.deepEqual(tracks, [{ actor: 1, kind: "orbit", from: ship.position, to: enemy.position, radius: 1585 }]);
});

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { applyHackTurn, hackCall, hackNeighbours, hackPlayer } from "./hacking.ts";

const dict = (fields: Record<string, unknown>) => ({ type: "dict", entries: Object.entries(fields) });
const row = (eventID: number, data: Record<string, unknown> = {}) =>
  dict({ eventID, eventData: dict(data), turn: null, charid: 140000001 });
const at = (x: number, y: number) => ({ type: "tuple", items: [x, y] });
const list = (items: readonly unknown[]) => ({ type: "list", items });
const node = (coord: readonly [number, number], type: number, fields: Record<string, unknown> = {}) =>
  ({ coord, type, hidden: type < 0, blocked: false, strength: 0, coherence: 0, ...fields });

test("the start marker follows the board and virus, and a later start replaces the attempt", () => {
  const board = applyHackTurn(null, [[
    row(5, { style: 1 }),
    row(101, node([1, 1], 0)), row(101, node([2, 0], -1)),
    row(3, { coherence: 110, strength: 35, inventory: list([dict({ subtype: -1 })]) }),
    row(2, { moduleTypeID: 30832, targetID: 9988400001513 }),
  ]]);
  assert.ok(board);
  assert.equal(board.style, 1);
  assert.equal(board.coherence, 110);
  assert.equal(board.strength, 35);
  assert.deepEqual(board.initialVirus, { coherence: 110, strength: 35 });
  assert.equal(board.start.targetID, 9988400001513);
  assert.equal(board.tiles.size, 2);
  assert.equal(board.tiles.get("2,0")?.hidden, true);
  assert.deepEqual(board.utilities, [{ subtype: -1, inUse: false, remaining: null, amount: null, totalDuration: null }]);
  assert.ok(hackNeighbours([1, 1]).some(coord => String(coord) === "2,0"));
  assert.ok(hackNeighbours([2, 0]).some(coord => String(coord) === "1,1"));
  const replacement = applyHackTurn(board, [list([row(2, { moduleTypeID: 22177, targetID: 456 })])]);
  assert.equal(replacement?.tiles.size, 0);
  assert.equal(replacement?.start.targetID, 456);
  assert.equal(replacement?.initialVirus, null);
  assert.notEqual(replacement?.start, board.start);
});

test("the next turns merge partial clues, inventory, combat, expiry and a durable win", () => {
  const initial = applyHackTurn(null, [[
    row(101, node([2, 2], -1)), row(101, node([2, 1], 5)),
    row(3, { coherence: 100, strength: 30, inventory: list([dict({ subtype: -1 })]) }),
    row(2, { moduleTypeID: 30832 }),
  ]]);
  const mid = applyHackTurn(initial, [[
    row(100, node([2, 2], 0)), row(308, { coord: [2, 2], distanceIndicator: 2 }),
    row(200, { replacementObject: dict(node([2, 1], 0)), inventory: list([dict({ subtype: 0, info: 15, totalDuration: 3 })]) }),
    row(202, { index: 0, value: true }),
    row(303, { index: 0, durationRemaining: 2, target: dict({ type: 1, coherence: 105, strength: 30 }) }),
  ]]);
  assert.equal(mid?.tiles.get("2,2")?.distance, 2);
  assert.equal(mid?.tiles.get("2,1")?.type, 0);
  assert.equal(mid?.coherence, 105);
  assert.deepEqual(mid?.utilities, [{ subtype: 0, inUse: true, remaining: 2, amount: 15, totalDuration: 3 }]);
  assert.deepEqual(mid?.initialVirus, { coherence: 100, strength: 30 });
  const won = applyHackTurn(mid, [[
    row(301, { attackerResult: dict({ type: 1, coherence: 98, strength: 30 }),
      defenderResult: dict(node([2, 3], 2, { coherence: 0, strength: 10 })) }),
    row(4, node([2, 3], 2)),
    row(201, { index: 0, inventory: dict({ inventory: list([dict({ subtype: -1 })]) }) }),
    row(400, { coord: [2, 3], contentsList: list([[25595, 5]]) }),
    row(1, {}),
  ]]);
  assert.equal(won?.coherence, 98);
  assert.equal(won?.tiles.get("2,3")?.type, 0);
  assert.deepEqual(won?.tiles.get("2,3")?.contents, [[25595, 5]]);
  assert.equal(won?.utilities[0]?.subtype, -1);
  assert.equal(won?.outcome, "won");
  assert.equal(won?.start, initial?.start);
  assert.equal(applyHackTurn(won, [[row(0)]]), won);
  assert.equal(applyHackTurn(null, [[row(0)]]), null);
});

test("an analyzer click sends one command, including a targeted utility", () => {
  const coord = at(2, 4);
  assert.deepEqual(hackCall({ type: "tile", coord: [2, 4], utility: null }), ["ClickedOnTile", [coord]]);
  assert.deepEqual(hackCall({ type: "tile", coord: [2, 4], utility: 1 }), ["UsedUtilityElement", [1, coord]]);
  assert.deepEqual(hackCall({ type: "virus", utility: 2 }), ["UsedUtilityElementOnVirus", [2]]);
  assert.deepEqual(hackCall({ type: "quit" }), ["QuitHackingAttempt", []]);
});

function attempt() {
  const board = applyHackTurn(null, [list([
    row(5, { style: 0 }),
    row(101, { coord: at(0, 0), type: 0, hidden: false }),
    row(101, { coord: at(0, 1), type: -1, hidden: true }),
    row(3, { type: 1, coord: at(-1, -1), coherence: 100, strength: 40,
      inventory: list([dict({ subtype: -1, info: null })]) }),
    row(2, { moduleTypeID: 30834 }),
  ])]);
  assert.ok(board);
  return board;
}

test("dictionary turns keep the off-board virus out of the grid during combat and death", () => {
  const first = attempt();
  assert.deepEqual(first.start, { moduleTypeID: 30834, targetID: null });
  const attack = applyHackTurn(first, [list([
    row(100, { coord: at(0, 1), hidden: false, type: 3, subtype: 101, coherence: 80, strength: 20 }),
    row(301, { attackerResult: dict({ type: 1, coord: at(-1, -1), coherence: 80, strength: 40 }),
      defenderResult: dict({ type: 3, coord: at(0, 1), coherence: 40, strength: 20 }) }),
    row(6),
  ])]);
  assert.equal(attack?.tiles.size, 2);
  assert.equal(attack?.tiles.get("0,1")?.coherence, 40);
  assert.equal(attack?.coherence, 80);
  assert.equal(first.coherence, 100);
  const killed = applyHackTurn(attack, [list([row(4, { type: 1, coord: at(-1, -1), coherence: 0, strength: 40 })])]);
  assert.equal(killed?.coherence, 0);
  assert.equal(killed?.tiles.has("-1,-1"), false);
  assert.equal(applyHackTurn(attack, [list([row(0, { coherence: 0 })])])?.coherence, 0);
});

test("acknowledgements leave the board intact and partial updates only change the indicated cell", () => {
  const first = attempt();
  const ack = [list([dict({ eventID: 6, eventData: null })])];
  assert.equal(applyHackTurn(null, ack), null);
  assert.equal(applyHackTurn(first, ack), first);
  const blocked = applyHackTurn(first, [list([row(102, { coord: at(0, 1), blocked: true })])]);
  assert.equal(blocked?.tiles.get("0,1")?.hidden, true);
  assert.equal(blocked?.tiles.get("0,1")?.blocked, true);
  assert.equal(blocked?.tiles.get("0,0"), first.tiles.get("0,0"));
  assert.equal(first.tiles.get("0,1")?.blocked, false);
  const unblocked = applyHackTurn(blocked, [list([row(102, { coord: at(0, 1), blocked: false })])]);
  assert.deepEqual(unblocked?.tiles, first.tiles);
});

test("inventory snapshots keep the original duration of a running utility and clear expired slots", () => {
  const shield = (inUse: boolean, durationRemaining: number) => dict({ index: 0, subtype: 3, inUse, durationRemaining });
  const pickup = (slot: unknown) => row(200, { inventory: list([slot]) });
  const ready = applyHackTurn(attempt(), [list([pickup(shield(false, 2))])]);
  const used = applyHackTurn(ready, [list([row(202, { index: 0, value: true }), row(305, { index: 0, durationRemaining: 1 })])]);
  const another = applyHackTurn(used, [list([pickup(shield(true, 1))])]);
  assert.deepEqual(another?.utilities[0], { subtype: 3, inUse: true, remaining: 1, totalDuration: 2, amount: null });
  const empty = applyHackTurn(another, [list([row(201, { index: 0, inventory: dict({ inventory: list([dict({ subtype: -1 })]) }) })])]);
  assert.deepEqual(empty?.utilities, attempt().utilities);
});

test("quick clicks keep their order across replies, and an old board cannot play a move on its replacement", async () => {
  let board = attempt();
  const order: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const play = hackPlayer(() => board, async (name, args, current) => {
    order.push(name);
    if (order.length === 1) await wait;
    current();
  });
  const utility = play({ type: "virus", utility: 0 });
  const click = play({ type: "tile", coord: [0, 1], utility: null });
  await Promise.resolve();
  assert.deepEqual(order, ["UsedUtilityElementOnVirus"]);
  board = { ...board, coherence: 75 };
  release();
  await Promise.all([utility, click]);
  assert.deepEqual(order, ["UsedUtilityElementOnVirus", "ClickedOnTile"]);
  const quit = play({ type: "quit" });
  board = attempt();
  await quit;
  assert.equal(order.length, 2);
});

test("a pending dispatch checks its attempt again and a rejected move leaves the next board usable", async () => {
  let board = attempt();
  const play = hackPlayer(() => board, async (name, args, current) => {
    if (name === "ClickedOnTile") board = attempt();
    current();
  });
  await assert.rejects(play({ type: "tile", coord: [0, 1], utility: null }), /attempt has ended/);
  await play({ type: "quit" });
});

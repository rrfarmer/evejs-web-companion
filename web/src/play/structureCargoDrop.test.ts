import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { InventoryItemRow } from "../store/types.ts";
import type { Ask } from "../bridge/ask.ts";
import { changeStructureCargo, type StructureCargo, type StructureOrder } from "../bridge/structureCargo.ts";
import { dropOnStructureAmmo } from "./cargoDrop.ts";

const structureID = 1990011110, pilotID = 140000002, ownerID = 98000001;
const lead: InventoryItemRow = { itemID: 8, typeID: 215, quantity: 15, volume: 0.0025, categoryID: 8, groupID: 85,
  ownerID: pilotID, locationID: structureID, flagID: 4, singleton: false };
const second = { ...lead, typeID: 222, itemID: 9, quantity: 3 };
const hangar = JSON.stringify({ kind: "hangar" });

function fixture() {
  const cargo: StructureCargo = { structureID, pilotID, ownerID, typeID: 35832, fighterCapacity: 0, rows: [lead, second] };
  const calls: Parameters<Ask>[] = [];
  const act: Ask = async (...args) => { calls.push(args); return null; };
  const prompts: number[] = [];
  const state = { seated: true, reads: 0, count: 4 as number | null };
  const flow = {
    async loadStructureCargo(id: number) { assert.equal(id, structureID); state.reads++; return cargo; },
    async askCargoQuantity(max: number) { prompts.push(max); return state.count; },
    async moveStructureCargo(id: number, order: StructureOrder) {
      assert.equal(id, structureID);
      await changeStructureCargo(act, cargo, order);
    },
  };
  const drop = (rows: InventoryItemRow[] = [lead], shift = false, from = hangar) =>
    dropOnStructureAmmo(flow, structureID, () => state.seated, JSON.stringify(rows), from, shift);
  return { cargo, flow, calls, prompts, drop, state };
}

test("a structure HUD drop uses the pilot’s own hangar, real quantity and the Ammo Hold flag", async () => {
  const { drop, prompts, calls } = fixture();
  await drop([{ ...lead, quantity: 100, ownerID, locationID: 1 }]);
  await drop([lead], true);
  assert.deepEqual(prompts, [15]);
  assert.deepEqual(calls, [
    ["invbroker", "Add", [8, structureID], { qty: 15, flag: 5 }, structureID],
    ["invbroker", "Add", [8, structureID], { qty: 4, flag: 5 }, structureID],
  ]);
});

test("multiple stacks transfer as one order with no quantity question", async () => {
  const { drop, prompts, calls } = fixture();
  await drop([lead, second], true);
  assert.deepEqual(prompts, []);
  assert.deepEqual(calls, [["invbroker", "MultiAdd", [[9, 8], structureID], { flag: 5 }, structureID]]);
});

test("the structure hold ignores unrelated, repeated, changed and foreign stacks", async () => {
  const { cargo, drop, state, calls } = fixture();
  for (const from of ["", "{}", '{"kind":"cargo"}', '{"kind":"structureBay","structureID":1990011110,"flag":5}'])
    await drop([lead], false, from);
  await drop([lead, lead]);
  assert.equal(state.reads, 0);
  for (const change of [{ typeID: 221 }, { itemID: 55 }, { ownerID }, { flagID: 5 }, { locationID: 1 }]) {
    cargo.rows = [lead, { ...second, ...change }];
    await drop([lead, second]);
  }
  cargo.rows = [lead, { ...second, categoryID: 87 }];
  await assert.rejects(drop([lead, second]), /Ammo Hold/);
  assert.deepEqual(calls, []);
});

test("a canceled or invalid quantity sends nothing and a stale quantity fails the final inventory check", async () => {
  const { drop, state, calls, flow, cargo } = fixture();
  for (const count of [null, 0, -2, 2.4, 16]) { state.count = count; await drop([lead], true); }
  flow.askCargoQuantity = async () => { cargo.rows = [{ ...lead, quantity: 14 }]; return 4; };
  await assert.rejects(drop([lead], true), /changed/);
  assert.deepEqual(calls, []);
});

test("releasing the seat at any point retires a pending structure drop", async () => {
  const { drop, state, calls, flow, cargo } = fixture();
  state.seated = false;
  await drop();
  assert.equal(state.reads, 0);
  state.seated = true;
  flow.askCargoQuantity = async () => { state.seated = false; return 4; };
  await drop([lead], true);
  state.seated = true;
  flow.loadStructureCargo = async () => { state.seated = false; return cargo; };
  await drop();
  assert.deepEqual(calls, []);
});

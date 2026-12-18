import test from "node:test";
import assert from "node:assert/strict";
import { readSalePrices, saleLines } from "./salePrices.ts";

const types = new Map([["veldspar", 1230], ["compressed veldspar", 28432], ["rifter", 587]]);
const typeOf = (name: string): number | null => types.get(name.toLowerCase()) ?? null;

test("prices are read with either decimal mark, the longest name first", () => {
  const read = readSalePrices("Veldspar 2.01\nCompressed Veldspar\t1,400.50\nRifter 400,000.01", ".", typeOf);
  assert.deepEqual([...read.prices], [[1230, 2.01], [28432, 1400.5], [587, 400000.01]]);
  assert.deepEqual(read.failed, []);
  assert.deepEqual([...readSalePrices("Rifter 400.000,01", ",", typeOf).prices], [[587, 400000.01]]);
});

test("a line with no known name, no price or a type read before comes back", () => {
  const read = readSalePrices("Veldspar 2\nVeldspar 3\nUnknown 4\nRifter\nRifter cheap", ".", typeOf);
  assert.deepEqual([...read.prices], [[1230, 2]]);
  assert.deepEqual(read.failed, ["Veldspar 3", "Unknown 4", "Rifter", "Rifter cheap"]);
});

test("the rows are written with their totals, and a dash where there is no price", () => {
  assert.equal(saleLines([{ typeID: 587, name: "Rifter", quantity: 2, price: 10.5 }, { typeID: 1230, name: "Veldspar", quantity: 9, price: 0 }]),
    "587\tRifter\t2\t10.50\t21.00\r\n1230\tVeldspar\t9\t-\t-");
});

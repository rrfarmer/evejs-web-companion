// The repair shop's quote (repairSvc.GetRepairQuotes), decoded.
//
// The rules under test are the two that keep a wallet-charging button honest:
// an item the shop lists with NO damaged parts is NOT damaged, and a price is
// only ever reported when the shop actually quoted one.

import test from "node:test";
import assert from "node:assert/strict";

import { decodeRepairQuotes, repairButtonWords, repairChargeWords, repairDisplayCost, repairQuoteTotal, repairTargets } from "./repairQuotes.ts";

function part(fields: Record<string, unknown>): unknown {
  return { type: "packedrow", fields };
}

/** A decoded part, with the fields a test does not set left null. */
function quoted(itemID: number, fields: Partial<Record<"typeID" | "damage" | "maxHealth" | "cost", number>> = {}): unknown {
  return { itemID, typeID: null, damage: null, maxHealth: null, cost: null, ...fields };
}

function quotes(entries: readonly (readonly [number, unknown])[]): unknown {
  return { type: "dict", entries };
}

test("only the items the shop lists damage on are quoted", () => {
  const decoded = decodeRepairQuotes(
    quotes([
      [9001, { type: "list", items: [part({ cost: 1250 })] }],
      [9002, { type: "list", items: [] }],
    ]),
  );

  assert.deepEqual(decoded, [{ itemID: 9001, repairItemIDs: [9001], damagedParts: 1, parts: [quoted(9001, { cost: 1250 })], cost: 1250 }]);
});

test("the parts of one item sum into that item's cost", () => {
  const decoded = decodeRepairQuotes(
    quotes([[9001, { type: "list", items: [part({ cost: 1000 }), part({ cost: 250.5 })] }]]),
  );

  assert.deepEqual(decoded, [{
    itemID: 9001,
    repairItemIDs: [9001],
    damagedParts: 2,
    parts: [quoted(9001, { cost: 1000 }), quoted(9001, { cost: 250.5 })],
    cost: 1250.5,
  }]);
});

test("a quote with no price reads as no price, never as free", () => {
  const decoded = decodeRepairQuotes(quotes([[9001, { type: "list", items: [part({ damage: 0.4 })] }]]));

  assert.deepEqual(decoded, [{ itemID: 9001, repairItemIDs: [9001], damagedParts: 1, parts: [quoted(9001, { damage: 0.4 })], cost: null }]);
  assert.equal(repairQuoteTotal(decoded), null);
});

test("a total is withheld unless EVERY quoted item carried a price", () => {
  const decoded = decodeRepairQuotes(
    quotes([
      [9001, { type: "list", items: [part({ cost: 1000 })] }],
      [9002, { type: "list", items: [part({ damage: 0.4 })] }],
    ]),
  );

  assert.equal(repairQuoteTotal(decoded), null, "a partial sum would understate the charge");
  assert.equal(repairQuoteTotal(decoded.filter((row) => row.cost !== null)), 1000);
});

test("a bare-array parts list and a util.KeyVal wrapper decode the same as {type:list}", () => {
  assert.deepEqual(decodeRepairQuotes(quotes([[9001, [part({ cost: 7 })]]])), [
    { itemID: 9001, repairItemIDs: [9001], damagedParts: 1, parts: [quoted(9001, { cost: 7 })], cost: 7 },
  ]);
  const keyVal = {
    type: "object",
    name: "util.KeyVal",
    args: { type: "dict", entries: [["items", { type: "list", items: [part({ cost: 7 })] }]] },
  };
  assert.deepEqual(decodeRepairQuotes(quotes([[9001, keyVal]])), [
    { itemID: 9001, repairItemIDs: [9001], damagedParts: 1, parts: [quoted(9001, { cost: 7 })], cost: 7 },
  ]);
});

// A hull's quote lists what is ON it — fitted modules and every drone in the bay
// — under the HULL's key, each part row naming its own item. RepairItems fixes
// exactly the ids it is handed, so repairing by the key fixed nothing: a clean
// hull with two chewed drones answered OK and quoted damaged again, and a bot's
// repair step stopped on "not enough money?" with a full wallet.
test("a hull's quote repairs each damaged PART by its own id, not the hull's", () => {
  const decoded = decodeRepairQuotes(
    quotes([
      [
        9001,
        {
          type: "list",
          items: [part({ itemID: 7002, damage: 120 }), part({ itemID: 7003, damage: 480 })],
        },
      ],
    ]),
  );

  assert.deepEqual(decoded, [{
    itemID: 9001,
    repairItemIDs: [7002, 7003],
    damagedParts: 2,
    parts: [quoted(7002, { damage: 120 }), quoted(7003, { damage: 480 })],
    cost: null,
  }]);
  assert.deepEqual(repairTargets(decoded), [7002, 7003], "the hull itself is not damaged, so it is not named");
});

test("a part row in the handler's own util.KeyVal shape yields its id the same way", () => {
  const keyValPart = {
    type: "object",
    name: "util.KeyVal",
    args: { type: "dict", entries: [["itemID", 7003], ["damage", 480], ["costToRepairOneUnitOfDamage", 1]] },
  };
  const decoded = decodeRepairQuotes(quotes([[9001, { type: "list", items: [keyValPart] }]]));
  assert.deepEqual(repairTargets(decoded), [7003]);
});

test("repair targets are every part once, in quote order; a row without parts stands for itself", () => {
  assert.deepEqual(
    repairTargets([
      { itemID: 9001, repairItemIDs: [9001, 7002] },
      { itemID: 5001, repairItemIDs: [7002, 5001] },
      { itemID: 6001 },
    ]),
    [9001, 7002, 5001, 6001],
  );
  assert.deepEqual(repairTargets([]), []);
});

function stationQuote(...lines: readonly unknown[][]) {
  const header = ["itemID", "typeID", "groupID", "damage", "maxHealth", "repairable", "costToRepairOneUnitOfDamage"];
  return { type: "object", name: "eve.common.script.sys.rowset.Rowset", args: { type: "dict", entries: [
    ["header", { type: "list", items: header }], ["RowClass", { type: "token", value: "carbon.common.script.sys.row.Row" }],
    ["lines", { type: "list", items: lines.map(items => ({ type: "list", items })) }],
  ] } };
}

test("EveSharper's headed quote prices only the damaged fitted module and settles on its ID", () => {
  const rows = decodeRepairQuotes(quotes([[9001, stationQuote(
    [9001, 16240, 420, 0, 1100, 1, 1.25],
    [7050, 439, 46, 1.2, 40, 1, 6.125],
    [7051, 561, 74, 0, 40, 1, 0.2],
  )]]));
  assert.deepEqual(rows, [{ itemID: 9001, damagedParts: 1, repairItemIDs: [7050], cost: 12.25,
    parts: [quoted(7050, { typeID: 439, damage: 1.2, maxHealth: 40, cost: 12.25 })] }]);
  assert.deepEqual(repairTargets(rows), [7050]);
});

test("the burned-out 1MN afterburner displays the 7,104 ISK charged by the station", () => {
  const [quote] = decodeRepairQuotes(quotes([[9001, stationQuote([7050, 439, 46, 40, 40, 1, 177.60000000000002])]]));
  assert.ok(quote && quote.parts[0]);
  assert.equal(quote.cost, 7104.000000000001);
  assert.equal(quote.parts[0].cost, quote.cost);
  assert.equal(repairDisplayCost(quote.parts[0].cost), 7104);
  assert.equal(repairDisplayCost(quote.cost), 7104);
  assert.equal(repairDisplayCost(12.25), 13);
  assert.equal(repairDisplayCost(7104.01), 7105);
  assert.equal(repairDisplayCost(0), 0);
  assert.equal(repairQuoteTotal([quote]), 7104.000000000001);
});

test("incomplete rowset cells cannot redirect a repair to the hull or produce a free price", () => {
  const rows = decodeRepairQuotes(quotes([[9001, stationQuote(
    [null, 439, 46, 4, 40, 1, 1.25], [7070, 439, 46, 2, 40, 1], [7071, 439, 46, 3, 40, 1, -5],
  )]]));
  assert.deepEqual(repairTargets(rows), [7070, 7071]);
  assert.equal(rows[0]?.cost, null);
  assert.deepEqual(rows[0]?.parts.map(part => part.cost), [null, null]);
});

// Compatibility with older list replies.
function serverRow(fields: readonly (readonly [string, number])[]): unknown {
  return { type: "object", name: "util.KeyVal", args: { type: "dict", entries: fields } };
}

test("the server's per-HP row is priced as ceil(damage) * unit cost, as the client does", () => {
  const drone = serverRow([
    ["itemID", 7002], ["typeID", 2454], ["damage", 108.65], ["maxHealth", 1000],
    ["costToRepairOneUnitOfDamage", 12.5],
  ]);
  const decoded = decodeRepairQuotes(quotes([[9001, { type: "list", items: [drone] }]]));

  assert.deepEqual(decoded, [{
    itemID: 9001,
    repairItemIDs: [7002],
    damagedParts: 1,
    parts: [quoted(7002, { typeID: 2454, damage: 108.65, maxHealth: 1000, cost: 109 * 12.5 })],
    cost: 109 * 12.5,
  }]);
  assert.equal(repairQuoteTotal(decoded), 1362.5);
});

test("a hull quoted clean but with a damaged drone names the DRONE, not the hull", () => {
  const drone = serverRow([["itemID", 7002], ["typeID", 2454], ["damage", 30], ["costToRepairOneUnitOfDamage", 2]]);
  const [row] = decodeRepairQuotes(quotes([[9001, { type: "list", items: [drone] }]]));

  assert.deepEqual(row!.parts.map((p) => [p.itemID, p.typeID]), [[7002, 2454]]);
});

test("a part the client would skip (ceil(damage) is 0) is not quoted", () => {
  const clean = serverRow([["itemID", 7002], ["damage", 0], ["costToRepairOneUnitOfDamage", 2]]);
  assert.deepEqual(decodeRepairQuotes(quotes([[9001, { type: "list", items: [clean] }]])), []);
});

test("a result that is not a dict is no damage, and an empty quote has no total", () => {
  assert.deepEqual(decodeRepairQuotes(null), []);
  assert.deepEqual(decodeRepairQuotes({ type: "list", items: [] }), []);
  assert.equal(repairQuoteTotal([]), null);
});

test("a quote of nothing is said to charge nothing, and its button says nothing of paying", () => {
  const isk = (amount: string) => `${amount} ISK`;
  // A station's quote: the charge, and a button that pays.
  assert.equal(repairChargeWords(615.410564, isk), "The repair service will charge 615.41 ISK.");
  assert.deepEqual([repairButtonWords(1, 615.41), repairButtonWords(2, 615.41)], ["Repair it and pay", "Repair all 2 and pay"]);
  // A structure's on this server: every part at nought.
  assert.equal(repairChargeWords(0, isk), "The repair service charges nothing for this.");
  assert.deepEqual([repairButtonWords(1, 0), repairButtonWords(2, 0)], ["Repair it", "Repair all 2"]);
  // No price quoted: said so, and the button is the paying one still (in a station such a press pays nothing, and says why).
  assert.match(repairChargeWords(null, isk), /did not quote a price/);
  assert.equal(repairButtonWords(3, null), "Repair all 3 and pay");
});

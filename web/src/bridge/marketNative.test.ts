import assert from "node:assert/strict";
import test from "node:test";
import { decodeOrderBook, decodeOwnOrders, decodePriceHistory, formatMarketBookExport, readMarketOrdersExport,
  decodeTransactions as decodeTrades, distanceLabel } from "./market.ts";
import { readCorporateMarketTransactions, readMarketTransactions } from "./marketTransactions.ts";
import { includesStandingOrder, ordersListed } from "./marketOrderWrites.ts";
import { decodeTransactions as decodeLedger } from "./wallet.ts";
import { decodeJournalEntries } from "./walletJournal.ts";
import { decodeCharStandings } from "./standings.ts";
import type { JsonValue } from "./wire.ts";

const rowList = "eve.common.script.sys.rowset.RowList";
const cRowset = "carbon.common.script.sys.crowset.CRowset";
const packed = (fields: Record<string, JsonValue>, positional = false): JsonValue => ({
  type: "packedrow", columns: Object.keys(fields).map(key => [key, 3]), values: Object.values(fields),
  ...(positional ? {} : { fields }),
});
function collection(name: string, ...list: JsonValue[]): JsonValue {
  return { type: "objectex2", header: [[{ type: "token", value: name }], { type: "dict", entries: [] }], list, dict: [] };
}
const long = (value: string) => ({ type: "long", value });
const issued = long("134429811223020000");
const order = { orderID: long("9007199254740997"), typeID: 3812, stationID: 60008494, solarSystemID: 30002187,
  regionID: 10000043, bid: false, price: 150.25, volRemaining: 10, volEntered: 15, minVolume: 1,
  range: -1, duration: 30, issueDate: issued, jumps: 0 };

test("an expiry is a completion only when the server reports zero units remaining", () => {
  const records = [0, long("0"), "0", 1, null, "bad"].map(volRemaining =>
    packed({ ...order, orderState: 2, volRemaining }));
  records.push(packed({ orderID: order.orderID, orderState: 2 }), packed({ ...order, volRemaining: 0, orderState: 3 }));
  assert.deepEqual(decodeOwnOrders(collection(rowList, ...records)).map(r => r.state),
    ["filled", "filled", "filled", "expired", "expired", "expired", "expired", "cancelled"]);
});

test("standing orders blink even on a mixed update, while immediate orders stay quiet", () => {
  const instant = packed({ ...order, duration: 0 });
  assert.equal(includesStandingOrder({ type: "list", items: [instant, packed(order, true)] }), true);
  assert.equal(includesStandingOrder(collection(cRowset, packed(order))), true);
  assert.equal(includesStandingOrder([packed(order)]), true);
  for (const value of [null, [], [instant], { type: "list", items: [packed({}), packed({ duration: -1 })] }]) {
    assert.equal(includesStandingOrder(value), false);
  }
});

test("a native market book is a list of two RowLists with independent bid flags and client jump counts", () => {
  const remote = { ...order, orderID: 7, stationID: 60007207, solarSystemID: 30002281, bid: true };
  const result = { type: "list", items: [collection(rowList, packed(order), packed(remote)), collection(rowList, packed(remote, true))] };
  const jumps = new Map([[30002187, 0], [30002281, 5]]);
  const book = decodeOrderBook(result, jumps);
  assert.equal(book.sells.length, 1);
  assert.equal(book.sells[0]!.price, "150.25");
  assert.equal(book.sells[0]!.orderID, "9007199254740997");
  assert.equal(book.sells[0]!.issuedAt, BigInt(issued.value));
  assert.equal(book.buys[0]!.side, "buy");
  assert.equal(book.buys[0]!.jumps, 5);
  const exported = formatMarketBookExport(result, jumps)!;
  assert.equal(exported.regionID, 10000043);
  assert.match(exported.text, /,5,\r\n$/);
  jumps.delete(30002281);
  assert.equal(distanceLabel(decodeOrderBook(result, jumps).buys[0]!.jumps), "Unreachable");
  assert.deepEqual(decodeOrderBook([collection("unrelated", packed(order)), collection(rowList)]), { sells: [], buys: [] });
});

test("CRowset preserves corporate issuer, wallet division, order history and native receipts", () => {
  const result = collection(cRowset, packed({ ...order, bid: true, charID: 78, keyID: 1003, isCorp: true,
    escrow: 68.5, orderState: 3, lastStateChange: issued }));
  const row = decodeOwnOrders(result)[0]!;
  assert.equal(row.side, "buy");
  assert.equal(row.isCorp, true);
  assert.equal(row.walletDivision, 1003);
  assert.equal(row.issuerID, 78);
  assert.equal(row.escrow, "68.5");
  assert.equal(row.state, "cancelled");
  assert.equal(row.changedAt, BigInt(issued.value));
  assert.deepEqual(ordersListed(result), [{ orderID: order.orderID.value, typeID: 3812, volRemaining: 10 }]);
  assert.equal(readMarketOrdersExport(result).records.length, 1);
  const day = decodePriceHistory(collection(cRowset, packed({ historyDate: issued, lowPrice: 100,
    highPrice: 120, avgPrice: 110, volume: 5, orders: 2 }, true)))[0]!;
  assert.equal(day.average, "110");
  assert.equal(day.orders, 2);
  assert.equal(day.volume, 5);
});

test("the personal and corporate trade readers accept native rows and reject the wrong collection", async () => {
  const trade = { transactionID: order.orderID, transactionDate: issued, buyerID: 123, sellerID: 4242,
    buyerAccountID: 123, sellerAccountID: 4242, accountID: 123, typeID: 3812, quantity: 3, price: 150, stationID: 60008494 };
  const result = collection(cRowset, packed(trade));
  const personal = await readMarketTransactions(async () => result, 123);
  assert.equal(personal[0]!.transactionID, BigInt(order.orderID.value));
  assert.equal(personal[0]!.isForCorp, false);
  assert.equal(personal[0]!.isBuyTransaction, true);
  assert.equal(personal[0]!.totalPrice, -450);
  assert.equal(decodeTrades(result, 123)[0]!.side, "bought");
  const corp = await readCorporateMarketTransactions(async () => collection(cRowset,
    packed({ ...trade, accountID: 4242, keyID: 1001 }, true)), 4242, 1001);
  assert.equal(corp[0]!.isBuyTransaction, false);
  assert.equal(corp[0]!.accountKey, 1001);
  assert.deepEqual(await readMarketTransactions(async () => collection(cRowset), 123), []);
  await assert.rejects(readMarketTransactions(async () => collection(rowList), 123), /could not be read/);
});

test("the character sheet reads faction and corporation standings from native rows", () => {
  assert.deepEqual(decodeCharStandings(collection(cRowset, packed({ standing: 3.75, fromID: 500003 }, true),
    packed({ fromID: 1000086, standing: -1.5 }), packed({ fromID: null, standing: 2 }))), [
    { fromID: 500003, standing: 3.75 }, { fromID: 1000086, standing: -1.5 },
  ]);
});

test("the wallet summary and the journal tab read the same packed accounting entries", () => {
  const result = collection(cRowset, packed({ transactionID: 321, transactionDate: issued, amount: -450,
    ownerID1: 123, ownerID2: 4242, entryTypeID: 2, balance: 1550, description: "test trade" }, true));
  const ledger = decodeLedger(result, new Map([[2, "Market"]]));
  assert.equal(ledger[0]!.amount, "-450");
  assert.equal(ledger[0]!.refType, "Market");
  const journal = decodeJournalEntries(result);
  assert.equal(journal[0]!.balance, 1550);
  assert.equal(journal[0]!.transactionDate, BigInt(issued.value));
});

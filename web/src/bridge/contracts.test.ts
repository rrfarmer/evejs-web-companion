// EveSharper contractProxy returns packed headers, header/line goods and
// KeyVal details. Exercise alternate recorded row representations too.

import test from "node:test";
import assert from "node:assert/strict";

import {
  CONTRACT_TYPE_COURIER,
  contractRefusalMessage,
  contractStatusLabel,
  contractTypeLabel,
  decodeContractDetail,
  decodeContractList,
  decodeContractSearch,
  decodeContractSearchEntries,
  decodeContractSummary,
  formatIsk,
  formatVolume,
} from "./contracts.ts";
import type { JsonValue } from "./wire.ts";

const CONTRACT_ID = 8100;
const ISSUER_ID = 140000009;
const START_STATION = 60003760;
const END_STATION = 60008494;

function long(value: string): JsonValue {
  return { type: "long", value } as unknown as JsonValue;
}

/** Bare decimal ticks occur in saved payloads. */
function filetime(value: string): JsonValue {
  return value as unknown as JsonValue;
}

function list(items: readonly unknown[]): JsonValue {
  return { type: "list", items } as unknown as JsonValue;
}

function keyVal(fields: Record<string, unknown>): JsonValue {
  return {
    type: "object",
    name: "util.KeyVal",
    args: { type: "dict", entries: Object.entries(fields) },
  } as unknown as JsonValue;
}

function packedRow(
  columns: readonly (readonly [string, number])[],
  fields: Record<string, unknown>,
): JsonValue {
  return {
    type: "packedrow",
    header: {
      type: "objectex1",
      header: [{ type: "token", value: "blue.DBRowDescriptor" }, [columns]],
      list: [],
      dict: [],
    },
    columns,
    fields,
  } as unknown as JsonValue;
}

const DETAIL_ROW_COLUMNS = [
  ["contractID", 3], ["type", 3], ["issuerID", 3], ["issuerCorpID", 3],
  ["forCorp", 11], ["availability", 3], ["assigneeID", 3], ["acceptorID", 3],
  ["dateIssued", 64], ["dateExpired", 64], ["dateAccepted", 64],
  ["dateCompleted", 64], ["dateDeleted", 64], ["startStationID", 20],
  ["startSolarSystemID", 3], ["startRegionID", 3], ["endStationID", 20],
  ["endSolarSystemID", 3], ["endRegionID", 3], ["price", 5], ["reward", 5],
  ["collateral", 5], ["title", 130], ["description", 130], ["status", 3],
  ["crateID", 20], ["volume", 5], ["startStationDivision", 3],
  ["issuerWalletKey", 3], ["acceptorWalletKey", 3],
] as const satisfies readonly (readonly [string, number])[];

const DETAIL_ITEM_COLUMNS = [
  ["contractID", 3], ["itemID", 20], ["quantity", 3], ["itemTypeID", 3],
  ["inCrate", 11], ["parentID", 20], ["productivityLevel", 3],
  ["materialLevel", 3], ["copy", 3], ["licensedProductionRunsRemaining", 3],
  ["damage", 5], ["flagID", 3], ["recordID", 20],
] as const satisfies readonly (readonly [string, number])[];

function rowset(columns: readonly string[], lines: readonly unknown[]): JsonValue {
  return {
    type: "object",
    name: "eve.common.script.sys.rowset.Rowset",
    args: { type: "dict", entries: [["columns", list(columns)], ["lines", list(lines)]] },
  } as unknown as JsonValue;
}

function contractRow(overrides: Record<string, unknown> = {}): JsonValue {
  return keyVal({
    contractID: CONTRACT_ID,
    type: CONTRACT_TYPE_COURIER,
    status: 0,
    availability: 0,
    issuerID: ISSUER_ID,
    issuerCorpID: 98000000,
    forCorp: false,
    assigneeID: 0,
    acceptorID: 0,
    dateIssued: filetime("133000000000000000"),
    dateExpired: filetime("134000000000000000"),
    dateAccepted: filetime("0"),
    dateCompleted: filetime("0"),
    numDays: 7,
    startStationID: START_STATION,
    endStationID: END_STATION,
    startSolarSystemID: 30000142,
    endSolarSystemID: 30002187,
    price: 0,
    reward: 2500000,
    collateral: 10000000,
    volume: 1200,
    title: "Ore run",
    description: "Take the ore to Amarr.",
    ...overrides,
  });
}

function detailContractRow(overrides: Record<string, unknown> = {}): JsonValue {
  return packedRow(DETAIL_ROW_COLUMNS, {
    contractID: CONTRACT_ID,
    type: CONTRACT_TYPE_COURIER,
    issuerID: ISSUER_ID,
    issuerCorpID: 98000000,
    forCorp: false,
    availability: 0,
    assigneeID: 0,
    acceptorID: 0,
    dateIssued: filetime("133000000000000000"),
    dateExpired: filetime("134000000000000000"),
    dateAccepted: filetime("0"),
    dateCompleted: filetime("0"),
    dateDeleted: filetime("0"),
    startStationID: START_STATION,
    startSolarSystemID: 30000142,
    startRegionID: 10000002,
    endStationID: END_STATION,
    endSolarSystemID: 30002187,
    endRegionID: 10000043,
    price: 0,
    reward: 2500000,
    collateral: 10000000,
    title: "Ore run",
    description: "Take the ore to Amarr.",
    status: 0,
    crateID: 0,
    volume: 1200,
    startStationDivision: null,
    issuerWalletKey: null,
    acceptorWalletKey: null,
    ...overrides,
  });
}

function detailItemRow(overrides: Record<string, unknown> = {}): JsonValue {
  return packedRow(DETAIL_ITEM_COLUMNS, {
    contractID: CONTRACT_ID,
    itemID: 5000,
    quantity: 500,
    itemTypeID: 34,
    inCrate: true,
    parentID: 0,
    productivityLevel: null,
    materialLevel: null,
    copy: null,
    licensedProductionRunsRemaining: null,
    damage: null,
    flagID: 0,
    recordID: 1,
    ...overrides,
  });
}

function nativeRows(...rows: JsonValue[]): JsonValue {
  return {
    type: "objectex2", header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], { type: "dict", entries: [] }],
    list: rows, dict: [],
  };
}

function goods(cells: JsonValue[]): JsonValue {
  const header = list(["itemID", "parentID", "itemTypeID", "quantity", "flagID", "materialLevel", "productivityLevel",
    "licensedProductionRunsRemaining", "inCrate", "singleton", "copy", "damage"]);
  return { type: "object", name: "util.Row", args: { type: "dict", entries: [["header", header], ["line", list(cells)]] } };
}

const exchange = detailContractRow({
  type: 1, forCorp: 1, title: { type: "wstring", value: "Échange Ω" },
  description: { type: "wstring", value: "Pilote à Amarr" },
  dateIssued: long("134250000000000001"), price: { type: "real", value: 1025.75 }, volume: { type: "real", value: 0.1 },
});
const exchangeItems = list([
  goods([long("1990000002"), long("0"), 3812, 2, 4, 0, 0, 0, true, false, false, null]),
  goods([long("0"), long("0"), 222, 5, 0, 0, 0, 0, false, false, false, null]),
]);

test("EveSharper login counts and owner lists read packed CRowsets, including empty sets", () => {
  const row = packedRow([["contractID", 3]], { contractID: CONTRACT_ID });
  assert.deepEqual(decodeContractSummary(keyVal({
    needsAttention: nativeRows(), assignedToMe: nativeRows(row), inProgress: nativeRows(row, row),
  })), { needsAttention: 0, assignedToMe: 1, inProgress: 2 });
  const [offer] = decodeContractList(keyVal({
    contracts: nativeRows(exchange), items: { type: "dict", entries: [[CONTRACT_ID, exchangeItems]] },
  }));
  assert.ok(offer);
  assert.equal(offer.forCorp, true);
  assert.equal(offer.title, "Échange Ω");
  assert.equal(offer.description, "Pilote à Amarr");
  assert.equal(offer.dateIssued, 134250000000000001n);
  assert.equal(offer.price, "1025.75");
  assert.equal(offer.volume, 0.1);
  assert.equal(offer.items?.length, 2);
});

test("EveSharper detail takes both systems from the header and distinguishes offered and requested util.Row goods", () => {
  const detail = decodeContractDetail(keyVal({ contract: exchange, items: exchangeItems }));
  assert.ok(detail);
  assert.equal(detail.startSolarSystemID, 30000142);
  assert.equal(detail.endSolarSystemID, 30002187);
  assert.deepEqual(detail.items.map(i => [i.itemID, i.typeID, i.quantity, i.inCrate]), [
    [1990000002, 3812, 2, true], [undefined, 222, 5, false],
  ]);
  const short = goods([long("9"), long("0"), 222, 5]);
  assert.deepEqual(decodeContractDetail(keyVal({ contract: exchange, items: list([short]) }))?.items, []);
});

test("auction search uses returned bids when the server omits a separate count", () => {
  const auction = keyVal({
    contract: detailContractRow({ type: 2 }), items: exchangeItems,
    bids: list([keyVal({ bidderID: long("140000009"), amount: 1500 })]),
  });
  const { entries } = decodeContractSearchEntries(keyVal({ contracts: list([auction]), numFound: 1 }));
  assert.equal(entries[0]?.numBids, 1);
  assert.equal(entries[0]?.bids[0]?.amount, "1500");
  assert.equal(entries[0]?.items[0]?.typeID, 3812);
});

// --- the browse -------------------------------------------------------------

test("⚠ a SEARCH ENTRY WRAPS the contract — reading it as a row drops everything", () => {
  const result = keyVal({
    contracts: list([
      keyVal({ contract: detailContractRow(), items: list([]), bids: list([]) }),
    ]),
    numFound: 1,
    searchTime: 0,
    maxResults: 1000,
  });
  const { contracts, numFound } = decodeContractSearch(result);
  assert.equal(contracts.length, 1, "the nested contract must be unwrapped");
  assert.equal(contracts[0]?.contractID, CONTRACT_ID);
  assert.equal(numFound, 1);
});

test("an empty browse decodes to no contracts and numFound 0", () => {
  const result = keyVal({
    contracts: list([]),
    numFound: 0,
    searchTime: 0,
    maxResults: 1000,
  });
  const { contracts, numFound } = decodeContractSearch(result);
  assert.deepEqual(contracts, []);
  assert.equal(numFound, 0);
});

test("numFound is the TOTAL across pages, not the page length", () => {
  const result = keyVal({
    contracts: list([keyVal({ contract: detailContractRow() })]),
    numFound: 420,
    maxResults: 1000,
  });
  const { contracts, numFound } = decodeContractSearch(result);
  assert.equal(contracts.length, 1);
  assert.equal(numFound, 420, "so the panel can say 'showing 1 of 420'");
});

test("a malformed browse decodes to nothing rather than throwing", () => {
  assert.deepEqual(decodeContractSearch(null).contracts, []);
  assert.deepEqual(decodeContractSearch("nonsense" as unknown as JsonValue).contracts, []);
});

// --- the list bundle --------------------------------------------------------

test("a LIST BUNDLE carries contract rows directly, not wrapped", () => {
  const bundle = keyVal({
    contracts: list([contractRow()]),
    items: { type: "dict", entries: [] },
  });
  const rows = decodeContractList(bundle);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.contractID, CONTRACT_ID);
  assert.equal(rows[0]?.title, "Ore run");
});

test("contracts sort newest-issued first", () => {
  const bundle = keyVal({
    contracts: list([
      contractRow({ contractID: 1, dateIssued: filetime("133000000000000000") }),
      contractRow({ contractID: 2, dateIssued: filetime("134000000000000000") }),
    ]),
  });
  assert.deepEqual(
    decodeContractList(bundle).map((row) => row.contractID),
    [2, 1],
  );
});

// --- the fields that a wrong guess would corrupt ----------------------------

test("⚠ ISK stays a DECIMAL STRING — it exceeds 2^53", () => {
  const bundle = keyVal({
    contracts: list([
      contractRow({
        reward: long("9007199254740993"), // 2^53 + 1
        collateral: long("123456789012345678"),
      }),
    ]),
  });
  const row = decodeContractList(bundle)[0];
  assert.equal(
    row?.reward,
    "9007199254740993",
    "a JS number would have rounded this to 9007199254740992",
  );
  assert.equal(row?.collateral, "123456789012345678");
});

test("⚠ a zero assigneeID means OPEN TO ANYONE — a real state, not a bad id", () => {
  const bundle = keyVal({ contracts: list([contractRow({ assigneeID: 0, acceptorID: 0 })]) });
  const row = decodeContractList(bundle)[0];
  assert.equal(row?.assigneeID, null, "so the panel shows no 'reserved for' line at all");
  assert.equal(row?.acceptorID, null);
});

test("a real assignee and acceptor survive decoding", () => {
  const bundle = keyVal({
    contracts: list([contractRow({ assigneeID: 555, acceptorID: 666 })]),
  });
  const row = decodeContractList(bundle)[0];
  assert.equal(row?.assigneeID, 555);
  assert.equal(row?.acceptorID, 666);
});

test("bare decimal FILETIMEs retain full precision", () => {
  const detail = decodeContractDetail(
    keyVal({ contract: detailContractRow(), items: list([]) }),
  );
  assert.equal(detail?.contract.dateIssued, 133000000000000000n);
  assert.equal(detail?.contract.dateExpired, 134000000000000000n);
  // Zero still means "has not happened yet", not the epoch.
  assert.equal(detail?.contract.dateAccepted, null);
});

test("the {type:'long'} wrapper is still accepted — the contract allows both", () => {
  const bundle = keyVal({
    contracts: list([contractRow({ dateIssued: long("133000000000000000") })]),
  });
  assert.equal(decodeContractList(bundle)[0]?.dateIssued, 133000000000000000n);
});

test("dates stay bigints — FILETIMEs exceed 2^53", () => {
  const bundle = keyVal({ contracts: list([contractRow()]) });
  const row = decodeContractList(bundle)[0];
  assert.equal(row?.dateIssued, 133000000000000000n);
  // A zero date means "has not happened yet" and decodes to null, not 0n.
  assert.equal(row?.dateAccepted, null);
});

// --- the detail --------------------------------------------------------------

test("⚠ THE DETAIL ROW IS A PACKEDROW — reading it as a KeyVal drops the contract", () => {
  const bundle = keyVal({
    startSolarSystemName: "Jita",
    items: list([detailItemRow(), detailItemRow({ recordID: 2, itemID: 5001, itemTypeID: 35, quantity: 10, inCrate: false })]),
    bids: list([]),
    contract: detailContractRow(),
    startSolarSystemID: 30000142,
    endSolarSystemID: 30002187,
  });
  const detail = decodeContractDetail(bundle);
  // Before R32 this was null: every readKeyVal against the packed row returned
  // undefined, contractID fell to 0, and decodeContractRow bailed.
  assert.ok(detail, "the packed detail row must decode, not vanish");
  assert.equal(detail.contract.contractID, CONTRACT_ID);
  assert.equal(detail.items.length, 2);
  assert.equal(detail.startSolarSystemID, 30000142);
  assert.equal(detail.endSolarSystemID, 30002187);
});

test("⚠ the packed detail row's FIELDS survive, not merely its id", () => {
  const detail = decodeContractDetail(
    keyVal({ contract: detailContractRow(), items: list([]), startSolarSystemID: 30000142, endSolarSystemID: 30002187 }),
  );
  const row = detail?.contract;
  assert.ok(row);
  assert.equal(row.type, CONTRACT_TYPE_COURIER);
  assert.equal(row.issuerID, ISSUER_ID);
  assert.equal(row.title, "Ore run");
  assert.equal(row.description, "Take the ore to Amarr.");
  assert.equal(row.startStationID, START_STATION);
  assert.equal(row.endStationID, END_STATION);
  assert.equal(row.volume, 1200);
  assert.equal(row.dateIssued, 133000000000000000n);
  assert.equal(row.dateAccepted, null);
  // ISK off a packed row is still a decimal string, not a JS number.
  assert.equal(row.reward, "2500000");
  assert.equal(row.collateral, "10000000");
});

test("⚠ ISK beyond 2^53 survives the PACKED row too", () => {
  const detail = decodeContractDetail(
    keyVal({ contract: detailContractRow({ reward: long("9007199254740993") }), items: list([]) }),
  );
  assert.equal(detail?.contract.reward, "9007199254740993");
});

test("⚠ DETAIL ITEM ROWS ARE PACKEDROWS TOO, and name the type `itemTypeID`", () => {
  const detail = decodeContractDetail(
    keyVal({ contract: detailContractRow(), items: list([detailItemRow()]) }),
  );
  // There is no `typeID` column on this row at all — only `itemTypeID`.
  assert.equal(detail?.items.length, 1, "a packed item row must not be dropped");
  assert.equal(detail?.items[0]?.typeID, 34);
  assert.equal(detail?.items[0]?.quantity, 500);
});

test("⚠ inCrate separates what is HANDED OVER from what is ASKED FOR", () => {
  const bundle = keyVal({
    items: list([
      detailItemRow({ itemTypeID: 34, quantity: 500, inCrate: true }),
      detailItemRow({ itemTypeID: 35, quantity: 10, inCrate: false }),
    ]),
    contract: detailContractRow(),
    startSolarSystemID: 1,
    endSolarSystemID: 2,
  });
  const detail = decodeContractDetail(bundle);
  // The difference between a gift and a trade.
  assert.equal(detail?.items.length, 2);
  assert.equal(detail?.items[0]?.inCrate, true);
  assert.equal(detail?.items[1]?.inCrate, false);
});

test("a list of KeyVal item rows also decodes", () => {
  const detail = decodeContractDetail(
    keyVal({
      contract: detailContractRow(),
      items: list([keyVal({ recordID: 1, itemID: 5000, typeID: 34, quantity: 7, inCrate: true })]),
    }),
  );
  assert.equal(detail?.items[0]?.typeID, 34, "both row shapes must decode, not one");
  assert.equal(detail?.items[0]?.quantity, 7);
});

test("a detail bundle with no contract decodes to null", () => {
  assert.equal(decodeContractDetail(null), null);
  assert.equal(decodeContractDetail(keyVal({ items: list([]) })), null);
});

// --- the summary -------------------------------------------------------------

test("summary counts can also use the lines of a standard Rowset", () => {
  const info = keyVal({
    needsAttention: rowset(["contractID", "state"], [list([1, 0]), list([2, 0])]),
    inProgress: rowset(["contractID", "startStationID", "endStationID", "expires"], [list([3, 0, 0, 0])]),
    assignedToMe: rowset(["contractID", "issuerID"], []),
  });
  const summary = decodeContractSummary(info);
  assert.equal(summary.needsAttention, 2);
  assert.equal(summary.inProgress, 1);
  assert.equal(summary.assignedToMe, 0);
});

test("an empty summary decodes to zeros rather than throwing", () => {
  assert.deepEqual(decodeContractSummary(null), {
    needsAttention: 0,
    inProgress: 0,
    assignedToMe: 0,
  });
});

// --- labels and formatting ---------------------------------------------------

test("contract kinds and statuses read as words, never codes", () => {
  assert.equal(contractTypeLabel(3), "Delivery job");
  assert.equal(contractTypeLabel(1), "Item trade");
  assert.equal(contractStatusLabel(0), "Waiting for someone to take it");
  assert.equal(contractStatusLabel(4), "Finished");
  assert.equal(contractStatusLabel(-1), "Needs your attention");
  // An unknown code still reads as a word, never as a number.
  assert.equal(contractStatusLabel(99), "Unknown");
});

test("ISK formats from a decimal string without going through a JS number", () => {
  assert.equal(formatIsk("2500000"), "2,500,000.00 ISK");
  assert.equal(formatIsk("9007199254740993"), "9,007,199,254,740,993.00 ISK");
  assert.equal(formatIsk(null), "—");
  assert.equal(formatIsk(""), "—");
});

test("a cargo volume reads in cubic metres", () => {
  assert.equal(formatVolume(1200), "1,200 m³");
  assert.equal(formatVolume(0), "—");
});

// --- refusals ----------------------------------------------------------------

test("a known refusal becomes a sentence a player can act on", () => {
  assert.match(
    contractRefusalMessage(Object.assign(new Error("x"), { code: "CONTRACT_NOT_FOUND" })),
    /no longer available/,
  );
});

test("⚠ an UNMAPPED refusal is passed through verbatim, never reworded", () => {
  const error = Object.assign(new Error("ConSomethingUnanticipated"), {
    code: "ConSomethingUnanticipated",
  });
  assert.equal(contractRefusalMessage(error), "ConSomethingUnanticipated");
});

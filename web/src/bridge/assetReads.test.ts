// Where a pilot's things are, read by the page itself: the call as the client makes it, the stations read off the
// rowset, "owns nothing" said only of a rowset read and empty, and an answer that is no rowset told from that.

import test from "node:test";
import assert from "node:assert/strict";

import { readAllAssets, readAssetStationItems, readAssetStations } from "./assetReads.ts";
import { decodeInventoryRowsChecked } from "./inventoryShip.ts";
import { decodeAssetItems, decodeAssetSearchItems } from "./personalAssets.ts";
import type { JsonValue } from "./wire.ts";

// The form this server's charMgr printed (a CRowset whose rows are positional packed rows, on `list`), with
// numbers made up.
const COLUMNS = [["stationID", 20], ["solarSystemID", 20], ["typeID", 3], ["itemCount", 3], ["upkeepState", 17]];
const rowset = (rows: unknown[][]): JsonValue => ({
  type: "objectex2",
  header: [[{ type: "token", value: "carbon.common.script.sys.crowset.CRowset" }], { type: "dict", entries: [["header", { type: "objectex1", header: [], list: [], dict: [] }]] }],
  list: rows.map((values) => ({ type: "packedrow", header: { type: "objectex1", header: [], list: [], dict: [] }, columns: COLUMNS, values })),
  dict: [],
}) as unknown as JsonValue;

function asker(answer: JsonValue | Error | undefined) {
  const asked: unknown[] = [];
  const ask = async (service: string, method: string, args: readonly JsonValue[], kwargs?: unknown, of?: unknown) => {
    asked.push([service, method, args, kwargs ?? null, of ?? null]);
    if (answer instanceof Error) throw answer;
    return answer as JsonValue;
  };
  return { ask, asked };
}

test("where a pilot's things are is asked with nothing, of no object the page names, and read off the rowset", async () => {
  const one = asker(rowset([[60000002, 30000002, 1529, 4, null], [60000001, 30000001, 52678, 9, null]]));
  const read = await readAssetStations(one.ask);
  // assetsWindow.py 923: sm.GetService('invCache').GetInventory(const.containerGlobal).ListStations(), which is
  // invCache.py 833: self.moniker.ListStations(). The object is the pilot's own; the page says nothing of which.
  assert.deepEqual(one.asked, [["charMgr", "ListStations", [], null, null]]);
  assert.deepEqual(read.stations.map((row) => [row.stationID, row.solarSystemID, row.typeID, row.itemCount]), [[60000001, 30000001, 52678, 9], [60000002, 30000002, 1529, 4]]);
  assert.equal(read.ownsNothing, false);
test("a docked structure and a remote station both use the pilot's global binding", async () => {
  for (const [target, here] of [[1030000000000, 1030000000000], [60008494, 60000001]] as const) {
    const read = asker(collection(STACK));
    await readAssetStationItems(read.ask, target, here);
    assert.deepEqual(read.asked, [["charMgr", "ListStationItems", [target], null, null]]);
  }
});

});

test("a pilot owns nothing where the rowset was read and has no rows, and only there", async () => {
  assert.deepEqual(await readAssetStations(asker(rowset([])).ask), { stations: [], ownsNothing: true });
  // Rows the page can make nothing of are not nothing owned: the server listed something.
  assert.deepEqual(await readAssetStations(asker(rowset([[0, 30000001, 52678, 9, null]])).ask), { stations: [], ownsNothing: false });
});

test("an answer that is no rowset is the pilot's things unread, not nothing owned", async () => {
  const answers: Array<[string, unknown]> = [["nothing", null], ["nothing at all", undefined], ["a list", { type: "list", items: [] }], ["an array", []], ["a number", 0], ["a rowset with no rows of its own", { type: "objectex2", header: [], dict: [] }]];
  for (const [what, answer] of answers) {
    await assert.rejects(readAssetStations(asker(answer as JsonValue | undefined).ask), /^Error: Your assets could not be read \(the server did not answer with its rowset\)\.$/, what);
  }
});

test("a read that failed fails as the call failed: the caller has the call's own reason", async () => {
  const refused = Object.assign(new Error("CALL_FAILED"), { code: "CALL_FAILED" });
  await assert.rejects(readAssetStations(asker(refused).ask), (error) => error === refused);
});

// --- what is at one station ---------------------------------------------------

// The form this server's charMgr printed: a plain list whose rows are name-keyed packed rows. Numbers made up.
const item = (fields: Record<string, unknown>): JsonValue => ({ type: "packedrow", header: { type: "objectex1", header: [], list: [], dict: [] }, columns: [], fields }) as unknown as JsonValue;
const listOf = (...rows: readonly JsonValue[]): JsonValue => ({ type: "list", items: rows }) as unknown as JsonValue;
const STACK = item({ itemID: 9000000000001, typeID: 34, ownerID: 90000001, locationID: 60000001, flagID: 4, quantity: 12, groupID: 18, categoryID: 4, customInfo: "", singleton: 0, stacksize: 12 });

test("what is at a station is asked with the station alone, of no object the page names, and handed on as the list it is", async () => {
  const one = asker(listOf(STACK));
  const read = await readAssetStationItems(one.ask, 60000001);
  // assetsWindow.py 745: ...GetInventory(const.containerGlobal).ListStationItems(locationID), which is
  // invCache.py 849: self.moniker.ListStationItems(stationID).
  assert.deepEqual(one.asked, [["charMgr", "ListStationItems", [60000001], null, null]]);
  assert.deepEqual(read, { listed: listOf(STACK), hasNoItems: false });
  // A station is empty where the list was read and has no rows, and only there.
  assert.deepEqual(await readAssetStationItems(asker(listOf()).ask, 60000001), { listed: listOf(), hasNoItems: true });
});

test("what is no station is asked of nobody", async () => {
  for (const station of [0, -60000001, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2, "60000001", null]) {
    const none = asker(listOf(STACK));
    await assert.rejects(readAssetStationItems(none.ask, station as number), /^Error: No location was named\.$/, String(station));
    assert.deepEqual(none.asked, [], String(station));
  }
});

test("invalid collection classes fail a station read", async () => {
  const answers: Array<[string, unknown]> = [["nothing", null], ["nothing at all", undefined], ["a foreign collection", { type: "objectex2", header: [[{ type: "token", value: "Other" }]], list: [] }], ["an array", []], ["a number", 0], ["a list with no rows of its own", { type: "list" }], ["a dict", { type: "dict", items: [] }]];
  for (const [what, answer] of answers) {
    await assert.rejects(readAssetStationItems(asker(answer as JsonValue | undefined).ask, 60000001), /^Error: What is stored there could not be read \(the server did not answer with a list\)\.$/, what);
  }
});

const collection = (...list: JsonValue[]): JsonValue => ({ ...(rowset([]) as object), list, type: "objectex2" });
const positional = (fields: Record<string, JsonValue>): JsonValue => ({
  type: "packedrow", columns: Object.keys(fields).map(key => [key, 3]), values: Object.values(fields),
});

test("ListStationItems keeps the native CRowset for sales, container previews and empty hangars", async () => {
  const common = { typeID: 603, ownerID: 140000001, locationID: { type: "long", value: "60008494" }, flagID: 4,
    groupID: 25, categoryID: 6, customInfo: null };
  const station = collection(
    positional({ ...common, itemID: { type: "long", value: "1990005943" }, quantity: 3 }),
    positional({ ...common, itemID: 1990005944, quantity: -1 }),
    item({ ...common, itemID: 1990005945, typeID: 683, categoryID: 9, quantity: -2 }),
    item({ ...common, itemID: 1990005946, typeID: 3468, quantity: -52000 }),
  );
  const read = await readAssetStationItems(asker(station).ask, 60008494);
  assert.equal(read.listed, station);
  assert.equal(read.hasNoItems, false);
  const expected = [[1990005943, 3, false, false], [1990005944, 1, true, false],
    [1990005945, 1, true, true], [1990005946, 1, true, false]];
  const rows = decodeAssetItems(read.listed);
  assert.deepEqual(rows.map(r => [r.itemID, r.units, r.singleton, !!r.blueprintCopy]), expected);
  assert.equal(rows.at(-1)?.volume, 520);
  const checked = decodeInventoryRowsChecked(read.listed);
  assert.deepEqual(checked?.map(r => [r.itemID, r.quantity, r.singleton, !!r.blueprintCopy]), expected);
  assert.equal(checked?.[0]!.locationID, 60008494);
  assert.equal(checked?.[0]!.ownerID, 140000001);
  assert.equal((await readAssetStationItems(asker(collection()).ask, 60008494)).hasNoItems, true);
  assert.equal(decodeInventoryRowsChecked(collection(STACK, STACK)), null);
});

test("ListIncludingContainers keeps the signed quantities in the five-column search rowset", async () => {
  const raw = collection(positional({ itemID: 51, typeID: 603, locationID: 60008494, flagID: 4, quantity: -1 }));
  const one = asker(raw);
  assert.deepEqual(decodeAssetSearchItems(await readAllAssets(one.ask)),
    [{ itemID: 51, typeID: 603, locationID: 60008494, flagID: 4, quantity: -1, groupID: 0, categoryID: 0 }]);
  assert.deepEqual(one.asked, [["charMgr", "ListIncludingContainers", [], null, null]]);
  await assert.rejects(readAllAssets(asker({ type: "objectex2", header: [], list: [] }).ask));
  await assert.rejects(readAllAssets(asker(collection(null)).ask));
});

test("a station's read that failed fails as the call failed", async () => {
  const refused = Object.assign(new Error("CALL_REFUSED"), { code: "CALL_REFUSED" });
  await assert.rejects(readAssetStationItems(asker(refused).ask, 60000001), (error) => error === refused);
});

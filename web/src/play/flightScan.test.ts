import assert from "node:assert/strict";
import test from "node:test";
import type { CargoScanWindow, ShipScanWindow } from "../app/flow.ts";
import { groupShipScanHardware } from "../bridge/scannerResults.ts";
import { cargoLines, hardwareLines, noScanSelection, scanCapacitor, scanID, scanPlacement,
  scanTitle, scanValue, scanWords, selectScanRow } from "./flightScan.ts";

const target = { targetID: 1990002583, targetName: "Catalyst", targetTypeID: 16240 };
const names = new Map([[561, "75mm Gatling Rail I"], [439, "Afterburner"], [1195, "Cap Recharger"],
  [222, "Rounds"], [681, "Blueprint"], [16240, "Catalyst"]]);
const name = (id: number) => names.get(id) ?? String(id);
const say = scanWords({}, name);
const cargo: CargoScanWindow = { ...target, rows: [
  { typeID: 222, quantity: 80 }, { typeID: 222, quantity: 68 },
  { typeID: 681, quantity: -2 }, { typeID: 681, quantity: -1 }, { typeID: 222, quantity: -2 },
] };
const facts = new Map([[681, { categoryID: 9 }], [222, { categoryID: 8 }]]);
const prices = new Map([[681, 4000], [222, 5]]);
const ship: ShipScanWindow = { ...target, capacitorCharge: 812.272, capacitorCapacity: 812.5, rows: [], groups: [] };

test("cargo and ship scans have distinct identities and use local labels and target names", () => {
  assert.notEqual(scanID(cargo), scanID(ship));
  assert.notEqual(scanID(cargo), scanID({ ...cargo, targetID: 99 }));
  assert.equal(scanTitle(cargo, name, say), "Catalyst Cargo Scan Results [5]");
  const word = scanWords({ "UI/Inflight/ScanWindowName": "{title} / {itemName}",
    "UI/Inflight/ScanResult": "Scan", "UI/Ship/ShipScan/FoundTypes": "{[item]typeID.name} × {[numeric]qty}" }, name);
  assert.equal(scanTitle({ ...ship, targetName: null }, name, word), "Scan / Catalyst");
  assert.equal(cargoLines(cargo, name, word, facts)[0]?.label, "Rounds × 80");
});

test("a copy counts as a single row, never as ISK, and a negative quantity alone cannot mark a copy", () => {
  const items = cargoLines(cargo, name, say, facts);
  assert.deepEqual(items.map(i => [i.quantity, i.blueprint]), [
    [80, null], [68, null], [1, "copy"], [1, "original"], [1, null],
  ]);
  assert.equal(scanValue(items, new Set(), prices), 4745);
  assert.equal(scanValue(items, new Set([2]), prices), 0);
  assert.equal(scanValue(items, new Set([0, 2, 3]), prices), 4400);
  assert.equal(scanValue(items, new Set(), new Map()), 0);
  assert.deepEqual(cargoLines({ ...cargo, rows: [] }, name, say, facts), []);
});

test("the selection follows stack positions, supports Ctrl toggles and extends from the Shift anchor", () => {
  const items = cargoLines(cargo, name, say, facts);
  const first = selectScanRow(noScanSelection, 1, false, false);
  assert.equal(scanValue(items, first.indices, prices), 340);
  const pair = selectScanRow(first, 0, true, false);
  assert.equal(scanValue(items, pair.indices, prices), 740);
  const range = selectScanRow(pair, 3, false, true);
  assert.deepEqual([...range.indices], [0, 1, 2, 3]);
  assert.deepEqual([...selectScanRow(range, 1, false, true).indices], [0, 1]);
  assert.deepEqual([...selectScanRow(range, 4, true, true).indices], [0, 1, 2, 3, 4]);
  assert.deepEqual([...selectScanRow(pair, 1, true, false).indices], [0]);
  assert.equal(selectScanRow(first, 1, true, false).indices.size, 0);
  assert.equal(noScanSelection.indices.size, 0);
});

test("hardware lists both grouped guns, sorted modules, one line per charge type, and unslotted quantities", () => {
  const rows = [1195, 439, 561, 561, 222, 222, 34].map(typeID =>
    ({ typeID, quantity: typeID === 222 ? 200 : typeID === 34 ? 8 : 1 }));
  const groups = groupShipScanHardware(rows, {
    561: { categoryID: 7, effects: [12] }, 439: { categoryID: 7, effects: [13] },
    1195: { categoryID: 7, effects: [13] }, 222: { categoryID: 8, effects: [] },
  });
  const lines = hardwareLines({ ...ship, rows, groups }, name, say);
  assert.deepEqual(lines.map(l => l.typeID), [561, 561, 439, 1195, 222, 34]);
  assert.deepEqual(lines.filter(l => l.header).map(l => l.header?.attributeID), [14, 13, null, null]);
  assert.deepEqual(lines.slice(-2).map(l => l.label), ["Rounds", "8x 34"]);
  assert.deepEqual(hardwareLines(ship, name, say), []);
  assert.equal(hardwareLines({ ...ship, groups: [{ name: "High slots",
    rows: [{ typeID: 561, quantity: Number.MAX_SAFE_INTEGER }] }] }, name, say).length, 1);
});

test("capacitor text keeps the reading and only the 100 px gauge is clamped and truncated", () => {
  assert.deepEqual(scanCapacitor(ship, say), { reading: "812.27/812.50 GJ", percent: 99 });
  assert.equal(scanCapacitor({ ...ship, capacitorCharge: -1 }, say).percent, 0);
  assert.equal(scanCapacitor({ ...ship, capacitorCharge: 900 }, say).percent, 100);
  assert.equal(scanCapacitor({ ...ship, capacitorCapacity: 0 }, say).percent, 100);
});

test("scan windows center, stagger and restore on a smaller desktop", () => {
  const room = { w: 1024, h: 700 };
  const center = scanPlacement(null, room, 0);
  assert.deepEqual(center, { w: 400, h: 300, x: 312, y: 200 });
  assert.notDeepEqual(scanPlacement(null, room, 1), center);
  assert.deepEqual(scanPlacement(center, room, 3), center);
  assert.deepEqual(scanPlacement({ x: 700, y: -12, w: 24, h: 600 }, { w: 360, h: 280 }, 1),
    { x: 160, y: 0, w: 200, h: 280 });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { inventoryControls, inventoryTree } from "../ui/inventoryWindowSettings.ts";
import { inventoryWindowDrag, visibleSelection } from "../ui/inventoryWindowDrag.ts";
import { inventoryUnitVolume, inventoryVolume } from "../bridge/inventoryShip.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "../ui/droneGroups.ts";

test("the legacy cargo button opens the ship root and the full tree preference extends just that root", () => {
  for (const full of [true, false]) {
    assert.deepEqual(inventoryTree(null, false, full), { window: "primary", full: true });
    assert.deepEqual(inventoryTree("cargo", false, full), { window: "activeShip", full });
    for (const bay of ["drone", "fuel", "corpHangar"]) assert.equal(inventoryTree(bay, false, full), null);
    assert.equal(inventoryTree(null, true, full), null);
  }
});

test("inventory headers own independent search, sidebar, compact and view mode state", () => {
  const main = inventoryControls("");
  const ship = inventoryControls("bay:cargo");
  const fuel = inventoryControls("bay:fuel");
  main.filter.set("Liquid");
  ship.viewMode.set("details");
  ship.setCompact(true);
  ship.setSidebar(false);
  assert.equal(ship.filter.get(), "");
  assert.equal(main.filter.get(), "Liquid");
  assert.equal(ship.viewMode.get(), "details");
  for (const window of [main, fuel]) {
    assert.equal(window.viewMode.get(), null);
    assert.equal(window.compact.get(), false);
    assert.equal(window.sidebar.get(), true);
  }
  ship.filter.set("Ozone");
  assert.equal(fuel.filter.get(), "");
  assert.equal(main.filter.get(), "Liquid");
});

const cargoRows = [
  { itemID: 11, typeID: 16273, quantity: 250 },
  { itemID: 10, typeID: 1195, quantity: 1 },
];
function transfer() {
  const payload = new Map<string, string>();
  return {
    setData(key: string, value: string) { payload.set(key, value); },
    getData(key: string) { return payload.get(key) ?? ""; },
    get types() { return [...payload.keys()]; },
  };
}

test("selection and cross-window drag previews distinguish a packaged shuttle from the same assembled type", () => {
  const volumes = { 672: 5000, p672: 500, 34: 0.01, 3468: 1 };
  const rows = [
    { itemID: 1, typeID: 672, quantity: 2, singleton: false },
    { itemID: 2, typeID: 672, quantity: 1, singleton: true },
    { itemID: 3, typeID: 34, quantity: 10, singleton: false },
    { itemID: 4, typeID: 3468, quantity: 1, singleton: true, volume: 180 },
  ];
  assert.deepEqual(rows.map(r => inventoryUnitVolume(r, volumes)), [500, 5000, 0.01, 180]);
  assert.equal(inventoryUnitVolume(rows[0]!, {}), null);
  assert.equal(inventoryVolume(visibleSelection(rows, [1, 2]), volumes), 6000);
  const drag = inventoryWindowDrag(), data = transfer();
  drag.start(data, "cargo", { kind: "cargo" }, rows);
  assert.equal(inventoryVolume(drag.preview(data)!.stacks, volumes), 6180.1);
  assert.ok(data.types.every(t => !data.getData(t)?.includes("volume") && !data.getData(t)?.includes("singleton")));
});

test("canceling a cargo drag or starting a HUD drag clears every window's preview and the pending transfer", () => {
  const root = new EventTarget(), drag = inventoryWindowDrag(), data = transfer();
  let bay = 0, tree = 0;
  const endBay = drag.listen(root, () => bay++);
  const endTree = drag.listen(root, () => tree++);
  drag.start(data, "cargo", { kind: "cargo" }, cargoRows);
  assert.deepEqual(drag.preview(data)?.ids, [11, 10]);
  const slot = transfer();
  slot.setData("application/x-companion-hud-slot", "27");
  assert.equal(drag.preview(slot), null);
  root.dispatchEvent(new Event("dragend"));
  assert.equal(drag.take(data), null);
  assert.deepEqual([bay, tree], [1, 1]);

  // The source of the last drag can disappear on a refit before dragend.
  drag.start(data, "cargo", { kind: "cargo" }, cargoRows);
  root.dispatchEvent(new Event("dragstart"));
  assert.equal(drag.preview(data), null);
  endBay();
  endTree();
  root.dispatchEvent(new Event("dragend"));
  assert.deepEqual([bay, tree], [2, 2]);
});

test("a window accepts its actual inventory selection and origin only once, in display order", () => {
  const drag = inventoryWindowDrag(), data = transfer();
  const start = () => drag.start(data, "cargo", { kind: "cargo" }, cargoRows);
  start();
  assert.deepEqual(drag.take(data)?.ids, [11, 10]);
  assert.equal(drag.take(data), null);
  start();
  data.setData(INV_ITEMS_DRAG_TYPE, "[]");
  assert.equal(drag.take(data), null);
  start();
  data.setData(INV_FROM_DRAG_TYPE, '{"kind":"hangar"}');
  assert.equal(drag.take(data), null);
  start();
  assert.equal(drag.take(null), null);
  assert.equal(drag.take(data), null);
});

test("fitting or filtering an item drops it from the selection, including when it returns", () => {
  const both = visibleSelection(cargoRows, [10, 11]);
  assert.deepEqual(both.map(i => i.itemID), [11, 10]);
  const kept = visibleSelection(cargoRows.slice(1), both.map(i => i.itemID));
  assert.deepEqual(kept.map(i => i.itemID), [10]);
  assert.deepEqual(visibleSelection(cargoRows, kept.map(i => i.itemID)), kept);
  assert.deepEqual(visibleSelection(cargoRows, []), []);
});

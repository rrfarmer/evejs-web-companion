import { test } from "node:test";
import assert from "node:assert/strict";
import { inventoryControls, inventoryTree } from "../ui/inventoryWindowSettings.ts";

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

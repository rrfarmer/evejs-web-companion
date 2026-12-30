import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createClientStore } from "../store/clientStore.ts";
import type { InventoryItemRow, InventoryState } from "../store/types.ts";
import { rackInventoryDrop } from "../bridge/rackCharges.ts";
import { dropOnShipCargo } from "./cargoDrop.ts";

const fuel = { kind: "shipBay", bay: "fuel" };
const depot = { kind: "container", itemID: 900 };
const cargo = { kind: "cargo" };
const ozone: InventoryItemRow = { itemID: 101, typeID: 16273, quantity: 250, singleton: false,
  categoryID: 4, groupID: 423, flagID: 133 };
const single = { ...ozone, itemID: 102, quantity: 1 };

function setup() {
  let live: InventoryState | null = { ...createClientStore().inventory.get(), activeShipID: 88,
    openShip: { itemID: 88, typeID: 22428, loaded: true, error: null, bays: [
      { key: "fuel", label: "Fuel Bay", capacity: null, present: true, items: [ozone, single], error: null },
    ] },
    container: { ...depot, typeID: 33474, rows: [{ ...ozone, flagID: 5 }], capacity: null, error: null },
  };
  const log: unknown[] = [];
  const actions: Parameters<typeof dropOnShipCargo>[0] = {
    async loadInventory() { log.push("inventory"); },
    async openShipBays(id) { log.push(["bays", id]); },
    async askMoveQuantity(...args) { log.push(["ask", ...args]); return 7; },
    async transferItems(...args) { log.push(["move", ...args]); },
    async loadMiningHolds() { log.push("holds"); },
  };
  return { log, actions, clear: () => { live = null; },
    change: (fields: Partial<InventoryState>) => { if (live) live = { ...live, ...fields }; },
    drop: (from: unknown = fuel, items: unknown = [ozone], shift = true) =>
      dropOnShipCargo(actions, 88, () => live, JSON.stringify(items), JSON.stringify(from), shift) };
}

test("a Shift-drop on the HUD asks about one stack and moves the chosen quantity into cargo", async () => {
  const { log, drop } = setup();
  await drop();
  assert.deepEqual(log, ["inventory", ["bays", 88], ["ask", 101, fuel, cargo], ["move", [101], fuel, cargo, 7], "holds"]);
});

test("ordinary drops move the selection and never ask for a quantity on one unit or multiple stacks", async () => {
  for (const rows of [[single], [ozone, single], [ozone]]) {
    const { log, drop } = setup();
    await drop(fuel, rows, rows[0] === single || rows.length > 1);
    assert.deepEqual(log, ["inventory", ["bays", 88], ["move", rows.map(r => r.itemID), fuel, cargo, null], "holds"]);
  }
});

test("a shared bay drop uses the open fleet binding and retires if the service or host changes", async () => {
  const sharedBay = { kind: "fleet", pilotID: 11, shipID: 88, destinationID: 900,
    destinationTypeID: 28606, systemID: 30000142, ownerID: 12 } as const;
  const container = { itemID: 900, typeID: 28606, rows: [{ ...ozone, flagID: 155 }], capacity: null, error: null, sharedBay };
  for (const reason of ["stable", "owner", "service", "closed", "maintenance"]) {
    const { log, change, actions, drop } = setup();
    change({ container: reason === "maintenance" ? { ...container, sharedBay: { ...sharedBay, kind: "ship" } } : container });
    actions.askMoveQuantity = async (id, source) => {
      assert.equal(id, 101);
      assert.deepEqual(source, { ...depot, sharedBay });
      log.push("ask");
      if (reason === "closed") change({ container: null });
      else change({ container: { ...container, sharedBay: { ...sharedBay,
        ownerID: reason === "owner" ? 13 : 12, kind: reason === "service" ? "ship" : "fleet" } } });
      return 7;
    };
    await drop({ ...depot, sharedBay: { ...sharedBay, ownerID: 14 } });
    assert.deepEqual(log, reason === "stable"
      ? ["inventory", "ask", ["move", [101], { ...depot, sharedBay }, cargo, 7], "holds"]
      : reason === "maintenance" ? [] : ["inventory", "ask"], reason);
  }
});

test("a depot supplies cargo but cannot be a rack charge source", async () => {
  const { log, drop } = setup();
  assert.equal(rackInventoryDrop(JSON.stringify([ozone]), JSON.stringify(depot)), null);
  await drop(depot);
  assert.deepEqual(log, ["inventory", ["ask", 101, depot, cargo], ["move", [101], depot, cargo, 7], "holds"]);
});

test("cancel, a new ship, a closed source, missing stock and a changed session all retire a pending drop", async () => {
  for (const reason of ["cancel", "hull", "container", "stock", "shrank", "none", "session"]) {
    const { log, actions, change, clear, drop } = setup();
    actions.askMoveQuantity = async () => {
      log.push("ask");
      if (reason === "hull") change({ activeShipID: 89 });
      if (reason === "container") change({ container: null });
      if (reason === "stock") change({ openShip: null });
      if (reason === "shrank") change({ container: { itemID: 900, typeID: 33474, error: null, capacity: null, rows: [
        { ...ozone, flagID: 5, quantity: 6 },
      ] } });
      if (reason === "none") return 0;
      if (reason === "session") clear();
      return reason === "cancel" ? null : 7;
    };
    await drop(reason === "container" || reason === "shrank" ? depot : fuel);
    assert.equal(log.at(-1), "ask", reason);
  }
});

test("unrelated payloads, other ships, same-hold drops and stale item identities are ignored", async () => {
  const { log, drop } = setup();
  for (const source of [null, cargo, { kind: "shipBay", bay: "cargo" }, { kind: "hangar" },
    { kind: "shipBay", bay: "missing" }, { kind: "container", itemID: -2 }]) await drop(source);
  for (const items of [[], null, [null], [ozone, ozone], [{ typeID: 9 }]]) await drop(fuel, items);
  assert.deepEqual(log, []);
  await drop({ kind: "container", itemID: 999 });
  await drop(fuel, [{ ...ozone, typeID: 99 }]);
  await drop(fuel, [ozone, { ...single, itemID: 500 }]);
  assert.deepEqual(log, ["inventory", "inventory", ["bays", 88], "inventory", ["bays", 88]]);
});

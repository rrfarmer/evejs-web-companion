import { test } from "node:test";
import assert from "node:assert/strict";
import { activeHoldCommand, holdAccess, additionalSpaceBays, treeRank } from "./activeHolds.ts";
import { CLIENT_SHORTCUTS } from "./clientShortcuts.ts";
import { BAY_FLAGS } from "../bridge/inventoryWrites.ts";
import { CARGO_HOLD, SHIP_HOLDS } from "../bridge/shipHolds.ts";

test("all 12 hold shortcuts address the same bay as the HUD tracker and inventory", () => {
  const commands = CLIENT_SHORTCUTS.filter(({ cmd }) => cmd.endsWith("OfActiveShip") ||
    cmd === "OpenShipMaintenanceOfBayActiveShip" || cmd === "OpenFrigateEscapeBay");
  assert.equal(commands.length, 12);
  for (const { cmd } of commands) {
    const hold = activeHoldCommand(cmd);
    assert.ok(hold, cmd);
    const def = [CARGO_HOLD, ...SHIP_HOLDS].find(h => h.bayKey === hold.key)!;
    assert.equal(def.flag, BAY_FLAGS[hold.key]);
    assert.equal(def.attributeID, hold.attributeID);
    assert.equal(holdAccess(hold, def.attributeID ? { [def.attributeID]: 1 } : null), "open");
  }
  assert.equal(activeHoldCommand("OpenShipHangar"), null);
  assert.equal(activeHoldCommand("toString"), null);
});

test("only missing drone and fighter bays produce the client refusal", () => {
  const drone = activeHoldCommand("OpenDroneBayOfActiveShip")!;
  assert.equal(holdAccess(drone, { 283: 0 }), "ShipHasNoDroneBay");
  assert.equal(holdAccess(drone, {}, true), "open");
  assert.equal(holdAccess(activeHoldCommand("OpenFighterBayOfActiveShip")!, {}, true), "ShipHasNoFighterBay");
  assert.equal(holdAccess(activeHoldCommand("OpenFrigateEscapeBay")!, { 3020: null }), "unavailable");
  assert.equal(holdAccess(activeHoldCommand("OpenCargoHoldOfActiveShip")!, null), "open");
});

test("extra bay reads in space skip the cargo, drone and mining feeds", () => {
  const attributes = { 3020: 1, 283: 50, 1556: 100, 2055: 400, 907: 0 };
  assert.deepEqual(additionalSpaceBays(attributes, null).sort(), ["fighter", "frigateEscape"]);
  assert.deepEqual(additionalSpaceBays(attributes, "fighter"), ["fighter"]);
  assert.deepEqual(additionalSpaceBays(null, "frigateEscape"), ["frigateEscape"]);
  assert.deepEqual(additionalSpaceBays(attributes, "itemHangar"), []);
  assert.deepEqual(additionalSpaceBays(attributes, "ore"), []);
  assert.deepEqual(additionalSpaceBays(attributes, "cargo").sort(), ["fighter", "frigateEscape"]);
});

test("ship children place the escape bay between maintenance and fleet regardless of item order", () => {
  const keys = ["fleet", "frigateEscape", "fuel", "shipMaintenance", "drone", "fighter", "cargo"];
  assert.deepEqual(keys.sort((a, b) => treeRank(a) - treeRank(b)),
    ["cargo", "drone", "fighter", "shipMaintenance", "frigateEscape", "fleet", "fuel"]);
});

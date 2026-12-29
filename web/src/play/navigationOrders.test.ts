import assert from "node:assert/strict";
import test from "node:test";
import { navigationOrders } from "./navigationOrders.ts";

test("a gunner can lock and inspect targets without issuing ship or fighter orders", () => {
  const orders = navigationOrders(true, false);
  assert.equal(orders.ship, false);
  assert.equal(orders.maneuver, false);
  for (const command of ["CmdApproachItem", "CmdOrbitItem", "CmdKeepItemAtRange", "CmdAlignToItem", "CmdWarpToItem", "CmdDockOrJumpOrActivateGate"] as const)
    assert.equal(orders.allows(command), false, command);
  for (const command of ["CmdLockTargetItem", "CmdUnlockTargetItem", "CmdToggleLookAtItem", "CmdShowItemInfo", "CmdSendBroadcast_AlignToItemID"] as const)
    assert.equal(orders.allows(command), true, command);
});

test("deployed squadrons can maneuver from a structure without giving it warp, dock or gate orders", () => {
  const orders = navigationOrders(true, true);
  assert.equal(orders.maneuver, true);
  for (const command of ["CmdApproachItem", "CmdKeepItemAtRange", "CmdOrbitItem"] as const)
    assert.equal(orders.allows(command), true, command);
  for (const command of ["CmdWarpToItem", "CmdAlignToItem", "CmdOpenSelectedCargoContainer", "CmdDockOrJumpOrActivateGate"] as const)
    assert.equal(orders.allows(command), false, command);
});

test("a pilot can still navigate the ship with or without fighters", () => {
  for (const selected of [false, true]) {
    const orders = navigationOrders(false, selected);
    assert.ok(orders.maneuver && orders.ship);
    assert.ok(orders.allows("CmdApproachItem") && orders.allows("CmdWarpToItem") && orders.allows("CmdDockOrJumpOrActivateGate"));
  }
});

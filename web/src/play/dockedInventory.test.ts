import test from "node:test";
import assert from "node:assert/strict";
import { deliveryAccess, dockedInventoryCommand } from "./dockedInventory.ts";

test("docked shortcuts name separate inventory views and never fall through to cargo", () => {
  for (const [command, key] of Object.entries({
    OpenHangarFloor: "itemHangar", OpenShipHangar: "shipHangar", OpenCorpHangar: "corpHangar",
    OpenCorporationItemDeliveries: "capsuleerDeliveries", OpenCorpDeliveries: "corpDeliveries",
  })) assert.equal(dockedInventoryCommand(command)?.key, key);
  assert.equal(dockedInventoryCommand("OpenCargoHoldOfActiveShip"), null);
  assert.equal(dockedInventoryCommand("toString"), null);
});

test("delivery access uses complete role masks, including combinations above number precision", () => {
  for (const role of [undefined, null, "", "0", "false", "-1", "2", "0x100"]) {
    assert.deepEqual(deliveryAccess(role), { corpDeliveries: false, capsuleerDeliveries: false });
  }
  for (const role of [256n, 4503599627370496n, 18014398509481984n]) {
    assert.deepEqual(deliveryAccess(String(role)), { corpDeliveries: true, capsuleerDeliveries: false });
    for (const manager of [1n, 1152921504606846976n]) {
      assert.deepEqual(deliveryAccess(String(role | manager)), { corpDeliveries: true, capsuleerDeliveries: true });
    }
  }
});

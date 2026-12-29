import assert from "node:assert/strict";
import { test } from "node:test";
import { offersResculpt } from "../bridge/resculpt.ts";

test("the certificate action uses current personal custody for both certificate types", () => {
  const pilot = 140000001;
  for (const typeID of [34132, 89956]) {
    const item = { typeID, ownerID: pilot, quantity: 2 };
    for (const bay of ["itemHangar", "cargo"]) {
      assert.equal(offersResculpt(item, pilot, true, bay), true);
      assert.equal(offersResculpt(item, pilot, false, bay), false);
      assert.equal(offersResculpt(item, pilot + 1, true, bay), false);
      assert.equal(offersResculpt({ ...item, typeID: 34 }, pilot, true, bay), false);
      assert.equal(offersResculpt({ ...item, quantity: 0 }, pilot, true, bay), false);
      assert.equal(offersResculpt({ ...item, ownerID: undefined }, undefined, true, bay), false);
    }
    for (const bay of ["corpDeliveries", "fleet", "hship:123", "deliveries", "container", "ore"]) {
      assert.equal(offersResculpt(item, pilot, true, bay), false);
    }
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { availableShipContracts, maxContractShips, readContractShipCounts, shipContractRefusal } from "./contractShips.ts";

test("the batch option uses the default only when no valid limit was supplied", () => {
  for (const value of [undefined, null, "n/a", 4.5]) assert.equal(maxContractShips(value), 30);
  assert.equal(maxContractShips("0"), 0);
  assert.equal(maxContractShips(" 7 "), 7);
  assert.equal(maxContractShips(4), 4);
  assert.equal(maxContractShips(-3), 0);
  assert.equal(availableShipContracts(30, { n: 37, max: 41 }), 4);
  assert.equal(availableShipContracts(30, { n: 55, max: 500 }), 30);
  assert.equal(availableShipContracts(30, { n: 5, max: 1 }), 0);
});

test("only eligible assembled ships within the slot limit can form a batch", () => {
  const ship = { itemID: 11, categoryID: 6, groupID: 25, singleton: 1 };
  assert.equal(shipContractRefusal([], 3, 99), "ConMultiContractSelectShip");
  assert.equal(shipContractRefusal([ship], 0, 99), "ConMultiContractExceedAvailable");
  assert.equal(shipContractRefusal([ship], 1, 11), "ConCannotTradeCurrentShip");
  assert.equal(shipContractRefusal([{ ...ship, groupID: 29 }], 1, 99), "ConIllegalType");
  assert.equal(shipContractRefusal([{ ...ship, categoryID: 7 }], 1, 99), "ConMultiContractNotShip");
  assert.equal(shipContractRefusal([{ ...ship, singleton: 0 }], 1, 99), "ConMultiContractNotShip");
  assert.equal(shipContractRefusal([ship, { ...ship, itemID: 12 }], 2, 99), null);
});

test("container preview sends one list and preserves explicit zero counts in either inventory", async () => {
  for (const division of [undefined, 116]) {
    const result = await readContractShipCounts(async (service, method, args) => {
      assert.equal(service + "." + method, "contractProxy.GetNumItemsInContainers");
      assert.deepEqual(args, [60008494, { type: "list", items: [11, 12] }, division !== undefined, division ?? 4]);
      return { type: "dict", entries: [
        [{ type: "long", value: "12" }, 0], [11, { type: "long", value: "2" }], [999, 33],
      ] };
    }, 60008494, [11, 12, 11], division);
    assert.equal(result.get(11), 2);
    assert.equal(result.get(12), 0);
    assert.equal(result.size, 2);
  }
});

test("partial and invalid ship previews require a fresh selection", async () => {
  for (const count of [-1, 2.5, null]) {
    await assert.rejects(readContractShipCounts(async () => ({ type: "dict", entries: [[11, 1], [12, count]] }),
      60008494, [11, 12]), /no longer available/);
  }
  await assert.rejects(readContractShipCounts(async () => ({ type: "dict", entries: [[11, 1]] }),
    60008494, [11, 12]), /no longer available/);
});

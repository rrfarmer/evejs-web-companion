import assert from "node:assert/strict";
import test from "node:test";
import { canListContractDeliveries, contractLimit, inContractDivision, managesContracts } from "./contractOffice.ts";

test("contract management and delivery visibility use independent corporation role bits", () => {
  const manager = 72057594037927936n;
  assert.ok(managesContracts(98000001, String(manager)));
  assert.ok(!canListContractDeliveries(String(manager)));
  for (const role of [256n, 4503599627370496n, 18014398509481984n]) {
    assert.ok(canListContractDeliveries(String(role)));
    assert.ok(!managesContracts(98000001, String(role)));
  }
  assert.ok(!managesContracts(1000086, String(manager)));
  for (const role of [null, "", "unknown", "-1"]) {
    assert.ok(!managesContracts(98000001, role));
    assert.ok(!canListContractDeliveries(role));
  }
});

test("only the first office division shares its flag with the default hangar", () => {
  for (const flag of [4, 115, 116, 117, 118, 119, 120, 121, 62]) {
    for (const selected of [4, 115, 116, 117, 118, 119, 120, 121, 62]) {
      assert.equal(inContractDivision(flag, selected),
        (flag === 4 ? 115 : flag) === (selected === 4 ? 115 : selected));
    }
  }
});

test("corporate and personal limits use separate skills and outstanding counts", () => {
  const counts = { myCharTotal: 4, nonCorpForMyChar: 3, myCorpTotal: 17, nonCorpForMyCorp: 11 };
  const level = (id: number) => id === 25233 ? 2 : id === 25235 ? 5 : id === 73912 ? 1 : 0;
  assert.deepEqual(contractLimit(counts, true, false, level), { n: 11, max: 30 });
  assert.deepEqual(contractLimit(counts, false, false, level), { n: 3, max: 25 });
  assert.deepEqual(contractLimit(counts, true, true, level), { n: 17, max: 500 });
  assert.deepEqual(contractLimit(counts, false, true, level), { n: 4, max: 500 });
  assert.equal(contractLimit(counts, true, false, () => 0).max, 10);
  assert.equal(contractLimit(counts, true, false, () => 5).max, 60);
});

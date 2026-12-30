import test from "node:test";
import assert from "node:assert/strict";
import { canBoardFlex, decodeFlexSite } from "./flex.ts";

test("the four FLEX hulls need an online structure within boarding distance", () => {
  for (const type of [35841, 35840, 37534, 81826]) {
    for (const state of [null, undefined, 0, 1, 2, 115, 116]) assert.equal(canBoardFlex(type, state, 0), false);
    for (const state of [110, 113, 102n, { type: "long", value: "111" }]) {
      assert.equal(canBoardFlex(type, state, 6550), true);
      assert.equal(canBoardFlex(type, state, 6550.1), false);
    }
  }
  assert.equal(canBoardFlex(35835, 110, 50), false);
  assert.equal(canBoardFlex(null, 110, 0), false);
  assert.equal(canBoardFlex(81826, 110, NaN), false);
});

test("only a live, matching FLEX structure can supply the boarding details", () => {
  const row = (more: Record<string, unknown> = {}) => ({
    type: "object", name: "utillib.KeyVal", args: { type: "dict", entries: Object.entries({
      structureID: { type: "long", value: "1990026399" }, itemName: { type: "wstring", value: "Workshop" }, ownerID: 98000001,
      typeID: 81826, solarSystemID: 30002249, inSpace: 1, ...more,
    }) },
  });
  assert.deepEqual(decodeFlexSite(row(), 1990026399), {
    id: 1990026399, typeID: 81826, name: "Workshop", ownerID: 98000001, solarSystemID: 30002249,
  });
  for (const info of [row({ structureID: 3 }), row({ inSpace: 0 }), row({ typeID: 35835 }), row({ ownerID: null }), null]) {
    assert.equal(decodeFlexSite(info, 1990026399), null);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { hudHorizontalOffset } from "./legacyHudPosition.ts";

const left = { left: 48, right: 0 };
const right = { left: 0, right: 64 };

test("the round HUD leaves room for the Neocom, rack and optional carrier controls", () => {
  assert.equal(hudHorizontalOffset(0, 1440, left, false), 0);
  assert.equal(hudHorizontalOffset(-999, 1440, left, false), -492);
  assert.equal(hudHorizontalOffset(-999, 1440, right, true), -540);
  assert.equal(hudHorizontalOffset(999, 1440, left, false), 189);
  assert.equal(hudHorizontalOffset(999, 1440, left, true), 164);
  assert.equal(hudHorizontalOffset(999, 1440, right, true), 100);
});

test("only dragging snaps to the center and only when reachable", () => {
  for (const delta of [-9, -8, -2, 0, 8, 9]) {
    assert.equal(hudHorizontalOffset(delta, 1440, left, true), delta);
    assert.equal(hudHorizontalOffset(delta, 1440, left, true, true), Math.abs(delta) <= 8 ? 0 : delta);
  }
  assert.equal(hudHorizontalOffset(10, 1100, left, true, true), -6);
  assert.equal(hudHorizontalOffset(NaN, 1440, right, false), 0);
});

test("a compact desktop still has a reachable capacitor when the whole rack cannot fit", () => {
  assert.equal(hudHorizontalOffset(500, 692, left, true), 228 - 346);
  assert.equal(hudHorizontalOffset(-500, 692, left, true), 228 - 346);
  assert.equal(hudHorizontalOffset(0, 352, left, true), 24);
});

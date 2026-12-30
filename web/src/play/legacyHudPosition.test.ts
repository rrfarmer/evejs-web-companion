import test from "node:test";
import assert from "node:assert/strict";
import { hudHorizontalOffset, legacyCaptionWidth } from "./legacyHudPosition.ts";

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

test("the flight caption stays centered and clear of either Neocom at all drag stops", () => {
  for (const sides of [left, right]) {
    for (const width of [352, 692, 900, 1440, 2560]) {
      for (const desired of [-2000, 0, 2000]) {
        const x = width / 2 + hudHorizontalOffset(desired, width, sides, false);
        const size = legacyCaptionWidth(width, x, sides);
        assert.ok(size <= 800 && size >= 250);
        assert.ok(x - size / 2 >= sides.left + 12);
        assert.ok(x + size / 2 <= width - sides.right - 12);
      }
    }
  }
  assert.equal(legacyCaptionWidth(1440, 720, left), 800);
  assert.equal(legacyCaptionWidth(1440, 228, left), 336);
});

import assert from "node:assert/strict";
import test from "node:test";
import { pointerCaption } from "./pointerCaption.ts";

test("the module caption clears the dial and fits above or below the rack on either HUD edge", () => {
  const rack = { left: 798, right: 1310, top: 723, bottom: 875 };
  assert.deepEqual(pointerCaption(rack, 148, 24, 1440, 900), { left: 1162, top: 697 });
  assert.deepEqual(pointerCaption({ ...rack, top: 23, bottom: 175 }, 148, 24, 1440, 900), { left: 1162, top: 177 });
});

test("small controls prefer their side, clear the bottom edge and keep long labels visible", () => {
  assert.deepEqual(pointerCaption({ left: 689, top: 769, right: 749, bottom: 829 }, 130, 24, 1440, 900), { left: 751, top: 769 });
  assert.deepEqual(pointerCaption({ left: 874, top: 541, right: 886, bottom: 553 }, 200, 28, 900, 560), { left: 672, top: 530 });
  for (const left of [-300, 5, 237, 412, 801]) {
    for (const top of [-31, 2, 150, 445, 559]) {
      const pos = pointerCaption({ left, top, right: left + 512, bottom: top + 152 }, 330, 54, 900, 560);
      assert.ok(pos.left >= 2 && pos.left + 330 <= 898);
      assert.ok(pos.top >= 2 && pos.top + 54 <= 558);
    }
  }
});

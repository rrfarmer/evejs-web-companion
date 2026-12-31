import test from "node:test";
import assert from "node:assert/strict";
import { clearEffectTimers } from "./legacyTooltipPosition.ts";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
type Rect = ReturnType<typeof box>;
const screen = { width: 1440, height: 900 };
const intersects = (a: Rect, b: Rect) => a.left < b.left + b.width && b.left < a.left + a.width &&
  a.top < b.top + b.height && b.top < a.top + a.height;

test("two active countdowns stay visible above and below the gun, launcher and capacitor", () => {
  for (const top of [false, true]) {
    const bar = box(672, top ? 200 : 656, 96, 44);
    for (const [owner, panel] of [
      [box(793, top ? 23 : 723, 64, 64), box(670, top ? 96 : 438, 310, 276)],
      [box(844, top ? 23 : 723, 64, 64), box(740, top ? 96 : 494, 272, 220)],
      [box(639, top ? 20 : 720, 160, 160), box(616, top ? 189 : 663, 206, 48)],
    ] as const) {
      assert.ok(intersects(bar, panel));
      const move = clearEffectTimers(panel, owner, bar, screen);
      assert.ok(move && move.pointerLeft !== undefined);
      assert.equal(move.top, panel.top);
      assert.equal(intersects(bar, { ...panel, ...move }), false);
      const aim = move.left + move.pointerLeft + 12;
      assert.ok(aim >= owner.left && aim <= owner.left + owner.width);
      if (owner.width === 64) assert.equal(aim, owner.left + 32);
    }
  }
});

test("existing side placement in a short window and an empty effect bar leave the panel untouched", () => {
  const owner = box(342, 223, 64, 64);
  const panel = box(415, 117, 310, 276);
  assert.equal(clearEffectTimers(panel, owner, box(221, 156, 96, 44), { width: 800, height: 400 }), null);
  assert.equal(clearEffectTimers(panel, owner, box(480, 200, 0, 44), screen), null);
  assert.equal(clearEffectTimers(panel, owner, box(480, 200, 48, 0), screen), null);
});

test("a side pointer can move down while still pointing to its slot", () => {
  const panel = box(415, 117, 310, 276);
  const bar = box(149, 156, 288, 44);
  const owner = box(342, 223, 64, 64);
  const move = clearEffectTimers(panel, owner, bar, { width: 800, height: 500 });
  assert.ok(move && move.pointerTop !== undefined);
  assert.equal(move.left, 415);
  assert.equal(move.top + move.pointerTop + 12, 255);
  assert.equal(intersects({ ...panel, ...move }, bar), false);
});

test("a row wider than the gauge leaves clearance for the entire pointer sprite", () => {
  const bottom = clearEffectTimers(box(616, 663, 206, 48), box(639, 720, 160, 160), box(528, 656, 384, 44), screen);
  assert.deepEqual(bottom, { left: 616, top: 592 });
  const top = clearEffectTimers(box(616, 189, 206, 48), box(639, 20, 160, 160), box(528, 200, 384, 44), screen);
  assert.deepEqual(top, { left: 616, top: 260 });
});

test("a crowded viewport never trades a visible tooltip for an offscreen one", () => {
  const owner = box(188, 220, 160, 160);
  const panel = box(98, 61, 340, 150);
  const bar = box(76, 156, 384, 44);
  assert.equal(clearEffectTimers(panel, owner, bar, { width: 800, height: 400 }), null);
});

test("long rows can use a side pointer even if a tooltip fits below the slot", () => {
  const owner = box(342, 23, 64, 64);
  const panel = box(219, 96, 310, 276);
  for (let count = 5; count <= 9; count++) {
    const bar = box(269 - 24 * count, 200, 48 * count, 44);
    const move = clearEffectTimers(panel, owner, bar, { width: 800, height: 400 });
    assert.ok(move?.side === "LEFT_2" && move.pointerTop !== undefined);
    assert.equal(move.top + move.pointerTop + 12, 55);
    assert.ok(move.left + panel.width <= 800);
    assert.equal(intersects(bar, { ...panel, ...move }), false);
    assert.equal(intersects(owner, { ...panel, ...move }), false);
  }
});

test("a slot on the right can move its panel to the left of the icons", () => {
  const owner = box(460, 23, 64, 64);
  const panel = box(337, 96, 310, 276);
  const bar = box(398, 200, 240, 44);
  const move = clearEffectTimers(panel, owner, bar, { width: 800, height: 400 });
  assert.equal(move?.side, "RIGHT_2");
  assert.equal(intersects(bar, { ...panel, ...move }), false);
});

test("the four measured flight desktops clear one through nine effects at both HUD edges", () => {
  // Bounds from the Rupture flight. The small desktop moves the whole HUD
  // left and starts with a side pointer when the gun panel is too tall.
  for (const [width, height, center] of [[1440, 900, 720], [900, 560, 369], [800, 400, 269], [900, 350, 369]] as const) {
    for (const top of [false, true]) {
      const gauge = box(center - 81, top ? 20 : height - 180, 160, 160);
      const panels = [
        [gauge, box(center - 104, top ? 189 : height - 237, 206, 48)],
        [gauge, box(center - 102, top ? 189 : height - 307, 202, 118)],
      ] as const;
      const pairs: [Rect, Rect][] = panels.map(([owner, panel]) => [owner, panel]);
      for (const [offset, w, h] of [[73, 310, 276], [124, 272, 220]] as const) {
        const slot = box(center + offset, top ? 23 : height - 177, 64, 64);
        const y = top ? 96 : height - 186 - h;
        pairs.push([slot, y < 0 || y + h > height
          ? box(slot.left + 73, top ? 43 : height - 145 - h / 2, w, h)
          : box(slot.left + 32 - w / 2, y, w, h)]);
      }
      for (const [owner, panel] of pairs) for (let count = 1; count <= 9; count++) {
        const bar = box(center - count * 24, top ? 200 : height - 244, count * 48, 44);
        const result = { ...panel, ...clearEffectTimers(panel, owner, bar, { width, height }) };
        const context = JSON.stringify({ width, height, top, count, panel });
        assert.ok(!intersects(bar, result) && !intersects(owner, result), context);
        assert.ok(result.left >= 0 && result.top >= 0 && result.left + panel.width <= width &&
          result.top + panel.height <= height, context);
      }
    }
  }
});

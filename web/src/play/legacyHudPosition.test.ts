import test from "node:test";
import assert from "node:assert/strict";
import { hudHorizontalOffset, legacyCaptionWidth, LegacyHudPosition } from "./legacyHudPosition.ts";

const left = { left: 48, right: 0 };
const right = { left: 0, right: 64 };

test("the eight-pixel capture zone moves with the center and never crosses a rack limit", () => {
  for (const delta of [-9, -8, 0, 8, 9]) {
    const center = -222;
    assert.equal(hudHorizontalOffset(center + delta, 1440, left, true, true, center),
      Math.abs(delta) <= 8 ? center : center + delta);
  }
  assert.equal(hudHorizontalOffset(5, 1440, left, true, true, -222), 5);
  assert.equal(hudHorizontalOffset(170, 1440, left, true, true, 170), 164);
});

test("pilots keep separate drag adjustments relative to the camera through resizing and temporary clamps", t => {
  const saved = new Map<string, string>();
  let width = 1440;
  for (const [key, get] of Object.entries({
    innerWidth: () => width,
    localStorage: () => ({
      getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v),
    }),
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, get });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const position = new LegacyHudPosition();
  const cap = Object.assign(new EventTarget(), { setPointerCapture() {} });
  const drag = (distance: number, cancel = false) => {
    for (const type of ["pointerdown", "pointermove", cancel ? "pointercancel" : "pointerup"]) {
      cap.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, isPrimary: true, clientX: type === "pointerdown" ? 300 : 300 + distance }));
    }
  };
  t.after(position.bind({ style: {} } as HTMLElement, cap as unknown as HTMLElement, () => assert.fail("unexpected click")));
  position.setPilot(1);
  position.resize(left, -25);
  assert.equal(position.offset.get(), -180);
  drag(48);
  assert.equal(position.offset.get(), -132);
  assert.deepEqual([...saved.values()], ["48"]);
  position.resize(left, 90);
  assert.equal(position.offset.get(), 189);
  position.carrier(true);
  assert.equal(position.offset.get(), 164);
  width = 1600;
  position.resize(left, -25);
  assert.equal(position.offset.get(), -152);
  position.setPilot(2);
  assert.equal(position.offset.get(), -200);
  drag(-34);
  drag(80, true);
  assert.equal(position.offset.get(), -234);
  position.setPilot(1);
  assert.equal(position.offset.get(), -152);
  drag(-42);
  assert.equal(position.offset.get(), -200);
  assert.deepEqual([...saved.values()], ["0", "-34"]);
  position.resize(left, 0);
  assert.equal(position.offset.get(), 0);
  position.setPilot(2);
  assert.equal(position.offset.get(), -34);
});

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

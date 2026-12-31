import assert from "node:assert/strict";
import test from "node:test";
import { effectCounterMask, effectIconColor, effectSlotMotion, nearestEffectSource } from "./legacyEffects.ts";

const body = (itemID: number, x: number, radius: number) => ({ itemID, position: { x, y: 0, z: 0 }, radius });
const ship = body(1, 0, 143);
const ships = [body(2, 4000, 250), body(3, 4100, 400), body(4, 2000, 110)];
const ids = [2, 3];
const none = new Set<number>();

test("an effect command measures hull separation and ignores closer ships outside the slot", () => {
  assert.equal(nearestEffectSource("CmdOrbitItem", ids, ship, ships, none, none), 3);
  assert.equal(nearestEffectSource("CmdOrbitItem", [8, 3, 3], ship, ships, none, none), 3);
  assert.equal(nearestEffectSource("CmdOrbitItem", [8], ship, ships, none, none), null);
  assert.equal(nearestEffectSource("CmdOrbitItem", ids, ship, [body(2, NaN, 44), ships[1]!], none, none), 3);
});

test("equal surface distances use the lower ID regardless of grid order or the menu's pilot names", () => {
  const pair = [body(8, -2700, 200), body(6, 2650, 150)];
  for (const grid of [pair, [...pair].reverse()]) {
    for (const sources of [[6, 8], [8, 6]]) {
      assert.equal(nearestEffectSource("CmdLockTargetItem", sources, ship, grid, none, none), 6);
    }
  }
});

test("a repeated lock skips targeted and acquiring sources while unlock can still act on them", () => {
  const locked = new Set([3]);
  const acquiring = new Map([[2, 10]]);
  assert.equal(nearestEffectSource("CmdLockTargetItem", ids, ship, ships, locked, none), 2);
  assert.equal(nearestEffectSource("CmdLockTargetItem", ids, ship, ships, none, locked), 2);
  assert.equal(nearestEffectSource("CmdLockTargetItem", ids, ship, ships, locked, acquiring), null);
  assert.equal(nearestEffectSource("CmdUnlockTargetItem", ids, ship, ships, locked, acquiring), 3);
});

test("legacy effect slots expand and fade together for a quarter second after initial layout", () => {
  assert.equal(effectSlotMotion(false).duration, 0);
  const motion = effectSlotMotion(true);
  assert.equal(motion.duration, 250);
  assert.equal(motion.css(0), "width: 0px; opacity: 0");
  assert.equal(motion.css(0.5), "width: 24px; opacity: 0.5");
  assert.equal(motion.css(1), "width: 48px; opacity: 1");
});

test("offensive and defensive effect icons multiply different channels and use the HUD's colour mask", () => {
  assert.deepEqual(effectIconColor("plain", 0), [1, 1, 1, 1]);
  assert.deepEqual(effectIconColor("offensive", 0), [1, .7, .7, 1]);
  assert.deepEqual(effectIconColor("defensive", 0), [.7, 1, 1, 1]);
  assert.deepEqual(effectIconColor("plain", 18), [1, 1, 1, 1]);
  assert.notDeepEqual(effectIconColor("offensive", 18), effectIconColor("offensive", 0));
  assert.notDeepEqual(effectIconColor("defensive", 18), effectIconColor("offensive", 18));
});

test("the countdown switches to both local half-rings together", async () => {
  const loaded: string[] = [];
  const size = { naturalWidth: 40, naturalHeight: 40 };
  const mask = await effectCounterMask(async path => { loaded.push(path); return size; });
  const expected = ["right", "left"].map(side => "/client-res/ui/texture/classes/shipui/ewarbar/ewarcounter" + side + ".png");
  assert.deepEqual(loaded, expected);
  assert.equal(mask, expected.map(path => `url("${path}")`).join(", "));
  assert.equal(await effectCounterMask(async path => {
    if (path === expected[1]) throw Error("not installed");
    return size;
  }), null);
  assert.equal(await effectCounterMask(async path => path === expected[0] ? { naturalWidth: 20, naturalHeight: 40 } : size), null);
});

import assert from "node:assert/strict";
import test from "node:test";
import type { Ask } from "./ask.ts";
import { pointWeapon, sameAim, sendWeaponAim, type AimContext } from "./pointWeapons.ts";

const projector = { defaultEffectID: 6513, attributes: [[2269, 1], [2429, 4], [54, 500000], [2279, 10000]] } as const;
const reaper = { defaultEffectID: 6201, attributes: [[2269, 2], [2429, 2], [54, 150000], [2263, 5000], [2430, 1]] } as const;
const none = () => null;

test("a targeted doomsday stays on ordinary activation while a projector reads the fitted range", () => {
  assert.equal(pointWeapon({ defaultEffectID: 4489, attributes: [[2430, 0]] }, none), null);
  assert.equal(pointWeapon(null, none), null);
  assert.deepEqual(pointWeapon(projector, id => id === 54 ? 450000 : null),
    { effectID: 6513, shape: "sphere", clicks: 2, range: 450000, fixed: false, radius: 10000 });
  assert.deepEqual(pointWeapon(reaper, none),
    { effectID: 6201, shape: "slice", clicks: 3, range: 150000, fixed: true, radius: 5000 });
  assert.equal(pointWeapon({ defaultEffectID: 6473, attributes: [[2269, 1], [2429, 3]] }, none)?.shape, "cone");
  assert.equal(pointWeapon({ defaultEffectID: 6472, attributes: [[2269, 1], [2429, 1]] }, none)?.shape, "cylinder");
  assert.throws(() => pointWeapon(null, id => id === 2269 ? 1 : null));
  assert.throws(() => pointWeapon(reaper, id => id === 54 ? NaN : null));
});

test("closing the seat, changing character or swapping a module invalidates an open guide", () => {
  const start: AimContext = { pilot: 123, system: 456, source: 12, module: 78, type: 27678, ready: true };
  assert.equal(sameAim(start, { ...start }), true);
  for (const change of [{ pilot: 9 }, { source: 5 }, { module: 9 }, { type: 5 }, { system: 2 }, { source: null }, { ready: false }])
    assert.equal(sameAim(start, { ...start, ...change }), false);
});

test("the rack sends only the selected point or sweep and leaves a refusal visible to the caller", async () => {
  const calls: unknown[] = [];
  const act: Ask = async (...args) => { calls.push(args); return calls.length === 1 ? 1 : null; };
  const one = pointWeapon(projector, none)!, two = pointWeapon(reaper, none)!;
  assert.equal(await sendWeaponAim(act, 73, one, { at: [1550, -200, 300] }), true);
  assert.equal(await sendWeaponAim(act, 99, two, { at: [0, 1, 2], end: [-3, 4, 5] }), false);
  await assert.rejects(sendWeaponAim(act, 99, two, { at: [0, 1, 2] }));
  await assert.rejects(sendWeaponAim(act, 99, two, { at: [0, 1, 2], end: [4, 1, Infinity] }));
  await assert.rejects(sendWeaponAim(act, 73, one, { at: [0, 1, 2], end: [3, 4, 5] }));
  await assert.rejects(sendWeaponAim(act, 73, one, { at: [NaN, 0, 2] }));
  assert.deepEqual(calls, [
    ["superWeaponMgr", "ActivateSinglePointTargetedModule", [73, 6513, [1550, -200, 300]]],
    ["superWeaponMgr", "ActivateSlashModule", [99, [0, 1, 2], [-3, 4, 5]]],
  ]);
});

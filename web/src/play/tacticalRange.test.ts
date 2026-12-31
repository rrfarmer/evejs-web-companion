import assert from "node:assert/strict";
import test from "node:test";
import { Group, LineBasicMaterial, Quaternion, Vector3 } from "three";
import { moduleRange, type ModuleRange } from "./moduleTooltip.ts";
import { ModuleRangeHover, TacticalRanges } from "./tacticalRange.ts";

const launcher = { itemID: 42, typeID: 27914, family: "high", index: 0, icon: "", active: false, online: true } as const;
const bomb = {
  groupID: 862, rangeAttributeID: null, attr: () => null,
  charge: { typeID: 27912, name: "Concussion Bomb", groupID: 90, quantity: 2 },
  chargeAttr: (id: number) => id === 37 ? 2500 : id === 281 ? 12000 : id === 99 ? 15000 : null,
};
const generator = (covert: boolean) => ({
  groupID: 658, rangeAttributeID: null, charge: null, chargeAttr: () => null,
  attr: (id: number) => id === 2455 ? 5000 : id === 1252 && covert ? 1 : null,
});
const make = () => new TacticalRanges(new Group(), new LineBasicMaterial(), 200039);
const eye = new Vector3(37500, 61200, 21700);
const forward = new Vector3(0, 0, 1);

test("bomb charges have separate flight and blast ranges, and a missing or loading charge supplies neither", () => {
  assert.deepEqual(moduleRange(bomb), { parts: [30000, 0], area: { kind: "bomb", radius: 15000 } });
  assert.deepEqual(moduleRange({ ...bomb, chargePending: true }), { parts: [0, 0] });
  assert.deepEqual(moduleRange({ ...bomb, charge: null }), { parts: [0, 0] });
  assert.deepEqual(moduleRange({ ...bomb, charge: { ...bomb.charge, groupID: 479 } }), { parts: [0, 0] });
  assert.deepEqual(moduleRange({ ...bomb, rangeAttributeID: 54, attr: id => id === 54 ? 8000 : null }), { parts: [8000, 0] });
});

test("the bomb centre follows the hull and the projected ring keeps the same distance on the plane", () => {
  const r = make();
  const range = moduleRange(bomb);
  for (const axis of [[3, 4, 0], [0, -4, 3], [0, 1, 0], [0, -1, 0], [0, 0, -1]]) {
    const d = new Vector3().fromArray(axis).normalize();
    const facing = new Quaternion().setFromUnitVectors(forward, d);
    assert.equal(r.update(39, 68750, range, facing, eye), 68750);
    assert.ok(r.area.visible && r.optimal.visible && !r.falloff.visible);
    assert.equal(r.area.scale.x, 30000);
    assert.equal(r.optimal.scale.x, 15000);
    assert.equal(r.optimal.position.y, 0);
    assert.ok(Math.abs(r.optimal.position.length() - 30039) < 0.001);
    assert.ok(r.optimalGlow.position.equals(r.optimal.position));
    assert.ok(r.area.position.distanceTo(d.clone().multiplyScalar(30039)) < 0.001);
    assert.ok(r.area.getWorldDirection(new Vector3()).dot(eye.clone().sub(r.area.position).normalize()) > 0.99999);
    assert.equal(r.arc.visible, d.y !== 0);
    if (r.arc.visible) {
      const p = r.arc.geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const point = new Vector3().fromBufferAttribute(p, i);
        assert.ok(Math.abs(point.length() - 30039) < 0.005);
        if (!i) assert.ok(point.distanceTo(r.optimal.position) < 0.005);
        if (i === p.count - 1) assert.ok(point.distanceTo(r.area.position) < 0.005);
      }
    }
  }
  r.update(39, 68750, range, undefined, eye);
  assert.ok(!r.area.visible && !r.optimal.visible && !r.arc.visible);
});

test("a cyno uses the correct beacon diameter and adds the hull radius once", () => {
  const r = make();
  r.update(39, 68750, moduleRange(bomb), new Quaternion(), eye);
  for (const covert of [true, false]) {
    const data = generator(covert);
    const range = moduleRange(data, id => {
      assert.equal(id, covert ? 28650 : 21094);
      return 250;
    });
    assert.deepEqual(range.parts, [0, 0]);
    assert.equal(r.update(39, 68750, range, undefined, eye), 68750);
    assert.equal(r.optimal.scale.x, 5539);
    assert.equal(r.area.scale.x, 11078);
    assert.ok(!r.arc.visible && r.area.visible && r.optimal.visible && !r.falloff.visible);
    assert.equal(r.area.position.length() + r.optimal.position.length(), 0);
    assert.equal(moduleRange(data, () => null).area, undefined);
  }
});

test("the same compass handles a weapon, changed lock distance, a projected area and an empty slot", () => {
  const r = make();
  const material = r.optimal.material;
  assert.equal(r.update(143, 41250, { parts: [5625, 5625] }, undefined, eye), 11250);
  assert.equal(r.targeting.scale.x, 41393);
  assert.equal(r.optimal.scale.x, 5768);
  assert.equal(r.falloff.scale.x, 11393);
  assert.ok(r.falloff.visible && r.falloffGlow.visible && !r.area.visible);
  r.update(143, 21800, moduleRange(bomb), new Quaternion(), eye);
  assert.equal(r.targeting.scale.x, 21943);
  assert.ok(!r.falloff.visible && !r.falloffGlow.visible && r.area.visible);
  r.update(143, 21800, null, undefined, eye);
  assert.ok(r.targeting.visible && !r.optimal.visible && !r.optimalGlow.visible && !r.area.visible);
  r.update(143, 0, { parts: [7500, 0] }, undefined, eye);
  assert.ok(!r.targeting.visible && r.optimal.visible && !r.falloff.visible);
  assert.equal(r.optimal.position.length(), 0);
  assert.equal(r.optimal.material, material);
});

test("brackets clear on exit, the compass clears after 500 simulation ms and a new hover replaces the preview", () => {
  const hover = new ModuleRangeHover();
  const loaded = moduleRange(bomb);
  let reading: ModuleRange = { parts: [0, 0] };
  const read = () => reading;
  hover.hover(launcher, 100);
  hover.update(101, read);
  assert.equal(hover.preview, null);
  reading = loaded;
  hover.update(105, read);
  assert.equal(hover.bracketRange, 30000);
  hover.hover(null, 110);
  assert.equal(hover.bracketRange, null);
  hover.update(609);
  assert.equal(hover.preview, loaded);
  hover.update(610);
  assert.equal(hover.preview, null);
  hover.hover(launcher, 700);
  hover.update(705, read);
  hover.hover(null, 710);
  hover.hover({ ...launcher, itemID: 43, typeID: 28646 }, 810);
  const field = moduleRange(generator(true), () => 250);
  hover.update(1211, () => field);
  assert.equal(hover.preview, field);
  assert.equal(hover.bracketRange, null);
  hover.clear();
  hover.update(1212, read);
  assert.equal(hover.preview, null);
});

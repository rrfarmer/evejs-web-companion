import assert from "node:assert/strict";
import test from "node:test";
import { BufferGeometry, Vector3 } from "three";
import { drawPointGuide, drawTacticalPaths, updateTacticalMesh } from "./tacticalPaths.ts";
import type { Track } from "./tacticalOrders.ts";

const ship = { x: 1e12, y: 0, z: -1e12 };
const actor = { x: 1e12 + 30, y: 8, z: -1e12 + 14 };
const goal = { x: 1e12 + 800, y: 0, z: -1e12 };
const vertex = (g: BufferGeometry, i: number) => new Vector3().fromBufferAttribute(g.getAttribute("position"), i);
const fighter: Track = { actor: 2, kind: "move", from: actor, to: goal };

test("point guides keep a single live buffer through plane, elevation, sweep and cancellation", () => {
  const g = new BufferGeometry(), flat = new Vector3(0, 0, 500), high = new Vector3(0, 500, 0);
  drawPointGuide(g, flat, flat, false, 0, null);
  const pos = g.getAttribute("position"), color = g.getAttribute("color"), plain = g.drawRange.count;
  assert.equal(color.getX(0), 0);
  assert.equal(color.getW(0), 0.5);
  const start = new Vector3(100, 500, 0), end = new Vector3(-100, 500, 0);
  drawPointGuide(g, flat, high, true, 20, { start, end });
  assert.equal(g.getAttribute("position"), pos);
  assert.equal(g.getAttribute("color"), color);
  assert.ok(g.drawRange.count > plain && g.drawRange.count <= pos.count);
  assert.equal(color.getX(0), 1);
  assert.deepEqual(vertex(g, 1), high);
  assert.deepEqual(vertex(g, 2), new Vector3(0, 20, 0));
  assert.deepEqual(vertex(g, 3), start);
  assert.deepEqual(vertex(g, 5), end);
  drawPointGuide(g, flat, flat, false, 0, null);
  assert.equal(g.drawRange.count, plain);
  assert.equal(g.getAttribute("position"), pos);
  g.dispose();
});

test("only the ship's movement is clipped and faded, while a fighter can reach a distant target", () => {
  const g = new BufferGeometry();
  drawTacticalPaths(g, [{ ...fighter, actor: 1, from: ship }, fighter, { ...fighter, kind: "attack" }], ship, 1, 500, 0);
  assert.equal(g.drawRange.count, 6);
  assert.deepEqual(vertex(g, 1).toArray(), [500, 0, 0]);
  assert.deepEqual(vertex(g, 2).toArray(), [30, 8, -14]);
  assert.deepEqual(vertex(g, 3).toArray(), [800, 0, 0]);
  const c = g.getAttribute("color");
  assert.equal(c.getW(1), 0);
  assert.ok(c.getW(3) > 0.29 && c.getZ(3) > 0.93);
  assert.equal(c.getX(5), 1);
  drawTacticalPaths(g, [], ship, 1, 500, 1000);
  assert.equal(g.drawRange.count, 0);
  drawTacticalPaths(g, [fighter], ship, 1, 500, 2000);
  assert.equal(g.getAttribute("color"), c);
  assert.equal(g.drawRange.count, 2);
});

test("each orbit starts at its own fighter and meets the ring around the followed body", () => {
  const g = new BufferGeometry();
  drawTacticalPaths(g, [{ ...fighter, kind: "orbit", radius: 1400 }], ship, 1, 500, 231);
  const n = g.drawRange.count, center = new Vector3(800, 0, 0);
  assert.ok(n > 12);
  assert.deepEqual(vertex(g, n - 2).toArray(), [30, 8, -14]);
  for (let i = 0; i < n; i++) {
    if (i !== n - 2) assert.ok(Math.abs(vertex(g, i).distanceTo(center) - 1400) < 0.001);
  }
});

test("pending movement animates in simulation seconds along the line from the squadron to the point", () => {
  const g = new BufferGeometry(), tracks: Track[] = [{ ...fighter, kind: "pending" }];
  const draw = (now: number) => {
    drawTacticalPaths(g, tracks, ship, 1, 500, now);
    assert.ok(g.drawRange.count > 0);
    return vertex(g, 0);
  };
  const first = draw(0);
  assert.ok(first.x > 30 && first.x < 800 && first.z < 0);
  assert.deepEqual(draw(0), first);
  assert.notDeepEqual(draw(0.05), first);
});

test("tactical quads reuse their buffers across frames, hide stale rows and grow together", () => {
  const g = new BufferGeometry();
  const draw = (n: number) => updateTacticalMesh(g, Array(n * 12).fill(n), Array(n * 8).fill(1),
    Array(n * 6).fill(0), "tint", Array(n * 16).fill(0.3));
  draw(2);
  const first = g.getAttribute("position");
  draw(0);
  assert.equal(g.drawRange.count, 0);
  draw(1);
  assert.equal(g.getAttribute("position"), first);
  assert.equal(first.getX(0), 1);
  assert.equal(g.drawRange.count, 6);
  draw(10);
  assert.notEqual(g.getAttribute("position"), first);
  assert.ok(g.getAttribute("tint").count >= 40);
  assert.equal(g.drawRange.count, 60);
});

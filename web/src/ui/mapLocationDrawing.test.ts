import test from "node:test";
import assert from "node:assert/strict";
import type { StarMapData, SystemObjectRow } from "../app/api.ts";
import { areaDrawing, systemDrawing } from "./mapLocationDrawing.ts";
import { projectMap } from "./mapBrowserConnections.ts";

const map: StarMapData = {
  systems: [
    [1, 0, 0, 0, 0, 100, 10], [2, 0, 0, 10, 0, 100, 10],
    [3, 2, 0, 2, 0, 100, 20], [4, 20, 0, 2, 0, 200, 30],
  ],
  constellations: [
    [10, 0, 0, 0, "One", 100], [20, 8, 0, 0, "Two", 100], [30, 9, 0, 1, "Three", 200],
  ],
  jumps: [[1, 2], [2, 1], [1, 3], [2, 4]],
};
test("the small constellation map fits its own stars, with smaller outside neighbors and one line per pair", () => {
  const view = areaDrawing(map, 10, false);
  assert.deepEqual(view.points.map(p => p.size), [8, 8, 4, 4]);
  assert.deepEqual(view.points.slice(0, 2).map(p => [p.x, p.y]), [[64, 112], [64, 16]]);
  assert.deepEqual(view.lines.map(l => l.color), ["#ff0000", "#0000ff", "#00b300"]);
  assert.ok(view.lines[2]!.x2 > 128, "outside links can extend beyond the clipping box");
});

test("the region header connects constellations, and the Map Browser keeps its taller title margin", () => {
  const view = areaDrawing(map, 100, true);
  assert.deepEqual(view.points.map(p => p.size), [6, 6, 3]);
  assert.deepEqual(view.lines.map(l => l.color), ["#0000ff", "#00b300"]);
  assert.equal(view.points[0]?.y, 64);
  assert.equal(projectMap([{ id: 10, x: 0, z: 0 }]).points[0]?.top, 54);
  assert.equal(areaDrawing(map, 999, true).points.length, 0);
});

test("a solar-system header shows the sun, orbits, gate offset and satellites of planets only", () => {
  function at(itemID: number, groupID: number, x: number, orbitID: number | null = null): SystemObjectRow {
    return { itemID, typeID: 1, groupID, orbitID, position: [x, 0, 0], celestialIndex: null, orbitIndex: null };
  }
  const data = [at(1, 6, 0), at(2, 7, 50, 1), at(3, 15, 50.1, 2), at(4, 10, -100), at(5, 9, 12)];
  const view = systemDrawing(data, false);
  assert.deepEqual(view.orbits, [25]);
  assert.deepEqual(view.points[0], { x: 64, y: 64, size: 8, color: "#fff" });
  assert.equal(view.points.length, 4);
  assert.equal(view.points[2]?.size, 4);
  assert.equal(view.points[2]?.color, "#ff3333");
  assert.equal(view.points[3]?.x, 121.2);
  assert.deepEqual(systemDrawing(data, true).orbits, [51]);
  assert.deepEqual(systemDrawing([], false).points, []);
});

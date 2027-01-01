import test from "node:test";
import assert from "node:assert/strict";
import { zoomOverSpace, type ZoomDirection } from "./viewZoom.ts";

function layers() {
  const calls: [string, ZoomDirection][] = [];
  const target = (name: string) => ({ zoomStep(d: ZoomDirection) { calls.push([name, d]); } });
  const views: Parameters<typeof zoomOverSpace>[1] = {
    starMap: target("star"), mapInFront: true, planet: undefined, planetOpen: false,
    activeSystemMap: target("system"), dockMap: null,
  };
  return { calls, target, views };
}

test("a pinned HUD zooms the foreground star map and never the system behind it", () => {
  const { calls, views } = layers();
  for (const direction of [-1, 1] as const) assert.equal(zoomOverSpace(direction, views), true);
  assert.deepEqual(calls, [["star", -1], ["star", 1]]);
});

test("a raised, active system map owns one notch until it loses focus", () => {
  const { calls, views } = layers();
  views.mapInFront = false;
  assert.equal(zoomOverSpace(-1, views), true);
  views.activeSystemMap = null;
  assert.equal(zoomOverSpace(1, views), true);
  views.starMap = null;
  assert.equal(zoomOverSpace(-1, views), false);
  assert.deepEqual(calls, [["system", -1], ["star", 1]]);
});

test("Planet Mode consumes commands during startup before the globe is ready", () => {
  const { calls, target, views } = layers();
  views.planetOpen = true;
  assert.equal(zoomOverSpace(-1, views), true);
  assert.deepEqual(calls, []);
  views.planet = target("planet");
  assert.equal(zoomOverSpace(1, views), true);
  assert.deepEqual(calls, [["planet", 1]]);
});

test("station map zoom still depends on an active map window", () => {
  const { calls, target, views } = layers();
  views.activeSystemMap = null;
  views.starMap = null;
  let focused = false;
  views.dockMap = { zoom(direction) { if (focused) target("dock").zoomStep(direction); return focused; } };
  assert.equal(zoomOverSpace(1, views), false);
  focused = true;
  assert.equal(zoomOverSpace(-1, views), true);
  assert.deepEqual(calls, [["dock", -1]]);
});

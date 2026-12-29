import test from "node:test";
import assert from "node:assert/strict";
import { actionPanelDefaults } from "./actionPanelDefaults.ts";
import { fighterGeometry } from "./legacyFighters.ts";

test("the selected item and Overview start on one right edge and leave the fighter buttons reachable", () => {
  const { selected, overview } = actionPanelDefaults({ width: 1440, height: 900 }, false, true);
  assert.deepEqual(selected, { left: 858, top: 16, width: 566, height: 174 });
  assert.deepEqual(overview, { left: 858, top: 190, width: 566, height: 428 });
  for (const [w, h] of [[1024, 600], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]] as const) {
    for (const top of [false, true]) {
      const tray = fighterGeometry(5, { w, h }, { top, compass: true, offset: 0 }, null);
      const panels = actionPanelDefaults({ width: w, height: h }, top, true);
      const active = panels.selected, list = panels.overview;
      assert.equal(list.left, active.left);
      assert.equal(list.top, active.top + active.height);
      assert.ok(active.top >= 16 && list.height >= 128 && list.top + list.height <= h - 16 - 32);
      if (top) assert.ok(active.top >= tray.y + tray.height * tray.scale);
      else assert.ok(list.top + list.height < tray.y);
    }
  }
});

test("roomy desktops retain the large Overview and shorter ones adapt to the ship and Neocom", () => {
  const panels = (height: number, carrier = false, right = 0) =>
    actionPanelDefaults({ width: 1920, height, right }, false, carrier);
  assert.equal(panels(899).selected.height, 138);
  assert.equal(panels(899).overview.height, 380);
  assert.equal(panels(900).selected.height, 174);
  assert.equal(panels(1080).overview.height, 682);
  assert.equal(panels(1200, true).overview.height, 690);
  assert.equal(panels(900, true).overview.height, panels(900).overview.height - 74);
  const moved = panels(1200, false, 64);
  assert.equal(moved.selected.left, 1920 - 64 - 16 - 566);
  assert.equal(moved.overview.left, moved.selected.left);
  const tiny = actionPanelDefaults({ width: 580, height: 440, left: 48 }, false, true);
  assert.equal(tiny.overview.left, 64);
  assert.equal(tiny.overview.width, 500);
  assert.equal(tiny.overview.height, 128);
});

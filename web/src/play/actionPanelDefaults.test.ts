import test from "node:test";
import assert from "node:assert/strict";
import { actionPanelDefaults, selectedItemLayout } from "./actionPanelDefaults.ts";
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

test("the narrow desktop and a shifted or growing effects row keep both ends of the buff bar reachable", () => {
  for (const [width, height, edge] of [[1024, 600, 24], [1024, 720, 5], [1440, 900, 144]] as const) {
    const desktop = { width, height };
    const above = actionPanelDefaults(desktop, true, false, edge);
    const below = actionPanelDefaults(desktop, false, false, edge);
    assert.ok(above.selected.top >= 244);
    assert.ok(below.overview.top + below.overview.height <= height - 244);
    assert.equal(above.selected.top + above.selected.height, above.overview.top);
    assert.ok(above.overview.height >= 128);
  }
  const roomy = { width: 1440, height: 900 };
  assert.equal(actionPanelDefaults(roomy, true, false).selected.top, 208);
  assert.equal(actionPanelDefaults(roomy, true, false, 138).selected.top, 208);
  assert.equal(actionPanelDefaults(roomy, true, false, 139).selected.top, 252);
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

test("selected item reserves room for all actions before it sizes the picture and portrait", () => {
  const sized = (h: number) => selectedItemLayout(562, h, 9);
  assert.deepEqual(sized(138), { small: false, gap: 4, inset: 16, bottom: 16, above: 16, icon: 64, short: false });
  assert.deepEqual(sized(102), { small: false, gap: 4, inset: 16, bottom: 14, above: 14, icon: 32, short: false });
  assert.equal(sized(129).icon, 64);
  assert.equal(sized(128).icon, 32);
  assert.equal(sized(57).icon, 32);
  assert.equal(sized(56).icon, 0);
  assert.equal(selectedItemLayout(355, 138, 9).small, true);
  assert.equal(selectedItemLayout(356, 138, 9).small, false);
  assert.equal(selectedItemLayout(269, 138, 5).small, true);
  assert.equal(selectedItemLayout(270, 138, 5).small, false);
});

test("the action row fits a resized, compact or default Selected Item window", () => {
  for (const width of [196, 200, 252, 269, 270, 320, 355, 356, 392, 562]) {
    for (const height of [56, 57, 77, 78, 88, 102, 129, 138, 180]) {
      for (const count of [5, 8, 9, 10, 11, 12]) {
        const { small, gap, inset, above, bottom, icon, short } = selectedItemLayout(width, height, count);
        const size = small ? 20 : 32;
        assert.ok(inset >= 0 && gap >= 0 && above >= 0 && bottom >= 4);
        const total = 2 * inset + count * size + (count - 1) * gap;
        if (width >= count * size) assert.ok(total <= width);
        else assert.equal(total, count * size); // the overflow row scrolls
        const top = height - (size + above + bottom);
        assert.ok(top >= 32 && top > icon);
        assert.equal(short, top < 42);
      }
    }
  }
});

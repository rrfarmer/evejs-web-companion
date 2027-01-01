import test from "node:test";
import assert from "node:assert/strict";
import { actionPanelDefaults, flightPanelDefaults, flightTargetLane, type PanelBounds, fitInfoPanels, sidePanelDefaults, selectedItemLayout } from "./actionPanelDefaults.ts";
import { fighterGeometry } from "./legacyFighters.ts";
import { hudHorizontalOffset } from "./legacyHudPosition.ts";
import { MAX_TARGET_WIDTH, TARGET_ANCHOR_GAP, targetBarOrigin, layoutTargetList, targetCorner } from "./targetBarLayout.ts";

const chatPanelDefaults = (...args: Parameters<typeof sidePanelDefaults>) => sidePanelDefaults(...args).chat;

test("the automatic chat leaves the two status timers and a scrollable system header clear on the shortest desktops", () => {
  for (const [width, height] of [[900, 350], [800, 390], [900, 375]] as const) {
    for (const top of [false, true]) for (const timers of [false, true]) for (const right of [0, 48]) {
      const d = { width, height, left: 48 - right, right };
      const offset = hudHorizontalOffset(0, width, d, false);
      const { chat, info, timerTop, timerLeft, compactTimers } = sidePanelDefaults(d, {
        offset, top, timers, readout: true, effects: 0, fighters: false,
      });
      assert.ok(chat.h >= 120 && chat.y + chat.h <= height);
      assert.ok(info.top >= 0 && info.top + 28 <= chat.y - 8);
      assert.ok(info.width >= 168 && info.left >= d.left);
      if (!timers) continue;
      assert.equal(compactTimers, true);
      assert.ok(timerTop + 32 <= chat.y - 4 && timerTop >= 0);
      assert.ok(timerLeft + 92 <= info.left && timerLeft >= d.left);
      assert.ok(top ? timerTop >= 194 : chat.y + chat.h <= height - 190);
    }
  }
});

test("short chat stays out of both incoming icons, even as the timer row compacts", () => {
  for (const [width, height] of [[900, 350], [800, 408], [800, 400]] as const) {
    for (const top of [false, true]) for (const right of [0, 48]) {
      const d = { width, height, left: 48 - right, right };
      const offset = hudHorizontalOffset(0, width, d, false);
      const { chat, info, timerTop } = sidePanelDefaults(d, {
        offset, top, readout: false, timers: true, effects: 96, fighters: false,
      });
      const edge = width / 2 + offset - 48;
      assert.ok(chat.x >= d.left);
      assert.ok(chat.x + chat.w + 8 <= edge || (top ? chat.y : height - chat.y - chat.h) >= 244);
      assert.ok(info.left + info.width + 8 <= edge || (top ? info.top : height - chat.y) >= 244);
      assert.ok(timerTop + 32 <= chat.y - 4 && info.top + 28 <= chat.y - 8);
    }
  }
});

test("sharing one row respects the effects reserve and ends as soon as both rows fit", () => {
  const d = { width: 800, height: 410, left: 48 };
  const hud = { offset: -131, top: true, readout: true, timers: true, effects: 48, fighters: false };
  const short = sidePanelDefaults(d, hud);
  assert.equal(short.compactTimers, true);
  assert.ok(short.timerTop >= 244 && short.info.top >= 244);
  const roomy = sidePanelDefaults({ ...d, height: 510 }, hud);
  assert.equal(roomy.compactTimers, false);
  assert.equal(roomy.timerLeft, 104);
  assert.equal(roomy.info.left, d.left);
  assert.equal(roomy.info.top, roomy.timerTop + 38);
});

test("short desktops reuse the empty timer band without ever covering a timer", () => {
  const d = { width: 800, height: 510, left: 48 };
  const hud = { offset: -131, top: false, readout: true, effects: 0, fighters: false };
  const { info, chat } = sidePanelDefaults(d, hud);
  assert.ok(info.top >= 12 && info.top + 148 <= chat.y - 8);
  assert.equal(sidePanelDefaults(d, { ...hud, timers: true }).info.top, 50);
});

test("short top-aligned HUDs leave the side controls below the dial and active timers", () => {
  const desktop = { width: 800, height: 510, left: 48 };
  const hud = { top: true, offset: -131, readout: true, effects: 48, fighters: false };
  const { info, timerTop, chat } = sidePanelDefaults(desktop, { ...hud, timers: true });
  assert.equal(timerTop, 252);
  assert.equal(info.top, timerTop + 38);
  assert.equal(sidePanelDefaults(desktop, hud).info.top, timerTop);
  assert.ok(chat.y > info.top && chat.y + chat.h <= 510);
  const panels = actionPanelDefaults(desktop, true, false);
  assert.ok(panels.selected.top >= 208);
  assert.ok(info.left + info.width <= panels.selected.left - 8);
  assert.equal(sidePanelDefaults({ ...desktop, width: 1440 }, { ...hud, offset: 0 }).info.top, 50);
});

test("panel compaction preserves the expanded panel and releases space when the height returns", () => {
  const rows = [{ id: 1, height: 56, header: 28 }, { id: 2, height: 76, header: 28 }];
  assert.deepEqual(fitInfoPanels(rows, 110, null), { compact: [1], scroll: false });
  assert.deepEqual(fitInfoPanels(rows, 110, 1), { compact: [2], scroll: false });
  assert.deepEqual(fitInfoPanels(rows, 50, null), { compact: [1, 2], scroll: true });
  assert.deepEqual(fitInfoPanels(rows, 56, 2), { compact: [1], scroll: true });
  assert.deepEqual(fitInfoPanels(rows, 132, 2), { compact: [], scroll: false });
});

test("chat follows the stock desktop thresholds and keeps the 16 pixel margin clear of the Neocom", () => {
  assert.deepEqual(chatPanelDefaults({ width: 1680, height: 1200, left: 48 }, null),
    { x: 64, y: 834, w: 450, h: 350 });
  assert.deepEqual(chatPanelDefaults({ width: 1440, height: 960, right: 48 }, null),
    { x: 16, y: 624, w: 360, h: 320 });
  assert.deepEqual(chatPanelDefaults({ width: 900, height: 560, left: 48 }, null),
    { x: 64, y: 284, w: 260, h: 260 });
});

test("default chat, Selected Item and Overview leave both ends of the legacy HUD accessible", () => {
  const small = { width: 900, height: 560, left: 48 };
  const hud = { top: false, offset: -81, readout: false, effects: 48, fighters: false };
  assert.deepEqual(chatPanelDefaults(small, hud), { x: 64, y: 222, w: 260, h: 130 });
  assert.deepEqual(chatPanelDefaults(small, { ...hud, top: true }), { x: 64, y: 380, w: 260, h: 164 });
  for (const [width, height] of [[800, 510], [900, 560], [1024, 600], [1280, 720], [1440, 900], [1920, 1200]] as const) {
    for (const top of [false, true]) for (const side of [{ left: 48, right: 0 }, { left: 0, right: 48 }]) {
      const desktop = { width, height, ...side };
      const center = width / 2 + hudHorizontalOffset(0, width, side, false);
      const chat = chatPanelDefaults(desktop, { ...hud, offset: center - width / 2, top });
      const { selected, overview } = actionPanelDefaults(desktop, top, false);
      assert.ok(chat.x + chat.w + 8 <= overview.left);
      assert.equal(selected.left, overview.left);
      assert.ok(chat.h >= 120 && chat.y >= 0 && chat.y + chat.h <= height);
      if (chat.x + chat.w > center - 180) assert.ok(top ? chat.y >= 208 : chat.y + chat.h <= height - 208);
    }
  }
});

test("chat makes room for a moved HUD, a long effects row and an attached tray", () => {
  const desktop = { width: 1440, height: 900, left: 48 };
  const hud = { top: false, offset: 0, readout: false, effects: 48, fighters: false };
  const bottom = (extra: Partial<typeof hud>) => {
    const r = chatPanelDefaults(desktop, { ...hud, ...extra });
    return r.y + r.h;
  };
  assert.equal(bottom({}), 884);
  assert.equal(bottom({ offset: -260, readout: true }), 692);
  assert.equal(bottom({ offset: -260, effects: 182 }), 648);
  assert.equal(bottom({ offset: -440, fighters: true }), 626);
});

test("short desktops put the automatic windows side by side beyond the gauges and the first effect", () => {
  for (const [width, height] of [[800, 350], [900, 350], [800, 390], [1024, 432], [1200, 440], [1280, 400]] as const) {
    for (const top of [true, false]) for (const side of [{ left: 48, right: 0 }, { left: 0, right: 48 }]) {
      const desktop = { width, height, ...side };
      const offset = hudHorizontalOffset(0, width, side, false);
      const edge = offset + 24;
      const { chat, info } = sidePanelDefaults(desktop, { top, offset, readout: false, effects: 0, fighters: false });
      const { selected, overview } = actionPanelDefaults(desktop, top, false, edge);
      assert.equal(selected.top, overview.top);
      assert.equal(selected.left + selected.width, overview.left);
      assert.ok(selected.left >= Math.max(chat.x + chat.w, info.left + info.width) + 8);
      assert.ok(selected.width >= 256 && overview.width >= 128);
      assert.ok(overview.left + overview.width <= width - side.right - 16);
      for (const panel of [selected, overview]) {
        assert.ok(panel.top >= 0 && panel.top + panel.height <= height);
        const clear = top ? panel.top : height - panel.top - panel.height;
        assert.ok(clear >= 200 && (clear >= 244 || panel.left >= width / 2 + edge));
        assert.ok(panel.top + panel.height <= height - 54 || panel.left + panel.width <= width - 80);
      }
    }
  }
});

test("fitting the short row accounts for long effects, attached fighters and a taller desktop", () => {
  const d = { width: 1024, height: 440, left: 48 };
  const large = actionPanelDefaults(d, true, false, 180);
  assert.ok(large.selected.top >= 244 && large.overview.top >= 244);
  const tray = actionPanelDefaults({ ...d, height: 480 }, true, true);
  assert.ok(tray.selected.top >= 276 && tray.selected.top === tray.overview.top);
  const tall = actionPanelDefaults({ ...d, height: 640 }, true, false);
  assert.equal(tall.selected.left, tall.overview.left);
  assert.equal(tall.overview.top, tall.selected.top + tall.selected.height);
  assert.equal(tall.selected.width, 405);
});

test("narrow short desktops still expose the gauge and options when two columns cannot fit", () => {
  for (const width of [580, 640, 700]) for (const top of [false, true]) {
    const d = { width, height: 440, left: 48, right: 0 };
    const offset = hudHorizontalOffset(0, width, d, false);
    const { selected, overview } = actionPanelDefaults(d, top, false, offset + 24);
    for (const panel of [selected, overview]) {
      assert.ok(panel.left >= width / 2 + offset + 80 || (top ? panel.top : d.height - panel.top - panel.height) >= 200);
    }
  }
});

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

test("stock target cards fit between the system panel and the action stack on both sides of the Neocom", () => {
  for (const [width, height, count] of [[800, 510, 1], [900, 560, 1], [1024, 720, 2], [1280, 720, 2],
    [1360, 800, 3], [1440, 900, 4], [1920, 1080, 8]] as const) {
    for (const right of [0, 48]) for (const top of [false, true]) {
      const d = { width, height, left: 48 - right, right };
      const { info } = sidePanelDefaults(d, { top, offset: 0, readout: false, effects: 0, fighters: false });
      const { selected, overview, targetLeft } = actionPanelDefaults(d, top, false);
      const { baseLeft, toLeft } = targetBarOrigin({ ...selected, reservedLeft: targetLeft }, width, height);
      assert.equal(toLeft, true);
      const start = width - baseLeft;
      assert.equal(selected.left - start, TARGET_ANCHOR_GAP);
      assert.ok(start - count * MAX_TARGET_WIDTH >= info.left + info.width + 4, String(width));
      assert.ok(selected.width >= 256 && selected.width === overview.width);
      if (width >= 1200) assert.equal(selected.width, 566);
    }
  }
});

test("the short automatic pair leaves room for the first lock whenever both panes can fit", () => {
  for (const width of [900, 1024, 1360]) {
    const d = { width, height: 400, left: 48 };
    const { selected, overview, targetLeft } = actionPanelDefaults(d, false, false);
    assert.equal(overview.top, selected.top);
    const { baseLeft, toLeft } = targetBarOrigin({ ...selected, reservedLeft: targetLeft }, width, d.height);
    assert.ok(toLeft && width - baseLeft - MAX_TARGET_WIDTH >= targetLeft);
    assert.equal(width - baseLeft + TARGET_ANCHOR_GAP, selected.left);
  }
});

test("the narrow desktop and a shifted or growing effects row keep both ends of the buff bar reachable", () => {
  for (const [width, height, edge] of [[1024, 600, 24], [1024, 720, 5], [1024, 720, 92], [1440, 900, 144]] as const) {
    const desktop = { width, height };
    const above = actionPanelDefaults(desktop, true, false, edge);
    const below = actionPanelDefaults(desktop, false, false, edge);
    const reserve = width / 2 + edge > above.selected.left ? 244 : 208;
    assert.ok(above.selected.top >= reserve);
    assert.ok(below.overview.top + below.overview.height <= height - reserve);
    assert.equal(above.selected.top + above.selected.height, above.overview.top);
    assert.ok(above.overview.height >= 128);
  }
  const roomy = { width: 1440, height: 900 };
  assert.equal(actionPanelDefaults(roomy, true, false).selected.top, 208);
  assert.equal(actionPanelDefaults(roomy, true, false, 138).selected.top, 208);
  assert.equal(actionPanelDefaults(roomy, true, false, 139).selected.top, 252);
});

test("Drones follows the top right group at the native height and releases its space when closed", () => {
  const large = { width: 1920, height: 1440, right: 48 };
  const full = flightPanelDefaults(large, false, false, 24, { drones: true });
  assert.deepEqual(full.drones, { left: 1290, top: 880, width: 566, height: 216 });
  const desktop = { width: 1360, height: 800, left: 48 };
  const shown = flightPanelDefaults(desktop, false, false, 24, { drones: true, watchlist: 1 });
  assert.deepEqual(shown.drones, { left: 778, top: 436, width: 566, height: 156 });
  assert.equal(shown.overview.top + shown.overview.height, shown.drones.top);
  const released = flightPanelDefaults(desktop, false, false, 24, { watchlist: 1 });
  assert.equal(released.drones, null);
  assert.deepEqual(released.overview, actionPanelDefaults(desktop, false, false).overview);
  assert.ok(released.overview.height > shown.overview.height);
  assert.deepEqual(released.watchlist, shown.watchlist);
});

function separate(a: PanelBounds, b: PanelBounds) {
  return a.left + a.width <= b.left || b.left + b.width <= a.left ||
    a.top + a.height <= b.top || b.top + b.height <= a.top;
}

test("a high fighter tray keeps the automatic list below it, with manual anchors free to grow upward", () => {
  const d = { width: 900, height: 560, left: 48 };
  const panels = { drones: true, watchlist: 2 as const };
  const bounds = flightPanelDefaults(d, true, true, 24, panels);
  const lane = flightTargetLane(d.height, true, true, bounds, panels);
  const anchor = { ...bounds.selected, ...lane };
  assert.equal(lane.top, 282);
  assert.equal(targetBarOrigin(anchor, 900, 560).toTop, false);
  assert.equal(targetBarOrigin(anchor, 900, 560, [.85, .75]).toTop, true);
  assert.ok(bounds.watchlist && bounds.watchlist.top - lane.top >= 164);
});

test("the list uses the full width above the Watch List and releases the space when it closes", () => {
  const d = { width: 1360, height: 800, left: 48 };
  const panels = { drones: true, watchlist: 1 as const, chatRight: 424, chatTop: 524 };
  const open = flightPanelDefaults(d, false, false, 24, panels);
  const lane = flightTargetLane(d.height, false, false, open, panels);
  assert.equal(d.height - lane.reservedBottom, open.watchlist!.top);
  const closed = flightPanelDefaults(d, false, false, 24, { ...panels, watchlist: undefined });
  const free = flightTargetLane(d.height, false, false, closed, panels);
  assert.equal(free.reservedBottom, 208);
  assert.equal(flightTargetLane(d.height, false, false, closed, { ...panels, effects: true }).reservedBottom, 252);
});

test("one top-aligned effect leaves the short target list clear of Overview", () => {
  const d = { width: 960, height: 540, left: 48 };
  const panels = { drones: true, effects: true };
  const b = flightPanelDefaults(d, true, false, 24, panels);
  const lane = flightTargetLane(d.height, true, false, b, panels);
  assert.equal(lane.top, 252);
  assert.ok(b.overview.height >= 128 && b.drones!.height >= 120);
  const ids = Array.from({ length: 10 }, (_, i) => i);
  const list = layoutTargetList(ids, [], b.selected.left - TARGET_ANCHOR_GAP, d.height - lane.top, true, false,
    () => 180, id => id === 0 ? 2 : 0, { left: lane.reservedLeft, bottom: lane.reservedBottom });
  assert.ok(list.compact && list.compact.body >= 12 && list.compact.weapon >= 12);
  const last = list.tracks.at(-1)!;
  assert.ok(lane.top + last.start + last.size <= b.overview.top);
});

test("ten targets and two rows of fighter controls clear the automatic panels on both Neocom sides", () => {
  const ids = Array.from({ length: 10 }, (_, i) => i + 1);
  const screens = [[800, 600], [900, 560], [960, 540], [1024, 720], [1200, 800], [1360, 800], [1440, 900]] as const;
  for (const [width, height] of screens) for (const right of [0, 48]) {
    const desktop = { width, height, left: 48 - right, right };
    for (const top of [false, true]) for (const fighters of [false, true]) for (const watchlist of [1, 2] as const) {
      const { chat, info } = sidePanelDefaults(desktop, { top, fighters, offset: 0, readout: false, effects: 0 });
      const panels = { drones: true, watchlist, chatRight: chat.x + chat.w, chatTop: chat.y };
      const b = flightPanelDefaults(desktop, top, fighters, 24, panels);
      const lane = flightTargetLane(height, top, fighters, b, panels);
      const x = b.selected.left - TARGET_ANCHOR_GAP;
      const obstacles = [b.overview, b.drones!, b.watchlist!, { left: chat.x, top: chat.y, width: chat.w, height: chat.h }];
      for (const horizontal of [false, true]) {
        const list = layoutTargetList(ids, [], x, height - lane.top, horizontal, false, id => id === 1 ? 180 : 164,
          id => id === 1 ? 2 : 0, { left: lane.reservedLeft, bottom: lane.reservedBottom });
        assert.deepEqual(list.rows.flat(), ids);
        const grid = { ...list, x, y: lane.top, horizontal, toLeft: true, toTop: false };
        for (const t of list.tracks) for (const c of t.cards) {
          const pos = targetCorner(grid, c.offset, t.start, list.cardWidth, c.height);
          const h = list.compact ? list.compact.body + (c.id === 1 ? 2 * list.compact.weapon : 0) : c.id === 1 ? 180 : 132;
          const r = { ...pos, width: list.cardWidth, height: h };
          assert.ok(r.left >= info.left + info.width && r.left + r.width <= x);
          assert.ok(top ? r.top >= (fighters ? 282 : 208) : r.top + h <= height - (fighters ? 282 : 208));
          assert.ok(obstacles.every(other => separate(r, other)));
        }
      }
    }
  }
});

test("the wide Watch List makes room for the Local input and minimising it releases the space", () => {
  const d = { width: 800, height: 600, left: 48 };
  const hud = { top: true, fighters: false, offset: -132, effects: 0, readout: false };
  const before = sidePanelDefaults(d, hud);
  const { watchlist, drones } = flightPanelDefaults(d, true, false, -108, { watchlist: 2, drones: true });
  assert.ok(watchlist && drones);
  const shown = sidePanelDefaults(d, { ...hud, watchlist, drones });
  assert.equal(shown.chat.y + shown.chat.h, watchlist.top);
  assert.ok(shown.chat.h >= 120 && shown.chat.h < before.chat.h);
  assert.deepEqual(sidePanelDefaults(d, { ...hud, drones }), before);
});

test("a short carrier cockpit can put Drones under Local and both watch columns under Overview", () => {
  for (const top of [false, true]) {
    const d = { width: 800, height: 600, left: 48 };
    const { selected, overview, drones, watchlist } = flightPanelDefaults(d, top, true, -132, { drones: true, watchlist: 2 });
    assert.ok(drones && watchlist);
    assert.equal(selected.top + selected.height, overview.top);
    assert.equal(overview.top + overview.height, watchlist.top);
    assert.ok(drones.left + drones.width < watchlist.left);
    assert.ok(selected.height >= 92 && overview.height >= 128 && drones.height >= 120 && watchlist.height >= 74);
  }
});

test("short automatic panels keep their title bars, chat and status timers separate", () => {
  for (const [width, height] of [[800, 600], [900, 560], [960, 540], [1024, 600]] as const) {
    for (const side of [48, -48, 64, -64]) for (const top of [false, true]) for (const fighters of [false, true]) {
      const right = Math.max(0, -side);
      const d = { width, height, left: Math.max(0, side), right };
      const offset = hudHorizontalOffset(0, width, d, fighters);
      for (const effects of [0, 88]) for (const count of [1, 2] as const) for (const open of [false, true]) {
        const hud = { offset, top, fighters, effects, readout: false, timers: true };
        const c = sidePanelDefaults(d, hud).chat;
        const b = flightPanelDefaults(d, top, fighters, offset + Math.max(24, effects / 2), {
          drones: open, watchlist: count, chatRight: c.x + c.w, chatTop: c.y, effects: !!effects,
        });
        const { selected, overview, watchlist, drones } = b;
        assert.ok(watchlist && watchlist.height >= 74 && watchlist.width >= (count === 2 ? 400 : 256));
        assert.ok(!open || drones && drones.width >= 240 && drones.height >= 120);
        assert.ok(selected.height >= 92 && selected.width >= 256 && overview.width >= 128 && overview.height >= 128);
        const { chat, info, timerTop, timerLeft } = sidePanelDefaults(d, { ...hud, watchlist, drones: drones ?? undefined });
        assert.ok(chat.h >= 120 && chat.w >= 260 && info.top + 28 <= chat.y - 8);
        assert.equal(chat.x + chat.w, c.x + c.w);
        const panels = [selected, overview, watchlist, ...(drones ? [drones] : []),
          { left: chat.x, top: chat.y, width: chat.w, height: chat.h },
          { left: timerLeft, top: timerTop, width: 92, height: 28 },
          { left: info.left, top: info.top, width: info.width, height: Math.min(info.bottom, chat.y - 8) - info.top }];
        for (const [i, rect] of panels.entries()) {
          assert.ok(rect.left >= d.left && rect.left + rect.width <= width - right);
          assert.ok(rect.height >= 28 && rect.top >= 0 && rect.top + rect.height <= height);
          assert.ok(panels.slice(i + 1).every(p => separate(rect, p)), JSON.stringify(panels));
        }
      }
    }
  }
});

test("one and two watch columns leave the chat, overview, drones and legacy rack reachable", () => {
  for (const width of [800, 900, 1024, 1200, 1360, 1920]) for (const height of [720, 768, 900, 1080]) {
    for (const side of [48, -64]) for (const top of [false, true]) for (const fighters of [false, true]) {
      const desktop = { width, height, left: Math.max(0, side), right: Math.max(0, -side) };
      const { chat } = sidePanelDefaults(desktop, { offset: 0, top, readout: false, effects: 0, fighters });
      for (const columns of [1, 2] as const) {
        const group = flightPanelDefaults(desktop, top, fighters, 24, { drones: true, watchlist: columns, chatRight: chat.x + chat.w });
        const { selected, overview, drones, watchlist } = group;
        assert.ok(drones && drones.width >= 240 && drones.height >= 120);
        assert.ok(watchlist && watchlist.width >= (columns === 2 ? 400 : 256));
        const all = [selected, overview, drones, watchlist, { left: chat.x, top: chat.y, width: chat.w, height: chat.h }];
        assert.ok(all.every((p, i) => all.slice(i + 1).every(other => separate(p, other))), JSON.stringify(group));
        for (const p of [drones, watchlist]) {
          const strip = fighters ? 282 : p.left < width / 2 + 24 && p.left + p.width > width / 2 - 24 ? 252 : 208;
          assert.ok(p.left >= desktop.left && p.left + p.width <= width - desktop.right);
          assert.ok(top ? p.top >= strip : p.top + p.height <= height - strip);
        }
      }
    }
  }
});

test("short windows put the watch list below the first lock, beside Overview, above Drones", () => {
  for (const top of [false, true]) {
    const { selected, overview, watchlist, drones } = flightPanelDefaults(
      { width: 800, height: 600, left: 48 }, top, false, 24, { drones: true, watchlist: 1 });
    assert.ok(drones && watchlist);
    assert.equal(overview.top + overview.height, drones.top);
    assert.ok(watchlist.left >= 332 && watchlist.left + watchlist.width <= overview.left);
    assert.ok(watchlist.top >= selected.top + 164 && watchlist.top + watchlist.height <= drones.top);
    assert.ok(overview.width >= 128 && overview.height >= 128);
    assert.ok(top ? drones.left + drones.width <= 720 : drones.top + drones.height <= 392);
  }
});

test("when a carrier has room for just one row, Drones and Overview share it", () => {
  for (const top of [false, true]) {
    const { overview, drones, watchlist } = flightPanelDefaults(
      { width: 1024, height: 600, left: 48 }, top, true, 24, { drones: true, watchlist: 1 });
    assert.ok(drones && watchlist);
    assert.ok(separate(overview, drones) && separate(overview, watchlist) && separate(watchlist, drones));
    assert.ok(drones.width >= 240 && drones.height >= 120);
    assert.equal(overview.top, drones.top);
    assert.ok(top ? drones.top >= 282 : drones.top + drones.height <= 318);
  }
});

test("narrowing Drones by hand leaves its neighbours in place until it is minimized", () => {
  const d = { width: 800, height: 600, left: 48 };
  const initial = flightPanelDefaults(d, true, false, 24, { drones: true, watchlist: 1 });
  assert.ok(initial.drones);
  const placedDrones = Object.freeze({ left: 480, top: 464, width: 240, height: 120 });
  const reserved = flightPanelDefaults(d, true, false, 24, { placedDrones, watchlist: 1 });
  assert.equal(reserved.drones, null);
  assert.deepEqual(reserved.watchlist, initial.watchlist);
  assert.deepEqual(reserved.overview, initial.overview);
  assert.ok(reserved.watchlist && separate(placedDrones, reserved.watchlist));
  const minimized = flightPanelDefaults(d, true, false, 24, { watchlist: 1 });
  assert.ok(minimized.watchlist && !separate(placedDrones, minimized.watchlist));
});

test("automatic windows use the actual position of a moved panel, including after a resize", () => {
  const desktop = { width: 1360, height: 800, left: 48 };
  const middle = { left: 325, top: 283, width: 395, height: 301 };
  const a = flightPanelDefaults(desktop, false, false, 24, { placedDrones: middle, watchlist: 1 });
  assert.ok(a.watchlist && separate(middle, a.watchlist) && separate(a.overview, a.watchlist));
  const right = { left: 822, top: 390, width: 522, height: 202 };
  const b = flightPanelDefaults(desktop, false, false, 24, { placedDrones: right, watchlist: 1 });
  assert.ok(b.watchlist && separate(right, b.watchlist));
  assert.equal(b.overview.top + b.overview.height, right.top);
  assert.deepEqual(flightPanelDefaults(desktop, false, false, 24, { placedDrones: middle, placedWatchlist: right }),
    { ...b, drones: null, watchlist: null });
});

test("a manually placed watch list can keep its own place beneath the automatic drone window", () => {
  const placedWatchlist = { left: 608, top: 438, width: 400, height: 74 };
  const a = flightPanelDefaults({ width: 1024, height: 720, left: 48 }, false, false, 24, { placedWatchlist, drones: true });
  assert.equal(a.watchlist, null);
  assert.ok(a.drones && separate(a.drones, placedWatchlist) && separate(a.overview, a.drones));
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

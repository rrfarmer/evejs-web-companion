import { FIGHTER_TRAY_HEIGHT } from "./legacyFighters.ts";
import { LEGACY_HUD_WITH_BUFFS_HEIGHT } from "./legacyHudLayout.ts";
import { MAX_TARGET_WIDTH, TARGET_ANCHOR_GAP } from "./targetBarLayout.ts";

interface Desktop { width: number; height: number; left?: number; right?: number }
export interface PanelBounds { left: number; top: number; width: number; height: number }

const CHAT_MIN_WIDTH = 260;
const PANEL_GAP = 8;

function targetHudHeight(carrier: boolean, effects: boolean) {
  if (carrier) return FIGHTER_TRAY_HEIGHT + 16;
  return (effects ? LEGACY_HUD_WITH_BUFFS_HEIGHT : 200) + PANEL_GAP;
}

interface SideHud {
  offset: number;
  top: boolean;
  readout: boolean;
  effects: number;
  fighters: boolean;
  timers?: boolean;
  watchlist?: PanelBounds;
  drones?: PanelBounds;
}

function actionWidth(desktop: Desktop) {
  const free = desktop.width - (desktop.left ?? 0) - (desktop.right ?? 0) - 32;
  const besideChat = free - CHAT_MIN_WIDTH - PANEL_GAP;
  return Math.min(566, Math.max(256, besideChat >= 256 ? besideChat : free));
}

function chatWidth(width: number) {
  return width >= 1680 ? 450 : width >= 1200 ? 360 : CHAT_MIN_WIDTH;
}

function infoWidth(desktop: Desktop) {
  const besideStack = desktop.width - (desktop.left ?? 0) - (desktop.right ?? 0) - 16 - actionWidth(desktop) - PANEL_GAP;
  return Math.min(312, Math.max(CHAT_MIN_WIDTH + 16, besideStack));
}

/** ChatWindow's stock size and bottom-left margin follow the desktop.
 * Only reserve the space occupied by the part of the HUD that reaches this column. */
export function sidePanelDefaults(desktop: Desktop, hud: SideHud | null) {
  const { width, height, left = 0, right = 0 } = desktop;
  let x = left + 16;
  const defaultHeight = height >= 1200 ? 350 : height >= 960 ? 320 : 260;
  let w = Math.min(chatWidth(width), Math.max(CHAT_MIN_WIDTH, width - x - 16 - right));
  let column = hud ? infoWidth(desktop) : 312;
  let chatReserve = 0;
  let bottom = Math.max(0, height - 16);
  let timerTop = 12, infoTop = 50, top = 0, infoBottom = height;
  if (hud) {
    const center = width / 2 + hud.offset;
    const utilityEdge = Math.floor(center - (hud.readout ? 260 : 180));
    const room = utilityEdge - x;
    if (room >= CHAT_MIN_WIDTH) w = Math.min(w, room);
    // Use the left margin before putting chat or the system panel on an
    // incoming effect. This keeps a pair of icons clear at 900 × 350.
    if (hud.effects > 0 && height < LEGACY_HUD_WITH_BUFFS_HEIGHT + 120 + 2 * PANEL_GAP + 28) {
      const edge = Math.floor(center - hud.effects / 2) - PANEL_GAP;
      if (edge - left >= w) {
        x = Math.min(x, edge - w);
        column = Math.min(column, edge - left);
      }
    }
    const reserve = (edge: number) => {
      if (hud.fighters && edge + PANEL_GAP > center + 84) return FIGHTER_TRAY_HEIGHT + PANEL_GAP;
      if (hud.effects > 0 && edge + PANEL_GAP > center - hud.effects / 2) return LEGACY_HUD_WITH_BUFFS_HEIGHT + PANEL_GAP;
      return edge > utilityEdge ? 200 + PANEL_GAP : 0;
    };
    const aboveInfo = reserve(left + column);
    if (hud.top && aboveInfo) {
      timerTop = aboveInfo;
      infoTop = aboveInfo + (hud.timers ? 38 : 0);
    }
    if (!hud.top) {
      chatReserve = reserve(x + w);
      bottom = Math.max(120, height - (chatReserve || 16));
      infoBottom -= aboveInfo;
    }
    // An automatic fleet window may share the left column. Keep the chat
    // input, one scrollable system header and any timers above it.
    for (const panel of [hud.watchlist, hud.drones]) {
      if (!panel) continue;
      if (panel.left < left + column) infoBottom = Math.min(infoBottom, panel.top);
      if (panel.left < x + w && panel.left + panel.width > x && panel.top >= timerTop + 28 + PANEL_GAP + 120) {
        bottom = Math.min(bottom, panel.top);
      }
    }
    // The icon strip, search, location and route take 164 px before compaction.
    top = Math.min(infoTop + 164 + PANEL_GAP, Math.max(0, bottom - 120));
  }
  const h = Math.min(defaultHeight, Math.max(120, bottom - top));
  const chat = { x, y: Math.max(top, bottom - h), w, h };
  // On short desktops use the empty timer row before clipping the route header.
  if (hud && !hud.timers && infoTop === 50) infoTop = Math.min(50, Math.max(12, chat.y - PANEL_GAP - 164));
  // Share a row with the scrollable info panels when chat would cover the
  // timers or the last header. Keep the space for two dials stable as one ends.
  const short = hud && chat.y < infoTop + 28 + PANEL_GAP;
  const compactTimers = !!(short && hud.timers);
  if (short) {
    const row = 28 + PANEL_GAP;
    // Use the outer margins and the empty lip of the rack before moving
    // any controls. Never reduce chat below its minimum height.
    const extra = chatReserve > 208 ? PANEL_GAP : PANEL_GAP + 10;
    const last = hud.top ? height : Math.min(height - 190, bottom + extra);
    chat.y = Math.max(chat.y, Math.min(last - h, timerTop + row));
    timerTop = infoTop = Math.max(0, Math.min(timerTop, chat.y - row));
    if (!hud.top) infoBottom = Math.max(infoBottom, chat.y);
  }
  const inset = compactTimers ? 8 + 2 * 46 : 0;
  const timerLeft = left + (compactTimers ? 8 : 56);
  const info = { left: left + inset, top: infoTop, width: column - inset, bottom: infoBottom };
  return { chat, info, timerTop, timerLeft, compactTimers };
}

/** Keep the rack clear even when a stack of both windows at minimum height
 * would cover it. effectEdge is relative to the center of the desktop. */
export function actionPanelDefaults(desktop: Desktop, hudTop: boolean, carrier: boolean, effectEdge = 24) {
  const { width: w, height: h } = desktop;
  const right = w - (desktop.right ?? 0) - 16;
  const edge = Math.ceil(w / 2 + effectEdge);
  const rack = carrier ? FIGHTER_TRAY_HEIGHT + 16 : 200 + PANEL_GAP;
  const effects = LEGACY_HUD_WITH_BUFFS_HEIGHT + PANEL_GAP;
  const minStack = 100 + 128;
  // With the rack above the panels the stock notification badge is below them.
  const outer = hudTop ? 16 + 32 + 6 : 16;
  let width = actionWidth(desktop);
  const infoRight = (desktop.left ?? 0) + infoWidth(desktop);
  const targetLeft = infoRight + PANEL_GAP / 2;

  if (h < rack + outer + minStack) {
    // A short row goes beside chat. When it meets the notification badge,
    // leave space at the right instead of forcing the windows over the HUD.
    const besideBadge = hudTop && h < rack + outer + 128;
    const end = besideBadge ? Math.min(right, w - 80) : right;
    const margin = Math.max(0, Math.min(besideBadge ? 16 : outer, h - rack - 128));
    const gap = !carrier && h >= margin + effects + 128 ? effects : rack;
    const besideLeft = Math.max(infoRight, (desktop.left ?? 0) + 16 + chatWidth(w)) + PANEL_GAP;
    const oneLock = Math.min(end - 256 - 128, besideLeft + TARGET_ANCHOR_GAP + MAX_TARGET_WIDTH);
    const left = Math.max(besideLeft, oneLock, end - 256 - 566, gap < effects ? edge + PANEL_GAP : 0);
    const available = h - gap - margin;
    if (available >= 128 && end - left >= 256 + 128) {
      const top = hudTop ? gap : margin;
      return {
        targetLeft,
        selected: { left, top, width: 256, height: Math.min(138, available) },
        overview: { left: left + 256, top, width: end - left - 256, height: available },
      };
    }
    // On very narrow desktops preserve the dial and its options first.
    if (!carrier) width = 256;
  } else {
    // Reserve room for the first lock before narrowing the action row. Leave
    // two columns when the stack fits nine full-size actions (356 px + frame).
    const lane = right - infoRight - PANEL_GAP - TARGET_ANCHOR_GAP;
    const one = lane - MAX_TARGET_WIDTH, two = lane - 2 * MAX_TARGET_WIDTH;
    width = Math.min(width, Math.max(256, Math.min(one, Math.max(360, two))));
    if (!carrier && h < effects + outer + minStack && right - edge >= 256) {
      width = Math.min(width, right - edge);
    }
  }

  const left = Math.max(0, right - width);
  const ideal = h < 900 ? 380 : h < 1020 ? 640 : 690;
  const reserve = !carrier && edge > left ? effects : rack;
  const height = h < 900 ? Math.max(100, Math.min(138, h - outer - reserve - 128)) : 174;
  const gap = Math.max(16, Math.min(reserve, h - outer - height - 128));
  const top = hudTop ? gap : 16;
  const available = h - gap - outer - height;
  const selected: PanelBounds = { left, top, width, height };
  const overview: PanelBounds = {
    left, top: top + height, width, height: Math.max(128, Math.min(ideal, available)),
  };
  return { selected, overview, targetLeft };
}

export interface FlightPanels {
  /** Only unplaced, standalone windows can move with the layout. */
  drones?: boolean;
  watchlist?: 1 | 2;
  chatRight?: number;
  chatTop?: number;
  effects?: boolean;
  placedDrones?: PanelBounds;
  placedWatchlist?: PanelBounds;
}

/** The automatic list starts beside Selected Item. A centered Watch List
 * can make the area above it more useful than a thin column to its right.
 * Compare only whole columns, leaving manually positioned windows alone. */
export function flightTargetLane(
  height: number, hudTop: boolean, carrier: boolean,
  bounds: ReturnType<typeof flightPanelDefaults>, panels: FlightPanels,
) {
  const { selected, targetLeft, overview, drones, watchlist } = bounds;
  const x = selected.left - TARGET_ANCHOR_GAP;
  const inset = targetHudHeight(carrier, !!panels.effects);
  const top = Math.max(selected.top, hudTop ? inset : 0);
  const end = height - (hudTop ? 0 : inset);
  const edges: { right: number; top: number }[] = [];
  for (const rect of [overview, drones, watchlist]) {
    if (rect && rect.left < x && rect.top + rect.height > top) {
      edges.push({ right: rect.left + rect.width, top: rect.top });
    }
  }
  if (panels.chatRight !== undefined && panels.chatTop !== undefined) {
    edges.push({ right: panels.chatRight, top: panels.chatTop });
  }
  let reservedLeft = targetLeft, reservedBottom = height - end, best = 0;
  for (const left of [targetLeft, ...edges.map(e => e.right + PANEL_GAP / 2)]) {
    if (left < targetLeft || x - left < MAX_TARGET_WIDTH) continue;
    const columns = Math.floor((x - left) / MAX_TARGET_WIDTH);
    const limit = Math.min(end, ...edges.filter(e => e.right > left).map(e => e.top));
    const score = columns * (limit - top);
    if (score <= best) continue;
    best = score;
    reservedLeft = left;
    reservedBottom = height - limit;
  }
  return { top, reservedLeft, reservedBottom };
}

function intersects(a: PanelBounds, b: PanelBounds | null) {
  return !!b && a.left < b.left + b.width && b.left < a.left + a.width &&
    a.top < b.top + b.height && b.top < a.top + a.height;
}

/** Moving a window takes it out of automatic placement. Keep its neighbour
 * in the shared layout if releasing that space would hide either window. */
export function flightPanelDefaults(
  desktop: Desktop, hudTop: boolean, carrier: boolean, effectEdge: number, panels: FlightPanels,
) {
  const layout = (opts: FlightPanels) => fitShortPanels(desktop, hudTop, carrier, opts,
    automaticPanels(desktop, hudTop, carrier, effectEdge, opts));
  const { placedDrones, placedWatchlist } = panels;
  let bounds = layout(panels);
  if (placedDrones && intersects(placedDrones, bounds.watchlist)) {
    const shared = layout({ ...panels, drones: true });
    if (!intersects(placedDrones, shared.watchlist)) bounds = shared;
    else {
      // A floating drone panel may occupy the whole middle of the desktop.
      const beside = layout({ ...panels, chatRight: Math.max(panels.chatRight ?? 0, placedDrones.left + placedDrones.width) });
      if (!intersects(placedDrones, beside.watchlist)) bounds = beside;
    }
  }
  if (placedWatchlist && intersects(placedWatchlist, bounds.drones)) {
    const shared = layout({ ...panels, watchlist: placedWatchlist.width >= 400 ? 2 : 1, chatRight: desktop.width });
    if (!intersects(placedWatchlist, shared.drones)) bounds = shared;
  }
  const { overview } = bounds;
  for (const fixed of [placedDrones, placedWatchlist]) {
    if (fixed && intersects(fixed, overview) && fixed.top >= overview.top + 128) {
      overview.height = fixed.top - overview.top;
    }
  }
  return { ...bounds, drones: placedDrones ? null : bounds.drones, watchlist: placedWatchlist ? null : bounds.watchlist };
}

/** DronesWindow follows the bottom of the top-right group (GetDroneViewTop).
 * Keep the Watch List near its usual center when there is room between the
 * other windows. Otherwise share the right column, leaving its top rows usable. */
function automaticPanels(
  desktop: Desktop, hudTop: boolean, carrier: boolean, effectEdge: number, panels: FlightPanels,
) {
  const { selected, overview, targetLeft } = actionPanelDefaults(desktop, hudTop, carrier, effectEdge);
  let drones: PanelBounds | null = null, watchlist: PanelBounds | null = null;
  if (!panels.drones && !panels.watchlist) return { selected, overview, targetLeft, drones, watchlist };

  const { width, height, left = 0, right = 0 } = desktop;
  const aboveRack = carrier ? FIGHTER_TRAY_HEIGHT + 16 : 200 + PANEL_GAP;
  const aboveEffects = carrier ? aboveRack : LEGACY_HUD_WITH_BUFFS_HEIGHT + PANEL_GAP;
  const farRight = width - right - 16;
  const safeLeft = Math.max(left, 0);
  const middle = (panels.chatRight ?? left + 16 + chatWidth(width)) + PANEL_GAP;
  const room = selected.left - PANEL_GAP - middle;
  // A high effect bar can sit below Selected Item's top edge. The first
  // target then begins below the effects, even when there is only one icon.
  const start = hudTop ? targetHudHeight(carrier, !!panels.effects) : 0;
  const firstLock = selected.top + 164;
  const top = Math.max(firstLock, start + 164), bottom = height - (hudTop ? 54 : aboveEffects);
  const watchMin = panels.watchlist === 2 ? 400 : 256;
  const watchWidth = Math.max(watchMin, 360);
  if (panels.watchlist && room >= watchMin && bottom - top >= 96) {
    const w = Math.min(room, watchWidth), h = Math.min(160, bottom - top);
    watchlist = {
      left: Math.max(middle, Math.min(Math.floor((width - w) / 2), selected.left - PANEL_GAP - w)),
      top: Math.max(top, Math.min(Math.floor((height - h) / 2), bottom - h)),
      width: w, height: h,
    };
  }
  const rightWatch = !!panels.watchlist && !watchlist;
  if (!panels.drones && !rightWatch) return { selected, overview, targetLeft, drones, watchlist };

  const stacked = selected.top + selected.height === overview.top;
  const highest = stacked ? selected.top + 100 : overview.top;
  const edge = Math.ceil(width / 2 + effectEdge);
  const rack = edge > Math.min(overview.left, farRight - (rightWatch ? watchMin : 0)) ? aboveEffects : aboveRack;
  const minWatchH = 74; // title and one member
  // When the last few pixels are needed below the panel, put it beside the
  // notification button rather than reserving the whole bottom strip.
  const besideBadge = hudTop && height - 54 - highest < 128 + (panels.drones ? 120 : 0) + (rightWatch ? minWatchH : 0);
  const end = height - (hudTop ? (besideBadge ? 16 : 54) : rack);
  const edgeRight = besideBadge ? Math.min(farRight, width - 80) : farRight;
  const extraRoom = Math.max(0, edgeRight - safeLeft);
  const watchW = Math.min(extraRoom, Math.max(watchMin, Math.min(watchWidth, edgeRight - overview.left)));
  const droneW = Math.min(extraRoom, Math.max(240, edgeRight - overview.left));
  if (panels.drones && stacked && end - highest < 128 + 120 && end - firstLock >= 128) {
    // A low ceiling over a fighter tray can leave only a single row below
    // Selected Item. Keep both the drone orders and Overview scrollable.
    const rowRight = edgeRight;
    const occupied = watchlist ? watchlist.left + watchlist.width : middle + (rightWatch ? watchMin : 0);
    const space = Math.max(240 + 128, rowRight - occupied);
    const w = Math.max(240, Math.min(droneW, Math.floor(space / 2)));
    const ow = Math.min(overview.width, space - w);
    const x = rowRight - w - ow;
    const rowTop = Math.min(top, end - 128);
    const y = x >= selected.left ? overview.top : rowTop;
    overview.left = x;
    overview.top = y;
    overview.width = ow;
    overview.height = end - y;
    drones = { left: x + ow, top: y, width: w, height: Math.min(156, end - y) };
    if (rightWatch || (watchlist && watchlist.left + watchlist.width > x)) {
      watchlist = { left: Math.max(safeLeft, x - watchMin), top: rowTop, width: watchMin, height: Math.min(160, end - rowTop) };
    }
    return { selected, overview, targetLeft, drones, watchlist };
  }
  const share = rightWatch && panels.drones && end - highest < 128 + 120 + minWatchH;
  const minExtra = (panels.drones ? 120 : 0) + (rightWatch && !share ? minWatchH : 0);
  // Keep one row of actions above the Overview on a small screen.
  if (stacked && overview.top + 128 + minExtra > end) {
    const trim = Math.min(selected.height - 100, overview.top + 128 + minExtra - end);
    selected.height -= trim;
    overview.top -= trim;
  }
  const spare = end - overview.top - 128;
  const droneH = panels.drones ? Math.max(120, Math.min(height >= 1020 ? 216 : 156, spare - (rightWatch && !share ? minWatchH : 0))) : 0;
  const watchH = rightWatch ? Math.max(minWatchH, Math.min(160, spare - droneH)) : 0;
  overview.height = Math.max(128, Math.min(overview.height, end - overview.top - droneH - watchH));
  const y = overview.top + overview.height;

  // On very short desktops the minimum sizes cannot all fit. Keep the
  // controls and title bars reachable even when the windows must overlap.
  const place = (w: number, h: number, start: number, limit: number): PanelBounds => ({
    left: edgeRight - w, width: w, height: h,
    top: Math.max(hudTop ? Math.min(rack, Math.max(0, height - h)) : 0, Math.min(start, limit - h)),
  });
  if (panels.drones) drones = place(droneW, droneH, y, end);
  if (share && drones) {
    const beside = Math.max(middle + watchMin, overview.left);
    const available = y - Math.max(top, overview.top);
    if (farRight - beside >= 128 && available >= 76 && edgeRight - middle < watchMin + 240) {
      // A narrow single-column list fits next to the overview above Drones.
      overview.left = beside;
      overview.width = farRight - beside;
      const h = Math.min(160, available);
      watchlist = { left: middle, top: y - h, width: watchMin, height: h };
    } else {
      drones.width = Math.max(240, Math.min(droneW, edgeRight - middle - watchMin));
      drones.left = edgeRight - drones.width;
      const limit = hudTop ? end : bottom;
      // On a short carrier desktop, Overview can end above the first lock.
      // Keep the Watch List beside Drones while leaving the full target row.
      const watchTop = Math.max(y, top);
      watchlist = place(watchMin, Math.max(76, Math.min(droneH, limit - watchTop)), watchTop, limit);
      watchlist.left = Math.max(safeLeft, drones.left - watchMin);
    }
  } else if (rightWatch && drones && besideBadge && y + watchH + droneH <= end) {
    // The wider list goes above the narrower panel beside the badge.
    watchlist = { left: farRight - watchW, top: y, width: watchW, height: watchH };
    drones.top = y + watchH;
  } else if (rightWatch) watchlist = place(watchW, watchH, y + droneH, end);
  return { selected, overview, targetLeft, drones, watchlist };
}

/** Fall back to two rows only when the ordinary stack would cover another
 * window. A short desktop with a fighter tray can have just 248 px left. */
function fitShortPanels(
  desktop: Desktop, hudTop: boolean, carrier: boolean, panels: FlightPanels, bounds: ReturnType<typeof automaticPanels>,
) {
  const { selected, overview, drones, watchlist, targetLeft } = bounds;
  if (![selected, overview].some(p => intersects(p, drones) || intersects(p, watchlist)) &&
      !(drones && intersects(drones, watchlist))) return bounds;

  const rack = targetHudHeight(carrier, !!panels.effects);
  const required = 128 + (drones ? 120 : 76);
  const margin = Math.min(16, desktop.height - rack - required);
  if (margin < 8) return bounds;
  const top = hudTop ? rack : margin;
  const end = desktop.height - (hudTop ? margin : rack);
  const right = desktop.width - (desktop.right ?? 0) - 16;
  const bottomRight = hudTop ? Math.min(right, desktop.width - 80) : right;
  const left = Math.min(selected.left, right - 256 - 128);
  const watchWidth = !watchlist ? 0 : panels.watchlist === 2 ? 400 : 256;
  const droneWidth = drones ? 240 : 0;
  if (left - TARGET_ANCHOR_GAP - targetLeft >= MAX_TARGET_WIDTH &&
      bottomRight - watchWidth - droneWidth >= (desktop.left ?? 0)) {
    const h = Math.min(138, end - top - (drones ? 120 : 76));
    const watchTop = Math.max(top + h, Math.min(end - 76, top + 164));
    return {
      targetLeft,
      selected: { left, top, width: 256, height: h },
      overview: { left: left + 256, top, width: right - left - 256, height: h },
      drones: drones && { left: bottomRight - droneWidth, top: top + h, width: droneWidth, height: Math.min(156, end - top - h) },
      watchlist: watchlist && { left: bottomRight - droneWidth - watchWidth, top: watchTop, width: watchWidth, height: Math.min(160, end - watchTop) },
    };
  }

  // At 800 × 600 the wide Watch List and Drones fit under separate columns.
  // Leave at least one control row in Selected Item and one member in Watch List.
  const edge = bottomRight - watchWidth - PANEL_GAP;
  const side = desktop.left ?? 0;
  const droneLeft = Math.max(side, Math.min(side + 16, edge - 240));
  const w = Math.min(CHAT_MIN_WIDTH, edge - droneLeft);
  const h = Math.min(selected.height, end - top - 128 - 76);
  if (!drones || !watchlist || w < 240 || h < 92) return bounds;
  return {
    targetLeft,
    selected: { ...selected, top, height: h },
    overview: { left: selected.left, top: top + h, width: selected.width, height: 128 },
    drones: { left: droneLeft, top: end - 120, width: w, height: 120 },
    watchlist: { left: bottomRight - watchWidth, top: top + h + 128, width: watchWidth, height: end - top - h - 128 },
  };
}

/** The expanded panel the pilot just chose stays open. Other panels compact in
 * their display order. Keep every header reachable if even those cannot fit. */
export function fitInfoPanels(
  rows: readonly { id: number; height: number; header: number }[], available: number, active: number | null,
) {
  let height = rows.reduce((sum, row) => sum + row.height, 0);
  const compact: number[] = [];
  for (const row of rows) {
    if (height <= available) break;
    if (row.id === active || row.height <= row.header) continue;
    height -= row.height - row.header;
    compact.push(row.id);
  }
  return { compact, scroll: height > available };
}


/** SelectedItemWnd reserves the bottom row before sizing the item and portrait.
 * Use the content box because compact mode extends it into the window header. */
export function selectedItemLayout(width: number, height: number, count: number) {
  const small = width < Math.max(270, 32 + count * 36) || height < 78;
  const button = small ? 20 : 32;
  // Preserve the stock gap and insets when possible. Compact windows can be
  // as narrow as 196 px inside, just enough for nine 20 px hit targets.
  const spare = Math.max(0, width - count * button);
  const gap = Math.min(4, Math.floor(spare / (count + 1)));
  const inset = Math.min(16, Math.floor((spare - gap * Math.max(0, count - 1)) / 2));
  // Keep the action targets above the bottom resize handle. The shortest
  // windows can still fit two 16 px lines and the entire button row.
  const padding = Math.max(2, Math.min(16, Math.floor((height - button - 42) / 2)));
  const top = height - button - 2 * padding;
  const icon = top > 64 ? 64 : top > 32 ? 32 : 0;
  const bottom = Math.max(4, padding);
  return { small, gap, inset, bottom, above: 2 * padding - bottom, icon, short: top < 42 };
}

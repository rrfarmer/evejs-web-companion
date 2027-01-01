import { FIGHTER_TRAY_HEIGHT } from "./legacyFighters.ts";
import { LEGACY_HUD_WITH_BUFFS_HEIGHT } from "./legacyHudLayout.ts";
import { MAX_TARGET_WIDTH, TARGET_ANCHOR_GAP } from "./targetBarLayout.ts";

interface Desktop { width: number; height: number; left?: number; right?: number }
export interface PanelBounds { left: number; top: number; width: number; height: number }

const CHAT_MIN_WIDTH = 260;
const PANEL_GAP = 8;

interface SideHud {
  offset: number;
  top: boolean;
  readout: boolean;
  effects: number;
  fighters: boolean;
  timers?: boolean;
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

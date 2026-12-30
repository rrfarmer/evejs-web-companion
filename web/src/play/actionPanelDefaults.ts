import { FIGHTER_TRAY_HEIGHT } from "./legacyFighters.ts";
import { LEGACY_HUD_WITH_BUFFS_HEIGHT } from "./legacyHudLayout.ts";

interface Desktop { width: number; height: number; left?: number; right?: number }
export interface PanelBounds { left: number; top: number; width: number; height: number }

/** actionPanelDefaults stacks Selected Item and Overview under the same right margin.
 * Leave the legacy rack exposed when both panels and the HUD share the right side.
 * effectEdge is the right edge of the effect bar relative to the center of the desktop. */
export function actionPanelDefaults(desktop: Desktop, hudTop: boolean, carrier: boolean, effectEdge = 24) {
  const { width: w, height: h } = desktop;
  const width = Math.min(566, Math.max(256, w - (desktop.left ?? 0) - (desktop.right ?? 0) - 32));
  const left = Math.max(0, w - width - 16 - (desktop.right ?? 0));
  const height = h < 900 ? 138 : 174;
  const ideal = h < 900 ? 380 : h < 1020 ? 640 : 690;
  const overlap = w / 2 + effectEdge > left;
  const reserve = carrier ? FIGHTER_TRAY_HEIGHT + 16 : overlap ? LEGACY_HUD_WITH_BUFFS_HEIGHT + 8 : 208;
  // With the rack above the panels the stock notification badge is below them.
  const outer = hudTop ? 16 + 32 + 6 : 16;
  const gap = Math.max(16, Math.min(reserve, h - outer - height - 128));
  const top = hudTop ? gap : 16;
  const available = h - gap - outer - height;
  const selected: PanelBounds = { left, top, width, height };
  const overview: PanelBounds = {
    left, top: top + height, width, height: Math.max(128, Math.min(ideal, available)),
  };
  return { selected, overview };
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

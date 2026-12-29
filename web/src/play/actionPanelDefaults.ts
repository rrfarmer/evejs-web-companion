import { FIGHTER_TRAY_HEIGHT } from "./legacyFighters.ts";

interface Desktop { width: number; height: number; left?: number; right?: number }
export interface PanelBounds { left: number; top: number; width: number; height: number }

/** actionPanelDefaults stacks Selected Item and Overview under the same right margin.
 * Leave the legacy rack exposed when both panels and the HUD share the right side. */
export function actionPanelDefaults(desktop: Desktop, hudTop: boolean, carrier: boolean) {
  const { width: w, height: h } = desktop;
  const width = Math.min(566, Math.max(256, w - (desktop.left ?? 0) - (desktop.right ?? 0) - 32));
  const left = Math.max(0, w - width - 16 - (desktop.right ?? 0));
  const height = h < 900 ? 138 : 174;
  const ideal = h < 900 ? 380 : h < 1020 ? 640 : 690;
  const reserve = carrier ? FIGHTER_TRAY_HEIGHT + 16 : 208;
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

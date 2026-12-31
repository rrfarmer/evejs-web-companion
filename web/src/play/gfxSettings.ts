// The client's graphics settings (evegraphics/settings.py: the device group's shaderQuality, postProcessingQuality,
// textureQuality, lodQuality, shadowQuality, aoQuality, volumetricQuality, reflectionQuality, antiAliasing; the ui
// group's turretsEnabled, effectsEnabled, missilesEnabled, explosionEffectsEnabled, droneModelsEnabled,
// cameraShakeEnabled) as the play page keeps them: in the browser's storage, the system menu writing them and the views
// reading them each frame. Defaults as a high-classification device gets them.

import { cameraCenterPercent } from "./cameraCenter.ts";
import { normalizeCameraSliders } from "./cameraSettings.ts";
import { colorTheme, DEFAULT_COLORTHEMEID, highlightGlow, lighten, scaleSaturation } from "./colorThemes.ts";
import { applyHudTints, hudHueMask, ORIGINAL_COLORS, validHudColors, type HudColorSettings } from "./hudColors.ts";

export interface GfxSettings extends HudColorSettings {
  /** 1 low (SM_3_0_LO), 2 medium (SM_3_0_HI), 3 high (SM_3_0_DEPTH): device.GetShaderModelForShaderQuality. */
  shaderQuality: 1 | 2 | 3;
  /** 0 low (the post-process off: PostProcess.IsDisabled), 1 medium, 2 high. */
  postProcessingQuality: 0 | 1 | 2;
  /** 0 high, 1 medium, 2 low (the mip dropped). */
  textureQuality: 0 | 1 | 2;
  /** 1 low, 2 medium, 3 high (LOD_SETTINGS). */
  lodQuality: 1 | 2 | 3;
  /** 0 disabled, 1 low, 2 high (3 ray-traced: not offered here). */
  shadowQuality: 0 | 1 | 2;
  /** 0 off, 1 low, 2 medium, 3 high. */
  aoQuality: 0 | 1 | 2 | 3;
  volumetricQuality: 1 | 2 | 3 | 4;
  reflectionQuality: 1 | 2 | 3 | 4;
  turretsEnabled: boolean;
  effectsEnabled: boolean;
  missilesEnabled: boolean;
  explosionEffectsEnabled: boolean;
  droneModelsEnabled: boolean;
  cameraShakeEnabled: boolean;
  cameraOffset: number;
  cameraSensitivity: number;
  cameraInertia: number;
  cameraInvertY: boolean;
  invertCameraZoom: boolean;
  dynamicCameraMovement: boolean;
  /** uiColorSettings.show_window_bg_blur_setting (enableWindowBlur, default on). */
  windowBlur: boolean;
  /** window_transparency_setting (0 .. 1, default 1): with the blur. */
  windowTransparency: number;
  /** window_transparency_noblur_setting (0 .. 1, default 0.05): without it. */
  windowTransparencyNoBlur: number;
  /** window_transparency_light_mode_setting (windowTransparencyLightMode, 0 .. 1, default 1): the light-background windows'. */
  windowTransparencyLightMode: number;
  /** uiColorSvc's theme (settings.char.windows wndColorThemeID; colorThemes.DEFAULT_COLORTHEMEID Photon). */
  colorThemeID: string;
  /** The Audio panel (settings.public.audio): audioEnabled, masterVolume 0.8, uiGain 0.5, eveampGain (music) 0.5,
   *  evevoiceGain 0.7, worldVolume 0.7 - the client's defaults; useCombatMusic (audioSvc.GetCombatMusicUsage: 1). */
  audioEnabled: boolean;
  useCombatMusic: boolean;
  /** Suppress Turret Sounds (audioSvc.GetTurretSuppression: 0). */
  suppressTurret: boolean;
  /** Override with Old Jukebox (audioSvc.GetOldJukeboxOverride: useOldJukeboxOverride 0). */
  useOldJukeboxOverride: boolean;
  masterVolume: number;
  uiGain: number;
  eveampGain: number;
  evevoiceGain: number;
  worldVolume: number;
}

export const GFX_DEFAULTS: Readonly<GfxSettings> = {
  ...ORIGINAL_COLORS,
  shaderQuality: 3, postProcessingQuality: 2, textureQuality: 0, lodQuality: 3, shadowQuality: 2, aoQuality: 3,
  volumetricQuality: 3, reflectionQuality: 3, turretsEnabled: true, effectsEnabled: true, missilesEnabled: true,
  explosionEffectsEnabled: true, droneModelsEnabled: true, cameraShakeEnabled: true, cameraOffset: 0, dynamicCameraMovement: true,
  cameraSensitivity: 0, cameraInertia: 0, cameraInvertY: false, invertCameraZoom: false,
  windowBlur: true, windowTransparency: 1, windowTransparencyNoBlur: 0.05, windowTransparencyLightMode: 1, colorThemeID: DEFAULT_COLORTHEMEID,
  audioEnabled: true, useCombatMusic: true, suppressTurret: false, useOldJukeboxOverride: false, masterVolume: 0.8, uiGain: 0.5, eveampGain: 0.5, evevoiceGain: 0.7, worldVolume: 0.7,
};

import { setMipLevelSkipCount } from "../three/ddsTexture.ts";

const KEY = "companion.play.gfxSettings";
type Listener = (settings: Readonly<GfxSettings>) => void;
const listeners = new Set<Listener>();

function load(): GfxSettings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<GfxSettings>;
      const merged = { ...GFX_DEFAULTS } as Record<string, unknown>;
      for (const k of Object.keys(GFX_DEFAULTS)) {
        const v = (stored as Record<string, unknown>)[k];
        if (typeof v === typeof (GFX_DEFAULTS as Record<string, unknown>)[k]) merged[k] = v;
      }
      const ready = merged as unknown as GfxSettings;
      normalizeCameraSliders(ready);
      return { ...ready, cameraOffset: cameraCenterPercent(ready.cameraOffset), ...validHudColors(ready) };
    }
  } catch { /* storage refused: the defaults */ }
  return { ...GFX_DEFAULTS };
}

let current: GfxSettings = load();
// device.py ApplySettings: trinity.device.mipLevelSkipCount = textureQuality (textures loaded after it take it)
setMipLevelSkipCount(current.textureQuality);
applyWindowAppearance(current);

/** The settings now. */
export function gfx(): Readonly<GfxSettings> {
  return current;
}

/** Settings changed (the menu's combos and checkboxes apply at once, as the client's OnGraphicsSettingCombo does). */
export function setGfx(change: Partial<GfxSettings>): void {
  current = { ...current, ...change };
  current.cameraOffset = cameraCenterPercent(current.cameraOffset);
  normalizeCameraSliders(current);
  Object.assign(current, validHudColors(current));
  setMipLevelSkipCount(current.textureQuality);
  applyWindowAppearance(current);
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(current)); } catch { /* kept for this page only */ }
  for (const l of listeners) l(current);
}

/** ResetGraphicsSettings resets camera center, pitch inversion and both sliders.
 * Keep wheel inversion, camera shake and dynamic movement as the pilot chose. */
export function resetGfx(): void {
  // (the graphics only: the window appearance is the User Interface panel's)
  const { windowBlur: _b, windowTransparency: _t, windowTransparencyNoBlur: _n, windowTransparencyLightMode: _l, colorThemeID: _c, audioEnabled: _a,
    colorBlindMode: _mode, colorBlindHueMask: _hues,
    invertCameraZoom: _zoom, cameraShakeEnabled: _shake, dynamicCameraMovement: _movement,
    masterVolume: _m, uiGain: _u, eveampGain: _e, evevoiceGain: _v, worldVolume: _w, ...graphics } = GFX_DEFAULTS;
  setGfx(graphics);
}

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

/**
 * carbonui BlurredSceneUnderlay, every window's background: with the blur (enableWindowBlur, and the shader quality
 * above low: _IsBlurEnabled) the scene behind blurred at the brightness lerp(0, 0.2 focused / 0.3 not, transparency);
 * without it a fill of DEFAULT_BRIGHTNESS 0.04 at the opacity lerp(1, 0.95 focused / 0.75 not, transparency).
 */
export function windowAppearance(s: Readonly<GfxSettings> = current): { blur: boolean; bg: string; bgFocused: string; backdrop: string; backdropFocused: string; bgLight: string; bgLightFocused: string; backdropLight: string; backdropLightFocused: string } {
  const blur = s.windowBlur && s.shaderQuality > 1;
  // a window with the light background (IsLightBackground: the widgets) lerps on to BRIGHTNESS_LIGHT_IDLE 0.85 /
  // _IN_FOCUS 0.5 - without the blur to the opacity 0.3 / 0.7 - by windowTransparencyLightMode (1 by default)
  const light = Math.min(1, Math.max(0, s.windowTransparencyLightMode ?? 1));
  if (blur) {
    const t = Math.min(1, Math.max(0, s.windowTransparency));
    const idle = lerp(0, 0.3, t), focused = lerp(0, 0.2, t);
    return { blur, bg: "transparent", bgFocused: "transparent", bgLight: "transparent", bgLightFocused: "transparent",
      backdrop: `blur(6px) brightness(${idle.toFixed(3)})`, backdropFocused: `blur(6px) brightness(${focused.toFixed(3)})`,
      backdropLight: `blur(6px) brightness(${lerp(idle, 0.85, light).toFixed(3)})`, backdropLightFocused: `blur(6px) brightness(${lerp(focused, 0.5, light).toFixed(3)})` };
  }
  const t = Math.min(1, Math.max(0, s.windowTransparencyNoBlur));
  // UpdateColor: the fill is the theme's tint, its saturation scaled by SATURATION_MULTIPLIER_MAX 0.3 (+ 0.7 x the
  // transparency, which is 0 without the blur)
  const [r, g, b] = scaleSaturation(colorTheme(s.colorThemeID).tint, 0.3);
  const idle = lerp(1, 0.75, t), focused = lerp(1, 0.95, t);
  return { blur, backdrop: "none", backdropFocused: "none", backdropLight: "none", backdropLightFocused: "none",
    bg: `rgba(${r}, ${g}, ${b}, ${idle.toFixed(3)})`, bgFocused: `rgba(${r}, ${g}, ${b}, ${focused.toFixed(3)})`,
    bgLight: `rgba(${r}, ${g}, ${b}, ${lerp(idle, 0.3, light).toFixed(3)})`, bgLightFocused: `rgba(${r}, ${g}, ${b}, ${lerp(focused, 0.7, light).toFixed(3)})` };
}

function applyWindowAppearance(s: Readonly<GfxSettings>): void {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  const a = windowAppearance(s);
  applyHudTints(root.style, hudHueMask(s));
  root.style.setProperty("--win-bg", a.bg);
  root.style.setProperty("--win-bg-focused", a.bgFocused);
  root.style.setProperty("--win-backdrop", a.backdrop);
  root.style.setProperty("--win-backdrop-focused", a.backdropFocused);
  root.style.setProperty("--win-bg-light", a.bgLight);
  root.style.setProperty("--win-bg-light-focused", a.bgLightFocused);
  root.style.setProperty("--win-backdrop-light", a.backdropLight);
  root.style.setProperty("--win-backdrop-light-focused", a.backdropLightFocused);
  // the theme's colours for the page's chrome (play.css: the accent is its focus, the dim its focus_dark)
  const theme = colorTheme(s.colorThemeID);
  root.style.setProperty("--theme-focus", theme.focus);
  root.style.setProperty("--theme-focus-dark", theme.focusDark);
  root.style.setProperty("--theme-focus-bright", theme.id === DEFAULT_COLORTHEMEID ? "#8fd0e6" : lighten(theme.focus, 0.4));
  root.style.setProperty("--theme-focus-glow", highlightGlow(theme.focus));
  root.style.setProperty("--theme-accent", theme.accent);
  root.style.setProperty("--theme-alert", theme.alert);
  root.style.setProperty("--theme-tint", theme.tint);
}

/**
 * The LOD quality's Trinity settings (evegraphics/settings.py LOD_SETTINGS, applied by ApplyLodSettings; EveSpaceScene
 * passes them on divided by the camera's upscaling, 1 here): the visibility threshold (an object's estimated size across
 * in pixels below it is not drawn), the low and medium detail thresholds, and the LOD factor (the dynamic lights' cutoff
 * 7 px times it, Tr2LightManager::AdjustLightCutoff).
 */
export function lodSettings(s: Readonly<GfxSettings> = current): { visibility: number; lowDetail: number; mediumDetail: number; lodFactor: number } {
  const q = s.lodQuality;
  return q === 1 ? { visibility: 15, lowDetail: 140, mediumDetail: 480, lodFactor: 4 }
    : q === 2 ? { visibility: 6, lowDetail: 70, mediumDetail: 240, lodFactor: 2 }
    : { visibility: 3, lowDetail: 35, mediumDetail: 120, lodFactor: 1 };
}

export function onGfx(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * sceneRenderJobSpace.GetSpaceRenderingSettingsFromClientSettings: distortion and the dynamic lights only at high
 * shader quality; no ambient occlusion or reflections at low.
 */
export function spaceRendering(s: Readonly<GfxSettings> = current): { postProcess: boolean; distortion: boolean; shadows: boolean } {
  // (the shadow quality's combo is disabled at low shader quality: no shadows there)
  return { postProcess: s.postProcessingQuality !== 0, distortion: s.shaderQuality === 3, shadows: s.shadowQuality !== 0 && s.shaderQuality !== 1 };
}

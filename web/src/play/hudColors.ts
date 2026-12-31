// The hue picker belongs to the User Interface settings. Preserve the user's
// custom set when switching presets. A bit per hue keeps the original order.
export interface HudColorSettings {
  readonly colorBlindMode: number;
  readonly colorBlindHueMask: number;
}

export const HUD_HUES = ["Red", "Yellow", "Green", "Aqua", "Blue", "Pink"] as const;
const ALL = (1 << HUD_HUES.length) - 1;
export const ORIGINAL_COLORS = { colorBlindMode: 0, colorBlindHueMask: ALL } as const;
export const HUD_COLOR_MODES = [
  ["ColorBlindModeOff", "Off"],
  ["ColorBlindModeDeuteranopia", "Deuteranopia"],
  ["ColorBlindModeTritonopia", "Tritanopia"],
  ["ColorBlindModeCustom", "Custom"],
] as const;

const validMask = (mask: number): number => Number.isInteger(mask) && mask > 0 && mask <= ALL ? mask : ALL;

export function validHudColors(settings: HudColorSettings): HudColorSettings {
  const { colorBlindMode: mode, colorBlindHueMask: mask } = settings;
  return {
    colorBlindMode: Number.isInteger(mode) && mode >= 0 && mode < HUD_COLOR_MODES.length ? mode : 0,
    colorBlindHueMask: validMask(mask),
  };
}

export function hudHueMask(settings: HudColorSettings): number {
  switch (settings.colorBlindMode) {
    case 1: return (1 << 1) | (1 << 4); // yellow and blue
    case 2: return (1 << 0) | (1 << 3); // red and aqua
    case 3: return validMask(settings.colorBlindHueMask);
    default: return 0;
  }
}

export function toggleHudHue(settings: HudColorSettings, index: number): HudColorSettings {
  const mask = hudHueMask(settings);
  if (!mask || !Number.isInteger(index) || index < 0 || index >= HUD_HUES.length) return settings;
  return { colorBlindMode: 3, colorBlindHueMask: (mask ^ (1 << index)) || mask };
}

export type HudRgb = readonly [number, number, number];
const byte = (v: number) => Math.round(255 * v).toString(16).padStart(2, "0");
export const rgbHex = (rgb: HudRgb): string => "#" + rgb.map(byte).join("");

function fromHue(hue: number, saturation = 1, brightness = 1): HudRgb {
  const channel = (offset: number) => {
    const h = (hue * 6 + offset) % 6;
    return brightness * (1 - saturation * Math.max(0, Math.min(h, 4 - h, 1)));
  };
  return [channel(5), channel(3), channel(1)];
}

function hueOf([r, g, b]: HudRgb): number | null {
  const max = Math.max(r, g, b), delta = max - Math.min(r, g, b);
  if (max <= 0.3 || delta === 0) return null;
  const position = max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  return ((position + 6) % 6) / 6;
}

const roundHue = (v: number) => Math.round(v * 1000) / 1000;

/** carbonui.colorblind divides the wheel at 15 degrees. Alternate the
 * direction of the light-to-dark ramp so neighboring segments meet. */
function paletteColor(hue: number, mask: number): HudRgb {
  const enabled = HUD_HUES.map((_, i) => i).filter(i => mask & (1 << i));
  if (!enabled.length) return fromHue(hue);
  const edge = 1 / 24;
  const h = roundHue(hue <= edge ? 1 + hue : hue);
  const width = 1 / enabled.length;
  for (let i = 0; i < enabled.length; i++) {
    const start = roundHue(edge + i * width);
    if (h < start || h > roundHue(start + width)) continue;
    const band = enabled[(i + 1) % enabled.length]!;
    const t = Math.max(0, Math.min(1, (h - start) / width));
    const phase = 3 * (i % 2 === 0 ? t : 1 - t);
    const floor = 0.35 + enabled.length * 0.075;
    const saturation = 0.3 + 0.7 * Math.min(phase, 1, 3 - phase);
    const brightness = 1 - (1 - floor) * Math.max(0, Math.min(1, phase - 1));
    return fromHue(band / 6, saturation * (band === 4 ? 0.7 : 1), brightness);
  }
  return fromHue(hue);
}

export function hudColor(rgb: HudRgb, mask: number): HudRgb {
  const hue = mask ? hueOf(rgb) : null;
  return hue === null ? rgb : paletteColor(hue, mask);
}

/** The health mask mixes a neutral base with red damage. Leave the base,
 * alpha and edge antialiasing intact when the damage hue changes. */
export function tintDamageCells(data: Uint8ClampedArray, mask: number): void {
  if (!mask) return;
  const [r, g, b] = hudColor([1, 0, 0], mask);
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const amount = data[i]! - Math.max(data[i + 1]!, data[i + 2]!);
    if (amount <= 0) continue;
    data[i] = data[i]! - amount * (1 - r);
    data[i + 1] = data[i + 1]! + amount * g;
    data[i + 2] = data[i + 2]! + amount * b;
  }
}

export function hudPalette(mask: number): string[] {
  return Array.from({ length: 32 }, (_, i) => rgbHex(mask ? paletteColor(i / 32, mask) : fromHue(i / 32)));
}

// CSS variables let a live gauge, a module light and an open menu update
// without replacing their buttons or changing the ship's current settings.
export const HUD_TINTS = {
  unsafe: "#dd0000", partial: "#fbb338", safe: "#29f24b",
  running: "#3dab29", stopping: "#ff2100",
  hostile: "#b30000", attack: "#ff4d00", friendly: "#009999", support: "#00cccc",
  inSpace: "#d4ebff", inTube: "#78bf42",
  critical: "#cc0000", damaged: "#ff9900", grazed: "#fff200", missing: "#000000",
} as const;
type Tint = keyof typeof HUD_TINTS;
export const SAFETY_TINTS = ["unsafe", "partial", "safe"] as const;
export const hudTint = (name: Tint) => `var(--hud-${name}, ${HUD_TINTS[name]})`;

export function applyHudTints(style: Pick<CSSStyleDeclaration, "setProperty">, mask: number): void {
  for (const [key, hex] of Object.entries(HUD_TINTS)) {
    const code = parseInt(hex.substring(1), 16);
    const rgb: HudRgb = [(code >> 16) / 255, ((code >> 8) & 255) / 255, (code & 255) / 255];
    style.setProperty("--hud-" + key, mask ? rgbHex(hudColor(rgb, mask)) : hex);
  }
}

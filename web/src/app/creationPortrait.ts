import type { PortraitComplexion, PortraitEyes, PortraitFrame, PortraitHairPalette, PortraitHairstyle, PortraitHead,
  PortraitBackground } from "./api.ts";

type Triple = readonly [number, number, number];
export interface PortraitLight {
  readonly name: string;
  readonly position: Triple;
  readonly direction: Triple;
  readonly radius: number;
  readonly inner: number;
  readonly outer: number;
  readonly color: Triple;
}
interface Choice { readonly id: number; readonly name: string }
export type ClothingSlot = "topmiddle" | "bottomouter" | "feet";
export interface LightSettings {
  lightID: number;
  lightColorID: number;
  lightIntensity: number;
}
export interface PortraitScenes {
  readonly lights: readonly (Choice & { readonly lights: readonly PortraitLight[] })[];
  readonly lightColors: readonly (Choice & { readonly colors: Readonly<Record<string, Triple>> })[];
}
export interface CreationOptions extends PortraitScenes {
  readonly model: PortraitHead;
  readonly bloodlineID: number;
  readonly backgrounds: readonly PortraitBackground[];
  readonly complexions: readonly PortraitComplexion[];
  readonly eyes: PortraitEyes["styles"];
  readonly brows: readonly { readonly id: number; readonly asset: string }[];
  readonly hair: readonly PortraitHairstyle[];
  readonly hairColors: { readonly primary: readonly PortraitHairPalette[]; readonly secondary: readonly PortraitHairPalette[] };
  readonly clothing: Readonly<Record<ClothingSlot, readonly (Choice & { readonly asset: string })[]>>;
}

export interface PortraitSettings extends LightSettings {
  skin: number;
  eyes: number;
  eyeColor: number;
  brows: number;
  hair: number;
  primary: number;
  secondary: number;
  hairDarkness: number;
  topmiddle: number;
  bottomouter: number;
  feet: number;
  backgroundID: number;
  fieldOfView: number;
  yaw: number;
  pitch: number;
  offset: number;
}

export interface CreationShot extends PortraitSettings {
  readonly frame: PortraitFrame;
  readonly jpeg: string;
  readonly model: PortraitHead;
  readonly bloodlineID: number;
}

export interface PortraitAlbum {
  readonly active: number;
  readonly shots: readonly (CreationShot | null)[];
}

// Portrait keys overlap the module racks. Resolve only this step's commands.
export const PORTRAIT_COMMANDS = ["CmdPickPortrait0", "CmdPickPortrait1", "CmdPickPortrait2", "CmdPickPortrait3"] as const;

export function portraitSlotForKey(key: string | null, binding: (command: string) => string): number {
  return key ? PORTRAIT_COMMANDS.findIndex(command => binding(command) === key) : -1;
}

export function emptyAlbum(): PortraitAlbum {
  return { active: 0, shots: [null, null, null, null] };
}

export function keepSnapshot(album: PortraitAlbum, index: number, shot: CreationShot): PortraitAlbum {
  if (!Number.isInteger(index) || index < 0 || index >= album.shots.length) return album;
  return { active: index, shots: album.shots.map((old, i) => i === index ? shot : old) };
}

export function initialSettings(o: CreationOptions): PortraitSettings {
  const hair = o.hair.find(h => h.style.startsWith("hair_slick") || h.style.startsWith("hair_shortcut"))
    ?? o.hair.find(h => !h.style.startsWith("hair_implant_"));
  return {
    skin: o.complexions[4]?.id ?? o.complexions[0]!.id, eyes: o.eyes[0]!.id, eyeColor: o.eyes[0]!.palettes[0]!.id,
    brows: o.brows[0]!.id, hair: hair?.id ?? 0, primary: o.hairColors.primary[0]!.id, secondary: o.hairColors.secondary[0]!.id,
    hairDarkness: 0.65, topmiddle: o.clothing.topmiddle[0]!.id, bottomouter: o.clothing.bottomouter[0]!.id, feet: o.clothing.feet[0]!.id,
    backgroundID: o.backgrounds[0]!.id, lightID: o.lights[0]!.id, lightColorID: o.lightColors[0]!.id,
    lightIntensity: 0.5, fieldOfView: 0.4, yaw: 0, pitch: 0, offset: -0.14,
  };
}

export function settingsOf(shot: CreationShot): PortraitSettings {
  const { frame, jpeg, model, bloodlineID, ...settings } = shot;
  return settings;
}

export function sameSettings(left: PortraitSettings, right: PortraitSettings): boolean {
  return (Object.keys(left) as (keyof PortraitSettings)[]).every(key => left[key] === right[key]);
}

export function savedLights(scenes: PortraitScenes, read: (key: string) => number | null): LightSettings | null {
  const lightID = read("lightID"), lightColorID = read("lightColorID"), lightIntensity = read("lightIntensity");
  if (lightID == null || !scenes.lights.some(r => r.id === lightID) ||
      lightColorID == null || !scenes.lightColors.some(c => c.id === lightColorID) ||
      lightIntensity == null || !Number.isFinite(lightIntensity) || lightIntensity < 0 || lightIntensity > 1) return null;
  return { lightID, lightColorID, lightIntensity };
}

// Native camera coordinates. Preserve the precise saved position, target and distance until the user moves a slider.
export function turnPortrait<T extends PortraitFrame>(frame: T, yaw: number, pitch: number, rise: number): T {
  if (yaw === 0 && pitch === 0 && rise === 0) return frame;
  const [x, y, z] = frame.target;
  const [u, v, w] = frame.position;
  const horizontal = Math.hypot(u - x, w - z);
  const distance = Math.hypot(horizontal, v - y);
  const h = Math.atan2(u - x, w - z) + yaw * Math.PI / 180;
  const a = Math.atan2(v - y, horizontal) + pitch * Math.PI / 180;
  const elevation = Math.max(-1.45, Math.min(1.45, a));
  const r = distance * Math.cos(elevation);
  return { ...frame, target: [x, y + rise, z],
    position: [x + r * Math.sin(h), y + rise + distance * Math.sin(elevation), z + r * Math.cos(h)] };
}

export function lightsFor(scenes: PortraitScenes, settings: LightSettings): PortraitLight[] | undefined {
  const rig = scenes.lights.find(r => r.id === settings.lightID);
  const tint = scenes.lightColors.find(c => c.id === settings.lightColorID);
  return rig && tint ? portraitLighting(rig.lights, tint.colors, settings.lightIntensity) : undefined;
}

// Match by name, even when the two files put the lights in a different order.
export function portraitLighting(lights: readonly PortraitLight[], colors: Readonly<Record<string, Triple>>,
  intensity: number): PortraitLight[] {
  const gain = 0.75 + intensity / 2;
  return lights.map(light => {
    const [r, g, b] = colors[light.name] ?? light.color;
    return { ...light, color: [r * gain, g * gain, b * gain] };
  });
}

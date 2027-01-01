// The client's UI sounds (GetAudioService().SendUIEvent(name) / PlaySound(uiconst.SOUND_*)): a Wwise event by name,
// its id the FNV-1 hash of the lowercase name, played as the sound the extractor found it plays
// (tools/client-extract/audio.mjs: /client-assets/audio/events.json, the sounds by event id - "<bank>/<source id>" or
// "streamed/<source id>", a container's several - each an Ogg Vorbis rebuilt from the client's Wwise Vorbis). An
// event with nothing found plays nothing. Its loudness: the Audio panel's master volume x its UI sound level
// (gfxSettings; the client feeds them to Wwise, whose curves are not read here: taken as plain gains), nothing while
// audio is off.

import { gfx, onGfx } from "./gfxSettings.ts";
import { FlightVoiceQueue } from "./flightVoiceQueue.ts";

/** Wwise's ids: FNV-1 32-bit of the lowercase name (AK::SoundEngine::GetIDFromString). */
export function wwiseId(name: string): number {
  let h = 2166136261;
  for (const c of new TextEncoder().encode(name.toLowerCase())) {
    h = Math.imul(h, 16777619) >>> 0;
    h = (h ^ c) >>> 0;
  }
  return h;
}

type FadeIn = readonly [milliseconds: number, interpolation: number];
/** A layer's alternatives, distance crossfade and Play-action fade-in. */
type Layer = string[] | { s: string[]; d?: [number, number, number][]; f?: FadeIn };
type PickedSound = { sound: string; gain: number; fadeIn?: FadeIn };
/** events.json's entry: layers (older lists: alternatives, or one sound). */
type EventSounds = string | string[] | Layer[];

/**
 * A segment's shape, AkCurveInterpolation, as the client's Wwise engine evaluates it (_audio2.dll at RVA 0x179950:
 * (t, from, to, interpolation) -> from + (to - from) x shape(t), its switch's table at 0x179c80 for 0 .. 8, its own
 * polynomials and constants): 0 Log3, 1 Sine, 2 Log1, 3 InvSCurve, 4 Linear, 5 SCurve, 6 Exp1, 7 SineRecip, 8 Exp3
 * (9 Constant: the segment's first value).
 */
export function curveShape(kind: number, t: number): number {
  switch (kind) {
    case 0: return 1 - (1 - t) ** 3;
    case 1: {
      // a polynomial for sin(t pi / 2)
      const x = t * (Math.PI / 2);
      const k = 0.286479 - 0.0911891 * x;
      return t * k * (Math.PI * t) - x * k * t * t + (0.986761 - 0.314096 * x) * x;
    }
    case 2: return t * (3 - t) / 2;
    case 3: {
      // the inverted S, by halves: a polynomial for sin(t pi) / 2 up to the middle, 1 - sin(pi - t pi) / 2 after it
      const half = (x: number) => { const y = x * x; return (((0.00415316 - 9.18183e-5 * y) * y - 0.0833241) * y + 0.499998) * x; };
      return t <= 0.5 ? half(t * Math.PI) : 1 - half(Math.PI - t * Math.PI);
    }
    case 5: {
      // a polynomial for (1 - cos(t pi)) / 2
      const y = t * t * 9.86961;
      return Math.min(1, ((0.000484834 * y - 0.0196138) * y + 0.247675) * y + 0.000696702);
    }
    case 6: return t * (t + 1) / 2;
    case 7: {
      // 1 - a polynomial for cos(t pi / 2)
      const u = t * t * 2.4674;
      return 1 - (((0.0414877 - 0.00127121 * u) * u - 0.499912) * u + 0.999993);
    }
    case 8: return t * t * t;
    default: return t;
  }
}
/** A Wwise curve at x (each segment by its first point's interpolation): the first point's value before it, the last's after. */
export function curveAt(points: readonly [number, number, number][], x: number): number {
  if (!points.length) return 1;
  if (x <= points[0]![0]) return points[0]![1];
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0, kind] = points[i]!, [x1, y1] = points[i + 1]!;
    if (x > x1) continue;
    if (kind === 9 || x1 === x0) return y0;
    return y0 + (y1 - y0) * curveShape(kind, (x - x0) / (x1 - x0));
  }
  return points[points.length - 1]![1];
}
let events: Promise<Record<string, EventSounds>> | null = null;
/** One alternative of each of an event's layers (they sound together), with its gain at that distance. */
function pick(found: EventSounds | null, distance = 0): PickedSound[] {
  if (found === null) return [];
  const layers: Layer[] = typeof found === "string" ? [[found]] : found.length && typeof found[0] !== "string" ? found as Layer[] : [found as string[]];
  const out: PickedSound[] = [];
  for (const l of layers) {
    const choices = Array.isArray(l) ? l : l.s;
    if (!choices.length) continue;
    const gain = Array.isArray(l) || !l.d ? 1 : curveAt(l.d, distance);
    if (gain <= 0.001) continue;
    out.push({ sound: choices[Math.floor(Math.random() * choices.length)]!, gain, fadeIn: Array.isArray(l) ? undefined : l.f });
  }
  return out;
}
let context: AudioContext | null = null;
/** The page's one audio context (the music's too). */
export function audioContext(): AudioContext {
  context ??= new AudioContext();
  return context;
}
// audioEnabled (CmdToggleAudio, the Audio panel): uicore.audioHandler Activate / Deactivate - the whole of the page's
// sound, sounds already playing and looping included, suspended with it and resumed with it
let audioOn = gfx().audioEnabled;
onGfx((settings) => {
  if (settings.audioEnabled === audioOn) return;
  audioOn = settings.audioEnabled;
  if (!context) return;
  void (audioOn ? context.resume() : context.suspend()).catch(() => {});
});
const decoded = new Map<string, Promise<AudioBuffer | null>>();
/** The sounds a "<name>_play" event started and has playing (a "<name>_stop" event ends them, as its Stop action does). */
const playing = new Map<string, Set<AudioBufferSourceNode>>();
const sourceGains = new WeakMap<AudioBufferSourceNode, GainNode>();
/** Every UI event asked to play (for checks): its name and what was found for it. */
export const uiAudioLog: { name: string; sound: string | null; state?: AudioContextState; played?: boolean; distance?: number }[] = [];
const flightVoices = new FlightVoiceQueue();

/** The effects' sounds by guid (tools/client-extract/audio.mjs: fxSounds.json - each event, its time, source or target). */
let fxSounds: Promise<Record<string, { event: string; time: number; at: "source" | "target" }[]>> | null = null;
export function fxSoundsOf(): Promise<Record<string, { event: string; time: number; at: "source" | "target" }[]>> {
  fxSounds ??= fetch("/client-assets/audio/fxSounds.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return fxSounds;
}

/**
 * The explosions' sounds (tools/client-extract/audio.mjs: explosionSounds.json): by type its bucket and race; by bucket
 * and race the explosions it may play, each with its chance weight and its sounds.
 */
export interface ExplosionSounds {
  types: Record<string, [number, string | null]>;
  buckets: Record<string, Record<string, { w: number; ls?: number; gs?: number; s: { event: string; time: number; k?: "l" | "g" }[] }[]>>;
}
let explosions: Promise<ExplosionSounds> | null = null;
export function explosionSoundsOf(): Promise<ExplosionSounds> {
  explosions ??= fetch("/client-assets/audio/explosionSounds.json").then((r) => (r.ok ? r.json() : { types: {}, buckets: {} })).catch(() => ({ types: {}, buckets: {} }));
  return explosions;
}
/** GetRandomExplosion: one of a type's bucket's explosions for its race (else the default's), by their chances. */
/** One of a type's bucket's explosions, by its chance: its sounds, each with its emitter's scaling (the bucket's local or global scale). */
export function pickExplosion(table: ExplosionSounds, typeID: number, part?: "l" | "g"): { event: string; time: number; scale: number }[] {
  const t = table.types[String(typeID)];
  if (!t) return [];
  const bucket = table.buckets[String(t[0])];
  const list = bucket?.[t[1] ?? ""] ?? bucket?.["default"] ?? Object.values(bucket ?? {})[0] ?? [];
  const total = list.reduce((n, o) => n + o.w, 0);
  let r = Math.random() * total;
  const chosen = list.find((o) => (r -= o.w) <= 0) ?? list[list.length - 1];
  return (chosen?.s ?? []).filter((s) => part === undefined || s.k === part)
    .map((s) => ({ event: s.event, time: s.time, scale: s.k === "l" ? chosen!.ls ?? 1 : s.k === "g" ? chosen!.gs ?? 1 : 1 }));
}

function eventsMap(): Promise<Record<string, EventSounds>> {
  // (the sounds' own properties asked with the events, so the first sound played has them)
  askSoundProps();
  events ??= fetch("/client-assets/audio/events.json").then((r) => (r.ok ? r.json() as Promise<Record<string, EventSounds>> : {})).catch(() => ({}));
  return events;
}

type Vec3 = { x: number; y: number; z: number };
/** A sound's file: events.json names it with its extension (.ogg Vorbis, .wav PTADPCM); older lists without one: .ogg. */
const soundUrl = (sound: string): string => `/client-assets/audio/${sound}${/\.(ogg|wav)$/.test(sound) ? "" : ".ogg"}`;
/** The listener: the camera (Wwise's listener is the camera's), its place and its forward and up directions. */
let listenerAt: Vec3 = { x: 0, y: 0, z: 0 };
export function setListener(at: Vec3, forward: Vec3, up: Vec3): void {
  listenerAt = { x: at.x, y: at.y, z: at.z };
  if (!context) return;
  const l = context.listener;
  if (l.positionX) {
    l.positionX.value = at.x; l.positionY.value = at.y; l.positionZ.value = at.z;
    l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
    l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
  }
}

/** The sounds' own properties (soundProps.json: v its volume in dB, l its loop count - 0 for ever, a its attenuation, m under the turret suppression, p its pitch in cents). */
let soundProps: Record<string, { v?: number; l?: number; a?: number; m?: number; p?: number }> = {};
/** The turret suppression's compressor (muffler.json: threshold dB, ratio, attack s, release s, output gain dB). */
let muffler: { threshold: number; ratio: number; attack: number; release: number; gain: number } | null = null;
let soundPropsReady: Promise<void> | null = null;
/** The attenuations (attenuations.json: each one's volume curve by distance - s its scaling, p its points). */
let attenuations: Record<string, { s: number; p: [number, number, number][] }> = {};
let attenuationsReady: Promise<void> | null = null;
function askSoundProps(): Promise<void> {
  soundPropsReady ??= fetch("/client-assets/audio/soundProps.json").then((r) => (r.ok ? r.json() : {})).then((j) => { soundProps = j as typeof soundProps; }).catch(() => {});
  return soundPropsReady;
}
function askAttenuations(): Promise<void> {
  askSoundProps();
  void fetch("/client-assets/audio/muffler.json").then((r) => (r.ok ? r.json() : null)).then((j) => { muffler ??= j as typeof muffler; }).catch(() => {});
  attenuationsReady ??= fetch("/client-assets/audio/attenuations.json").then((r) => (r.ok ? r.json() : {})).then((j) => { attenuations = j as typeof attenuations; }).catch(() => {});
  return attenuationsReady;
}
/**
 * A sound's attenuation at a distance (m): its volume curve there - a dB-scaled curve's value y read as the gain 1 + y
 * (-1 silent, at its max distance), an unscaled one's as dB; 1 for a sound with none (Wwise does not attenuate it).
 */
export function attenuationAt(sound: string, distance: number, scale = 1): number {
  const a = soundProps[sound]?.a;
  const curve = a === undefined ? undefined : attenuations[String(a)];
  if (!curve || !curve.p.length) return 1;
  // (an emitter's attenuation scaling factor stretches the curve's distances: SetAttenuationScalingFactor)
  const y = curveAt(curve.p, distance / (scale > 0 ? scale : 1));
  return curve.s === 2 ? Math.max(0, Math.min(1, 1 + y)) : Math.pow(10, y / 20);
}
/**
 * With Suppress Turret Sounds on, a sound under the turret mixers goes through their compressor (the Wwise Compressor
 * the muffler RTPC un-bypasses: hard knee; its output gain after it); else straight to the node given.
 */
function muffled(ctx: AudioContext, sound: string, next: AudioNode): AudioNode {
  if (!gfx().suppressTurret || !soundProps[sound]?.m || !muffler) return next;
  const c = new DynamicsCompressorNode(ctx, { threshold: Math.max(-100, muffler.threshold), ratio: Math.min(20, Math.max(1, muffler.ratio)), knee: 0,
    attack: Math.min(1, muffler.attack), release: Math.min(1, muffler.release) });
  const g = new GainNode(ctx, { gain: Math.pow(10, muffler.gain / 20) });
  c.connect(g).connect(next);
  return c;
}
/** A panner that only places the sound (its fall-off is the sound's attenuation curve, applied as a gain). */
function placer(ctx: AudioContext, at: Vec3): PannerNode {
  return new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "linear", refDistance: 1, maxDistance: 1e12, rolloffFactor: 0,
    positionX: at.x, positionY: at.y, positionZ: at.z });
}
/**
 * A sound's own level as a gain (its volume property in dB), whether it loops for ever, and its pitch as a playback rate
 * (its and its parents' Pitch properties in cents: Wwise resamples, so the rate 2^(cents / 1200)).
 */
export function ownOf(sound: string): { gain: number; loop: boolean; rate: number } {
  askSoundProps();
  const p = soundProps[sound];
  return { gain: p?.v !== undefined ? Math.pow(10, p.v / 20) : 1, loop: p?.l === 0, rate: p?.p ? Math.pow(2, p.p / 1200) : 1 };
}

/** A sound's buffer, decoded once. */
function bufferOf(ctx: AudioContext, sound: string): Promise<AudioBuffer | null> {
  if (!decoded.has(sound)) decoded.set(sound, fetch(soundUrl(sound)).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).catch(() => null));
  return decoded.get(sound)!;
}

/**
 * An event's sounds started: one alternative of each layer, together, through the node given (a gain, a panner); the
 * sources kept under the event's name for its stop event.
 */
async function start(name: string, sounds: { sound: string; gain: number }[], volume: number,
  out: (ctx: AudioContext, sound: string) => AudioNode, entry: (typeof uiAudioLog)[number],
  key = name.toLowerCase(), signal?: AbortSignal, voice = false): Promise<boolean> {
  context ??= new AudioContext();
  if (context.state === "suspended" && gfx().audioEnabled) await context.resume().catch(() => {});
  const ctx = context;
  entry.state = ctx.state;
  const buffers = await Promise.all(sounds.map((s) => bufferOf(ctx, s.sound)));
  if (signal?.aborted) return false;
  const set = playing.get(key) ?? new Set<AudioBufferSourceNode>();
  playing.set(key, set);
  const ended: Promise<void>[] | null = voice ? [] : null;
  let spoken = false;
  for (const [n, buffer] of buffers.entries()) {
    if (!buffer) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const own = ownOf(sounds[n]!.sound);
    source.loop = own.loop && !voice;
    source.playbackRate.value = own.rate;
    const gain = ctx.createGain();
    gain.gain.value = volume * sounds[n]!.gain * own.gain;
    sourceGains.set(source, gain);
    source.connect(gain).connect(out(ctx, sounds[n]!.sound));
    set.add(source);
    const abortVoice = () => { source.stop(); };
    if (voice) signal?.addEventListener("abort", abortVoice, { once: true });
    source.onended = () => {
      set.delete(source);
      if (voice) signal?.removeEventListener("abort", abortVoice);
    };
    ended?.push(new Promise<void>(resolve => source.addEventListener("ended", () => resolve(), { once: true })));
    source.start();
    entry.played = true;
    // A voice event can also include a separate effect in the same cue.
    if (voice && sounds[n]!.sound.startsWith("voice-en/")) spoken = true;
  }
  // The next announcement can start after every layer of this one has finished.
  if (ended) await Promise.all(ended);
  return spoken && !signal?.aborted;
}

/**
 * An emitter's event (AudEmitter.SendEvent) in the world: its sounds placed at the point (the view's frame, as the
 * listener's), at master x World level, each sound by its attenuation curve at the emitter's distance - its
 * distances times the emitter's scaling factor (1 unless the client sets one: the effects' and explosions'). Given an
 * emitter, its sounds are kept under it until stopEmitter (an effect's emitter going with the effect).
 */
export async function playWorldEvent(name: string, at: Vec3, scale = 1, emitter?: string, signal?: AbortSignal): Promise<void> {
  // the layers' crossfades by the emitter's distance from the listener (their RTPC bound to Distance)
  const distance = Math.hypot(at.x - listenerAt.x, at.y - listenerAt.y, at.z - listenerAt.z);
  await Promise.all([askAttenuations(), askSoundProps()]);
  const sounds = pick((await eventsMap())[String(wwiseId(name))] ?? null, distance)
    .map((s) => ({ ...s, gain: s.gain * attenuationAt(s.sound, distance, scale) }))
    .filter((s) => s.gain > 0.001);
  const entry: (typeof uiAudioLog)[number] = { name, sound: sounds.map((s) => `${s.sound}@${s.gain.toFixed(2)}`).join(" + ") || null, distance };
  uiAudioLog.push(entry);
  const settings = gfx();
  const volume = settings.audioEnabled ? settings.masterVolume * settings.worldVolume : 0;
  if (!sounds.length || volume <= 0 || signal?.aborted) return;
  await start(name, sounds, volume, (ctx, sound) => {
    const panner = placer(ctx, at);
    panner.connect(ctx.destination);
    return muffled(ctx, sound, panner);
  }, entry, emitter === undefined ? name.toLowerCase() : `${emitter}|${name.toLowerCase()}`, signal);
}

/** An emitter gone (an effect stopped: the client's effect removes its observer, whose AudEmitter's sounds end): every sound it started, stopped. */
export function stopEmitter(emitter: string): number {
  let n = 0;
  for (const [key, set] of playing) {
    if (!key.startsWith(`${emitter}|`)) continue;
    for (const s of set) { try { s.stop(); n++; } catch { /* already over */ } }
    playing.delete(key);
  }
  return n;
}

/**
 * The effects' emitter scaling by their client class (the effects table's type: eve/client/script/environment/effects,
 * each class's Prepare and Start followed through its own and its parents' calls, the last scaling set winning):
 * a number k - GenericEffect.AddSoundToEffect(k) -> ScaleEffectAudioEmitter: the effect's ball's radius^0.95 x 33 x k;
 * "stretch" - StretchEffect.ScaleEffectAudioEmitters: the source's and the destination's emitters each by its own
 * ball's radius^0.95 x 33; a class not listed sets none (SuperWeapon's override returns at once; the turrets, beams,
 * missiles, EveStretch3 ...): its emitters keep their attenuations as authored.
 */
const EFFECT_AUDIO_SCALING: Readonly<Record<string, number | "stretch">> = {
  ShipEffect: 2, Warping: 2, WarpDisruptFieldGenerating: 2, MicroJumpDriveEngage: 2, MicroJumpDriveJump: 2,
  JumpIn: 2, JumpOut: 2, JumpOutAbyssal: 2, JumpOutAbyssalBetween: 2, JumpOutWormhole: 2, JumpPortal: 2, JumpPortalBO: 2,
  JumpDriveIn: 2, JumpDriveInBO: 2, JumpDriveOut: 2, JumpDriveOutBO: 2,
  ImpactEffect: 4, ShipRenderTargetedEffect: 4,
  ShipRenderEffect: 1, Cloak: 1, CloakNoAnim: 1, CloakRegardless: 1, Uncloak: 1, PointDefense: 1, TriageMode: 1, SkinChange: 1,
  WarpFlashIn: 0.001, WarpFlashOut: 0.0007,
  StretchEffect: "stretch", LocatorStretchEffect: "stretch", TurretStretchEffect: "stretch", BoundsToCenterStretchEffect: "stretch",
  DamageLocatorToDamageLocatorStretchEffect: "stretch",
};
let effectTypes: Promise<Record<string, { type?: string }>> | null = null;
/** An effect's sounds' emitter scaling: its class's rule at the ball it sounds at (radius in m; 35 where unknown, as GetEffectRadius). */
export async function effectAudioScale(guid: string, radius: number | null): Promise<number> {
  effectTypes ??= fetch("/client-assets/effects.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const rule = EFFECT_AUDIO_SCALING[(await effectTypes)[guid]?.type ?? ""];
  if (rule === undefined) return 1;
  const r = radius !== null && radius > 0 ? radius : 35;
  return Math.pow(r, 0.95) * 33 * (rule === "stretch" ? 1 : rule);
}

/** The types' ambient sounds (tools/client-extract/audio.mjs: typeSounds.json - typeID -> its Wwise event). */
let typeSounds: Promise<Record<string, string>> | null = null;
export function typeSoundsOf(): Promise<Record<string, string>> {
  typeSounds ??= fetch("/client-assets/audio/typeSounds.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return typeSounds;
}

/** A looping sound in the world: moved with its object, stopped when it is let go. */
export interface WorldLoop { move(at: Vec3, level?: number): void; stop(fadeMs?: number): void }
/**
 * An ambient event at an object (SetupAmbientAudio / PlayAmbientAudio): its sounds looped (the ship sounds are
 * loops in Wwise - the loop flag is not read from the bank here), placed and moved with the object, at master x
 * World level, until stopped (the client's shipsounds_stop as the camera looks elsewhere).
 */
export function playWorldLoop(name: string, at: Vec3, signal?: AbortSignal, scale = 1): Promise<WorldLoop> {
  return playMovingWorldSound(name, at, true, signal, scale);
}

/** A moving emitter's event, with the loop flags from its sound bank. */
export function playMovingWorldEvent(name: string, at: Vec3, signal?: AbortSignal, scale = 1): Promise<WorldLoop & { readonly active: boolean }> {
  return playMovingWorldSound(name, at, false, signal, scale);
}

async function playMovingWorldSound(name: string, at: Vec3, forceLoop: boolean, signal?: AbortSignal, scale = 1): Promise<WorldLoop & { readonly active: boolean }> {
  const distance = Math.hypot(at.x - listenerAt.x, at.y - listenerAt.y, at.z - listenerAt.z);
  await Promise.all([askAttenuations(), askSoundProps()]);
  const sounds = pick((await eventsMap())[String(wwiseId(name))] ?? null, distance);
  const entry: (typeof uiAudioLog)[number] = { name, sound: sounds.map((s) => s.sound).join(" + ") || null, distance };
  uiAudioLog.push(entry);
  const volume = () => {
    const settings = gfx();
    return settings.audioEnabled ? settings.masterVolume * settings.worldVolume : 0;
  };
  const nodes = new Set<{ source: AudioBufferSourceNode; panner: PannerNode; gain: GainNode; envelope: GainNode; base: number;
    sound: string; opening: (time: number) => number }>();
  const handle = {
    get active() { return nodes.size > 0; },
    move(p: Vec3, level = 1) {
      // (its attenuation followed as it or the camera moves)
      const d = Math.hypot(p.x - listenerAt.x, p.y - listenerAt.y, p.z - listenerAt.z);
      const gain = volume() * level;
      for (const n of nodes) {
        n.panner.positionX.value = p.x; n.panner.positionY.value = p.y; n.panner.positionZ.value = p.z;
        n.gain.gain.value = gain * n.base * attenuationAt(n.sound, d, scale);
      }
    },
    stop(fadeMs = 0) {
      for (const node of nodes) {
        const now = node.source.context.currentTime;
        const end = now + fadeMs / 1000;
        if (fadeMs > 0) {
          const envelope = node.envelope.gain;
          envelope.cancelScheduledValues(0);
          envelope.setValueAtTime(node.opening(now), now);
          envelope.linearRampToValueAtTime(0, end);
        }
        try { node.source.stop(end); } catch { /* over */ }
      }
      if (fadeMs <= 0) nodes.clear();
    },
  };
  if (!sounds.length || volume() <= 0 || signal?.aborted) return handle;
  context ??= new AudioContext();
  const ctx = context;
  if (ctx.state === "suspended" && gfx().audioEnabled) void ctx.resume().catch(() => {});
  entry.state = ctx.state;
  const buffers = await Promise.all(sounds.map((s) => bufferOf(ctx, s.sound)));
  if (signal?.aborted) return handle;
  for (const [n, buffer] of buffers.entries()) {
    if (!buffer) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const sound = sounds[n]!.sound;
    const own = ownOf(sound);
    source.loop = forceLoop || own.loop;
    source.playbackRate.value = own.rate;
    const gain = ctx.createGain();
    const envelope = ctx.createGain();
    const base = sounds[n]!.gain * own.gain;
    gain.gain.value = volume() * base * attenuationAt(sound, distance, scale);
    const panner = placer(ctx, at);
    panner.connect(ctx.destination);
    source.connect(envelope).connect(gain).connect(forceLoop ? panner : muffled(ctx, sound, panner));
    const fadeIn = forceLoop ? undefined : sounds[n]!.fadeIn;
    const startAt = ctx.currentTime;
    const seconds = (fadeIn?.[0] ?? 0) / 1000;
    const shape = fadeIn?.[1] ?? 4;
    const opening = (now: number) => {
      if (seconds <= 0 || now >= startAt + seconds) return 1;
      const t = Math.max(0, (now - startAt) / seconds);
      return shape === 9 ? 0 : curveShape(shape, t);
    };
    if (seconds > 0) {
      if (shape === 4) {
        envelope.gain.setValueAtTime(0, startAt);
        envelope.gain.linearRampToValueAtTime(1, startAt + seconds);
      } else {
        const samples = Float32Array.from({ length: 33 }, (_, i) => opening(startAt + seconds * i / 32));
        samples[0] = 0;
        samples[32] = 1;
        envelope.gain.setValueCurveAtTime(samples, startAt, seconds);
      }
    }
    const node = { source, panner, gain, envelope, base, sound, opening };
    nodes.add(node);
    source.onended = () => {
      nodes.delete(node);
      source.disconnect();
      envelope.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    source.start(startAt);
    entry.played = true;
  }
  handle.move(at);
  return handle;
}

/** Release the sounds started by a UI event, including its looping layers. */
export function stopUiSound(name: string, fadeMs = 0): void {
  const key = name.toLowerCase();
  for (const source of playing.get(key) ?? []) {
    try {
      const volume = sourceGains.get(source)?.gain;
      if (volume && fadeMs > 0) {
        const now = source.context.currentTime;
        const end = now + fadeMs / 1000;
        volume.setValueAtTime(volume.value, now);
        volume.linearRampToValueAtTime(0, end);
        source.stop(end);
      } else source.stop();
    } catch { /* already over */ }
  }
  playing.delete(key);
}

/** SendUIEvent: the event's sounds played once, now (the first call after a user gesture starts the audio). */
export async function playUiEvent(name: string, signal?: AbortSignal,
  options: { playStopCue?: boolean; fadeOutMs?: number; voice?: boolean; onVoiceEnded?: () => void } = {}): Promise<void> {
  if (signal?.aborted) return;
  // Most stop events just release the play's sources. Warp preparation also has a separate authored stop cue.
  const stop = /^(.*)_stop$/i.exec(name);
  if (stop) {
    stopUiSound(`${stop[1]}_play`, options.fadeOutMs);
    if (!options.playStopCue) {
      uiAudioLog.push({ name, sound: null, played: false });
      return;
    }
  }
  const sounds = pick((await eventsMap())[String(wwiseId(name))] ?? null);
  if (signal?.aborted) return;
  const entry: (typeof uiAudioLog)[number] = { name, sound: sounds.map((s) => s.sound).join(" + ") || null };
  uiAudioLog.push(entry);
  // The normal UI mix plays immediately. Localized pilot announcements use
  // the voice volume and one queue, including messages from ClientDialogs.
  const voice = options.voice ?? (sounds.length > 0 && sounds.every(s => s.sound.startsWith("voice-en/")));
  const play = async () => {
    const settings = gfx();
    const volume = settings.audioEnabled ? settings.masterVolume * (voice ? settings.evevoiceGain : settings.uiGain) : 0;
    if (!sounds.length || volume <= 0) return;
    const spoken = await start(name, sounds, volume, ctx => ctx.destination, entry, undefined, signal, voice);
    if (spoken && !signal?.aborted) options.onVoiceEnded?.();
  };
  if (!voice) return play();
  if (audioOn && sounds.length) await flightVoices.enqueue(name, play, signal);
}

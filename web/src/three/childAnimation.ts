// The hull children's curve sets played (trinity's TriCurveSet and TriValueBinding: carbonengine/trinity
// Curves/TriCurveSet.cpp, TriValueBinding.cpp): a set that plays on load runs from nought; a set plays (PlayFrom(0)),
// its time advancing by its scale x the time passed, within its time range where it has one (held at the range's
// start below it; wrapped where the range loops, else held at its end), unbounded otherwise (each curve's
// extrapolation does the rest); a stopped set is left as it was. A controller plays and stops sets by name under its
// container (EveChildContainer::PlayCurveSet: its own sets of that name and its objects'), with a range or without
// (ResetTimeRange). Each frame a playing set's curves are evaluated and its
// bindings copy them to their objects: a scalar to a scalar as value x scale + offset.x, to a vector as value x scale
// + the offset's own component on each, a vector or colour to a vector component by component; a ".x" .. ".w" on the
// attribute names one component (on either side).
//
// What the bindings drive so far: a quad's brightness and colour (its instance in the quads' mesh), an effect's
// parameter (Tr2Vector4Parameter: the material's uniform of that name), a line set's baseColor and animColor, the
// display of quads, meshes, line sets and containers (a container's hides what it holds), and the translation,
// rotation and scaling of a container or a mesh (its object's transform recomposed under its parents'), a curve's
// timeOffset (a scalar's or a colour's: the time it reads at is the less by it) and another binding's scale.
// Controllers and bindings change the curve sets in their own hull or effect instance.

import * as THREE from "three";
import { colorValue, curveValue, rotationValue, vector3Value, type Curve } from "./curves.ts";
import type { AgentGridState } from "./behaviorAgents.ts";

type SofChildCurve = Curve & { id?: number };

export interface SofCurveSet {
  /** Its id (a controller's AnimateCurveSet names it). */
  id?: number;
  name: string | null;
  /** false: waits for a controller to play it (absent: plays on load). */
  playOnLoad?: boolean;
  scale: number;
  ranges?: { name: string; start: number; end: number; looped: boolean }[];
  curves: SofChildCurve[];
  bindings: {
    id?: number;
    source: number | null;
    sourceCurve: SofChildCurve | null;
    /** A container's fx attributes as the source (its id): the ticker's values for them, by attribute name. */
    sourceFx?: number;
    sourceVariable?: number;
    /** The container's inherited properties as the source (EveChildInheritProperties): the faction's colour, fixed. */
    sourceConst?: number[];
    sourceAttribute: string;
    destination: number;
    destinationType: string | null;
    destinationAttribute: string;
    scale: number;
    offset: number[];
  }[];
}

type Value = number | number[];

const COMPONENT: Record<string, number> = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };

/**
 * Tr2CurveColorMixer's value (Curves/Tr2CurveColorMixer.cpp GetValue): lerp(color1, color2, lerpValue), drawn toward
 * its own intensity (0.299 r + 0.587 g + 0.114 b, all four) where saturation is not 1, times brightness, its alpha
 * alphaOverride (saturated) where that is not -1. Defaults: colours (0, 0, 0, 1), lerpValue 0, saturation and
 * brightness 1, alphaOverride -1. Its convertedLinearValue is that with r, g and b sRGB-decoded.
 */
function mixerValue(c: Record<string, unknown>, linear: boolean): number[] {
  const a = Array.isArray(c.color1) ? (c.color1 as number[]) : [0, 0, 0, 1], b = Array.isArray(c.color2) ? (c.color2 as number[]) : [0, 0, 0, 1];
  const t = typeof c.lerpValue === "number" ? c.lerpValue : 0;
  // (one array, worked in place)
  const out = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) { const from = a[i] ?? (i === 3 ? 1 : 0), to = b[i] ?? (i === 3 ? 1 : 0); out[i] = from + (to - from) * t; }
  const sat = typeof c.saturation === "number" ? c.saturation : 1;
  if (sat !== 1) { const i = out[0]! * 0.299 + out[1]! * 0.587 + out[2]! * 0.114; const s = Math.max(0, sat); for (let j = 0; j < 4; j++) out[j] = i + (out[j]! - i) * s; }
  const k = typeof c.brightness === "number" ? c.brightness : 1;
  for (let j = 0; j < 4; j++) out[j] = out[j]! * k;
  if (typeof c.alphaOverride === "number" && c.alphaOverride !== -1) out[3] = Math.min(1, Math.max(0, c.alphaOverride));
  if (linear) for (let i = 0; i < 3; i++) { const x = out[i]!; out[i] = x < 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }
  return out;
}

/** A curve's value as a binding reads its currentValue. */
function valueOf(curve: Curve, time: number): Value {
  switch (curve.type) {
    case "Tr2CurveColorMixer": return mixerValue(curve as unknown as Record<string, unknown>, false);
    case "Tr2CurveColor": return colorValue(curve as never, time);
    case "Tr2CurveVector3": case "Tr2CurveVector3Expression": return vector3Value(curve as never, time);
    case "Tr2CurveEulerRotation": case "Tr2CurveEulerRotationExpression": return rotationValue(curve as never, time);
    // (a constant's currentValue is its Vector4: a binding takes the component it names)
    case "Tr2CurveConstant": { const v = (curve as { value?: unknown }).value; return Array.isArray(v) ? (v as number[]).slice() : typeof v === "number" ? v : 0; }
    default: return curveValue(curve, time);
  }
}

/** The binding's copy (TriValueBinding's copy functions): the value at the destination, given its present one. */
function copied(src: Value, srcComponent: number | null, scale: number, offset: number[], dest: Value, destComponent: number | null): Value {
  const s = Array.isArray(src) ? (srcComponent !== null ? src[srcComponent] ?? 0 : src) : src;
  if (destComponent !== null) {
    const v = Array.isArray(s) ? (s[0] ?? 0) : s;
    const out = Array.isArray(dest) ? dest.slice() : [dest];
    out[destComponent] = v * scale + (offset[0] ?? 0);
    return out;
  }
  if (Array.isArray(dest)) {
    return dest.map((_, i) => (Array.isArray(s) ? (s[i] ?? 0) * scale + (offset[i] ?? 0) : s * scale + (offset[i] ?? 0)));
  }
  return (Array.isArray(s) ? (s[0] ?? 0) : s) * scale + (offset[0] ?? 0);
}

/** Whether two number lists hold the same numbers (a driven transform's value unchanged since the last frame). */
function sameNumbers(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * One object per curve id within a set: the extracted JSON writes a curve again wherever another curve takes it as an
 * input, where Trinity has the one object (so a binding onto it reaches every reader). The first copy met is kept.
 */
function shareCurveIds(root: unknown): void {
  const first = new Map<number, object>();
  const seen = new Set<object>();
  const walk = (v: unknown): unknown => {
    if (!v || typeof v !== "object") return v;
    const o = v as Record<string, unknown>;
    if (!Array.isArray(v) && typeof o.id === "number" && typeof o.type === "string") {
      const had = first.get(o.id);
      if (had && had !== v) return had;
      first.set(o.id, v);
    }
    if (seen.has(v)) return v;
    seen.add(v);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = walk(v[i]); return v; }
    for (const k of Object.keys(o)) if (k !== "keys") o[k] = walk(o[k]);
    return v;
  };
  walk(root);
}

/** A float to a bool (display): TriValueBinding's Copy<float, bool>, neither scaled nor offset - on where not nought. */
function onOf(src: Value, srcComponent: number | null): boolean {
  const v = Array.isArray(src) ? (src[srcComponent ?? 0] ?? 0) : src;
  return v !== 0;
}

interface QuadTarget { kind: "quad"; index: number; color: number[]; brightness: number; display: boolean; ancestors: number[]; attr?: THREE.InstancedBufferAttribute }
interface UniformTarget { kind: "uniform"; uniform: THREE.IUniform }
interface LinesTarget { kind: "lines"; colour: THREE.IUniform; anim: THREE.IUniform; base: number[]; anim0: number[]; brightness: number; display: boolean; ancestors: number[] }
interface ObjectTarget { kind: "object"; display: boolean; ancestors: number[] }
interface ContainerTarget { kind: "container"; display: boolean }
/** An EveChildModifierSRT: its own transform, laid on its owner (a mesh or container: owner its id) each frame. */
interface SrtTarget { kind: "srt"; owner: number; translation: number[]; rotation: number[]; scaling: number[]; dirty: number }
/** An object's attributes a binding may set (an emitter's rate, a generator's ranges), read and written by name. */
interface ValueTarget { kind: "value"; get(attr: string): Value | undefined; set(attr: string, v: Value): void }
type Target = QuadTarget | UniformTarget | LinesTarget | ObjectTarget | ContainerTarget | SrtTarget | ValueTarget;
interface Xform { t: number[]; r: number[]; s: number[]; dirty: number }
/** A set's play state: its owners (the containers it is under, its own first-to-last), time and range. */
interface SetDefinition { set: SofCurveSet; owners: number[]; start: number }
interface SetRun extends SetDefinition {
  playing: boolean; last: number; time: number; sampledTime: number;
  range: { min: number; max: number; looped: boolean } | null; applyAt: number | null; scale: number;
  /** Its bindings that reach nothing here (by index), kept while the animator's targets, transforms, curves and bindings
   *  stand as they were (deadKey): those of a kind whose sinks come later - controller variables, triggers, lights, grids,
   *  outputs, set scales - are never kept dead. */
  dead?: boolean[]; deadKey?: string;
}

interface Playback {
  sets: SetRun[];
  curves: Map<number, Record<string, unknown>>;
  curveOwners: Map<number, { curve: Curve; run: SetRun }>;
  bindings: Map<number, SofCurveSet["bindings"][number]>;
}

function emptyPlayback(): Playback {
  return { sets: [], curves: new Map(), curveOwners: new Map(), bindings: new Map() };
}

const GRID_ATTRIBUTES: Partial<Record<string, "fullness" | "info" | "spacing">> = {
  gridFullnessFactor: "fullness", gridInfo: "info", gridSpacing: "spacing",
};

/** A curve's length (Tr2CurveScalar::Length: its last key's time; a composite's, its parts' longest). */
function curveLength(c: unknown): number {
  if (!c || typeof c !== "object") return 0;
  const o = c as Record<string, unknown>;
  if (Array.isArray(o.keys)) return Math.max(0, ...(o.keys as number[][]).map((k) => k[0] ?? 0));
  let l = 0;
  for (const [k, v] of Object.entries(o)) if (k !== "keys" && v && typeof v === "object" && typeof (v as { type?: unknown }).type === "string") l = Math.max(l, curveLength(v));
  return l;
}

/** The owner id of a hull-level controller: the space object itself (EveSpaceObject2::PlayCurveSet reaches every child). */
export const HULL_OWNER = 0;

/** One hull's curve sets and what their bindings reach; shared by the model's clones (found by their key). */
/** What a curve-set binding's own fields say, read once (its attributes split, its kinds tested): step reads it each frame. */
interface BindingKind {
  attr0: string | undefined; comp: string | undefined; srcComp: string | undefined;
  xform: boolean; curve: boolean; bindingScale: boolean; controllerVariable: boolean; setScale: boolean; light: boolean;
  trigger: boolean; gridAttribute: "fullness" | "info" | "spacing" | undefined; output: boolean; sourceInput: boolean;
}
const bindingKinds = new WeakMap<object, BindingKind>();
function bindingKindOf(b: SofCurveSet["bindings"][number]): BindingKind {
  let k = bindingKinds.get(b);
  if (k) return k;
  const [attr0, comp] = b.destinationAttribute.split(".");
  const [, srcComp] = b.sourceAttribute.split(".");
  const type = b.destinationType ?? "";
  k = {
    attr0, comp, srcComp,
    xform: attr0 === "translation" || attr0 === "rotation" || attr0 === "scaling",
    // (a Tr2CurveConstant's value: the constant its readers take; an expression's inputs input1 .. input4)
    curve: attr0 === "timeOffset" || type === "TriPerlinCurve" || type === "Tr2CurveColorMixer"
      || (/Expression$/.test(type) && /^input[1-4]$/.test(attr0 ?? "")) || (type === "Tr2CurveConstant" && attr0 === "value"),
    bindingScale: attr0 === "scale" && type === "TriValueBinding",
    controllerVariable: type === "Tr2ControllerFloatVariable",
    setScale: type === "TriCurveSet" && attr0 === "scale",
    light: (/^Tr2(Point|Spot|Faction)Light$/.test(type) && /^(brightness|color|radius)$/.test(attr0 ?? ""))
      || (/^EveSmartLight(Point|Spot)Light$/.test(type) && attr0 === "brightness"),
    trigger: type === "EveChildEffectPropagator" && attr0 === "trigger",
    gridAttribute: type === "SpawnDrones" ? GRID_ATTRIBUTES[attr0 ?? ""] : undefined,
    output: type === "PostProcessOutput",
    sourceInput: /^input[1-4]$/.test(b.sourceAttribute),
  };
  bindingKinds.set(b, k);
  return k;
}

export class ChildAnimator {
  readonly key = THREE.MathUtils.generateUUID();
  private readonly targets = new Map<number, Target>();
  private readonly definitions: SetDefinition[] = [];
  private readonly defaultPlayback = emptyPlayback();
  private readonly objectPlayback = new WeakMap<object, Playback>();
  private readonly xforms = new Map<number, Xform>();
  /** An effect's PostProcess outputs (an EveMultiEffect's binding into its PostProcess parameter: "fade.intensity"). */
  readonly outputs = new Map<string, number>();
  private quadColour: THREE.InstancedBufferAttribute | null = null;
  private readonly start = performance.now();
  private visibility = 1;

  quad(id: number, index: number, color: number[], brightness: number, ancestors: number[], display = true): void {
    this.targets.set(id, { kind: "quad", index, color: color.slice(0, 4), brightness, display, ancestors });
  }
  quadAttribute(a: THREE.InstancedBufferAttribute): void { this.quadColour = a; }
  /** A quad drawn by a live container's own quad mesh (hullChildren.ts): its colour in that mesh's attribute. */
  quadAttributeOf(id: number, a: THREE.InstancedBufferAttribute): void {
    const t = this.targets.get(id);
    if (t?.kind === "quad") { t.attr = a; this.writeQuad(t); }
  }
  uniform(id: number, uniform: THREE.IUniform | undefined): void { if (uniform) this.targets.set(id, { kind: "uniform", uniform }); }
  lines(id: number, colour: THREE.IUniform, anim: THREE.IUniform, base: number[], animColor: number[], brightness: number, ancestors: number[], display = true): void {
    this.targets.set(id, { kind: "lines", colour, anim, base: base.slice(0, 4), anim0: animColor.slice(0, 4), brightness, display, ancestors });
  }
  /** An object whose attributes bindings set (a particle emitter: its rate; a generator: its ranges, its speeds). */
  values(id: number, get: (attr: string) => Value | undefined, set: (attr: string, v: Value) => void): void { this.targets.set(id, { kind: "value", get, set }); }
  object(id: number, ancestors: number[], display = true): void { this.targets.set(id, { kind: "object", display, ancestors }); }
  /** A container or mesh whose translation, rotation or scaling a binding drives (its own, in its parent's space). */
  xform(id: number, t: number[], r: number[], s: number[]): void { this.xforms.set(id, { t: t.slice(0, 3), r: r.slice(0, 4), s: s.slice(0, 3), dirty: 1 }); }
  /** An SRT modifier a binding may drive: its owner's objects carry its transform in userData.srt. */
  srt(id: number, owner: number, srt: { translation: number[]; rotation: number[]; scaling: number[] }): void {
    this.srtTargetsOf = -1;
    this.targets.set(id, { kind: "srt", owner, translation: srt.translation.slice(0, 3), rotation: srt.rotation.slice(0, 4), scaling: srt.scaling.slice(0, 3), dirty: 0 });
  }
  /** A container (hidden where its file has it so: a set shows it). */
  container(id: number, display = true): void { if (!this.targets.has(id)) this.targets.set(id, { kind: "container", display }); }
  /** A container's curve sets; owners: the containers they are under (ids), down to their own. */
  curveSets(sets: SofCurveSet[] | undefined, owners: number[] = []): void {
    const start = performance.now();
    for (const set of sets ?? []) this.definitions.push({ set, owners, start });
  }

  private srtTargets: [number, SrtTarget][] = [];
  private srtTargetsOf = -1;

  private playback(instance?: object): Playback {
    let local = instance ? this.objectPlayback.get(instance) : this.defaultPlayback;
    if (!local) {
      local = emptyPlayback();
      this.objectPlayback.set(instance!, local);
    }
    if (local.sets.length < this.definitions.length) {
      this.appendSets(local, this.definitions.slice(local.sets.length), instance ? performance.now() : undefined);
    }
    return local;
  }

  private appendSets(playback: Playback, definitions: SetDefinition[], now?: number): void {
    const { sets, curves, curveOwners, bindings } = playback;
    const index = (c: unknown): void => {
      if (!c || typeof c !== "object") return;
      if (Array.isArray(c)) { c.forEach(index); return; }
      const o = c as Record<string, unknown>;
      if (typeof o.id === "number" && typeof o.type === "string" && !curveOwners.has(o.id)) curves.set(o.id, o);
      for (const [k, v] of Object.entries(o)) if (k !== "keys" && v && typeof v === "object") index(v);
    };
    // Copy the sets together so source curves shared by reference keep their identity within the instance.
    for (const { set, owners, start } of structuredClone(definitions)) {
      shareCurveIds([set.curves, set.bindings]);
      const run: SetRun = { set, owners, start, playing: set.playOnLoad !== false, last: now ?? start,
        time: 0, sampledTime: 0, range: null, applyAt: null, scale: set.scale };
      sets.push(run);
      index(set.curves);
      for (const curve of set.curves) {
        if (curve.id === undefined) continue;
        curveOwners.set(curve.id, { curve, run });
        curves.set(curve.id, curve as unknown as Record<string, unknown>);
      }
      for (const b of set.bindings) { if (b.id !== undefined) bindings.set(b.id, b); if (b.sourceCurve) index(b.sourceCurve); }
    }
  }
  get playing(): boolean { return this.definitions.length > 0; }
  /** A curve by its set's name and its own (a binding from outside names it so), or null. */
  curveNamed(setName: string, curveName: string, instance?: object): Record<string, unknown> | null {
    for (const r of this.playback(instance).sets) {
      if (r.set.name !== setName) continue;
      const c = (r.set.curves as unknown as Record<string, unknown>[]).find((x) => x?.name === curveName);
      if (c) return c;
    }
    return null;
  }

  /** A curve set's time as last sampled, by its name (null where there is none). */
  setTime(setName: string, instance?: object): number | null {
    const r = this.playback(instance).sets.find((x) => x.set.name === setName);
    return r ? r.sampledTime : null;
  }

  /** A curve set's curves by the set's name (to set a curve's value from outside). */
  setCurves(setName: string, instance?: object): Record<string, unknown>[] {
    return this.playback(instance).sets.filter((r) => r.set.name === setName)
      .flatMap((r) => r.set.curves as unknown as Record<string, unknown>[]);
  }

  /** A curve's present value (at its set's sampled time), by the set's name and its own (a binding read from outside). */
  valueNamed(setName: string, curveName: string, instance?: object): Value | null {
    for (const r of this.playback(instance).sets) {
      if (r.set.name !== setName) continue;
      const c = (r.set.curves as unknown as Record<string, unknown>[]).find((x) => x?.name === curveName);
      if (c) return valueOf(c as unknown as Curve, r.sampledTime);
    }
    return null;
  }

  /** A hull-level action reaches the whole graph. A child action reaches its own subtree. */
  private under<T extends SetDefinition>(sets: T[], owner: number, name: string): T[] {
    return sets.filter(r => r.set.name === name && (owner === HULL_OWNER || r.owners.includes(owner)));
  }
  /** TriCurveSet::Play (no range: ResetTimeRange) or PlayTimeRange (a range it lacks: left as it is). */
  play(owner: number, name: string, range = "", instance?: object): void {
    for (const r of this.under(this.playback(instance).sets, owner, name)) {
      if (range) {
        const found = r.set.ranges?.find((x) => x.name === range);
        if (!found) continue;
        r.range = { min: Math.min(found.start, found.end), max: Math.max(found.start, found.end), looped: found.looped };
      } else r.range = null;
      r.playing = true;
      r.time = 0;
      r.last = performance.now();
    }
  }
  stop(owner: number, name: string, instance?: object): void {
    for (const r of this.under(this.playback(instance).sets, owner, name)) r.playing = false;
  }
  /** TriCurveSet::Play on every set of a name, at a speed (TriCurveSet.scale) where one is given. */
  playNamed(name: string | null, scale?: number, instance?: object): void {
    const now = performance.now();
    for (const r of this.playback(instance).sets) {
      if (r.set.name !== name) continue;
      r.playing = true; r.time = 0; r.last = now; r.range = null; r.applyAt = null;
      if (scale !== undefined) r.scale = scale;
    }
  }

  stopNamed(name: string, instance?: object): void {
    for (const run of this.playback(instance).sets) if (run.set.name === name) run.playing = false;
  }
  /**
   * Tr2ActionSetValue on a curve's input (input1..4) or an effect parameter (its uniform: "value" sets every component,
   * "value.x".."value.w" one). False where this animator has no such target.
   */
  setValue(id: number, attribute: string, value: number, instance?: object): boolean {
    const curve = this.playback(instance).curves.get(id);
    if (curve && /^input[1-4]$/.test(attribute)) { curve[attribute] = value; return true; }
    const xf = attribute === "scaling" ? this.xforms.get(id) : undefined;
    if (xf) {
      if (xf.s.some((axis) => axis !== value)) {
        xf.s.fill(value);
        xf.dirty++;
      }
      return true;
    }
    const t = this.targets.get(id);
    if (t?.kind === "value" && attribute === "rate" && t.get(attribute) !== undefined) {
      t.set(attribute, value);
      return true;
    }
    if (t?.kind !== "uniform") return false;
    const u = t.uniform.value as THREE.Vector4 | number;
    const comp = attribute.split(".")[1];
    if (typeof u === "number") t.uniform.value = value;
    else if (comp && comp in u) (u as unknown as Record<string, number>)[comp] = value;
    else u.set(value, value, value, value);
    return true;
  }
  /**
   * EveEffectRoot2::Start (EveEffectRoot2.cpp:580-596): every curve set played from its start (the root's own and its
   * children's, PlayAllCurveSets), at its own speed - an effect copy made beforehand begins now.
   */
  restart(skip?: (name: string | null) => boolean, instance?: object): void {
    const now = performance.now();
    for (const r of this.playback(instance).sets) {
      if (skip?.(r.set.name)) continue;
      r.playing = true; r.time = 0; r.last = now; r.range = null; r.applyAt = null; r.scale = r.set.scale;
    }
  }
  /** TriCurveSet::ApplyTime: the set's curves and bindings at that time, next step (a playing set goes on from it). */
  applyTime(id: number, time: number, instance?: object): void {
    for (const r of this.playback(instance).sets) if (r.set.id === id) r.applyAt = time;
  }
  /** The particle emitters a controller's Tr2ActionSpawnParticles may fire, by id. */
  private readonly spawners = new Map<number, (rate: number) => void>();
  spawner(id: number, spawn: (rate: number) => void): void { this.spawners.set(id, spawn); }
  spawn(id: number, rate: number): void { this.spawners.get(id)?.(rate); }
  /** A controller's SetValue on a set's scale: its time advances by this x the time passed. */
  setScale(id: number, scale: number, instance?: object): boolean {
    let applied = false;
    for (const run of this.playback(instance).sets) {
      if (run.set.id !== id) continue;
      run.scale = scale;
      applied = true;
    }
    return applied;
  }
  /** A controller's SetValue on an object's display (a container, mesh, quad or line set). */
  setDisplay(id: number, on: boolean): void {
    const t = this.targets.get(id);
    if (!t || !("display" in t) || t.display === on) return;
    t.display = on;
    this.visibility++;
    if (t.kind === "quad") this.writeQuad(t);
  }
  /** CurveSetTime(): the longest curve of the sets of that name under the owner, or the range's length. */
  duration(owner: number, name: string, range = ""): number {
    let d = 0;
    for (const r of this.under(this.definitions, owner, name)) {
      if (range) { const x = r.set.ranges?.find((y) => y.name === range); d = Math.max(d, x ? x.end - x.start : 0); }
      else d = Math.max(d, ...r.set.curves.map(curveLength), 0);
    }
    return d;
  }

  /** One frame: every set's curves at its time, every binding copied; visibility to the given objects (a clone's). */
  step(objects: Map<number, THREE.Object3D[]>, seen: { visibility: number; xforms?: Map<number, number>; srts?: Map<number, number> }, instance?: object): void {
    const now = performance.now();
    const { sets, curves, bindings, curveOwners } = this.playback(instance);
    const deadKey = `${this.targets.size}:${this.xforms.size}:${curves.size}:${bindings.size}`;
    for (const run of sets) {
      if (!run.playing && run.applyAt === null) continue;
      const set = run.set;
      if (run.applyAt !== null) { run.time = run.applyAt; run.applyAt = null; run.last = now; }
      else run.time += run.scale * Math.max(0, now - run.last) / 1000;
      run.last = now;
      if (run.range && run.playing) {
        const { min, max, looped } = run.range;
        if (run.time < min) run.time = min;
        run.time = looped && max > min ? ((run.time - min) % (max - min)) + min : Math.min(run.time, max);
      }
      const time = run.time;
      run.sampledTime = time;
      const values = new Map<number, Value>();
      if (run.deadKey !== deadKey) { run.dead = []; run.deadKey = deadKey; }
      const dead = run.dead!;
      for (let bi = 0; bi < set.bindings.length; bi++) {
        if (dead[bi]) continue;
        const b = set.bindings[bi]!;
        // (what the binding's own fields say, read once: its attributes split and its kinds tested)
        const k = bindingKindOf(b);
        const attr0 = k.attr0;
        const xf = k.xform ? this.xforms.get(b.destination) : undefined;
        const target = this.targets.get(b.destination);
        // a curve's own number: a scalar's timeOffset, a TriPerlinCurve's speed, scale, offset and the like (its value is
        // its output: set, then read over)
        // (and an expression's inputs: input1 .. input4, which its terms read)
        // (a Tr2CurveConstant's value: the constant its readers take - bindingKindOf's curve)
        const curve = k.curve ? curves.get(b.destination) : undefined;
        const binding = k.bindingScale ? bindings.get(b.destination) : undefined;
        // a controller's float variable (this clone's controller runs put a setter under its id)
        const sinks = !target && !xf && !curve && !binding && k.controllerVariable
          ? (objects.get(b.destination) ?? []).filter((o) => typeof o.userData.setVariable === "function") : [];
        // another curve set's speed (TriCurveSet.scale: a set that waits at scale nought until one of its own sets it)
        const setScale = !target && !xf && !curve && !binding && k.setScale;
        // an effect propagator's trigger (a bool: each update the value is not nought it is set, and the propagator
        // reads its locators and plays again - this clone's run, put on its holder)
        // a child's light (Tr2PointLight / Tr2SpotLight / Tr2FactionLight: this clone's record, dynamicLights.ts): its
        // brightness, colour (r, g, b, a) or radius (x the scale it is drawn at), as Tr2Light's attributes take them
        const lightRecords = k.light
          ? (objects.get(b.destination) ?? []).map((o) => o.userData.lightRecord as { brightness: number; color: number[]; radius: number; scale?: number } | undefined).filter((x) => !!x) : [];
        // (its holder is also a display target: the trigger is looked at first)
        const triggers = k.trigger
          ? (objects.get(b.destination) ?? []).filter((o) => typeof o.userData.onTrigger === "function") : [];
        const gridAttribute = k.gridAttribute;
        const grids = gridAttribute === undefined ? [] : (objects.get(b.destination) ?? [])
          .flatMap(o => (o.userData.agentGrid as AgentGridState | undefined)?.grid ?? []);
        const output = k.output;
        if (!output && !grids.length && !triggers.length && !lightRecords.length && !target && !xf && !curve && !binding && !sinks.length && !setScale) {
          // (reaching nothing, and of no kind whose sink comes later: not walked again until the maps change)
          if (!k.controllerVariable && !k.trigger && !k.light && k.gridAttribute === undefined && !k.output && !k.setScale) dead[bi] = true;
          continue;
        }
        let src: Value;
        const sourceOwner = b.sourceCurve?.id === undefined ? undefined : curveOwners.get(b.sourceCurve.id);
        const srcCurve = b.source !== null ? set.curves[b.source] : sourceOwner?.curve ?? b.sourceCurve;
        if (b.sourceConst) src = b.sourceConst;
        else if (b.sourceVariable !== undefined) {
          const source = objects.get(b.sourceVariable)?.find((o) => typeof o.userData.getVariable === "function");
          const value = (source?.userData.getVariable as (() => number | undefined) | undefined)?.();
          if (value === undefined) continue;
          src = value;
        } else if (b.sourceFx !== undefined) {
          const fx = objects.get(b.sourceFx)?.[0]?.userData.fx as Record<string, Value> | undefined;
          const v = fx?.[b.sourceAttribute.split(".")[0] ?? ""];
          if (v === undefined) continue;
          src = v;
        } else if (!srcCurve) continue;
        // (a binding from an expression's own input field - hover_cs Hover_times_shipHeight's input1, the ship's height,
        // into the docking translation's Y input3 - copies the field as it is: the native's 23 for a Rifter throughout)
        else if (k.sourceInput && typeof (srcCurve as unknown as Record<string, unknown>)[b.sourceAttribute] === "number") src = (srcCurve as unknown as Record<string, number>)[b.sourceAttribute]!;
        else if (srcCurve.type === "Tr2CurveColorMixer") src = mixerValue(srcCurve as unknown as Record<string, unknown>, b.sourceAttribute === "convertedLinearValue");
        else if (b.source !== null) {
          if (!values.has(b.source)) values.set(b.source, valueOf(srcCurve, time));
          src = values.get(b.source)!;
        } else src = valueOf(srcCurve, sourceOwner?.run.sampledTime ?? time);
        const srcComp = k.srcComp;
        const attr = k.attr0;
        const comp = k.comp;
        const srcC = srcComp !== undefined ? COMPONENT[srcComp] ?? null : null;
        if (output) { this.outputs.set(b.destinationAttribute, copied(src, srcC, b.scale, b.offset, 0, null) as number); continue; }
        if (sinks.length) { const v = copied(src, srcC, b.scale, b.offset, 0, null) as number; for (const o of sinks) (o.userData.setVariable as (v: number) => void)(v); continue; }
        if (setScale) { this.setScale(b.destination, copied(src, srcC, b.scale, b.offset, 0, null) as number, instance); continue; }
        if (gridAttribute !== undefined && grids.length) {
          const component = comp !== undefined ? COMPONENT[comp] ?? null : null;
          for (const grid of grids) {
            const value = copied(src, srcC, b.scale, b.offset, grid[gridAttribute], component);
            if (gridAttribute === "fullness" && typeof value === "number") grid.fullness = value;
            else if (gridAttribute !== "fullness" && Array.isArray(value)) grid[gridAttribute] = value;
          }
          continue;
        }
        if (triggers.length) { if ((copied(src, srcC, b.scale, b.offset, 0, null) as number) !== 0) for (const o of triggers) (o.userData.onTrigger as () => void)(); continue; }
        if (lightRecords.length) {
          for (const r of lightRecords) {
            if (attr === "brightness") r.brightness = copied(src, srcC, b.scale, b.offset, 0, null) as number;
            else if (attr === "radius") r.radius = (copied(src, srcC, b.scale, b.offset, 0, null) as number) * (r.scale ?? 1);
            else if (attr === "color") {
              const c = comp !== undefined ? COMPONENT[comp] ?? null : null;
              r.color = copied(src, srcC, b.scale, b.offset, r.color.slice(), c) as number[];
            }
          }
          continue;
        }
        if (curve) {
          // (a colour mixer's color1 / color2: four components, one where the attribute names it)
          const now = curve[attr ?? ""] ?? (b.destinationType === "Tr2CurveColorMixer" && /^color[12]$/.test(attr ?? "") ? [0, 0, 0, 1] : undefined);
          curve[attr ?? "timeOffset"] = Array.isArray(now)
            ? copied(src, srcC, b.scale, b.offset, (now as number[]).slice(), comp !== undefined ? COMPONENT[comp] ?? null : null)
            : copied(src, srcC, b.scale, b.offset, typeof now === "number" ? now : 0, null);
          continue;
        }
        if (binding) { binding.scale = copied(src, srcC, b.scale, b.offset, binding.scale, null) as number; continue; }
        if (xf) {
          const key = attr === "translation" ? "t" : attr === "rotation" ? "r" : "s";
          const next = copied(src, srcComp !== undefined ? COMPONENT[srcComp] ?? null : null, b.scale, b.offset, xf[key], comp !== undefined ? COMPONENT[comp] ?? null : null) as number[];
          // (marked changed only when it changed: a held curve's transform is not recomposed, nor its subtree walked,
          // each frame - the animator's step was about 28 ms of a 110 ms docked frame, h9093)
          if (!sameNumbers(xf[key], next)) { xf[key] = next; xf.dirty++; }
          continue;
        }
        if (!target) continue;
        this.apply(target, attr ?? "", src, srcComp !== undefined ? COMPONENT[srcComp] ?? null : null, comp !== undefined ? COMPONENT[comp] ?? null : null, b.scale, b.offset);
      }
    }
    if (seen.visibility !== this.visibility) { seen.visibility = this.visibility; this.applyVisibility(objects); }
    // the driven SRT modifiers, onto their owners in this clone (the modifier pass reads userData.srt each frame)
    seen.srts ??= new Map();
    // (the SRT targets alone, kept while the targets do not change: every target was walked here each frame)
    if (this.srtTargetsOf !== this.targets.size) { this.srtTargets = [...this.targets].filter(([, t]) => t.kind === "srt") as [number, SrtTarget][]; this.srtTargetsOf = this.targets.size; }
    for (const [id, t] of this.srtTargets) {
      if (this.targets.get(id) !== t || seen.srts.get(id) === t.dirty) continue;
      seen.srts.set(id, t.dirty);
      for (const o of objects.get(t.owner) ?? []) if (o.userData.srt) o.userData.srt = { id, translation: t.translation, rotation: t.rotation, scaling: t.scaling };
    }
    // the driven transforms, recomposed under their parents' (a modified object's base, which its modifier turns)
    seen.xforms ??= new Map();
    for (const [id, xf] of this.xforms) {
      if (seen.xforms.get(id) === xf.dirty) continue;
      seen.xforms.set(id, xf.dirty);
      const own = new THREE.Matrix4().compose(new THREE.Vector3(...(xf.t as [number, number, number])), new THREE.Quaternion(...(xf.r as [number, number, number, number])), new THREE.Vector3(...(xf.s as [number, number, number])));
      for (const o of objects.get(id) ?? []) {
        const at = new THREE.Matrix4().fromArray(o.userData.parentMatrix as number[]).multiply(own);
        if (o.userData.modifierBase) o.userData.modifierBase = at.toArray();
        o.matrix.copy(at);
        o.matrixWorldNeedsUpdate = true;
        o.updateMatrixWorld(true);
      }
    }
  }

  private apply(target: Target, attr: string, src: Value, srcComp: number | null, comp: number | null, scale: number, offset: number[]): void {
    switch (target.kind) {
      case "quad":
        if (attr === "brightness") target.brightness = copied(src, srcComp, scale, offset, target.brightness, null) as number;
        else if (attr === "color") target.color = copied(src, srcComp, scale, offset, target.color, comp) as number[];
        else if (attr === "display") { const d = onOf(src, srcComp); if (d !== target.display) { target.display = d; this.visibility++; } return; }
        else return;
        this.writeQuad(target);
        return;
      case "value": {
        const now = target.get(attr);
        if (now !== undefined) target.set(attr, copied(src, srcComp, scale, offset, now, comp));
        return;
      }
      case "uniform": {
        const u = target.uniform.value as THREE.Vector4 | number;
        if (typeof u === "number") target.uniform.value = copied(src, srcComp, scale, offset, u, null);
        else if (attr === "value") u.fromArray(copied(src, srcComp, scale, offset, u.toArray(), comp) as number[]);
        return;
      }
      case "lines":
        // both colours reach the line set times the brightness, all four components (EveChildLineSet.cpp)
        if (attr === "baseColor") { target.base = copied(src, srcComp, scale, offset, target.base, comp) as number[]; (target.colour.value as THREE.Vector4).fromArray(target.base.map((c) => c * target.brightness)); }
        else if (attr === "animColor") { target.anim0 = copied(src, srcComp, scale, offset, target.anim0, comp) as number[]; (target.anim.value as THREE.Vector4).fromArray(target.anim0.map((c) => c * target.brightness)); }
        else if (attr === "display") { const d = onOf(src, srcComp); if (d !== target.display) { target.display = d; this.visibility++; } }
        return;
      case "srt":
        if (attr === "rotation" || attr === "translation" || attr === "scaling") {
          const next = copied(src, srcComp, scale, offset, target[attr], comp) as number[];
          if (!sameNumbers(target[attr], next)) { target[attr] = next; target.dirty++; }
        }
        return;
      case "object": case "container":
        if (attr === "display") { const d = onOf(src, srcComp); if (d !== target.display) { target.display = d; this.visibility++; } }
        return;
    }
  }

  private shown(t: { display: boolean; ancestors: number[] }): boolean {
    if (!t.display) return false;
    // a hidden container hides what it holds, a hidden mesh its areas
    for (const a of t.ancestors) { const c = this.targets.get(a); if (c && (c.kind === "container" || c.kind === "object") && !c.display) return false; }
    return true;
  }

  private writeQuad(q: QuadTarget): void {
    const a = q.attr ?? this.quadColour;
    if (!a) return;
    const k = this.shown(q) ? q.brightness : 0;
    const r = (q.color[0] ?? 1) * k, g = (q.color[1] ?? 1) * k, b = (q.color[2] ?? 1) * k, w = (q.color[3] ?? 1) * k;
    // (the buffer written and marked for upload only when this quad's colour changed: every quad's write each frame
    // re-uploaded the whole colour buffer each frame)
    if (a.getX(q.index) === Math.fround(r) && a.getY(q.index) === Math.fround(g) && a.getZ(q.index) === Math.fround(b) && a.getW(q.index) === Math.fround(w)) return;
    a.setXYZW(q.index, r, g, b, w);
    a.needsUpdate = true;
  }

  private applyVisibility(objects: Map<number, THREE.Object3D[]>): void {
    for (const [id, t] of this.targets) {
      if (t.kind === "quad") this.writeQuad(t);
      else if (t.kind === "object" || t.kind === "lines") for (const o of objects.get(id) ?? []) o.visible = this.shown(t);
    }
  }

}

/** The animators by key (a model's clones carry the key in their userData, which a clone copies). */
export const animators = new Map<string, ChildAnimator>();

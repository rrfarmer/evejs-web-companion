// The Upwell structure docking multi-effect (graphic 25244, res:/dx9/model/hangar/shared/docker/MultiEffect_Docker_01a)
// on a ship arriving in its dock, as modularHangarBehaviours.PlaceShip gives it the docking_ship, docking_dock and
// docking_hangar and sets its controller variables (materialize 1, materializeDelay 0, docked 0, _previousState 1), and
// its Tr2DynamicBindings onto the ship (the extractor's ownerBindings) are applied each frame:
//
//   docking_cs Ship_Translate_dynamic -> docking_ship.translationCurve.curves[1] (_ConfigureShipTransform: an adapter
//                                        rotated by the dock, added to the platform's dock translation plus offset)
//   docking_cs Ship_Rotate_Dynamic    -> docking_ship.modelRotationCurve (the model turned inside that)
//   the ship's boundingSphereRadius and shape ellipsoid -> the curves' inputs (docking_cs boundingSphereRadius, the
//                                        translation's ShipOffsetY / ShipOffsetZ, materialize_cs boundingSphereRadius_X_Variable)
//
// The dock's shipDockingPosition (the translation's X / Y / Z input1, getDockingPos_*) is the dock fx's
// .shipDockingPosition. (SHIP_DOCKING_POSITION), where the translation rests docked: the page places a docked ship there,
// so the motion is applied as its difference from it. The dock fx's curves onto the ship's effect children are applied (the
// light rig's upkeep brightness); the dock's controller variables and the external DockPrimaryColor are not. The exit_point constant is the dock's own exit
// point (_ReplaceShipInDock sets it to dock.relativeMEExitPoint), not the template's.
import * as THREE from "three";
import { controllerStatesOf, effectCurve, effectCurveSet, effectCurveValue, effectObject, effectSetTime, type SofChildNode } from "../three/hullChildren.ts";
import { setControllerVariable } from "../three/hullModel.ts";

export const DOCKING_EFFECT_GID = 25244;
/**
 * The dock fx's .shipDockingPosition. translation (client frame): small docks' mgenh_mh01_fx_01a, medium docks'
 * mgenh_pl01_fx_01a (the docking_dock's objects[1], dockfx, at the high-quality placements small_dock_ships /
 * medium_dock_ships; the native client read (0, 1.045, 153.133) for a small dock).
 */
export const SHIP_DOCKING_POSITION = {
  small: [0, 1.0449962615966797, 153.13345336914062],
  medium: [0, 36.969940185546875, 255.4120635986328],
} as const;

interface End { readonly set?: string; readonly curve?: string; readonly path?: string }
interface OwnerBinding { readonly name: string | null; readonly source: End; readonly sourceAttribute: string; readonly destination: End; readonly destinationAttribute: string }
interface Template { readonly object: THREE.Object3D; readonly bindings: readonly OwnerBinding[]; readonly overlays: Record<string, unknown> }

let template: Promise<Template | null> | null = null;
/** The docking multi-effect built once (effects/25244.json), cloned for each docking. */
export function dockingEffectTemplate(): Promise<Template | null> {
  template ??= fetch(`/client-assets/effect/${DOCKING_EFFECT_GID}.json`).then((r) => r.json())
    .then(async (e: { root?: SofChildNode | null; childEffects?: Record<string, SofChildNode | null>; ownerBindings?: OwnerBinding[]; overlays?: Record<string, unknown> }) => {
      const object = e.root ? await effectObject(e.root, e.childEffects ?? {}) : null;
      return object ? { object, bindings: e.ownerBindings ?? [], overlays: e.overlays ?? {} } : null;
    })
    .catch(() => null);
  return template;
}

/**
 * ModularHangarShipBehaviour._CreateDocks' SetExitPoint: the exit point of the dock's size nearest the dock, less the dock's
 * position, turned by the dock's rotation inverted (dock.relativeMEExitPoint), in the client's frame (the page's Z mirrored).
 */
function relativeExitPoint(hangar: THREE.Object3D | null, dock: THREE.Object3D): [number, number, number, number] | null {
  const root = hangar ?? null;
  const paths = root?.userData.dockPaths as Record<string, number[][]> | null | undefined;
  const size = dock.name.startsWith("medium") ? "medium" : "small";
  const at = dock.getWorldPosition(new THREE.Vector3());
  let best: THREE.Vector3 | null = null;
  for (const p of paths?.[`${size}_dock_exit_points`] ?? []) {
    const v = new THREE.Vector3(p[0] ?? 0, p[1] ?? 0, -(p[2] ?? 0));
    if (!best || v.distanceToSquared(at) < best.distanceToSquared(at)) best = v;
  }
  if (!best) return null;
  const rel = best.sub(at).applyQuaternion(dock.getWorldQuaternion(new THREE.Quaternion()).invert());
  return [rel.x, rel.y, -rel.z, 0];
}

/** Every Tr2CurveConstant of a name in a curve set, the set's own and those inlined as other curves' inputs. */
function constantsNamed(curves: readonly unknown[], name: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (!v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { v.forEach(walk); return; }
    const r = v as Record<string, unknown>;
    if (r.type === "Tr2CurveConstant" && r.name === name) out.push(r);
    for (const k of Object.keys(r)) if (k !== "keys") walk(r[k]);
  };
  walk(curves);
  return out;
}

/** A curve record of the effect by a binding's path: `set.curves["name"]` then `.inputs["name"]` steps, or a set / curve pair. */
function curveRecord(effect: THREE.Object3D, end: End): Record<string, unknown> | null {
  if (end.set && end.curve) return effectCurve(effect, end.set, end.curve);
  const m = /^([^.]+)\.curves\["(.+?)"\]((?:\.inputs\[".+?"\])*)$/.exec(end.path ?? "");
  if (!m) return null;
  let record = effectCurve(effect, m[1]!, m[2]!);
  for (const step of m[3]!.matchAll(/\.inputs\["(.+?)"\]/g)) {
    const inputs = record?.inputs as Record<string, unknown>[] | undefined;
    record = inputs?.find((i) => i?.name === step[1]) ?? null;
  }
  return record;
}

export class DockingMotion {
  private readonly started = performance.now();
  private readonly base: { position: THREE.Vector3; quaternion: THREE.Quaternion };
  private finished = false;
  constructor(private readonly effect: THREE.Object3D, private readonly bindings: readonly OwnerBinding[],
    private readonly ship: THREE.Object3D, private readonly rest: readonly number[] = SHIP_DOCKING_POSITION.small) {
    this.base = { position: ship.position.clone(), quaternion: ship.quaternion.clone() };
  }

  /**
   * PlaceShip's docking: the template cloned, its parameters bound and its variables set before its controllers start
   * (they begin as it is first drawn), added to the scene. Null where the effect is not extracted.
   */
  /**
   * PlaceShip's docking, or with `materialize` _ReplaceShipInDock's materialization of a ship switched into a dock in
   * view (materialize 1, _previousState 0, docked 1, materializeDelay 2.75: materialize_cs plays, the ship's clip
   * sphere shrinks from its centre (0, 0, 100)).
   */
  static async start(scene: THREE.Scene, ship: THREE.Object3D, dock: THREE.Object3D, hangar: THREE.Object3D | null, materialize = false, capital = false, populated = false): Promise<DockingMotion | null> {
    const t = await dockingEffectTemplate();
    if (!t) return null;
    const effect = t.object.clone();
    effect.name = "docking-effect";
    // (ModularCapitalHangarShipBehaviour sets docking_dock to the hangar model itself: its dockfx is the hangar's effect child)
    effect.userData.otherOwners = { docking_ship: ship, docking_dock: capital && hangar ? hangar : dock, ...(hangar ? { docking_hangar: hangar } : {}) };
    // the overlays its actions put on the ship (otherOverlay: the materialization's ship_assemble overlays)
    effect.userData.effectOverlays = t.overlays;
    // _ReplaceShipInDock: docking_cs's exit_point set to the dock's relativeMEExitPoint
    // (the capital dock keeps the template's exit_point: its behaviour sets none; isCapital 1 takes the capital states)
    const exit = capital ? null : relativeExitPoint(hangar, dock);
    if (exit) for (const c of constantsNamed(effectCurveSet(effect, "docking_cs"), "exit_point")) c.value = [...exit];
    // (populated: populateDocksWithInventoryShips' _placeShipInDock - a ship the hangar stands in a dock as it loads, its
    // effect at _previousState 1 / docked 1 and the template's materialize 1 / materializeDelay 0: no docking, no materializing)
    for (const [name, value] of [["materialize", 1], ["materializeDelay", materialize ? 2.75 : 0], ["docked", materialize || populated ? 1 : 0],
      ["_previousState", materialize ? 0 : 1], ["isCapital", capital ? 1 : 0], ["skinChange", 0], ["firstShipBoarding", 0]] as const) setControllerVariable(effect, name, value);
    scene.add(effect);
    return new DockingMotion(effect, t.bindings, ship, SHIP_DOCKING_POSITION[dock.name.startsWith("medium") ? "medium" : "small"]);
  }

  /** The ship's own values into the effect's curves, then the effect's curves onto the ship; false once it is docked. */
  update(): boolean {
    if (this.finished) return false;
    const ship = this.ship;
    // (the client's boundingSphereRadius - the model's bounding sphere, the Naglfar's 2568.588 natively - before the page's
    // own framing radius; the roll, the animation shut-off and the booster length follow it)
    const sphere = ship.userData.boundingSphere as number[] | null | undefined;
    const radius = sphere?.[3] ?? (ship.userData as { radius?: number }).radius ?? 50;
    const shape = ship.userData.shapeEllipsoid as { center?: number[]; radius?: number[] } | null | undefined;
    // (the ship's values in the client's frame: the page's Z is the client's mirrored)
    const shipValue = (attribute: string): number | null => {
      const [name, comp] = attribute.split(".");
      const i = comp === "x" ? 0 : comp === "y" ? 1 : comp === "z" ? 2 : -1;
      if (name === "boundingSphereRadius") return radius;
      if ((name === "generatedShapeEllipsoidRadius" || name === "shapeEllipsoidRadius") && i >= 0) return shape?.radius?.[i] ?? radius;
      if ((name === "generatedShapeEllipsoidCenter" || name === "shapeEllipsoidCenter") && i >= 0) return shape?.center?.[i] ?? 0;
      return null;
    };
    for (const b of this.bindings) {
      if (b.source.path !== "docking_ship") continue;
      const value = shipValue(b.sourceAttribute);
      const record = value === null ? null : curveRecord(this.effect, b.destination);
      if (record && /^input[1-4]$/.test(b.destinationAttribute)) record[b.destinationAttribute] = value;
    }
    // the dock's curves onto the ship's effect children (dockUpkeep_2_ShipLightRigBrightness_regularHangar / _capitalHangar:
    // the dock fx's upkeepState_cs MF_upkeepCurve into docker_lightRig's docking_cs LightRigBrightness input1 - the
    // native's 1 in an online structure; the rig keeps its stored 0.447 without it)
    const dockRoot = (this.effect.userData.otherOwners as Record<string, THREE.Object3D | undefined> | undefined)?.docking_dock;
    if (dockRoot) for (const b of this.bindings) {
      const from = /^docking_dock\.(?:objects|effectChildren)\["(.+?)"\]\.curveSets\["(.+?)"\]\.curves\["(.+?)"\]$/.exec(b.source.path ?? "");
      const to = /^docking_ship\.effectChildren\["(.+?)"\]\.curveSets\["(.+?)"\]\.curves\["(.+?)"\]$/.exec(b.destination.path ?? "");
      if (!from || !to || b.sourceAttribute !== "currentValue" || !/^input[1-4]$/.test(b.destinationAttribute)) continue;
      const holder = dockRoot.getObjectByName(`child-container:${from[1]}`) ?? dockRoot.getObjectByName(from[1]!);
      // (a hull's child containers' curve sets run on its children group's animator: read from the dock as a whole)
      const value = (holder ? effectCurveValue(holder, from[2]!, from[3]!) : null) ?? effectCurveValue(dockRoot, from[2]!, from[3]!);
      const child = ship.children.find((c) => c.name === to[1]);
      const record = child && value !== null ? effectCurve(child, to[2]!, to[3]!) : null;
      if (record) record[b.destinationAttribute] = Array.isArray(value) ? value[0] ?? 0 : value;
    }
    // getDockingPos_X / _Y / _Z: the dock's shipDockingPosition
    ["X", "Y", "Z"].forEach((axis, i) => {
      const record = curveRecord(this.effect, { path: `docking_cs.curves["Ship_Translate_dynamic"].inputs["${axis}"]` });
      if (record) record.input1 = this.rest[i] ?? 0;
    });
    const t = effectCurveValue(this.effect, "docking_cs", "Ship_Translate_dynamic");
    const r = effectCurveValue(this.effect, "docking_cs", "Ship_Rotate_Dynamic");
    if (Array.isArray(t) && t.length >= 3) {
      // curves[1]: rotated by the dock (rotationOffset); the placed position already has the rest (shipDockingPosition);
      // the client's Z mirrored
      const offset = new THREE.Vector3(t[0]! - (this.rest[0] ?? 0), t[1]! - (this.rest[1] ?? 0), -(t[2]! - (this.rest[2] ?? 0))).applyQuaternion(this.base.quaternion);
      ship.position.copy(this.base.position).add(offset);
    }
    // (the first frame's rotation can come out NaN, before the effect's curves were stepped: the model keeps its turn)
    if (Array.isArray(r) && r.length >= 4 && r.every((n) => Number.isFinite(n))) {
      const turn = new THREE.Quaternion(-r[0]!, -r[1]!, r[2]!, r[3]!).normalize();
      ship.quaternion.copy(this.base.quaternion).multiply(turn);
    }
    // (docked, the effect still moves the ship: its ambient hover, hover_cs on_2_off and its small steady amount after -
    // the native's translation keeps changing after docking_cs holds; it ends with the effect, at the next showing)
    return !this.finished;
  }

  /** The ship's activationStrength as the effect binds it (docking_ship_activationStrength), or null. */
  shipActivation(): number | null {
    const b = this.bindings.find((x) => x.destination.path === "docking_ship" && x.destinationAttribute === "activationStrength");
    if (!b?.source.set || !b.source.curve) return null;
    const v = effectCurveValue(this.effect, b.source.set, b.source.curve);
    return Array.isArray(v) ? v[0] ?? null : v;
  }

  /**
   * The ship's clip sphere as the effect binds it (materialize_clipSphereFactor: play_start clipSphereFactorExpression;
   * materialize_clipSphereDirection_2_ClipSphereCenterZ: materialize_cs ClipSphereDirection), in the client's frame.
   */
  shipClip(): { factor: number; centerZ: number } | null {
    const read = (attribute: string): number | null => {
      const b = this.bindings.find((x) => x.destination.path === "docking_ship" && x.destinationAttribute === attribute);
      if (!b?.source.set || !b.source.curve) return null;
      const v = effectCurveValue(this.effect, b.source.set, b.source.curve);
      return Array.isArray(v) ? v[0] ?? null : v;
    };
    const factor = read("clipSphereFactor");
    return factor === null ? null : { factor, centerZ: read("clipSphereCenter.z") ?? 0 };
  }

  /** A curve's own field (its input1 .. input4, its value) by its set and name - a probe reads the bound inputs with it. */
  curveField(set: string, curve: string, field: string): unknown { return effectCurve(this.effect, set, curve)?.[field] ?? null; }

  /** A curve's present value in the effect, by its set and name (a probe reads the hover terms with it). */
  curveValue(set: string, curve: string): number | number[] | null { return effectCurveValue(this.effect, set, curve); }

  /** The effect's controller runs' states (a probe reads its docker / materializer machines with it). */
  controllerStates(): ReturnType<typeof controllerStatesOf> { return controllerStatesOf(this.effect); }

  /** The docking curve set's time (docking_cs, as its controller plays its ranges). */
  setTime(set = "docking_cs"): number | null { return effectSetTime(this.effect, set); }

  /** _ReplaceShipInDock on the ship a dock held: its multi-effect's materialize 0 - the dematerialization plays. */
  dematerialize(): void { setControllerVariable(this.effect, "materialize", 0); }

  /** The ship back on its placed pose (the effect is going). */
  finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.ship.position.copy(this.base.position);
    this.ship.quaternion.copy(this.base.quaternion);
  }

  dispose(): void {
    this.finish();
    this.effect.removeFromParent();
  }
}

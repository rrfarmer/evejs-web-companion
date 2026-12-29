// The hangar while docked: the pilot's ship in its station's hangar, as the client shows the active ship docked (the
// hangar's model is the SOF hull hangarRegistry names, drawn by the play view's own hull pipeline, with the nearest of
// its point lights); where no hangar is drawn, the ship turns in a dark bay under a few lights. The pilot can turn and
// zoom the camera, which moves as the client's hangar camera does (hangarCamera.ts): it swings in as the pilot docks,
// keeps within its pitch and zoom limits, and after 100 s untouched turns slowly round the ship, which bobs.

import * as THREE from "three";
import { renderFlightFrame } from "./frameStats.ts";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { requestAsset } from "../three/assetRequests.ts";
import { typeModel, graphicModel, setThrust, setDirtLevel, setControllerVariable, setActivationStrength, setOwnerActivation, setClipSphere } from "../three/hullModel.ts";
import type { ApiOptions } from "../app/api.ts";
import type { ShipSkinrApplication } from "../bridge/shipSkinrCollection.ts";
import { appliedShipSkinrModel, disposeShipSkinrMaterials } from "../three/shipSkinrModel.ts";
import { useHullTextureRenderer } from "../three/hullAlbedo";
import { effectObject, effectOutput, effectCurve, effectCurveValue, setEffectSoundHandler, controllerStatesOf, type SofChildNode } from "../three/hullChildren.ts";
import { graphicSkeleton, rigWhenLoaded, typeSkeleton } from "../three/meshRig.ts";
import { playMovingWorldEvent } from "./uiAudio.ts";
import { stepOverlays } from "../three/hullOverlay.ts";
import { SHIP_FLOATING_HEIGHT, upwellDockKind, hangarActivityThresholds } from "./hangarRegistry.ts";
import { impactOverlayOf, type ImpactOverlay } from "../three/impactOverlay.ts";
import { loadDds } from "../three/ddsTexture.ts";
import { bloomFor, type Bloom } from "../three/bloom.ts";
import type { DepthOfField } from "../three/depthOfField.ts";
import { gfx, spaceRendering } from "./gfxSettings.ts";
import { DynamicExposure, type DynamicExposureParams } from "../three/exposure.ts";
import { FOV, MAX_PITCH, MIN_PITCH, ENTRY_SECONDS, IDLE_AFTER_SECONDS, DEFAULT_SWING, zoomLimits, entryAt, idleAt, bobAt, swingOf, modularFocusDistance, modularEntryOffset, type Swing } from "./hangarCamera.ts";
import { pickDockSwing, type DockSwing, type HangarGraphics } from "./hangarRegistry.ts";
import { dockFlightPoints, hangarFaction, modularDock, modularDocks, modularHangar } from "./modularHangar.ts";
import { DockFlight } from "./dockFlight.ts";
import { DockingMotion, SHIP_DOCKING_POSITION } from "./dockingEffect.ts";
import { CAPITAL_ORBIT_MOVE_DIST, CapitalHangarOrbit } from "./capitalHangarCamera.ts";
import { buildTurrets, type HullTurretData, type TurretFit, type TurretSetState } from "../three/turretModel.ts";
import { ShipEmblemLayer } from "../three/shipEmblemBanners.ts";
import type { ShipEmblemImages } from "../bridge/shipEmblems.ts";

interface HangarScene {
  reflection: string | null; sunDiffuseColor: number[] | null; sunDirection: number[] | null; ambientColor: number[] | null;
  /** the scene's post-process settings that are drawn (Tr2PostProcess2): its dynamic exposure's own values */
  postprocess?: { dynamicExposure: Partial<DynamicExposureParams> | null } | null;
}

/** hangarRegistry.py HANGAR_VFX_TRIGGERS_MULTIEFFECT_GID: the hangar's VFX multi-effect (me_generic_hangar_vfx_01a). */
const HANGAR_VFX_GID = 28022;
/** modularHangarBehavioursConstants.PHASE_2_END_ZOOM_LEVEL: the modular camera's zoomFactor as a ship swap ends. */
const PHASE_2_END_ZOOM_LEVEL = 0.5;

// hangarView.py sets these on the hangar model before starting its controllers.
const HANGAR_DOCKING_STATE = 0;
const HANGAR_DOCKED_STATE = 1;
/**
 * An EveMultiEffect's binding from a parameter's inherited properties (its faction colour set's colour) into a curve
 * of a child effect another parameter's object holds (children.mjs joinDynamicBindings).
 */
interface ExternalBinding { from: string; inherit: string; owner: string; child: string; set: string; curve: string; attribute: string }
let hangarVfx: Promise<THREE.Object3D | null> | null = null;
let hangarVfxExternal: ExternalBinding[] = [];
interface OwnerBinding { readonly source: { set?: string; curve?: string; path?: string }; readonly sourceAttribute: string; readonly destination: { path?: string }; readonly destinationAttribute: string }
/** The VFX's Tr2DynamicBindings onto its parameters' objects (the extractor's ownerBindings). */
let hangarVfxOwnerBindings: OwnerBinding[] = [];
/** The hangar VFX built once (effects/28022.json), cloned for each ship shown. */
function hangarVfxTemplate(): Promise<THREE.Object3D | null> {
  hangarVfx ??= fetch(`/client-assets/effect/${HANGAR_VFX_GID}.json`).then((r) => r.json())
    .then((e: { root?: SofChildNode | null; external?: ExternalBinding[]; ownerBindings?: OwnerBinding[]; childEffects?: Record<string, SofChildNode | null> }) => {
      hangarVfxExternal = e.external ?? [];
      hangarVfxOwnerBindings = e.ownerBindings ?? [];
      return e.root ? effectObject(e.root, e.childEffects ?? {}) : null;
    })
    .catch(() => null);
  return hangarVfx;
}
/** A hangar model's faction colour set (its SOF build's colorSet: EveChildInheritProperties' colours), or null. */
const hangarColorSets = new Map<string, Promise<Record<string, number[]> | null>>();
/** The hangar's faction colour set: its SOF faction's (hangarFaction - the structure type's), else its graphic's. */
function hangarColorSet(graphics: HangarGraphics): Promise<Record<string, number[]> | null> {
  const key = `${graphics.model}:${graphics.modular?.faction ?? ""}:${graphics.modular?.structureTypeID ?? ""}`;
  if (!hangarColorSets.has(key)) {
    hangarColorSets.set(key, requestAsset(`/client-assets/graphic/${graphics.model}`).then((r) => r.json())
      .then(async (g: { sof?: string | null; faction?: string | null }) => {
        if (!g.sof) return null;
        const faction = graphics.modular ? await hangarFaction(graphics, g.faction ?? null) : g.faction;
        const own = faction && g.faction && faction !== g.faction ? g.sof.replace(`.${g.faction}.sof.json`, `.${faction}.sof.json`) : null;
        const s = (own ? await fetch(own).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null) ?? await fetch(g.sof).then((r) => r.json());
        return (s as { colorSet?: Record<string, number[]> | null } | null)?.colorSet ?? null;
      })
      .catch(() => null));
  }
  return hangarColorSets.get(key)!;
}
/**
 * boarding_moment get_ship_size_group's fall-back (ShipSize: 1 small, 2 medium, 3 large, 4 titan): by the bounding
 * radius, 234 m and 1877 m (its tables by type, hull and ship class not followed).
 */
const shipSizeGroup = (radius: number) => (!radius || radius <= 234 ? 1 : radius <= 1877 ? 2 : 3);

/** modularHangarBehavioursConstants: the repair drones' wait, the repair's length, the repair effects' fading. */
const REPAIR_DRONES_START_DELAY = 5.5;
const REPAIR_DRONES_REPAIR_DURATION = 23.0;
const REPAIR_DRONE_HULL_REPAIR_EFFECT_SPEED = [0.2, -0.3] as const;
const REPAIR_DRONE_ARMOR_REPAIR_EFFECT_SPEED = [0.05, 0.2, -0.1] as const;

/** A ship's damage state: the fractions of shield, armor and hull left (dogma GetDamageStateEx). */
export type ShipDamageState = readonly [number, number, number];

/**
 * The bridge's StructureHangarViewState (an objectex2 whose header's dict holds _operatingState, _upkeepState,
 * _damageState and, with a timer, _timerStartAt / _timerEndAt / _timerPauseAt as FILETIMEs) as UpdateStructureState
 * reads it (its properties: timerProgress the start-to-end share at the pause or now, timerIsProgressing a started
 * timer not paused, timerIsPaused a paused one). Null where it is not one.
 */
export function hangarStructureStateOf(raw: unknown): HangarStructureState | null {
  const header = (raw as { type?: string; header?: unknown[] } | null)?.type === "objectex2" ? (raw as { header: unknown[] }).header : null;
  const entries = (header?.[1] as { entries?: [unknown, unknown][] } | undefined)?.entries;
  if (!Array.isArray(entries)) return null;
  const at = new Map(entries.map(([k, v]) => [String(k), v]));
  const num = (v: unknown): number | null => typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : (v as { value?: unknown } | null)?.value !== undefined ? num((v as { value: unknown }).value) : null;
  // a FILETIME (100 ns since 1601) in milliseconds since 1970
  const ms = (v: unknown): number | null => { const n = num(v); return n === null ? null : n / 1e4 - 11644473600000; };
  const damage = Array.isArray(at.get("_damageState")) ? (at.get("_damageState") as unknown[]).map((v) => num(v) ?? 1) : [1, 1, 1];
  const start = ms(at.get("_timerStartAt")), end = ms(at.get("_timerEndAt")), pause = ms(at.get("_timerPauseAt"));
  const now = pause ?? Date.now();
  return {
    upkeepState: num(at.get("_upkeepState")),
    operatingState: num(at.get("_operatingState")),
    damage: [damage[0] ?? 1, damage[1] ?? 1, damage[2] ?? 1],
    timerProgress: start !== null && end !== null && end > start ? Math.max(0, Math.min(1, (now - start) / (end - start))) : null,
    timerIsProgressing: start !== null && pause === null,
    timerIsPaused: start !== null && pause !== null,
    timerEndAtMs: end,
  };
}

/** structureHangarViewState.StructureHangarViewState as UpdateStructureState reads it. */
export interface HangarStructureState {
  upkeepState: number | null;
  operatingState: number | null;
  /** shield, armor and hull fractions */
  damage: readonly [number, number, number];
  timerProgress: number | null;
  timerIsProgressing: boolean;
  timerIsPaused: boolean;
  timerEndAtMs: number | null;
}

/** How many of a hangar's point lights are lit (the nearest to the ship): three's forward renderer pays for each. */

/**
 * ModularHangarShipBehaviour.GetShipOffset and _ConfigureShipTransform's display offset, in the ship's dock frame as
 * the scene has it (client z mirrored): the platform placement offset of its size class from the hull's local box
 * (height |min x|, width |min z| in client axes) plus the hull's one display_offset locator, where it has exactly one.
 */
function dockShipOffset(model: THREE.Object3D, hull: THREE.Object3D, kind: "small" | "medium", withDisplay = true): THREE.Vector3 {
  // (the ship's rest also has its dock multi-effect's translation, docked at the dock fx's .shipDockingPosition.; the
  // camera flight's ship point, SetFlightPath's dock translation plus shipOffset, has neither it nor the display offset)
  const [dx, dy, dz] = withDisplay ? SHIP_DOCKING_POSITION[kind] : [0, 0, 0];
  const local = new THREE.Box3().setFromObject(hull);
  const height = Math.abs(local.min.x), width = Math.abs(local.max.z);
  // SMALL_PLATFORM_SHIP_PLACEMENT_OFFSET (0, 0.5, 0, 0.75), MEDIUM_PLATFORM_SHIP_PLACEMENT_OFFSET (-100, 0.6, 120, 1)
  const [z0, zw, y0, yh] = kind === "small" ? [0, 0.5, 0, 0.75] : [-100, 0.6, 120, 1];
  const set = (model.userData.locatorSets as Record<string, number[][]> | undefined)?.display_offset;
  const display = withDisplay && set?.length === 1 ? set[0] : undefined;
  return new THREE.Vector3((display?.[0] ?? 0) + dx, y0 + yh * height + (display?.[1] ?? 0) + dy, -(z0 + zw * width + (display?.[2] ?? 0) + dz));
}

/** How bright a station hangar's cube lights it, matched by eye to the client's picture of the same place. */
const STATION_CUBE_INTENSITY = 0.3;

export class HangarView {
  readonly root = document.createElement("div");
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(FOV), 1, 1, 1e6);
  private readonly controls: OrbitControls;
  private readonly turntable = new THREE.Group();
  private shownType: number | null = null;
  private shownHangar: string | null = null;
  private shownSkin: string | null = null;
  private showRequest = 0;
  private readonly studioEnvironment: THREE.Texture | null;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 0);
  private hangar: THREE.Object3D | null = null;
  /**
   * The hangar model's controllers' sounds (Tr2ActionPlaySound to its containers' own emitters, the hull host sounding
   * only those a container has - each Upwell audio container's upwell_general_ambience_ctrl sends its Full Power
   * ambience to its AudEmitter; the three events have no attenuation and are not gated by a switch), by emitter and
   * event, stopped with the hangar.
   */
  /** The structure's hangar view state last given (setStructureState), applied to each hangar model shown. */
  private structureState: HangarStructureState | null = null;
  private readonly hangarVoices = new Map<string, { abort: AbortController; sound?: { stop(fadeMs?: number): void } }>();
  /** The dock the active ship stands in, in a modular hangar. */
  private playerDock: THREE.Object3D | null = null;
  /** The hangar's other assembled ships (populateDocksWithInventoryShips), and the models placed for them. */
  private dockedWanted: readonly { readonly itemID: number; readonly typeID: number; readonly groupID: number | null }[] = [];
  private readonly docked = new THREE.Group();
  private dockedKey = "";
  private dockedRun = 0;
  /** The docked ships' own docking multi-effects (populateDocksWithInventoryShips), stepped each frame. */
  private dockedMotions: [THREE.Object3D, DockingMotion][] = [];
  /** A docked ship replaced in its dock by the boarded hull, dematerializing (for probes too). */
  private leaving: { model: THREE.Object3D; motion: DockingMotion; until: number }[] = [];
  /** Whether the last board's replaced ship goes at once (PlaceShip's docking branch) rather than dematerializing. */
  private displacedAtOnce = false;
  /** The item whose dock the last boarded hull took. */
  private displaced: number | null = null;
  /** The active ship's item, and each ship's dock in the loaded hangar (a Dock's dockedShipItemID), kept across boards. */
  private activeItemID: number | null = null;
  private readonly dockOf = new Map<number, THREE.Object3D>();
  /** The active ship's dock was the one it already stood in (_FindPLayerShipInADock found it). */
  private dockKept = false;
  /** The hangar whose ships were laid into its docks (populateDocksWithInventoryShips, once per load). */
  private populatedHangar: string | null = null;
  private dockOfHangar: string | null = null;
  /** The item the player dock was chosen for: until the newly boarded ship is placed, the docks wait. */
  private playerDockItem: number | null = null;
  /** The camera's flight from the old dock to the new one, while it runs. */
  private flight: DockFlight | null = null;
  private lastFlightStep = 0;
  private loadedHangar: string | null = null;
  private readonly studio: THREE.Light[] = [];
  private stopped = false;
  /** The hangar scenes' bloom (their Tr2PPBloomEffect, luminanceThreshold 0): glow maps, panels and lights bleed. */
  private bloom: Bloom | null = null;
  /** The hangar scene's dynamic exposure (Tr2PPDynamicExposureEffect): every hangar scene has one. */
  private exposure: DynamicExposure | null = null;
  /** The camera's zoom limits for the ship shown, and the ship's own measures for its bobbing. */
  private zoom = { near: 10, far: 2050 };
  private capitalCamera = false;
  /** The capital bay's own camera (ModularHangarCapitalCamera), in client coordinates; null in other hangars. */
  private capitalOrbit: CapitalHangarOrbit | null = null;
  private capitalDrag: number | null = null;
  private lastCapitalStep = 0;
  /** ModularHangarCapitalCameraController: either button held, a mouse move orbits; any release resets the rotation. */
  private readonly onCapitalDown = (event: PointerEvent) => {
    if (!this.capitalOrbit || (event.button !== 0 && event.button !== 2)) return;
    this.capitalDrag = event.pointerId;
    this.renderer.domElement.setPointerCapture?.(event.pointerId);
  };
  private readonly onCapitalMove = (event: PointerEvent) => {
    if (!this.capitalOrbit || this.capitalDrag !== event.pointerId || !(event.buttons & 3)) return;
    this.capitalOrbit.orbit(CAPITAL_ORBIT_MOVE_DIST * event.movementX, CAPITAL_ORBIT_MOVE_DIST * event.movementY);
  };
  private readonly onCapitalUp = (event: PointerEvent) => {
    if (this.capitalDrag !== event.pointerId) return;
    this.capitalDrag = null;
    this.capitalOrbit?.release();
  };
  private swing: Swing = DEFAULT_SWING;
  private ship: { model: THREE.Object3D; customSkin: boolean; restY: number; lookY: number; radius: number; since: number } | null = null;
  private readonly shipEmblems = new ShipEmblemLayer();
  /** The hangar VFX for the ship shown (its "ship" parameter bound to the ship's EVE-space group). */
  private vfx: THREE.Object3D | null = null;
  /** The docked ship's damage state (setDamage), applied to each ship shown. */
  private damage: ShipDamageState | null = null;
  /** The shown ship's impact overlay (its damage), and the repair running on it. */
  private impact: ImpactOverlay | null = null;
  private repairRun = 0;
  private lastImpactAt = 0;
  /**
   * The hangar's PostProcess fade (Tr2PPFadeEffect: the picture toward black by its intensity), as the VFX's
   * FadeToBlack binding sets it (F2B_activeExpression_CS: min(the fade curve + the boarding moment's, 1)).
   */
  private readonly fade = document.createElement("div");
  /** A ship boarded in this hangar after the first: its VFX starts black and fades in (hangarView ship switch). */
  private switchFade = false;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  /** The hangar model's faction colour set (the VFX's "Hangar" parameter's inherited properties). */
  private hangarColors: Record<string, number[]> | null = null;
  /** The hangar's hangarType (hangarRegistry): the VFX's HangarType. */
  private hangarType = 0;
  /** The docked ship's dirt level (setDirt), kept for the next ship model shown too. */
  private dirt: number | null = null;
  /** The docking swing (seconds since it began) and the idle turn (from where the camera was), while they run. */
  private entryFrom: number | null = null;
  /**
   * ModularHangarCamera after an arrival in a small or medium Upwell dock (AnimEnterHangar, then Update's
   * _UpdateFocalPoint and EnforceMaxZoom): the focal point the ship's shape centre, the eye along its own direction from
   * it at CalculateTargetPoint's distance each frame - so it follows the docking ship - until the pilot moves the camera.
   */
  private modularFollow: { sizeClass: 1 | 2; zoomFactor: number; offset?: [number, number, number] } | null = null;
  /** The last hangar load's failure (for probes). */
  private hangarLoadError: { key: string | null; error: string } | null = null;
  /** hangarView.updateCorruptionAndSuppressionStates' reading of the system (set by the page), and what it last gave. */
  insurgencyReader: (() => Promise<{ corruption: number; suppression: number } | null>) | null = null;
  private insurgency: { corruption: number; suppression: number } | null = null;
  /** hangarView.UpdateActivityLevel's facts (set by the page), and the activity level it last gave. */
  activityReader: (() => Promise<{ guests: number; highSec: boolean } | null>) | null = null;
  private activity: { activityLevel: number; enablePropaganda: boolean } | null = null;
  /** Each show() call and the dock each showing took (for probes). */
  private readonly showLog: Record<string, unknown>[] = [];
  /** Why the last showing had no dock flight (for probes). */
  private flightSkip: Record<string, unknown> | null = null;
  private idle: { since: number; from: { yaw: number; pitch: number; distance: number } } | null = null;
  private lastInput = performance.now();
  private lastBob = 0;
  private readonly onInput = () => {
    if (this.capitalCamera) return;
    this.lastInput = performance.now(); this.entryFrom = null; this.modularFollow = null; this.idle = null; this.setFov(FOV);
  };
  private readonly onResize = () => this.resize();

  constructor() {
    useHullTextureRenderer(this.renderer);
    this.root.className = "hangar-view";
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // exposed and tone-mapped as the client does it, in the bloom's last pass (exposure.ts)
    this.renderer.toneMapping = THREE.NoToneMapping;
    // The assets are mirrored on z at extraction. Flip the rendered view to restore its screen orientation.
    this.renderer.domElement.style.transform = "scaleX(-1)";
    this.root.appendChild(this.renderer.domElement);
    this.fade.className = "hangar-fade";
    this.fade.style.cssText = "position:absolute;inset:0;background:#000;opacity:0;pointer-events:none";
    this.root.appendChild(this.fade);
    // a dark bay: a faint studio reflection, a warm key, a cool rim, and a dim fill from below
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.studioEnvironment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.25;
    this.scene.background = new THREE.Color(0x07090b);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
    key.position.set(-1, 1.2, 0.8);
    const rim = new THREE.DirectionalLight(0x9cc8ff, 1.6);
    rim.position.set(1, 0.4, -1);
    const fill = new THREE.DirectionalLight(0x445566, 0.5);
    fill.position.set(0, -1, 0.3);
    this.studio.push(key, rim, fill);
    this.scene.add(key, rim, fill, this.sun, this.turntable);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    // A positive horizontal drag increases the azimuth in the z-mirrored scene.
    const orbit = this.controls as unknown as { _rotateLeft(angle: number): void };
    const rotateLeft = orbit._rotateLeft.bind(orbit);
    orbit._rotateLeft = (angle) => rotateLeft(-angle);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.minPolarAngle = MIN_PITCH;
    this.controls.maxPolarAngle = MAX_PITCH;
    // any touch of the camera stops its animations and starts the idle wait again (Orbit, Zoom: StopHangarEntryAnimation)
    this.controls.addEventListener("start", this.onInput);
    this.renderer.domElement.addEventListener("wheel", this.onInput, { passive: true });
    this.renderer.domElement.addEventListener("pointerdown", this.onCapitalDown);
    this.renderer.domElement.addEventListener("pointermove", this.onCapitalMove);
    this.renderer.domElement.addEventListener("pointerup", this.onCapitalUp);
    this.renderer.domElement.addEventListener("pointercancel", this.onCapitalUp);
    addEventListener("resize", this.onResize);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Show a ship type in a hangar (its model and scene graphics, hangarRegistry; null for the dark bay), again only on a change. */
  /** The docked ship's dust (baseHangarBehaviours.SetShipDirtLevel: CalcDirtLevelFromAge of its dirt time). */
  setDirt(level: number | null): void {
    this.dirt = level;
    if (this.ship && level !== null) setDirtLevel(this.ship.model, level);
  }

  setEmblems(images: ShipEmblemImages): void {
    this.shipEmblems.setImages(images);
  }

  /** Whether the ship and its hangar are drawn, or could not be read: the entry's loading screen goes then. */
  entryReady(): boolean {
    return this.showing === 0 && this.vfxFor === null && this.shownType !== null && this.shownHangar !== null;
  }
  private showing = 0;
  /** Whether the pilot looks at nothing yet: the hangar the ship is in still comes. */
  hangarComing(): boolean {
    return (this.showing > 0 && this.shownHangar !== null && this.loadedHangar !== this.shownHangar) || this.vfxFor !== null;
  }

  async show(typeID: number | null, hangarGraphics: HangarGraphics | null = null,
    skin: ShipSkinrApplication | null = null, options?: ApiOptions, skinMaterialSetID: number | null = null): Promise<void> {
    this.showing++;
    try { await this.showNow(typeID, hangarGraphics, skin, options, skinMaterialSetID); } finally { this.showing--; }
  }

  private async showNow(typeID: number | null, hangarGraphics: HangarGraphics | null,
    skin: ShipSkinrApplication | null, options: ApiOptions | undefined, skinMaterialSetID: number | null): Promise<void> {
    const hangarKey = hangarGraphics ? `${hangarGraphics.model}:${hangarGraphics.scene}` : null;
    this.showLog.push({ at: Math.round(performance.now()), stage: "call", item: this.activeItemID, type: typeID, shownType: this.shownType, playerDockItem: this.playerDockItem });
    if (this.showLog.length > 20) this.showLog.shift();
    this.hangarType = hangarGraphics?.hangarType ?? 0;
    if (hangarGraphics) void hangarColorSet(hangarGraphics).then((c) => { if (this.shownHangar === `${hangarGraphics.model}:${hangarGraphics.scene}`) this.hangarColors = c; });
    else this.hangarColors = null;
    const skinKey = skin?.hex ?? (skinMaterialSetID ? String(skinMaterialSetID) : null);
    if (typeID === this.shownType && hangarKey === this.shownHangar && skinKey === this.shownSkin && (!hangarGraphics?.modular || this.playerDockItem === this.activeItemID)) return;
    const request = ++this.showRequest;
    // another ship boarded in the same hangar (hangarView.OnActiveShipChanged, a hangar that is not modular):
    // fadeToFromBlack(True, isQuick=True), the ship replaced 0.2 s on (REPLACE_SWITCHSHIPS)
    const switching = !!typeID && !!this.ship && !!this.vfx && hangarKey === this.shownHangar && typeID !== this.shownType;
    this.shownType = typeID;
    this.shownHangar = hangarKey;
    this.shownSkin = skinKey;
    if (!typeID) {
      this.turntable.clear();
      if (this.ship?.customSkin) disposeShipSkinrMaterials(this.ship.model);
      this.ship = null;
      this.shipEmblems.setModel(null);
      return;
    }
    if (switching) this.fadeToFromBlack(true, true);
    // The station keeps its model and controller state when the pilot boards a different ship.
    const loadHangar = hangarKey !== this.loadedHangar;
    const currentHangar = loadHangar ? null : this.hangar;
    const modelRead = (async () => {
      const painted = skin ? await appliedShipSkinrModel(typeID, skin, options).catch(() => null) : null;
      return { model: painted ?? await typeModel(typeID, skinMaterialSetID, true).catch(() => null), customSkin: painted !== null };
    })();
    const [{ model, customSkin }, hangar, scene] = await Promise.all([
      modelRead,
      loadHangar && hangarGraphics ? (hangarGraphics.modular ? modularHangar(hangarGraphics) : graphicModel(hangarGraphics.model, true)).catch((e: unknown) => {
        // (for probes: why a hangar did not load)
        this.hangarLoadError = { key: hangarKey, error: String((e as Error)?.stack ?? e).slice(0, 600) };
        return null;
      }) : Promise.resolve(currentHangar),
      loadHangar && hangarGraphics ? requestAsset(`/client-assets/graphic/${hangarGraphics.scene}`, true).then((r) => r.json()).then((g: { scene?: HangarScene }) => g.scene ?? null).catch(() => null) : Promise.resolve(null),
      switching ? new Promise<void>((r) => setTimeout(r, 200)) : null,
    ]);
    if (!model) return;
    const retired = () => {
      if (!this.stopped && request === this.showRequest) return false;
      if (customSkin) disposeShipSkinrMaterials(model);
      return true;
    };
    if (retired()) return;
    // in the hangar the engines are at rest
    setThrust(model, 0);
    const dynamicCamera = gfx().dynamicCameraMovement;
    // (a hangar loaded now: the player's dock chosen and marked before its first frame - the docks' DockObjectState
    // activePlayerDock starts in On where isActivePlayerDock is 1 already, as natively, not through wait2's 5.6 s)
    let chosenDock: THREE.Object3D | undefined;
    if (loadHangar && this.loadedHangar !== hangarKey) {
      if (hangar) setControllerVariable(hangar, "Docking_State", dynamicCamera ? HANGAR_DOCKING_STATE : HANGAR_DOCKED_STATE);
      this.loadedHangar = hangar ? hangarKey : null;
      if (hangar && hangarGraphics?.modular) {
        chosenDock = this.activeDock(hangar, hangarGraphics.modular.dock);
        if (hangarGraphics.modular.dock !== "capital" && chosenDock) { this.playerDock = chosenDock; this.markPlayerDock(hangar); }
      }
      this.setHangar(hangar);
      // (a station hangar's own animated bones - ah1's transports, ch1's elevators, chjita's fans and doors: its hull
      // controllers' mesh animations play on them)
      if (hangar && hangarGraphics && !hangarGraphics.modular) void rigWhenLoaded(graphicSkeleton(hangarGraphics.model), hangar);
      // (a hangar loaded: its corruption and suppression variables from the system's stages - the suppression and
      // corruption loaders' child effects come in above 0)
      if (hangar && this.insurgencyReader) {
        void this.insurgencyReader().then((v) => {
          if (!v || this.hangar !== hangar) return;
          this.insurgency = v;
          setControllerVariable(hangar, "corruption", v.corruption);
          setControllerVariable(hangar, "suppression", v.suppression);
        }).catch(() => {});
      }
      // (SetUpModels' UpdateActivityLevel after the hangar loads: activityLevel by the station's guests against the
      // hangar's thresholds, and enablePropaganda 1 in a high-sec system)
      if (hangar && hangarGraphics && this.activityReader) {
        const [mid, high] = hangarActivityThresholds(hangarGraphics.model);
        void this.activityReader().then((f) => {
          if (!f || this.hangar !== hangar) return;
          const activityLevel = f.guests > high ? 2 : f.guests > mid ? 1 : 0;
          this.activity = { activityLevel, enablePropaganda: f.highSec };
          setControllerVariable(hangar, "activityLevel", activityLevel);
          if (f.highSec) setControllerVariable(hangar, "enablePropaganda", 1);
        }).catch(() => {});
      }
      await this.setScene(hangar ? scene : null, !!hangarGraphics?.modular);
      if (retired()) return;
    }
    // DefaultHangarShipBehaviour.PlaceShip: turned half round about y, its bounding box's bottom on the hangar's anchor
    // point (SHIP_FLOATING_HEIGHT up where the hangar has none), moved by half its bounding sphere's centre.
    const dock = chosenDock ?? (hangar && hangarGraphics?.modular ? this.activeDock(hangar, hangarGraphics.modular.dock) : undefined);
    this.capitalCamera = hangarGraphics?.modular?.dock === "capital";
    const lod = model.getObjectByProperty("type", "LOD") as THREE.LOD | undefined;
    const hull = lod?.levels[0]?.object ?? model;
    const capitalOffset = new THREE.Vector3();
    if (this.capitalCamera && dock) {
      // ModularCapitalHangarShipBehaviour.GetShipOffset uses the hull's local negative Z extent, excluding VFX.
      const local = new THREE.Box3().setFromObject(hull);
      const display = (model.userData.locatorSets as Record<string, number[][]> | undefined)?.display_offset?.[0];
      capitalOffset.set(display?.[0] ?? 0, display?.[1] ?? 0, 2 * Math.abs(local.max.z) - (display?.[2] ?? 0));
      // and the docking multi-effect's translation docked (its X / Y / Z input1 the template's: the capital hangar has no
      // .shipDockingPosition. for getDockingPos; the native's settles at (0, 1.045, 153.133)), the client's z mirrored
      const [rx, ry, rz] = SHIP_DOCKING_POSITION.small;
      capitalOffset.add(new THREE.Vector3(rx, ry, -rz));
    }
    // a board in the same hangar from one dock to another: the camera flies (SetFlightPath), from where it is
    const flightFrom = !loadHangar && this.playerDock && dock && !this.capitalCamera && this.playerDock !== dock && this.ship
      ? { dock: this.playerDock, eye: this.camera.position.clone(), at: this.controls.target.clone() } : null;
    this.showLog.push({ at: Math.round(performance.now()), stage: "dock", item: this.activeItemID, type: typeID, dockIsPlayer: !!dock && dock === this.playerDock, kept: this.dockKept, loadHangar, flight: !!flightFrom });
    // (for probes: why a showing had no flight)
    this.flightSkip = flightFrom ? null : { loadHangar, hadDock: !!this.playerDock, dock: !!dock, capital: this.capitalCamera, sameDock: this.playerDock === dock, ship: !!this.ship };
    this.flight = null;
    this.playerDock = dock && !this.capitalCamera ? dock : null;
    if (hangar) this.markPlayerDock(hangar);
    this.playerDockItem = this.activeItemID;
    // a small or medium dock: the platform placement and display offsets, turned with the dock
    if (dock && !this.capitalCamera) capitalOffset.copy(dockShipOffset(model, hull, hangarGraphics?.modular?.dock === "medium" ? "medium" : "small"));
    if (dock) dock.getWorldQuaternion(model.quaternion);
    else model.rotation.y = Math.PI;
    model.updateMatrixWorld(true);
    // (the hull, not its effects: GetBoundingBoxYBottom reads the mesh's own box, and an effect not yet placed stands at
    // the world's origin)
    const box = new THREE.Box3().setFromObject(hull);
    const centre = box.getCenter(new THREE.Vector3());
    const a = (hangar?.userData as { anchor?: number[] | null } | undefined)?.anchor ?? null;
    const anchor = hangar ? new THREE.Vector3(a?.[0] ?? 0, a?.[1] ?? SHIP_FLOATING_HEIGHT, -(a?.[2] ?? 0)) : new THREE.Vector3();
    if (dock) dock.getWorldPosition(model.position).add(capitalOffset.applyQuaternion(model.quaternion));
    else model.position.copy(anchor).add(new THREE.Vector3(0, hangar ? -box.min.y : 0, 0)).addScaledVector(centre, 0.5);
    this.turntable.clear();
    if (this.ship?.customSkin) disposeShipSkinrMaterials(this.ship.model);
    this.turntable.add(model);
    this.switchFade = switching;
    const radius = (model.userData as { radius?: number }).radius ?? 50;
    const modularFraming = dock !== undefined && !this.capitalCamera;
    const framingBounds = new THREE.Box3().setFromObject(modularFraming ? hull : model);
    // ModularHangarCamera._CalculateFocalPoint rotates the ship's shape centre into its translated dock pose.
    // (in a station hangar the camera looks at the ship's own position: HangarCamera.Update, the translation curve)
    const shapeCentre = modularFraming ? (model.userData.shapeEllipsoid as { center: number[] } | null | undefined)?.center : null;
    const look = shapeCentre
      ? model.localToWorld(new THREE.Vector3(shapeCentre[0], shapeCentre[1], -shapeCentre[2]!))
      : hangar && !dock ? model.position.clone() : framingBounds.getCenter(new THREE.Vector3());
    this.controls.target.copy(look);
    // HangarCamera.UpdateMinMaxZoom: nearest 1.5 x (bounding radius + its centre off the origin), farthest 2050 m; the
    // hull's own bounding sphere (its SOF hull's, as model.boundingSphereRadius is), else one measured round the meshes
    const bs = (model.userData as { boundingSphere?: number[] | null }).boundingSphere ?? null;
    const measured = framingBounds.getBoundingSphere(new THREE.Sphere());
    const sphere = bs && bs.length >= 4
      ? { radius: bs[3]!, centre: Math.hypot(bs[0]!, bs[1]!, bs[2]!) }
      : { radius: measured.radius, centre: measured.center.distanceTo(model.position) };
    const maxCam = (hangar?.userData as { maxCameraDistance?: number[] | null } | undefined)?.maxCameraDistance ?? null;
    this.zoom = zoomLimits(sphere.radius, sphere.centre, maxCam ? Math.hypot(maxCam[0] ?? 0, maxCam[1] ?? 0, maxCam[2] ?? 0) : undefined);
    this.swing = hangarGraphics?.swings?.length ? swingOf(pickDockSwing(hangarGraphics.swings)) : DEFAULT_SWING;
    this.controls.enabled = !this.capitalCamera;
    this.controls.enableZoom = !this.capitalCamera;
    this.controls.minDistance = this.capitalCamera ? 0 : this.zoom.near;
    this.controls.maxDistance = this.capitalCamera ? Infinity : this.zoom.far;
    this.controls.maxPolarAngle = this.capitalCamera ? Math.PI : MAX_PITCH;
    this.camera.near = Math.max(0.5, radius / 50);
    this.camera.far = hangar ? 1e5 : radius * 400;
    this.ship = { model, customSkin, restY: model.position.y, lookY: look.y, radius: sphere.radius, since: performance.now() };
    // (an animated hull - the Rifter's rotors, NormalLoop: its shipStandard / shipLoop controllers' mesh animations)
    void rigWhenLoaded(typeSkeleton(typeID), model);
    this.shipEmblems.setModel(model);
    void this.applyVfx(model, sphere.radius);
    // its damage (LoadShipModel's SetShipDamage)
    this.repairRun++;
    this.impact = impactOverlayOf(model);
    if (this.damage) this.shipDamage(this.damage);
    if (this.dirt !== null) setDirtLevel(model, this.dirt);
    // its turrets, for the fit known now
    void this.applyFit();
    this.lastBob = 0;
    // the first ship shown is the docking: the camera swings in (AnimEnterHangar); a ship boarded after is placed
    // where that swing ends
    const first = !this.capitalCamera && dynamicCamera && this.entryFrom === null && !this.shownBefore;
    // ModularCapitalHangarShipBehaviour.PlaceShip's first placing (its view loaded: an arrival, or a board into a capital
    // hull, which reloads the hangar view): the docking multi-effect with isCapital 1 flies the ship in
    const capitalFirst = this.capitalCamera && dynamicCamera && !!dock && (!this.shownBefore || loadHangar);
    this.shownBefore = true;
    // modularHangarBehaviours.PlaceShip: the docking ship flown into its dock by the dock's multi-effect (graphic 25244)
    this.docking?.dispose();
    this.docking = null;
    this.switchedIn?.dispose();
    this.switchedIn = null;
    // PlaceShip's switch to another dock: where the new dock is not within 75 degrees of the camera's look
    // (BaseSpaceCamera.IsPointWithinViewAngle) and the two docks' camera exits are over 1000 m apart, the new ship's
    // multi-effect is set as a docking (materialize 1, _previousState 1, delay 0, docked 0) and it flies in; otherwise it
    // materializes there (_ReplaceShipInDock: materializeDelay 2.75, _previousState 0)
    // (a ship already standing in its dock - one the hangar placed there, PlaceShip's found-dock branch - is only flown to
    // by the camera: no docking, no materialization)
    const switchDocking = !first && !!flightFrom && !!hangar && !!dock && !this.dockKept && (() => {
      const look = flightFrom.at.clone().sub(flightFrom.eye).normalize();
      const to = dock.getWorldPosition(new THREE.Vector3()).sub(flightFrom.eye).normalize();
      const outOfView = look.angleTo(to) > THREE.MathUtils.degToRad(75);
      const a = dockFlightPoints(hangar, flightFrom.dock), b = dockFlightPoints(hangar, dock);
      return outOfView && !!a && !!b && a.cameraExit.distanceToSquared(b.cameraExit) > 1e6;
    })();
    const switchMaterialize = !first && !!flightFrom && !!hangar && !!dock && !this.dockKept && !switchDocking;
    // (the docking branch takes the replaced ship and its multi-effect out of the scene at once - hangarScene.objects.remove;
    // only the materializing one leaves it to dematerialize until _ReplaceShipInDock's cleanUp)
    this.displacedAtOnce = switchDocking;
    if ((first || capitalFirst || switchDocking || switchMaterialize) && dock) {
      const placed = model;
      // (PlaceShip, which makes the docking multi-effect, comes before ConfigureVFXMultiEffect: applyVfx waits for it)
      this.dockingStarting = DockingMotion.start(this.scene, model, dock, hangar ?? null, switchMaterialize, capitalFirst);
      void this.dockingStarting.then((motion) => {
        if (!motion) return;
        if (this.stopped || this.ship?.model !== placed) { motion.dispose(); return; }
        this.docking = motion;
        if (switchDocking || switchMaterialize) this.switchedIn = motion;
      });
    }
    // (a small or medium Upwell dock: ModularHangarCamera's own arrival, not the station hangar's swing)
    const modularArrival = first && !!this.playerDock;
    this.entryFrom = first && !modularArrival ? performance.now() : null;
    const priorZoom = this.modularFollow?.zoomFactor;
    this.modularFollow = null;
    if (modularArrival) {
      this.modularFollow = { sizeClass: hangarGraphics?.modular?.dock === "medium" ? 2 : 1, zoomFactor: 0.9 };
      // AllignCamera (0.3 s after AnimEnterHangar - taken at once): the ship's yaw + 0.5 - pi, pitch 1.2
      const q = model.quaternion, cq = [-q.x, -q.y, q.z, q.w] as const;
      const shipYaw = Math.atan2(2 * (cq[0] * cq[2] + cq[3] * cq[1]), 1 - 2 * (cq[0] * cq[0] + cq[1] * cq[1]));
      const o = modularEntryOffset(shipYaw);
      // (taken on its first step, after the placing below has set the camera)
      this.modularFollow.offset = [o[0], o[1], -o[2]];
    }
    this.idle = null;
    this.lastInput = performance.now();
    this.capitalDrag = null;
    if (this.capitalCamera) {
      this.capitalOrbit = new CapitalHangarOrbit(hangarGraphics?.modular?.shipGroupID, [model.position.x, model.position.y, -model.position.z], sphere.radius);
      this.lastCapitalStep = performance.now();
      this.placeCapital();
    } else {
      this.capitalOrbit = null;
      this.place(entryAt(first ? 0 : 1, this.zoom.near, this.zoom.far, this.swing));
      const from = flightFrom && hangar && dock ? dockFlightPoints(hangar, flightFrom.dock) : null;
      const to = from && hangar && dock ? dockFlightPoints(hangar, dock) : null;
      if (flightFrom && from && to && dock) {
        // the new dock's ship point: the dock with the platform offset, as SetFlightPath is given it
        const rest = this.camera.position.clone(), focal = this.controls.target.clone();
        const modularDock = !!this.playerDock && !this.capitalCamera;
        const sizeClass: 1 | 2 = hangarGraphics?.modular?.dock === "medium" ? 2 : 1;
        const ellipsoid = (model.userData.shapeEllipsoid as { radius?: number[] } | null | undefined)?.radius ?? null;
        const swapRadius = ellipsoid?.length ? Math.max(...ellipsoid) : sphere.radius;
        this.flight = new DockFlight(flightFrom.eye, flightFrom.at,
          { exit1: from.cameraExit, hallway1: from.hallway, hallway2: to.hallway, exit2: to.cameraExit, dock: dock.getWorldPosition(new THREE.Vector3()).add(dockShipOffset(model, hull, hangarGraphics?.modular?.dock === "medium" ? "medium" : "small", false).applyQuaternion(model.quaternion)) },
          flightFrom.at, focal, swapRadius,
          // phase 2 eases to the modular camera's own target at PHASE_2_END_ZOOM_LEVEL (CalculateTargetPoint, from the
          // eye's present direction) in a small or medium Upwell dock; elsewhere to the hangar camera's rest
          () => (modularDock && this.flight ? this.modularEye(model, PHASE_2_END_ZOOM_LEVEL, this.flight.eye, sizeClass) : rest));
        this.lastFlightStep = performance.now();
        this.controls.enabled = false;
        this.camera.position.copy(this.flight.eye);
        this.camera.lookAt(this.flight.at);
        this.setFov(1);
      }
    }
    // ModularHangarCamera stays the camera through any showing in a small or medium Upwell dock: with no flight (a ship
    // shown in the dock it stood in, or none to fly from) it keeps following at its zoom
    if (!first && !this.flight && this.playerDock && !this.capitalCamera) {
      this.modularFollow = { sizeClass: hangarGraphics?.modular?.dock === "medium" ? 2 : 1, zoomFactor: priorZoom ?? PHASE_2_END_ZOOM_LEVEL };
    }
    // the page's stand-in probe cube, rendered as a hangar loads and not again for a showing in the same hangar: natively
    // a board does no probe work (ShowView turns reflections off - DisableReflectionProbe, reflectionQuality OFF - and
    // the hangar scene's reflectionProbe is None in 3698585, so PlaceReflectionProbe does nothing), where this cube's six
    // faces and PMREM blocked the page's main thread 2.2 s at each board
    if (hangar && !this.ownLights && (loadHangar || !this.probeEnv)) this.probe(this.capitalCamera ? model.position : look);
    void this.placeDockedShips();
  }

  /** The hangar's assembled ships other than the active one (hangarView: singleton ships in the hangar). */
  /** The item of the ship about to be shown, so it keeps the dock it stands in. */
  setActiveShipItem(itemID: number | null): void {
    this.activeItemID = itemID;
  }

  /** The docks of the loaded hangar, its assignments forgotten when another hangar was loaded. */
  private hangarDocks(hangar: THREE.Object3D): { small: THREE.Object3D[]; medium: THREE.Object3D[] } {
    if (this.dockOfHangar !== this.loadedHangar) { this.dockOf.clear(); this.dockOfHangar = this.loadedHangar; }
    return modularDocks(hangar);
  }

  /**
   * ModularHangarShipBehaviour.PlaceShip's dock for the active ship: the dock it already stands in (_FindPLayerShipInADock),
   * else a random empty dock of its size class (the first docking a random one), else a random dock of that size.
   */
  private activeDock(hangar: THREE.Object3D, kind: "small" | "medium" | "capital"): THREE.Object3D | undefined {
    if (kind === "capital") return modularDock(hangar, kind);
    const docks = this.hangarDocks(hangar);
    const own = docks[kind].length ? docks[kind] : kind === "small" ? docks.medium : docks.small;
    if (!own.length) return modularDock(hangar, kind);
    const id = this.activeItemID;
    const kept = id !== null ? this.dockOf.get(id) : undefined;
    this.dockKept = !!kept && own.includes(kept);
    if (kept && own.includes(kept)) return kept;
    // the docks of the hangar's other ships (a ship gone from the hangar holds none)
    const present = new Set(this.dockedWanted.map((s) => s.itemID));
    const taken = new Set([...this.dockOf].filter(([item]) => item !== id && present.has(item)).map(([, d]) => d));
    // (the dock the player stands in is active: PlaceShip's emptyDocks take none that isActive - the ship boarded out of
    // keeps it, though the hangar's list may not hold that ship yet)
    if (this.playerDock) taken.add(this.playerDock);
    const empty = own.filter((d) => !taken.has(d));
    // (none empty: PlaceShip's nonPlayerDocks - any of the size but the player's - and only then any at all)
    const notPlayer = own.filter((d) => d !== this.playerDock);
    const pool = empty.length ? empty : notPlayer.length ? notPlayer : own;
    const dock = pool[Math.floor(Math.random() * pool.length)]!;
    if (id !== null) {
      // (a ship standing there is replaced: it dematerializes - _ReplaceShipInDock - as the docked set is laid out again)
      for (const [item, d] of this.dockOf) if (d === dock && item !== id) { this.dockOf.delete(item); this.displaced = item; }
      this.dockOf.set(id, dock);
    }
    return dock;
  }

  setDockedShips(ships: readonly { readonly itemID: number; readonly typeID: number; readonly groupID: number | null }[], activeItemID?: number | null): void {
    if (activeItemID !== undefined) this.activeItemID = activeItemID;
    this.dockedWanted = ships;
    void this.placeDockedShips();
  }

  /**
   * populateDocksWithInventoryShips: the ships shuffled, sorted by size class; each small or medium one put in a
   * random free dock of its size (the active ship's dock taken), until none is free. Capitals in a non-capital
   * hangar go to its capital_ships locator, which these layouts do not carry, so none is shown.
   */
  private async placeDockedShips(): Promise<void> {
    const hangar = this.hangar, playerDock = this.playerDock;
    const key = hangar && playerDock ? `${this.loadedHangar}|${playerDock.uuid}|${this.dockedWanted.map((s) => `${s.itemID}`).join(",")}` : "";
    // a ship boarded but not yet placed: its dock is chosen first (show), then the others are laid out
    if (playerDock && this.playerDockItem !== this.activeItemID) return;
    if (key === this.dockedKey) return;
    this.dockedKey = key;
    const run = ++this.dockedRun;
    // the ship the boarded hull replaced in its dock: kept out of the docked set while its multi-effect dematerializes it
    // (materialize 0), gone 15 s on (_ReplaceShipInDock's cleanUp)
    const displaced = this.displaced;
    this.displaced = null;
    for (const [model, motion] of this.dockedMotions) {
      if (displaced !== null && !this.displacedAtOnce && model.userData.dockedItemID === displaced && model.parent === this.docked) {
        this.scene.attach(model);
        motion.dematerialize();
        this.leaving.push({ model, motion, until: performance.now() + 15000 });
      } else motion.dispose();
    }
    this.dockedMotions = [];
    this.docked.clear();
    if (!hangar || !playerDock) return;
    if (this.docked.parent !== this.scene) this.scene.add(this.docked);
    const docks = this.hangarDocks(hangar);
    const ships = [...this.dockedWanted];
    for (let i = ships.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ships[i], ships[j]] = [ships[j]!, ships[i]!]; }
    const placed: { ship: (typeof ships)[number]; dock: THREE.Object3D }[] = [];
    const used = new Set<THREE.Object3D>([playerDock]);
    // a ship already standing in a dock of its size stays there
    for (const ship of ships) {
      const kept = this.dockOf.get(ship.itemID);
      const size = upwellDockKind(ship.groupID);
      if (kept && !used.has(kept) && size !== "capital" && docks[size].includes(kept)) { used.add(kept); placed.push({ ship, dock: kept }); }
    }
    // the others in free docks of their size - once, as the hangar loads (hangarView's REPLACE on load:
    // populateDocksWithInventoryShips); a hull that comes into the hangar after stands in no dock until boarded
    const populate = this.populatedHangar !== this.loadedHangar && ships.length > 0;
    if (populate) this.populatedHangar = this.loadedHangar;
    // (populateDocksWithInventoryShips first keeps a random dock of each size for the player - isPlayer, isActive - and
    // stands no other ship in it: the player's dock in its own size, a free one in the other, which PlaceShip's first
    // showing frees for the next hull of that size)
    if (populate) {
      for (const size of ["small", "medium"] as const) {
        if (docks[size].includes(playerDock)) continue;
        const free = docks[size].filter((d) => !used.has(d));
        if (free.length) used.add(free[Math.floor(Math.random() * free.length)]!);
      }
    }
    for (const size of populate ? (["small", "medium"] as const) : ([] as const)) {
      for (const ship of ships.filter((s) => upwellDockKind(s.groupID) === size && !placed.some((p) => p.ship === s))) {
        const open = docks[size].filter((d) => !used.has(d));
        if (!open.length) break;
        const dock = open[Math.floor(Math.random() * open.length)]!;
        used.add(dock);
        this.dockOf.set(ship.itemID, dock);
        placed.push({ ship, dock });
      }
    }
    await Promise.all(placed.map(async ({ ship, dock }) => {
      const model = await typeModel(ship.typeID).catch(() => null);
      if (!model || run !== this.dockedRun) return;
      void rigWhenLoaded(typeSkeleton(ship.typeID), model);
      setThrust(model, 0);
      if (this.dirt !== null) setDirtLevel(model, this.dirt);
      const lod = model.getObjectByProperty("type", "LOD") as THREE.LOD | undefined;
      const offset = dockShipOffset(model, lod?.levels[0]?.object ?? model, upwellDockKind(ship.groupID) === "medium" ? "medium" : "small");
      dock.getWorldQuaternion(model.quaternion);
      dock.getWorldPosition(model.position).add(offset.applyQuaternion(model.quaternion));
      model.userData.dockedItemID = ship.itemID;
      // its dock's docking multi-effect at docked 1: the dockingDock machine's docked state sets docking_ship isDocked 1
      setControllerVariable(model, "isDocked", 1);
      this.docked.add(model);
      // populateDocksWithInventoryShips' _placeShipInDock: each docked ship has its own docking multi-effect at docked 1 (its
      // docker_lightRig, fxAttributes and gas children on the ship, as natively), started for any ship but the player's
      const motion = await DockingMotion.start(this.scene, model, dock, hangar, false, false, true).catch(() => null);
      if (!motion) return;
      if (run !== this.dockedRun || model.parent !== this.docked) { motion.dispose(); return; }
      this.dockedMotions.push([model, motion]);
    }));
    if (run !== this.dockedRun) return;
    // each dock holding a ship has its docking multi-effect at docked 1 (_ReplaceShipInDock), whose dockingDock machine
    // sets the dock's isDocked 1 (its docked state's SetExternalControllerVariable on docking_dock); a dock left empty
    // has it 0 (_RemoveShipIfItsInTheScene). The player's dock is the active ship's docking's (DockingMotion) to set.
    const holding = new Set(placed.map((p) => p.dock));
    for (const dock of [...docks.small, ...docks.medium]) {
      if (dock !== playerDock) setControllerVariable(dock, "isDocked", holding.has(dock) ? 1 : 0);
    }
  }
  private shownBefore = false;
  /** The station or structure docked in: a change of it is a new docking (the client's hangar view entered again). */
  private dockedAt: number | null = null;
  setDockedAt(id: number | null): void {
    if (id === this.dockedAt) return;
    this.dockedAt = id;
    this.shownBefore = false;
  }
  /** The docking multi-effect on the active ship as it arrives in its Upwell dock (PlaceShip's docking), until docked. */
  private docking: DockingMotion | null = null;
  /** The docking multi-effect being made for the ship shown (the hangar VFX is set up after it). */
  private dockingStarting: Promise<DockingMotion | null> | null = null;
  /**
   * A switched-in ship's dock multi-effect, kept after its docking: added to the scene after the VFX, its bindings onto
   * the ship are the last writer (the native switch's activationStrength follows it, 0.51 docked).
   */
  private switchedIn: DockingMotion | null = null;

  /**
   * The reflection probe (hangarView's reflectionProbe): the client lights a docked ship mostly by a cube rendered of
   * the hangar about it. Here the hangar is rendered once into a cube from the ship's place, the ship hidden, and
   * that cube, filtered for rough surfaces (PMREM), is what the hulls reflect and are lit by.
   */
  private probeTarget: THREE.WebGLCubeRenderTarget | null = null;
  private probeEnv: THREE.Texture | null = null;
  /** Whether the hangar is lit by its own lights and cube alone (setScene). */
  private ownLights = false;
  /** The hangar scene's reflection cube, filtered (setScene). */
  private sceneEnv: THREE.Texture | null = null;
  private probe(at: THREE.Vector3): void {
    this.probeTarget?.dispose();
    this.probeEnv?.dispose();
    const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const eye = new THREE.CubeCamera(1, 1e5, target);
    eye.position.copy(at);
    this.turntable.visible = false;
    // the hangar's reflection-only children (displayFilter ONLY_REFLECTIONS) drawn into the cube alone
    const reflectionOnly: THREE.Object3D[] = [];
    this.scene.traverse((o) => { if (o.userData.onlyReflections) reflectionOnly.push(o); });
    for (const o of reflectionOnly) o.visible = true;
    this.scene.updateMatrixWorld(true);
    eye.update(this.renderer, this.scene);
    for (const o of reflectionOnly) o.visible = false;
    this.turntable.visible = true;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.probeEnv = pmrem.fromCubemap(target.texture).texture;
    pmrem.dispose();
    this.probeTarget = target;
    this.scene.environment = this.probeEnv;
    this.scene.environmentRotation.set(0, 0, 0);
    this.scene.environmentIntensity = 1;
  }

  /** The camera put at a yaw, pitch and distance about its target (and a fov, where given). */
  /** ModularHangarCamera._CalculateFocalPoint: the ship's translation with its shape ellipsoid's centre turned by it. */
  private modularFocus(model: THREE.Object3D): THREE.Vector3 {
    const c = (model.userData.shapeEllipsoid as { center?: number[] } | null | undefined)?.center ?? [0, 0, 0];
    return model.localToWorld(new THREE.Vector3(c[0] ?? 0, c[1] ?? 0, -(c[2] ?? 0)));
  }
  /** CalculateTargetPoint: the eye at its own direction from the ship's focal point, at the zoom's distance. */
  private modularEye(model: THREE.Object3D, zoomFactor: number, from: THREE.Vector3, sizeClass: 1 | 2): THREE.Vector3 {
    const at = this.modularFocus(model);
    const dir = from.clone().sub(at).normalize();
    const local = dir.clone().applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()).invert());
    const shape = model.userData.shapeEllipsoid as { radius?: number[] } | null | undefined;
    const r = (model.userData as { radius?: number }).radius ?? 50;
    const radii: [number, number, number] = [shape?.radius?.[0] ?? r, shape?.radius?.[1] ?? r, shape?.radius?.[2] ?? r];
    return at.addScaledVector(dir, modularFocusDistance([local.x, local.y, local.z], radii, zoomFactor, sizeClass));
  }
  /** EnforceMaxZoom after the entry: the eye at CalculateTargetPoint - its own direction from the focal point, at its distance. */
  private stepModularFollow(): void {
    const follow = this.modularFollow, model = this.ship?.model;
    if (!follow || !model) return;
    const at = this.modularFocus(model);
    // (AllignCamera comes 0.3 s into the arrival, the ship already at the docking's start: the offset is taken again on
    // the first frame the docking multi-effect has moved the ship, and kept until then)
    if (follow.offset) {
      this.camera.position.copy(at).add(new THREE.Vector3(...follow.offset));
      if (this.docking && (this.docking.setTime() ?? 0) > 0) delete follow.offset;
    }
    const dir = this.camera.position.clone().sub(at).normalize();
    const local = dir.clone().applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()).invert());
    const shape = model.userData.shapeEllipsoid as { radius?: number[] } | null | undefined;
    const r = (model.userData as { radius?: number }).radius ?? 50;
    const radii: [number, number, number] = [shape?.radius?.[0] ?? r, shape?.radius?.[1] ?? r, shape?.radius?.[2] ?? r];
    const d = modularFocusDistance([local.x, local.y, local.z], radii, follow.zoomFactor, follow.sizeClass);
    this.camera.position.copy(at).addScaledVector(dir, d);
    this.controls.target.copy(at);
    this.camera.lookAt(at);
  }
  private place(at: { yaw: number; pitch: number; distance: number; fov?: number }): void {
    const t = this.controls.target, sinP = Math.sin(at.pitch), theta = -at.yaw;
    this.camera.position.set(t.x + at.distance * Math.sin(theta) * sinP, t.y + at.distance * Math.cos(at.pitch), t.z + at.distance * Math.cos(theta) * sinP);
    this.camera.lookAt(t);
    if (at.fov !== undefined) this.setFov(at.fov);
  }
  /** The capital camera's eye, point of interest and field of view, from client coordinates. */
  private placeCapital(): void {
    const orbit = this.capitalOrbit;
    if (!orbit) return;
    this.camera.position.set(orbit.eye[0], orbit.eye[1], -orbit.eye[2]);
    this.controls.target.set(orbit.at[0], orbit.at[1], -orbit.at[2]);
    this.camera.lookAt(this.controls.target);
    this.setFov(orbit.fov);
  }
  private setFov(fov: number): void {
    const deg = THREE.MathUtils.radToDeg(fov);
    if (Math.abs(this.camera.fov - deg) < 1e-3) return;
    this.camera.fov = deg;
    this.camera.updateProjectionMatrix();
  }
  /** Where the camera is now, as yaw, pitch and distance about its target. */
  private where(): { yaw: number; pitch: number; distance: number } {
    const o = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(o);
    return { yaw: -s.theta, pitch: s.phi, distance: s.radius };
  }

  /** One frame of the camera's own motion and the ship's bobbing. */
  private animate(now: number): void {
    if (this.flight) {
      const dt = Math.min(0.1, Math.max(0, (now - this.lastFlightStep) / 1000));
      this.lastFlightStep = now;
      this.flight.step(dt);
      this.camera.position.copy(this.flight.eye);
      this.camera.lookAt(this.flight.at);
      if (this.flight.done) {
        this.flight = null;
        this.controls.enabled = true;
        this.lastInput = now;
        // ModularHangarCamera._EndShipSwapping: the swap over, the camera follows the new ship at
        // PHASE_2_END_ZOOM_LEVEL (0.5) - in a small or medium Upwell dock (the size class the dock's)
        if (this.playerDock && !this.capitalCamera) {
          this.modularFollow = { sizeClass: this.playerDock.name.startsWith("medium") ? 2 : 1, zoomFactor: PHASE_2_END_ZOOM_LEVEL };
        }
      } else return;
    }
    if (this.capitalCamera) {
      const dt = Math.min(0.1, Math.max(0, (now - this.lastCapitalStep) / 1000));
      this.lastCapitalStep = now;
      this.capitalOrbit?.step(dt);
      this.placeCapital();
      return;
    }
    // (in a small or medium Upwell dock the dock multi-effect's hover moves the ship - ModularHangarShipBehaviour has no
    // ApplyShipBobbing, only DefaultHangarShipBehaviour's OnAnimShipEntryEnd bobs)
    if (this.ship && !this.playerDock) {
      // the ship bobs; the camera, looking at it, moves with it (HangarCamera.Update)
      const bob = bobAt((now - this.ship.since) / 1000, this.ship.radius);
      const d = bob - this.lastBob;
      this.lastBob = bob;
      this.ship.model.position.y = this.ship.restY + bob;
      this.controls.target.y = this.ship.lookY + bob;
      this.camera.position.y += d;
    }
    if (this.modularFollow && this.ship) { this.stepModularFollow(); return; }
    if (this.entryFrom !== null) {
      const t = Math.min(1, (now - this.entryFrom) / (ENTRY_SECONDS * 1000));
      this.place(entryAt(t, this.zoom.near, this.zoom.far, this.swing));
      if (t >= 1) { this.entryFrom = null; this.lastInput = now; }
      return;
    }
    if (!this.idle && now - this.lastInput > IDLE_AFTER_SECONDS * 1000) this.idle = { since: now, from: this.where() };
    if (this.idle) this.place(idleAt((now - this.idle.since) / 1000, this.idle.from, this.zoom.near, this.zoom.far));
  }

  /**
   * hangarView.py ConfigureVFXMultiEffect: the hangar VFX multi-effect in the scene, its "ship" parameter the ship (a
   * group in the ship's EVE space, carrying the hull's locator sets: its drones' propagators take hangar_drones), its
   * variables as the client sets them - shaderQuality (high: 2), HangarType, ShipSize (shipSizeGroup), faction (99: not one of the
   * empires' logos looked up) - and its controllers started. Its drones visit the ship on the server's 20-minute phase
   * (RandomRepairDrone); setVfxVariable("randomRepairDroneDemo", 1) brings one at once.
   */
  private async applyVfx(model: THREE.Object3D, radius: number): Promise<void> {
    this.vfx?.removeFromParent();
    this.vfx = null;
    // (the effect fades the hangar in from black: the hangar is not shown before it)
    this.vfxFor = model;
    try { await this.addVfx(model, radius); } finally { if (this.vfxFor === model) this.vfxFor = null; }
  }
  /** The ship whose hangar VFX is still read. */
  private vfxFor: THREE.Object3D | null = null;
  /** Frames drawn since the VFX came. */
  private vfxFrames = 0;

  private async addVfx(model: THREE.Object3D, radius: number): Promise<void> {
    const template = await hangarVfxTemplate();
    await this.dockingStarting?.catch(() => null);
    if (!template || this.stopped || this.ship?.model !== model) return;
    const eve = new THREE.Group();
    eve.name = "hangar-vfx-ship";
    // (the VFX's ship parameter is the ship itself natively: its effect children are the ship's)
    eve.userData.sameShipAsParent = true;
    eve.scale.set(1, 1, -1);
    eve.userData.locatorSets = (model.userData as { locatorSets?: Record<string, number[][]> }).locatorSets ?? {};
    model.add(eve);
    const vfx = template.clone();
    vfx.name = "hangar-vfx";
    vfx.userData.otherOwners = { ship: eve };
    // (hangarView.py: SetControllerVariable('shaderQuality', int(shaderQuality) - 1) - the system menu's shader quality)
    setControllerVariable(vfx, "shaderQuality", gfx().shaderQuality - 1);
    setControllerVariable(vfx, "ShipSize", shipSizeGroup(radius));
    setControllerVariable(vfx, "faction", 99);
    setControllerVariable(vfx, "HangarType", this.hangarType);
    this.scene.add(vfx);
    this.vfx = vfx;
    this.vfxFrames = 0;
    // a switched-to ship: black now, from black 0.5 s on, quickly (_FadeFromBlackHandler(0.5, True))
    if (this.switchFade) {
      this.fadeToFromBlack(true, true);
      if (this.fadeTimer) clearTimeout(this.fadeTimer);
      this.fadeTimer = setTimeout(() => { this.fadeTimer = null; this.fadeToFromBlack(false, true); }, 500);
    }
  }

  /**
   * The VFX's Tr2DynamicBindings from the Hangar parameter's inherited properties (the hangar's faction colours:
   * PrimaryLight) into the curves of child effects its ship parameter holds (docker_lightRig's play_start colorMixer
   * color1), applied where the child is there.
   */
  private applyExternalBindings(vfx: THREE.Object3D, colors: Record<string, number[]>): void {
    const owners = vfx.userData.otherOwners as Record<string, THREE.Object3D> | undefined;
    for (const b of hangarVfxExternal) {
      if (b.from !== "Hangar") continue;
      const value = colors[b.inherit.split(".")[0] ?? ""];
      // (the ship parameter is the ship itself natively: a child the docking multi-effect put on the ship model -
      // docker_lightRig - is one of its effect children too)
      const owner = owners?.[b.owner];
      const child = owner?.children.find((c) => c.name === b.child) ?? owner?.parent?.children.find((c) => c.name === b.child);
      if (!value || !child) continue;
      const curve = effectCurve(child, b.set, b.curve);
      if (curve) curve[b.attribute] = value.slice(0, 4);
    }
  }

  /**
   * The VFX's Tr2DynamicBindings from its curve sets onto the ship parameter: activationStrength (the owner's, as
   * EveShip2.activationStrength) and the boosters' alwaysOn and alwaysOnIntensity (EveBoosterSet2Renderable::
   * CalculateIntensity: the always-on intensity); the flames are set again where they change.
   */
  private applyShipBindings(vfx: THREE.Object3D, model: THREE.Object3D): void {
    const ud = model.userData;
    let boosters = false;
    for (const b of hangarVfxOwnerBindings) {
      if (!b.source.set || !b.source.curve) continue;
      const path = b.destination.path;
      if (path !== "ship" && path !== "ship.boosters") continue;
      const raw = effectCurveValue(vfx, b.source.set, b.source.curve);
      const v = Array.isArray(raw) ? raw[0] ?? 0 : raw;
      if (v === null || v === undefined) continue;
      if (path === "ship" && b.destinationAttribute === "activationStrength") setOwnerActivation(model, v);
      else if (path === "ship.boosters" && b.destinationAttribute === "alwaysOn" && ud.boostersAlwaysOn !== (v !== 0)) { ud.boostersAlwaysOn = v !== 0; boosters = true; }
      else if (path === "ship.boosters" && b.destinationAttribute === "alwaysOnIntensity" && ud.boostersAlwaysOnIntensity !== v) { ud.boostersAlwaysOnIntensity = v; boosters = true; }
    }
    if (boosters) setThrust(model, 0);
  }

  /** hangarView.fadeToFromBlack: the VFX's F2B_isQuick (where given) and F2B_isBlack; its FadeToBlackHandler fades. */
  fadeToFromBlack(toBlack: boolean, quick?: boolean): void {
    if (quick !== undefined) this.setVfxVariable("F2B_isQuick", quick ? 1 : 0);
    this.setVfxVariable("F2B_isBlack", toBlack ? 1 : 0);
  }
  /**
   * The docked ship's damage state, as it is read and as it changes (hangarView.OnDamageStateChanged): applied to the
   * ship shown (shipDamage); where it says the ship that looked damaged is repaired, the VFX's repair drones come.
   */
  setDamage(state: ShipDamageState | null): void {
    if (state && this.damage && state.every((v, i) => v === this.damage![i])) return;
    this.damage = state;
    if (!state || !this.ship) return;
    // (the VFX's RepairDrones machine puts its own copy back to nought: nought first, so each repair is a change)
    if (this.shipDamage(state)) { this.setVfxVariable("triggerRepairDrones", 0); this.setVfxVariable("triggerRepairDrones", 1); }
  }

  /**
   * baseHangarBehaviours.SetShipDamage: a ship whose hull looks damaged (hullDamageFactor over 0.1) and is now whole in
   * armor and hull is repaired before the eye (ImpactUpdateThread) and true is answered (the drones are to come);
   * otherwise the damage state is set, its holes made (SetImpactDamageState(..., True)).
   */
  private shipDamage([shield, armor, hull]: ShipDamageState): boolean {
    const impact = this.impact;
    if (!impact) return false;
    if (impact.hullDamage > 0.1 && armor > 0.99 && hull > 0.99) {
      void this.repairBeforeTheEye(impact);
      return true;
    }
    impact.setDamageState(shield, armor, hull, true);
    return false;
  }

  /**
   * ImpactUpdateThread: after the drones' wait the hull, then the armor, mended a step a second (the two together
   * over REPAIR_DRONES_REPAIR_DURATION), the repairing effects faded in and out as it goes; a ship changed stops it.
   */
  private async repairBeforeTheEye(impact: ImpactOverlay): Promise<void> {
    const run = ++this.repairRun;
    const sleep = (s: number) => new Promise<boolean>((r) => setTimeout(() => r(run === this.repairRun && !this.stopped), s * 1000));
    let [shield, armor, hull] = impact.lastDamageState;
    const step = (2 - (hull + armor)) / REPAIR_DRONES_REPAIR_DURATION;
    if (!(await sleep(REPAIR_DRONES_START_DELAY))) return;
    impact.setRepairFading(REPAIR_DRONE_HULL_REPAIR_EFFECT_SPEED[0], REPAIR_DRONE_ARMOR_REPAIR_EFFECT_SPEED[0]);
    while (hull < 1) {
      impact.setDamageState(shield, armor, Math.min(hull, 1), true);
      if (!(await sleep(1))) return;
      hull += step;
    }
    impact.setRepairFading(REPAIR_DRONE_HULL_REPAIR_EFFECT_SPEED[1], REPAIR_DRONE_ARMOR_REPAIR_EFFECT_SPEED[1]);
    while (armor < 0.8) {
      impact.setDamageState(1, armor, 1, true);
      if (!(await sleep(1))) return;
      armor += step;
    }
    impact.setRepairFading(null, REPAIR_DRONE_ARMOR_REPAIR_EFFECT_SPEED[2]);
    while (armor < 1) {
      impact.setDamageState(1, armor, 1, true);
      if (!(await sleep(1))) return;
      armor += step;
    }
    impact.setDamageState(1, 1, 1, true);
  }

  /** A controller variable of the hangar VFX (randomRepairDroneDemo, triggerRepairDrones ...). */
  setVfxVariable(name: string, value: number): void { if (this.vfx) setControllerVariable(this.vfx, name, value); }

  /** The hangar's model in place of the last, and the studio lights dimmed where there is one. */
  private setHangar(hangar: THREE.Object3D | null): void {
    if (this.hangar) this.scene.remove(this.hangar);
    if (this.hangar !== hangar) this.stopHangarSounds();
    this.hangar = hangar;
    if (hangar) {
      this.scene.add(hangar);
      setEffectSoundHandler(hangar, (event, observer) => this.playHangarSound(hangar, event, observer));
      if (this.structureState) this.applyStructureState(hangar, this.structureState);
    }
    for (const l of this.studio) l.intensity = (l.userData.full ??= l.intensity) * (hangar ? 0.35 : 1);
    this.scene.background = new THREE.Color(hangar ? 0x000000 : 0x07090b);
  }

  /**
   * The hangar's EveSpaceScene: its reflection cube for what the hulls reflect (as the space view takes a nebula's,
   * a half turn about y), its sun as the key light (sunDiffuseColor along sunDirection), no ambient (ambientColor is
   * black in the race hangars), the studio lights at a third as a fill. Without one, the dark bay's studio light.
   *
   * A station's hangar at the high shader quality has neither sun nor fill: the client lights it by the hangar's own
   * lights (dynamicLights.ts) and the scene's cube, and has no reflection probe there. With them the walls were several
   * times brighter than the client's (seen side by side in an Amarr, a Minmatar and two Caldari stations).
   */
  private async setScene(scene: HangarScene | null, modular = false): Promise<void> {
    this.ownLights = false;
    this.sun.intensity = 0;
    this.exposure?.dispose();
    this.exposure = scene?.postprocess?.dynamicExposure ? new DynamicExposure(scene.postprocess.dynamicExposure) : null;
    if (!scene) { this.scene.environment = this.studioEnvironment; this.scene.environmentIntensity = 0.25; return; }
    if (scene.reflection) {
      try {
        // filtered for rough surfaces here, once (PMREM): left to three, a standard material's first draw converts it
        // in the middle of that draw, its passes taking texture units on top of the draw's own (THREE.WebGLTextures:
        // "Trying to use 17 texture units while this GPU supports only 16", from its PMREMGGXIntegration pass)
        const cube = await loadDds(scene.reflection);
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.sceneEnv?.dispose();
        this.sceneEnv = pmrem.fromCubemap(cube as unknown as THREE.CubeTexture).texture;
        pmrem.dispose();
        this.scene.environment = this.sceneEnv;
        this.scene.environmentRotation.set(0, Math.PI, 0);
        this.ownLights = !modular && gfx().shaderQuality === 3;
        this.scene.environmentIntensity = this.ownLights ? STATION_CUBE_INTENSITY : 1;
      } catch { /* a cube this GPU cannot take: the studio one stays */ }
    }
    if (this.ownLights) { for (const l of this.studio) l.intensity = 0; return; }
    // The client lights a docked ship mostly through its live reflection probe of the hangar (hangarView's
    // reflectionProbe; the scenes even turn the sun black where dynamic lights are on, and none of the hangar's own
    // point lights reaches the pad). We have only the scene's static cube, dark in some hangars (ch1's is near black):
    // so the studio lights stay on at a third as a fill, our own drawing's stand-in for the probe.
    for (const l of this.studio) l.intensity = (l.userData.full ?? l.intensity) * 0.3;
    const c = scene.sunDiffuseColor ?? [1, 1, 1, 1];
    // a scene that names no sunDirection (ch1) is lit from overhead here
    const d = scene.sunDirection ?? [0, -1, 0];
    this.sun.color.setRGB(c[0] ?? 1, c[1] ?? 1, c[2] ?? 1);
    this.sun.intensity = 3;
    // light comes along sunDirection: the light sits against it (EVE z mirrored)
    this.sun.position.set(-(d[0] ?? 0), -(d[1] ?? -1), d[2] ?? 0).normalize();
  }

  private resize(): void {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.bloom?.setSize(w, h);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * The shown ship's fitted turrets (turretModel.ts, as the client fits a docked ship's hardpoints): built onto the
   * model, online - each set idle, playing Active - again only when the fit or the ship changes.
   */
  setFit(fits: readonly TurretFit[]): void {
    const key = fits.map((f) => `${f.typeID}:${f.slot}`).join(",");
    if (key === this.fitKey) return;
    this.fitKey = key;
    this.fits = [...fits];
    void this.applyFit();
  }
  private fits: TurretFit[] = [];
  private fitKey = "";
  private turretSets: TurretSetState[] = [];
  private async applyFit(): Promise<void> {
    const model = this.ship?.model;
    if (!model) return;
    const key = this.fitKey;
    const data = model.userData as { turretLocators?: HullTurretData["turretLocators"]; turretPrimary?: HullTurretData["primary"]; faction?: string | null };
    const group = await buildTurrets({ turretLocators: data.turretLocators ?? [], primary: data.turretPrimary ?? null }, this.fits, data.faction ?? null).catch(() => null);
    if (key !== this.fitKey || model !== this.ship?.model) return;
    const old = model.getObjectByName("turrets");
    if (old) model.remove(old);
    this.turretSets = [];
    if (!group) return;
    model.add(group);
    this.turretSets = ((group.userData.sets ?? []) as { state: TurretSetState }[]).map((x) => x.state);
    for (const s of this.turretSets) s.enterIdle();
  }

  frame(): void {
    if (this.stopped) return;
    for (const s of this.turretSets) for (const r of s.rigs) r.update(null);
    // the ship's damage: its holes and their faders stepped, its lights' flicker below 90 % hull
    const now = performance.now();
    this.shipEmblems.setTime(now / 1000);
    if (this.impact && this.ship) {
      const dt = this.lastImpactAt ? Math.min(0.1, (now - this.lastImpactAt) / 1000) : 0;
      const distance = Math.max(1, this.camera.position.distanceTo(this.ship.model.getWorldPosition(new THREE.Vector3())));
      const pixels = (2 * this.ship.radius * innerHeight) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * distance);
      this.impact.update(dt, this.scene, new THREE.Vector3(), pixels);
      setActivationStrength(this.ship.model, this.impact.activationStrength(now / 1000));
    }
    this.lastImpactAt = now;
    if (this.renderer.domElement.width !== Math.round((this.root.clientWidth || innerWidth) * this.renderer.getPixelRatio())) this.resize();
    this.animate(performance.now());
    // the docking ship's pose from its dock's multi-effect (after the hangar's own placing and bob)
    if (this.docking && !this.docking.update()) this.docking = null;
    for (const [, motion] of this.dockedMotions) motion.update();
    // the replaced ships: their effects' activationStrength and clip sphere onto them, gone at their cleanUp
    const nowMs = performance.now();
    this.leaving = this.leaving.filter((l) => {
      if (nowMs > l.until || this.stopped) { l.motion.dispose(); l.model.removeFromParent(); return false; }
      l.motion.update();
      const act = l.motion.shipActivation();
      if (act !== null) setOwnerActivation(l.model, act);
      stepOverlays(l.model);
      const c = l.motion.shipClip();
      if (c) {
        const ud = l.model.userData;
        if (ud.clipSphereFactor !== c.factor || (ud.clipSphereCenter as number[] | undefined)?.[2] !== -c.centerZ) {
          ud.clipSphereFactor = c.factor;
          ud.clipSphereCenter = [0, 0, -c.centerZ];
          setClipSphere(l.model, l.model);
        }
      }
      return true;
    });
    if (!this.capitalCamera && !this.flight) this.controls.update();
    // the VFX's bindings from the hangar's colours into the ship's child effects (the light rigs' colour)
    if (this.vfx && this.hangarColors) this.applyExternalBindings(this.vfx, this.hangarColors);
    // its bindings onto the ship (firstShipBoarding_CS), after the docking multi-effect's: the last writer, as the native
    // ship's boosters and activationStrength read
    if (this.vfx && this.ship) this.applyShipBindings(this.vfx, this.ship.model);
    // a switched-in ship's dock multi-effect after it (its activationStrength)
    const switchedActivation = this.ship ? this.switchedIn?.shipActivation() ?? null : null;
    if (this.ship && switchedActivation !== null) setOwnerActivation(this.ship.model, switchedActivation);
    // the ship's overlays' curve sets (the materialization's ship_assemble overlays)
    if (this.ship) stepOverlays(this.ship.model);
    // and its clip sphere (the materialization; the centre's z mirrored into the page's frame)
    const clip = this.ship ? this.switchedIn?.shipClip() ?? null : null;
    if (this.ship && clip) {
      const ud = this.ship.model.userData;
      if (ud.clipSphereFactor !== clip.factor || (ud.clipSphereCenter as number[] | undefined)?.[2] !== -clip.centerZ) {
        ud.clipSphereFactor = clip.factor;
        ud.clipSphereCenter = [0, 0, -clip.centerZ];
        setClipSphere(this.ship.model, this.ship.model);
      }
    }
    // the VFX's fade (its PostProcess.fade.intensity binding)
    // (black before the effect has its first say: a hangar without its ship, a ship without the effect, and the few
    // frames its controllers take to start)
    const beforeVfx = this.hangar !== null && (this.vfx === null ? this.vfxFor !== null || (this.ship === null && this.showing > 0) : this.vfxFrames < 3);
    if (this.vfx) this.vfxFrames++;
    const fade = beforeVfx ? 1 : this.vfx ? effectOutput(this.vfx, "fade.intensity") : 0;
    this.fade.style.opacity = String(Math.min(1, Math.max(0, fade ?? 0)));
    // a hangar scene names a dynamic exposure and no tone map: the tone map is the effect's own default, method 1
    this.bloom ??= bloomFor(this.renderer, this.scene, this.camera, { exposure: () => this.exposure, toneMap: 1, quality: () => spaceRendering(), depthOfField: () => this.depthOfField() });
    // the scene's world matrices walked once a frame: the post-process renders the hangar scene in four passes (the soft
    // depth, the frame, the particles' and the distortion's), and each WebGLRenderer.render walked the whole graph again
    // (updateMatrixWorld and its multiplyMatrices: about 2 s of 9 s profiled docked); an object a ticker moves within
    // the passes updates its own matrices (the modifiers), the rest is taken up the next frame
    this.scene.updateMatrixWorld();
    const autoUpdate = this.scene.matrixWorldAutoUpdate;
    this.scene.matrixWorldAutoUpdate = false;
    const bloom = this.bloom;
    try { renderFlightFrame("Hangar", this.renderer, () => bloom.render()); }
    finally { this.scene.matrixWorldAutoUpdate = autoUpdate; }
  }

  /** The hangar model's controllers' current states (a probe's read, as the native machines' currentState). */
  controllerStates(): ReturnType<typeof controllerStatesOf> { return this.hangar ? controllerStatesOf(this.hangar) : []; }
  /** Each rigged object in the hangar model (a dock or part), in traversal order, with its mesh rig's playing layers and
   *  its own controllers' states - a probe's read of one dock's machines beside its animations. */
  riggedStates(): { index: number; playing: Record<string, string>; states: ReturnType<typeof controllerStatesOf> }[] {
    const out: { index: number; playing: Record<string, string>; states: ReturnType<typeof controllerStatesOf> }[] = [];
    this.hangar?.traverse((o) => {
      const rig = o.userData.meshRig as { playing: Record<string, string> } | undefined;
      if (rig) out.push({ index: out.length, playing: rig.playing, states: controllerStatesOf(o) });
    });
    return out;
  }
  /**
   * The scene post-process's depth of field as the hangar VFX drives it (me_generic_hangar_vfx_01a's bindings into
   * PostProcess.depthOfField): focalDistance the ship's fxAttributes' distanceToCamera (its child at the ship's origin:
   * the eye's distance to the ship), focalLength and scale DrivenCurve_FxAttribute_CameraDistance's
   * Expression_BoundingSphereFocalLength and Expression_Strength_over_distance with the ship's boundingSphereRadius and
   * that distance as their inputs. Null without the VFX.
   */
  depthOfField(): DepthOfField | null {
    const vfx = this.vfx, ship = this.ship;
    if (!vfx || !ship) return null;
    const set = "DrivenCurve_FxAttribute_CameraDistance";
    const sphere = ship.model.userData.boundingSphere as number[] | null | undefined;
    const radius = sphere?.[3] ?? ship.radius;
    const distance = this.camera.position.distanceTo(ship.model.getWorldPosition(new THREE.Vector3()));
    const focal = effectCurve(vfx, set, "Expression_BoundingSphereFocalLength");
    if (focal) focal["input1"] = radius;
    const strength = effectCurve(vfx, set, "Expression_Strength_over_distance");
    if (strength) { strength["input1"] = distance; strength["input4"] = radius; }
    const offset = effectCurve(vfx, set, "OffSetDOF_by_shipSize");
    if (offset) offset["input1"] = radius;
    const first = (v: number | number[] | null): number | null => (Array.isArray(v) ? v[0] ?? null : v);
    const focalLength = first(effectCurveValue(vfx, set, "Expression_BoundingSphereFocalLength"));
    const scale = first(effectCurveValue(vfx, set, "Expression_Strength_over_distance"));
    if (focalLength === null || scale === null || !Number.isFinite(focalLength) || !Number.isFinite(scale)) return null;
    return { focalDistance: distance, focalLength, scale };
  }
  /** Each docked ship's own docking multi-effect's controller runs' states (for probes). */
  dockedEffectStates(): ReturnType<typeof controllerStatesOf>[] { return this.dockedMotions.map(([, m]) => m.controllerStates()); }
  /** The shown ship's and each docked ship's controller runs' states, by the ship's item ID (for probes). */
  shipControllerStates(): { itemID: number | null; active: boolean; states: ReturnType<typeof controllerStatesOf> }[] {
    const out: { itemID: number | null; active: boolean; states: ReturnType<typeof controllerStatesOf> }[] = [];
    if (this.ship) out.push({ itemID: this.activeItemID ?? null, active: true, states: controllerStatesOf(this.ship.model) });
    for (const model of this.docked.children) out.push({ itemID: (model.userData.dockedItemID as number | undefined) ?? null, active: false, states: controllerStatesOf(model) });
    return out;
  }

  /**
   * hangarView.updateHangarState: the docked structure's hangar view state (structureHangarViewMgr.GetMyHangarViewState,
   * StructureHangarViewState), kept and applied to the hangar model shown now and to any shown after.
   */
  setStructureState(state: HangarStructureState | null): void {
    this.structureState = state;
    if (state && this.hangar) { this.applyStructureState(this.hangar, state); this.markPlayerDock(this.hangar); }
  }
  /**
   * modularHangarBehaviours.PlaceShip: the player's dock's childObject SetControllerVariable('isActivePlayerDock', 1)
   * and every other dock's 0 (the dock containers' DockObjectState activePlayerDock). A dock's own variables shadow
   * the hangar's for its controllers, so the structure's state is set on each dock too.
   */
  private markPlayerDock(hangar: THREE.Object3D): void {
    const docks = modularDocks(hangar);
    for (const d of [...docks.small, ...docks.medium]) {
      if (this.structureState) this.applyStructureState(d, this.structureState);
      setControllerVariable(d, "isActivePlayerDock", d === this.playerDock ? 1 : 0);
    }
  }
  /**
   * ModularHangarShipBehaviour.UpdateStructureState: the hangar model's controller variables (SetControllerVariable
   * reaches its children and layout parts) - upkeepState the state - 1 (or 0), operatingState 0 for 102 else the state
   * - 109, the damage fractions (1 where none), timerProgress 1 + floor(progress x 15) (0 without a timer), isRepairing
   * and isDamaged the timer progressing or paused, remainingTime its seconds to the end.
   */
  private applyStructureState(hangar: THREE.Object3D, s: HangarStructureState): void {
    if (s.upkeepState !== null) setControllerVariable(hangar, "upkeepState", s.upkeepState - 1 || 0);
    if (s.operatingState !== null) setControllerVariable(hangar, "operatingState", s.operatingState === 102 ? 0 : s.operatingState - 109);
    setControllerVariable(hangar, "hangarShieldDamage", s.damage[0] || 1);
    setControllerVariable(hangar, "hangarArmorDamage", s.damage[1] || 1);
    setControllerVariable(hangar, "hangarHullDamage", s.damage[2] || 1);
    if (s.timerProgress !== null) setControllerVariable(hangar, "timerProgress", 1 + Math.floor(s.timerProgress * 15) || 0);
    setControllerVariable(hangar, "isRepairing", s.timerIsProgressing ? 1 : 0);
    setControllerVariable(hangar, "isDamaged", s.timerIsPaused ? 1 : 0);
    setControllerVariable(hangar, "remainingTime", s.timerEndAtMs !== null ? Math.max(0, (s.timerEndAtMs - Date.now()) / 1000) : 0);
  }

  /** A hangar controller's event at its emitter (the hangar's origin: the containers sit at it). */
  private playHangarSound(hangar: THREE.Object3D, event: string, observer: string): void {
    if (this.stopped || this.hangar !== hangar) return;
    const key = `${observer}:${event}`;
    this.hangarVoices.get(key)?.abort.abort();
    this.hangarVoices.get(key)?.sound?.stop();
    const voice: { abort: AbortController; sound?: { stop(fadeMs?: number): void } } = { abort: new AbortController() };
    this.hangarVoices.set(key, voice);
    void playMovingWorldEvent(event, hangar.getWorldPosition(new THREE.Vector3()), voice.abort.signal).then((sound) => {
      if (voice.abort.signal.aborted) sound.stop(); else voice.sound = sound;
    }).catch(() => {});
  }
  private stopHangarSounds(): void {
    for (const voice of this.hangarVoices.values()) { voice.abort.abort(); voice.sound?.stop(500); }
    this.hangarVoices.clear();
  }

  dispose(): void {
    this.stopped = true;
    this.stopHangarSounds();
    this.shipEmblems.setModel(null);
    if (this.ship?.customSkin) disposeShipSkinrMaterials(this.ship.model);
    this.renderer.setAnimationLoop(null);
    this.sceneEnv?.dispose();
    removeEventListener("resize", this.onResize);
    this.controls.removeEventListener("start", this.onInput);
    this.renderer.domElement.removeEventListener("wheel", this.onInput);
    this.renderer.domElement.removeEventListener("pointerdown", this.onCapitalDown);
    this.renderer.domElement.removeEventListener("pointermove", this.onCapitalMove);
    this.renderer.domElement.removeEventListener("pointerup", this.onCapitalUp);
    this.renderer.domElement.removeEventListener("pointercancel", this.onCapitalUp);
    this.controls.dispose();
    this.probeTarget?.dispose();
    this.probeEnv?.dispose();
    this.bloom?.dispose();
    this.exposure?.dispose();
    this.renderer.dispose();
    this.root.remove();
  }
}

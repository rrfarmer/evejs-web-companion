// The in-flight ship HUD: the retail client's round "ship UI" at the bottom centre of the screen, ported
// from the client's own Python (eve/client/script/ui/inflight/shipHud/) and drawn with the client's own
// textures, served by the BFF at /client-res. Sizes are the client's pixels at its default UI scale of 1.0.
//
// What comes from where (file names under shipHud/):
//   shipUI.py          the 1200x200 hudContainer at the bottom centre; the 185x200 centerParent and what it
//                      holds, in the client's stacking order; the stop/full-speed buttons (StopButton,
//                      MaxSpeedButton, ConstructOverlayContainer); the slots container's place
//                      (SLOTS_CONTAINER_LEFT/TOP/WIDTH/HEIGHT, slotsContLeft); the bgCircle.
//   hudShape.py        mainUnderlay.png tinted COLORTYPE_UIBASE, under an additive mainDOT.png (TR2_SFX_DOT).
//   hpGauges.py        gauge1/2/3.png at 148 px, TR2_SFX_MODULATE with gaugeFill.png turned by pi*(1 - value),
//                      shadow (0, 1); a change is morphed over 0.5 s; read every 500 ms (ShipUI.UpdateGauges).
//   capacitorContainer.py  min(18, int(maxCap / 50)) columns of 4 capacitorCell_2.png cells, the cell colours
//                      and glow colour, the blinking capacitorCellGlow.png on the last full cell; read every
//                      500 ms, rounded to hundredths.
//   speedGauge.py      the clipped 124x42 speedometer: speedoUnderlay, the speedoOverlay_v2 fill and needle
//                      turned by 45 + 90 * speedPortion degrees, the EveLabelSmall readout.
//   heatGauges.py      the three rack heat needles follow the live dogma readings in the flight snapshot.
//   slotsContainer.py, shipSlot.py, overloadBtn.py  the 3 x 8 slot grid (InitSlots, InitDrawSlots), empty slots
//                      as the client draws them with showEmptySlots on, and the rack overload buttons.
//
// Rotation sign: a carbonui Transform's rotation and a sprite's secondary-texture rotation both turn
// counter-clockwise on screen (speedGauge.GetCurrMouseSpeedPortion puts speed 0 at lower left; DamageRing's
// segment offsets only fit that way). CSS and canvas turn clockwise, hence the minus signs below.
// Stacking: in carbonui a container's first child is drawn on top, so the DOM order here is the reverse of the
// client's construction order.

import { fmtAmt } from "../bridge/pyNumbers.ts";
import { WeaponGroupButton } from "./weaponGroupButton.ts";
import { LegacyHudControls, LEGACY_CONTROL_STYLE } from "./legacyHudControls.ts";
import { HUD_POINTERS } from "./legacyHudPointers.ts";
import { modulePointerName } from "./legacyModulePointers.ts";
import { hex, loadImage, spritePixels, texturePixels, tinted, type RGBA } from "./hudSprite.ts";
import { advanceRackTimers, groupPulse, rackSlotBusy, rackStopping, type RackClock, type RackTimers, reloadRamp } from "./legacyTimers.ts";
import { LegacyModuleActivations } from "./legacyModuleInput.ts";
import type { LoadedCharge } from "../store/types.ts";
import { moduleElapsed, type ModuleWindow } from "../bridge/moduleTiming.ts";
import { gfx } from "./gfxSettings.ts";
import { hudColor, hudHueMask, hudTint, tintDamageCells, type HudRgb } from "./hudColors.ts";
import { speedDial } from "./legacySpeed.ts";
import { capacitorBlinkCell, capacitorLayout, CapacitorLayers } from "./legacyCapacitor.ts";
import { fadeOldRack, RackReveal } from "./legacyRackMotion.ts";
import { rackInventoryDrop, type RackInventoryDrop } from "../bridge/rackCharges.ts";
import { HUD_SLOT_DRAG_TYPE, startRackDrag } from "./rackDrag.ts";
import { rackUnload } from "./rackUnload.ts";
import { INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE } from "../ui/droneGroups.ts";
import { LEGACY_RACK_WIDTH } from "./legacyHudPosition.ts";
import { groupDragRole, legacySlots, rackCommand, withinModuleRange, type RackCounts } from "./legacyHudLayout.ts";
import { onShortcutsChanged, shortcutOf } from "./shortcutKeys.ts";
import { HEAT_LABELS, heatOrder, heatTextureIndex, rackHeatControl, slotHeatState } from "./legacyHeat.ts";
import { GaugeMotion } from "./legacyGaugeMotion.ts";
import { guidedGauges, highlightHealthGauge } from "./legacyGaugeHighlight.ts";
import { playUiEvent } from "./uiAudio.ts";
import { DEFAULT_SLOT_ORDER, hudSettingNow } from "../store/hudSettings.ts";
import { hideLabelShortcutTooltip } from "./labelShortcutTooltip.ts";

const res = (path: string): string => `/client-res/${path.replace(/^res:\//i, "").toLowerCase()}`;

const SHIP_UI = "res:/UI/Texture/classes/ShipUI/";
const TEX = {
  mainUnderlay: res(`${SHIP_UI}mainUnderlay.png`),
  mainDot: res(`${SHIP_UI}mainDOT.png`),
  bgCircle: res(`${SHIP_UI}mainBGCircle.png`),
  gauge: [1, 2, 3].map((n) => res(`${SHIP_UI}gauge${n}.png`)),
  gaugeFill: res(`${SHIP_UI}gaugeFill.png`),
  capCell: res(`${SHIP_UI}capacitorCell_2.png`),
  capGlow: res(`${SHIP_UI}capacitorCellGlow.png`),
  speedoUnderlay: res(`${SHIP_UI}speedoUnderlay.png`),
  speedoOverlay: res(`${SHIP_UI}speedoOverlay_v2.png`),
  needle: res(`${SHIP_UI}heatGaugeNeedle.png`),
  heatDivider: res(`${SHIP_UI}heatDivider.png`),
  heat: (rack: "low" | "med" | "hi", i: number) => res(`${SHIP_UI}${rack}Heat_${i}.png`),
  plus: res(`${SHIP_UI}plus.png`),
  minus: res(`${SHIP_UI}minus.png`),
  slotMain: res(`${SHIP_UI}slotMainCombined.png`),
  slotOverload: (state: "On" | "Off" | "Disabled") => res(`${SHIP_UI}slotOverload${state}.png`),
  overloadBtn: (key: string, on = false) => res(`${SHIP_UI}overloadBtn${key}${on ? "On" : "Off"}.png`),
  slotDamage: (i: number) => res(`${SHIP_UI}slotDamage_${i}.png`),
  halfMask: res("res:/UI/Texture/classes/PieCircle/halfMask32.png"),
  // CheckButtonVisibility: 'ui_8_64_11', 'ui_8_64_10', 'ui_8_64_9' for empty high, medium, low slots
  emptySlotIcon: [11, 10, 9].map((n) => res(`res:/UI/Texture/Icons/8_64_${n}.png`)),
  slotGlow: res(`${SHIP_UI}slotGlow.png`),
};

/** A fitted module for the rack (setModules): its slot (family and index), what it is, and its state. */
export interface HudModule extends RackTimers {
  family: "high" | "mid" | "low";
  index: number;
  itemID: number;
  typeID: number;
  groupID?: number | null;
  name?: string;
  online: boolean;
  active: boolean;
  waitingForTarget?: boolean;
  /** What its running effect is on (TargetInBar.AddWeapon puts its icon under that target), null for none. */
  targetID?: number | null;
  /** The type's icon (64 px). */
  icon: string;
  /** The type has an effect of the overload category (null: not known yet). */
  overloadable?: boolean | null;
  /** Its overload effect is on (the snapshot's overloadedModuleIDs). */
  overloaded?: boolean;
  /** Whether all working guns in the bank are hot. Null for single modules or no working guns. */
  bankOverloaded?: boolean | null;
  /** Acknowledged heat order for the next cycle. */
  overloadPending?: boolean | null;
  /** Number of weapons controlled by this button, including the master. */
  groupSize?: number;
  /** Its damage over its hp, 0..1 - its bank's worst (GetModuleGroupDamage); 0 or left out: none. */
  damage?: number;
  /** Damage over the repair rate gives the repair arc's duration. */
  repair?: ModuleWindow | null;
  /** The health pool its default effect repairs (0 shield, 1 armor, 2 hull), null for none (healthTracker.OWN_REPAIR_EFFECTS). */
  repairsPool?: 0 | 1 | 2 | null;
  /** Its loaded charge (moduleController.GetCharge): its type, how many, and whether it is a crystal (no count shown). */
  charge?: { itemID?: LoadedCharge["itemID"]; name?: string; typeID: number; quantity: number; crystal: boolean } | null;
  /** capacitorFlow.ModuleRatePerSecond: what it drains a second while it runs (negative: it gives); null where none. */
  capRate?: number | null;
  /** It has no activatable effect (moduleController.HasActivatibleEffect false): drawn in the passive housing. */
  passive?: boolean;
}

/** What the rack's overload buttons do (godma ToggleOverload / Overload, OverloadRack / StopOverloadRack). */
export interface HudOverload {
  module(m: HudModule, on: boolean): void;
  rack(activationID: number, on: boolean): void;
}

// eve/client/script/ui/eveColor.py
const SILVER_GREY = hex("#B0B0B0");
const SMOKE_BLUE = hex("#305665");
const BLACK = hex("#000000");
// COLORTYPE_UIBASE is the active theme's tint (uiColorSvc._GetBaseColor); the default theme is Photon
// (colorThemes.DEFAULT_COLORTHEMEID), tint '#060a0c'.
const UIBASE = hex("#060a0c");
// capacitorContainer.py
const COLOR_ORANGE: HudRgb = [0.9375, 0.3515625, 0.1953125];
const COLOR_DARK_ORANGE: RGBA = [70 / 256, 26 / 256, 13 / 256, 1];
const SHADOW = "rgba(0,0,0,0.5)"; // TexturedBase.default_shadowColor

const SHIP_UI_WIDTH = 1200; // shipHudConst.py
const SHIP_UI_HEIGHT = 200;
const SLOTS_CONTAINER_LEFT = SHIP_UI_WIDTH / 2 + 70; // shipUI.py
const SLOTS_CONTAINER_TOP = -1;
const SLOTS_CONTAINER_HEIGHT = 152;
const SLOT_STEP_X = Math.trunc(32 * 1.6);

/** carbonui's CENTER alignment, with Python 2's integer division (it floors). */
const mid = (parent: number, size: number): number => Math.floor((parent - size) / 2);

// Where everything sits in the hudContainer (1200x200), worked out from shipUI.OnOpenView.
const CENTER_PARENT = { left: mid(SHIP_UI_WIDTH, 185), top: SHIP_UI_HEIGHT - 200, w: 185, h: 200 }; // CENTERBOTTOM
const cp = (left: number, top: number) => ({ left: CENTER_PARENT.left + left, top: CENTER_PARENT.top + top });
const SHAPE = cp(mid(185, 160), mid(200, 160)); // HUDShape, bgCircle, heatPicker: 160x160 CENTER
const OVERLAY = cp(mid(185, 256), mid(200, 256)); // overlayContainer 256x256 CENTER
const CAPACITOR = cp(mid(185, 60), mid(200, 60) - 1); // CapacitorContainer 60x60 CENTER, top=-1
const HP = cp(mid(185, 148), mid(200, 74) - 37); // HPGauges (0, -37, 148, 74) CENTER; its 148 px sprites TOPLEFT
const SPEED = cp(mid(185, 124), 200 - 36 - 29); // SpeedGauge 124x36 CENTERBOTTOM, top=29
const SPEED_PICK = { left: SPEED.left + mid(124, 144), top: SPEED.top + 36 - 144 }; // 144x144 CENTERBOTTOM
const SPEED_CLIP = { left: SPEED_PICK.left + mid(144, 124), top: SPEED_PICK.top + 144 - 42 }; // 124x42 CENTERBOTTOM

// heatGauges.py
const HEAT_RACKS = [
  { rack: "low" as const, start: -2, underlay: [36, 42, 27, 38] },
  { rack: "med" as const, start: -62, underlay: [57, 36, 45, 18] },
  { rack: "hi" as const, start: -122, underlay: [95, 42, 27, 38] },
];

export interface HudHold {
  readonly key: string;
  readonly label: string;
  readonly used: number | null;
  readonly capacity: number | null;
}

export interface ShipHudState {
  readonly controllingStructure?: boolean;
  readonly controllingFlex?: boolean;
  shieldMax?: number | null;
  armorMax?: number | null;
  hullMax?: number | null;
  desiredRatio?: number | null;
  shipID?: number | null;
  rackReady?: boolean;
  shieldRatio: number | null;
  armorRatio: number | null;
  hullRatio: number | null;
  capacitorRatio: number | null;
  /** The ship's capacitor capacity in GJ; sets the number of cell columns. Null: not known yet. */
  capacitorMax: number | null;
  /** m/s */
  speed: number;
  /** The ship's ball is in warp mode (activeShipController.IsInWarp: from the warp order on, its align too). */
  warping?: boolean;
  maxSpeed: number | null;
  /** 0..1 rack heat; the heat gauges stay at 0 when left out. */
  heatLow?: number; heatMed?: number; heatHi?: number;
}

interface SlotDamageState {
  img: HTMLImageElement;
  damage: number;
  ramps: HTMLDivElement;
  turns: { mask: HTMLDivElement; tex: HTMLImageElement }[];
  repair: { timer: ModuleWindow; share: number } | null;
}

export interface ShipHudOptions {
  effectSimNow?: () => number | undefined;
  /** How many high, medium and low slots to draw (each up to 8). The client's default (showEmptySlots off)
   * hides empty slots; with no fitting known yet they are drawn as it draws them with that setting on. */
  slots?: { hi: number; med: number; low: number };
}

// ── textures ────────────────────────────────────────────────────────────────────────────────────────────

const DPR = (): number => Math.max(1, Math.min(3, globalThis.devicePixelRatio || 1));

function canvasBox(parent: HTMLElement, left: number, top: number, w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  const dpr = DPR();
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  place(c, left, top, w, h);
  parent.appendChild(c);
  return c.getContext("2d", { willReadFrequently: true })!;
}

/**
 * Light to be added (TR2_SBM_ADD) in a form CSS's plus-lighter adds: per pixel the light's colour, premultiplied,
 * so alpha = its brightest channel. light(r, g, b, a) returns the light's rgb in 0..1.
 */
function additive(img: HTMLImageElement, w: number, h: number, light: (r: number, g: number, b: number, a: number) => [number, number, number]): HTMLCanvasElement {
  const d = texturePixels(img, w, h);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const [r, g, b] = light(p[i]! / 255, p[i + 1]! / 255, p[i + 2]! / 255, p[i + 3]! / 255);
    const a = Math.min(1, Math.max(r, g, b));
    p[i] = a > 0 ? (r / a) * 255 : 0; p[i + 1] = a > 0 ? (g / a) * 255 : 0; p[i + 2] = a > 0 ? (b / a) * 255 : 0; p[i + 3] = a * 255;
  }
  return spritePixels(d);
}

function place(e: HTMLElement, left: number, top: number, w?: number, h?: number): void {
  e.style.position = "absolute";
  e.style.left = `${left}px`;
  e.style.top = `${top}px`;
  if (w !== undefined) e.style.width = `${w}px`;
  if (h !== undefined) e.style.height = `${h}px`;
}

function div(parent: HTMLElement, left: number, top: number, w: number, h: number, name?: string): HTMLDivElement {
  const d = document.createElement("div");
  place(d, left, top, w, h);
  if (name) d.dataset.name = name;
  parent.appendChild(d);
  return d;
}

function sprite(parent: HTMLElement, url: string, left: number, top: number, w: number, h: number, name?: string): HTMLImageElement {
  const img = document.createElement("img");
  img.src = url;
  img.alt = "";
  img.draggable = false;
  place(img, left, top, w, h);
  if (name) img.dataset.name = name;
  parent.appendChild(img);
  return img;
}

/** A canvas holding a tinted copy of a texture, set into a box once the texture has come. */
function tintedSprite(parent: HTMLElement, url: string, color: RGBA, left: number, top: number, w: number, h: number, name?: string): HTMLDivElement {
  const box = div(parent, left, top, w, h, name);
  void loadImage(url).then((img) => {
    const c = tinted(img, color);
    c.style.width = "100%";
    c.style.height = "100%";
    c.style.display = "block";
    box.appendChild(c);
  }).catch(() => { /* texture missing: leave the box empty */ });
  return box;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

const STYLE_ID = "ship-hud-style";
const CSS = `
.ship-hud-root { position: absolute; left: 50%; bottom: 0; width: ${SHIP_UI_WIDTH}px; height: ${SHIP_UI_HEIGHT}px;
  margin-left: -${SHIP_UI_WIDTH / 2}px; pointer-events: none; user-select: none; -webkit-user-select: none; }
.ship-hud-root img, .ship-hud-root canvas { display: block; }
.ship-hud-root .add { mix-blend-mode: plus-lighter; }
.ship-hud-root .shadow { filter: drop-shadow(0 1px 0 ${SHADOW}); }
.ship-hud-root .legacy-hit { pointer-events: auto; cursor: pointer; }
.ship-hud-root [data-name="bgCircle"] {
  background: radial-gradient(circle closest-side, #06090de0 0 71%, #06090da8 85%, transparent 91%);
}
.ship-hud-root .rack-overload { clip-path: circle(8px); background: radial-gradient(circle, #05080cf0 0 5px, transparent 7px); }
.ship-hud-root .rack-overload:hover:active,
.ship-hud-root [data-name="overloadBtn"]:hover:active { translate: 0 1px; }
.ship-hud-root :not(.dragging) > .module-slot.pressable:is(:not(.activating),.shift-heat):hover:active:not(:has([data-name="overloadBtn"]:active)) { translate: 0 2px; }
.ship-hud-root .module-slot.shift-heat > [data-name="overloadBtn"] { filter: brightness(1.5); }
.ship-hud-root.structure-control .rack-overload { display: none; }
.ship-hud-root .module-slot {
  clip-path: circle(44%); cursor: pointer; background: radial-gradient(circle, #070b10ce 0 19px, transparent 23px);
}
.ship-hud-root .module-slot:has(.module-icon):hover::before {
  content: ""; position: absolute; inset: 10px; pointer-events: none; mix-blend-mode: plus-lighter;
  background: url("/client-res/ui/texture/classes/shipui/slothilite.png") center / contain no-repeat;
}
.ship-hud-root .module-slot[data-safety]:hover::after {
  content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none;
  background-color: var(--risk);
  mask: url("/client-res/ui/texture/classes/shipui/slotglow.png") center / contain no-repeat,
        radial-gradient(circle, transparent 16px, black 21px);
  mask-composite: intersect;
}
.ship-hud-root [data-group-all] { min-height: 0; }
.ship-hud-root .module-slot :not([data-name="overloadBtn"]) { pointer-events: none; }
.ship-hud-root .module-slot.drag-only { display: none; }
.ship-hud-root .dragging .module-slot.drag-only { display: block; }
.ship-hud-root .dragging .module-slot.empty-slot { opacity: .7; }
.ship-hud-root .module-slot.link-source > .module-icon { opacity: .2 !important; }
.ship-hud-root .legacy-cycle.group-highlight { mask: none; opacity: var(--group-pulse, 1); z-index: 1; }
.ship-hud-root .module-slot.inventory-over, .ship-hud-root .dragging .module-slot:hover { filter: brightness(1.7); }
.ship-hud-root .slot-sweep.reloading { filter: drop-shadow(0 0 3px white); }
.ship-hud-root .module-icon.lit, .ship-hud-root .legacy-hit:hover > .module-icon { filter: brightness(1.3); }
.ship-hud-root .module-icon { transition: filter 100ms ease-in-out; }
.ship-hud-root .module-slot > .module-icon.range-preview { filter: brightness(1.5); }
/* ShipModuleButton uses explicit 9px numbers on two adjoining underlays.
   Tint only the stack texture, keeping its digit white. */
.ship-hud-root .slot-readout { box-sizing: border-box; padding-left: 3px; color: #fff; white-space: nowrap; letter-spacing: 1px;
  text-align: left; font: 9px/10px 'EVE Sans Neue','Segoe UI',sans-serif; pointer-events: none; z-index: 2;
  background: url("/client-res/ui/texture/classes/shipui/slotquantityunderlay.png") center / 100% 100% no-repeat; }
.ship-hud-root .slot-readout.bank-size { padding-left: 5px; text-shadow: none; background: none; }
.ship-hud-root .slot-readout.bank-size::before { content: ""; position: absolute; inset: 0; z-index: -1; background: #820000;
  mask: url("/client-res/ui/texture/classes/shipui/slotstackunderlay.png") center / 100% 100% no-repeat; }
.ship-hud-root .label { position: absolute; white-space: nowrap; text-align: center; font-size: var(--eve-small, 12px); line-height: 12px;
  font-family: var(--font-small, "EVE Sans Neue Expanded", "EVE Sans Neue", "Segoe UI", sans-serif); }
.ship-hud-root [data-rack-command] { width: max-content; translate: -50% 0; pointer-events: none; }
@keyframes ship-hud-blink { 0%, 100% { opacity: var(--blink-peak, 1); } 50% { opacity: 0; } }
.ship-hud-root .cap-blink { animation: ship-hud-blink 750ms linear infinite; }
.ship-hud-root .slot-glow { position: absolute; background-color: var(--hud-running, #3dab29); pointer-events: none;
  mask: var(--glow) center / 100% 100% no-repeat, radial-gradient(circle, transparent 13px, black 21px);
  mask-composite: intersect;
  --blink-peak: 0.75; animation: ship-hud-blink 1000ms linear infinite; }
.ship-hud-root .slot-glow.winding-down { background-color: var(--hud-stopping, #ff2100); }
.ship-hud-root .slot-glow.repairing { background-color: white; --blink-peak: 0.9; animation-duration: 2500ms; }
@media (prefers-reduced-motion: reduce) {
  .ship-hud-root .cap-blink, .ship-hud-root .slot-glow { animation: none; opacity: var(--blink-peak, 1); }
}
.ship-hud-root .slot-target-blink { animation: ship-hud-target-blink 500ms step-end infinite; }
@keyframes ship-hud-target-blink { 0% { opacity: 1; } 50% { opacity: 0.25; } }
.ship-hud-root .slot-damage-blink { animation: ship-hud-damage-blink var(--t, 2000ms) linear 2; }
@keyframes ship-hud-damage-blink { 0% { opacity: 1; } 50% { opacity: 0; } 100% { opacity: 1; } }
.ship-hud-root .ol-pending-on { animation: ship-hud-ol-on 0.5s ease-in infinite; }
@keyframes ship-hud-ol-on { from { filter: brightness(1.8); } to { filter: brightness(1); } }
.ship-hud-root .ol-pending-off { animation: ship-hud-ol-off 0.5s ease-in infinite; }
@keyframes ship-hud-ol-off { from { opacity: 0.2; } to { opacity: 1; } }
.ship-hud-root .module-slot .legacy-reactivation { translate: none; top: 0; left: 0; }
.ship-hud-root .module-slot .legacy-reactivation::after { z-index: 1; }
`;

// ── the HUD ─────────────────────────────────────────────────────────────────────────────────────────────

export class ShipHud extends LegacyHudControls {
  onDropInventory?: (flag: number, moduleID: number | null, drop: RackInventoryDrop, shift: boolean) => void;
  readonly groupAll = new WeaponGroupButton(0, 9);
  readonly activations = new LegacyModuleActivations();
  onStop: () => void = () => {};
  onFullSpeed: () => void = () => {};
  onModuleMenu: ((m: HudModule, x: number, y: number) => void) | null = null;
  onModuleHover: ((m: HudModule | null) => void) | null = null;
  private hoveredSlot: HTMLElement | null = null;
  private nextSafetyRead = 0;

  private updateSafetyGlow(slot: HTMLElement, module: HudModule): void {
    this.nextSafetyRead = performance.now() + 250;
    const level = this.moduleWarning?.(module);
    if (slot.dataset.safety === (level ?? undefined)) return;
    if (level) {
      slot.dataset.safety = level;
      slot.style.setProperty("--risk", hudTint(level === "criminal" ? "unsafe" : "partial"));
    } else {
      delete slot.dataset.safety;
      slot.style.removeProperty("--risk");
    }
  }

  onShipMenu: ((x: number, y: number) => void) | null = null;

  slotElement(moduleID: number): HTMLElement | null {
    return this.slotIcons.get(moduleID)?.icon.parentElement ?? null;
  }

  highlightModule(moduleID: number | null): void {
    for (const [id, slot] of this.slotIcons) slot.icon.classList.toggle("lit", id === moduleID);
  }

  private rangePreview: number | null = null;
  rangeParts?: (module: HudModule) => readonly [number, number];

  previewRange(metres: number | null): void {
    this.rangePreview = metres;
    for (const [id, slot] of this.slotIcons) {
      const module = this.overloadButtons.get(id)?.module;
      const lit = metres !== null && !!module && !!this.rangeParts && withinModuleRange(metres, this.rangeParts(module));
      slot.icon.classList.toggle("range-preview", lit);
    }
  }

  private readonly gauges: { ctx: CanvasRenderingContext2D; tex: ImageData | null; morph: GaugeMotion; drawn: number }[] = [];
  private fill: HTMLImageElement | null = null;
  private readonly hpFlashes = new Map<HTMLCanvasElement, Animation>();
  private capFlash: Animation | null = null;

  private readonly capCtx: CanvasRenderingContext2D;
  private readonly capBlinkHost: HTMLDivElement;
  private capBlink: { col: HTMLDivElement; sprite: HTMLCanvasElement } | null = null;
  private capCellTex: HTMLImageElement | null = null;
  private capGlowTex: HTMLImageElement | null = null;
  private readonly capLayers = new CapacitorLayers<ReturnType<typeof capacitorLayout> & {
    full: HTMLCanvasElement; shadow: HTMLCanvasElement; empty: HTMLCanvasElement;
  }>();
  private capShip: number | null = null;
  private colorMask = hudHueMask(gfx());
  private capDirty = true;
  private capRatio: number | null = null;
  private capMax: number | null = null;
  private lastCapRead = -Infinity;

  private readonly needle: HTMLDivElement;
  private readonly speedLabel: HTMLDivElement;
  private readonly speedControl: HTMLDivElement;
  private speedPortion = -1;
  private speedText = "";

  private readonly heat: { needle: HTMLDivElement; underlay: HTMLImageElement; start: number; rack: "low" | "med" | "hi"; morph: GaugeMotion; index: number }[] = [];

  private readonly dot: HTMLCanvasElement[] = [];
  private readonly onPointer = (e: PointerEvent): void => this.light(e.clientX, e.clientY);
  private readonly onRackShift = (e: KeyboardEvent): void => {
    if (e.key === "Shift") this.hoveredSlot?.classList.toggle("shift-heat", e.shiftKey);
  };
  private readonly clearRackShift = (): void => { this.hoveredSlot?.classList.remove("shift-heat"); };

  private readonly effectSimNow: ShipHudOptions["effectSimNow"];

  constructor(options: ShipHudOptions = {}) {
    super();
    this.effectSimNow = options.effectSimNow;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS + LEGACY_CONTROL_STYLE;
      document.head.appendChild(style);
    }
    const root = this.root;
    root.className = "ship-hud-root";
    root.dataset.name = "hudContainer";

    // Bottom of centerParent first: the client adds the bgCircle last, so it is drawn under everything.
    const outline = tintedSprite(root, TEX.bgCircle, [0, 0, 0, 0.3], SHAPE.left, SHAPE.top, 160, 160, "bgCircle");

    // SpeedGauge
    const pick = div(root, SPEED_PICK.left, SPEED_PICK.top, 144, 144, "speedCircularPickParent");
    this.speedControl = pick;
    // speedoUnderlay: BLACK at 0.8 through TR2_SFX_COLOROVERLAY (the texture's alpha in the colour), (0, 48) from centre
    tintedSprite(pick, TEX.speedoUnderlay, [BLACK[0], BLACK[1], BLACK[2], 0.8], mid(144, 104), mid(144, 44) + 48, 104, 44, "speedoUnderlay");
    const clip = div(pick, SPEED_CLIP.left - SPEED_PICK.left, SPEED_CLIP.top - SPEED_PICK.top, 124, 42, "speedGaugeParent");
    clip.style.overflow = "hidden";
    // speedNeedle: Transform (-5, -34, 134, 12), turning about its own centre, which is the HUD's centre
    this.needle = div(clip, -5, -34, 134, 12, "speedNeedle");
    this.needle.style.transformOrigin = "67px 6px";
    tintedSprite(this.needle, TEX.speedoOverlay, [SMOKE_BLUE[0], SMOKE_BLUE[1], SMOKE_BLUE[2], 0.8], -8, -84, 153, 89, "speedGaugeSprite");
    tintedSprite(this.needle, TEX.needle, SILVER_GREY, 0, 0, 24, 12, "needle");
    this.speedLabel = document.createElement("div");
    this.speedLabel.className = "label";
    this.speedLabel.dataset.name = "speedLabel";
    this.speedLabel.style.color = "rgba(255,255,255,0.9)"; // TextColor.HIGHLIGHT
    // EveLabelSmall, align CENTER with top=2 in the 124x42 clip
    place(this.speedLabel, 0, mid(42, 12) + 2, 124, 12);
    clip.appendChild(this.speedLabel);

    // HPGauges: shield (gauge1) at the bottom, structure (gauge3) on top
    const hp = div(root, HP.left, HP.top, 148, 74, "healthGauges");
    for (const tex of [TEX.gauge[0]!, TEX.gauge[1]!, TEX.gauge[2]!]) {
      const ctx = canvasBox(hp, 0, 0, 148, 148);
      ctx.canvas.classList.add("shadow");
      const g = { ctx, tex: null as ImageData | null, morph: new GaugeMotion("health"), drawn: NaN };
      this.gauges.push(g);
      ctx.canvas.addEventListener("contextrestored", () => { g.drawn = NaN; this.drawGauges(); });
      void loadImage(tex).then((img) => { g.tex = texturePixels(img, ctx.canvas.width, ctx.canvas.height); g.drawn = NaN; this.drawGauges(); }).catch(() => {});
    }
    void loadImage(TEX.gaugeFill).then((img) => { this.fill = img; for (const g of this.gauges) g.drawn = NaN; this.drawGauges(); }).catch(() => {});

    // HeatGauges, CENTERTOP in the 160x160 heatPicker
    // Client order: the three needles (each idx=0, so the last on top), then the divider, then the underlays
    // low, med, hi, each under the one before. Bottom first here.
    const heat = div(root, SHAPE.left, SHAPE.top, 160, 80, "HeatGauges");
    const underlays = [...HEAT_RACKS].reverse().map((h) => {
      const [l, t, w, ht] = h.underlay as [number, number, number, number];
      return sprite(heat, TEX.heat(h.rack, 0), l, t, w, ht, `heat${h.rack}Underlay`);
    }).reverse();
    sprite(heat, TEX.heatDivider, 56, 42, 46, 12, "divider");
    HEAT_RACKS.forEach((h, i) => {
      // the needle's Transform: (-1, 40, 83, 12) CENTER, turning about its centre, which is the HUD's centre
      const t = div(heat, mid(160, 83) - 1, mid(80, 12) + 40, 83, 12, "heatGauge");
      t.style.transformOrigin = "41.5px 6px";
      t.style.transform = `rotate(${-h.start}deg)`;
      sprite(t, TEX.needle, 0, 0, 12, 12, "needle");
      this.heat.push({ needle: t, underlay: underlays[i]!, start: h.start, rack: h.rack, morph: new GaugeMotion("heat"), index: 0 });
    });
    const heatPick = div(heat, 36, 36, 86, 44, "heatPicker");

    // CapacitorContainer: the cells on a canvas (redrawn only when the proportion changes), the blink as a sprite
    const cap = div(root, CAPACITOR.left, CAPACITOR.top, 60, 60, "CapacitorContainer");
    cap.style.pointerEvents = "auto";
    cap.style.borderRadius = "50%";
    cap.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); this.onShipMenu?.(e.clientX, e.clientY); });
    this.capCtx = canvasBox(cap, 0, 0, 60, 60);
    this.capBlinkHost = div(cap, 0, 0, 60, 60, "powerblinkHost");
    this.capCtx.canvas.addEventListener("contextrestored", () => { this.capDirty = true; this.drawCapacitor(); });
    void Promise.all([loadImage(TEX.capCell), loadImage(TEX.capGlow)]).then(([cell, glow]) => {
      this.capCellTex = cell; this.capGlowTex = glow; this.capDirty = true; this.drawCapacitor();
    }).catch(() => {});

    // HUDShape: the theme-tinted underlay, the additive DOT light over it
    tintedSprite(root, TEX.mainUnderlay, UIBASE, SHAPE.left, SHAPE.top, 160, 160, "shipuiMainShape");
    const dotBox = div(root, SHAPE.left, SHAPE.top, 160, 160, "mainDot");
    void loadImage(TEX.mainDot).then((img) => {
      const dpr = DPR();
      for (let ch = 0; ch < 3; ch++) {
        const c = additive(img, Math.round(160 * dpr), Math.round(160 * dpr), (...px) => { const v = px[ch]! * px[3]; return [v, v, v]; });
        c.className = "add";
        place(c, 0, 0, 160, 160);
        dotBox.appendChild(c);
        this.dot.push(c);
      }
      this.light(null, null);
    }).catch(() => {});
    addEventListener("pointermove", this.onPointer, { passive: true });
    addEventListener("keydown", this.onRackShift, true);
    addEventListener("keyup", this.onRackShift, true);
    addEventListener("blur", this.clearRackShift);

    // overlayContainer (on top): StopButton (minus) and MaxSpeedButton (plus), 12x12
    this.speedButton("StopButton", OVERLAY.left + 75, OVERLAY.top + 155, TEX.minus, () => this.onStop());
    this.speedButton("MaxSpeedButton", OVERLAY.left + 168, OVERLAY.top + 155, TEX.plus, () => this.onFullSpeed());

    this.buildControls(pick, hp, cap, heatPick, outline);
    if (options.slots) {
      const { hi, med, low } = options.slots;
      this.buildSlots({ high: hi, mid: med, low });
    }
    this.setSpeed(0, null);
  }

  private readonly gaugeGuides = new Set<() => void>();

  guideGauges(effects: readonly string[]): () => void {
    const stops = guidedGauges(effects).map(i =>
      highlightHealthGauge(this.gauges[i]!.ctx.canvas, i, TEX.gauge[i]!));
    const clear = () => {
      if (this.gaugeGuides.delete(clear)) for (const stop of stops) stop();
    };
    this.gaugeGuides.add(clear);
    return clear;
  }

  dispose(): void {
    this.endReorder();
    this.activations.clear();
    for (const clear of this.gaugeGuides) clear();
    this.retiringRack?.remove();
    this.unbindShortcuts();
    this.shortcutSizes.disconnect();
    this.disposeControls();
    this.cancelAlerts();
    removeEventListener("pointermove", this.onPointer);
    removeEventListener("keydown", this.onRackShift, true);
    removeEventListener("keyup", this.onRackShift, true);
    removeEventListener("blur", this.clearRackShift);
    this.root.remove();
  }

  /** HPGauges.OnDamageAlertFlash: the affected layer and every gauge outside it. */
  flashDamage(level: number, duration: number): void {
    for (const { ctx } of this.gauges.slice(0, level + 1)) {
      const canvas = ctx.canvas;
      this.hpFlashes.get(canvas)?.cancel();
      this.hpFlashes.set(canvas, canvas.animate([
        // SpGlowFadeIn with ANIM_WAVE (hpGauges.OnDamageAlertFlash): each half its own smoothstep
        { filter: "drop-shadow(0 1px #000)", easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" },
        { filter: "drop-shadow(0 0 3px rgba(255, 102, 102, 0.8))", easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" },
        { filter: "drop-shadow(0 1px #000)" },
      ], { duration }));
    }
  }

  /** CapacitorContainer.OnCapacitorAlertFlash. */
  flashCapacitor(duration: number): void {
    this.capFlash?.cancel();
    this.capFlash = this.capCtx.canvas.parentElement!.animate([{ opacity: 1, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }, { opacity: 0.5, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }, { opacity: 1 }], {
      // MorphScalar(opacity, 1.0, 0.5, ANIM_WAVE): a smoothstep down to half way and one back
      duration,
    });
  }

  cancelAlerts(): void {
    this.capFlash?.cancel();
    for (const flash of this.hpFlashes.values()) flash.cancel();
    this.hpFlashes.clear();
  }

  /** Called every frame; work is done only where something changed. */
  update(s: ShipHudState): void {
    const nextMask = hudHueMask(gfx());
    if (nextMask !== this.colorMask) {
      this.colorMask = nextMask;
      for (const gauge of this.gauges) gauge.drawn = NaN;
      this.capDirty = true;
      this.lastCapRead = -Infinity;
    }
    const now = performance.now();
    const ship = s.shipID ?? null;
    this.gauges[0]!.morph.step(s.shieldRatio, now, ship);
    this.gauges[1]!.morph.step(s.armorRatio, now, ship);
    this.gauges[2]!.morph.step(s.hullRatio, now, ship);
    this.updateControls(s, now, this.gauges[0]!.morph.sampled);
    this.updateRackMotion(s, now);
    if (this.speedControl.hidden !== !!s.controllingStructure) this.speedControl.hidden = !!s.controllingStructure;
    if (!s.controllingStructure) this.setSpeed(s.speed, s.maxSpeed, s.warping === true);

    if (this.gauges.some(g => g.drawn !== g.morph.shown)) this.drawGauges();

    // CapacitorContainer.UpdateThread: every 500 ms
    if (this.capShip !== ship) {
      this.capShip = ship;
      this.capDirty = true;
    }
    if (this.capDirty || now - this.lastCapRead >= 500 || s.capacitorMax !== this.capMax) {
      this.lastCapRead = now;
      this.capRatio = s.capacitorRatio;
      this.capMax = s.capacitorMax;
      this.drawCapacitor(now);
    } else if (this.capLayers.animating) this.drawCapacitor(now);

    for (const h of this.heat) {
      const value = h.rack === "low" ? s.heatLow : h.rack === "med" ? s.heatMed : s.heatHi;
      if (h.morph.step(value, now, ship)) h.needle.style.transform = `rotate(${-(h.start - 56 * h.morph.shown)}deg)`;
      const index = heatTextureIndex(h.morph.to);
      if (index !== h.index) { h.index = index; h.underlay.src = TEX.heat(h.rack, index); }
    }
  }

  // ── speed ──

  private setSpeed(speed: number, maxSpeed: number | null, warping = false): void {
    const portion = maxSpeed && maxSpeed > 0 ? clamp01(speed / maxSpeed) : 0;
    if (Math.abs(portion - this.speedPortion) > 1e-4) {
      this.speedPortion = portion;
      this.needle.style.transform = `rotate(${-(45 + 90 * portion)}deg)`;
    }
    const text = speedDial(speed, warping, this.wordWith);
    if (text !== this.speedText) { this.speedText = text; this.speedLabel.textContent = text; }
  }

  // ── HP gauges ──

  /** gaugeN.png modulated by gaugeFill.png turned by pi * (1 - value): white where whole, red where damaged. */
  private drawGauges(): void {
    if (!this.fill) return;
    for (const g of this.gauges) {
      if (g.ctx.isContextLost?.() || !g.tex || !g.morph.ready || g.drawn === g.morph.shown) continue;
      const { ctx } = g;
      const w = ctx.canvas.width, h = ctx.canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "copy";
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-Math.PI * (1 - g.morph.shown));
      // the fill spans the sprite and turns about its centre; turned, it still covers the inscribed circle,
      // which holds every tick
      ctx.drawImage(this.fill, -w / 2, -h / 2, w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const fill = ctx.getImageData(0, 0, w, h);
      const f = fill.data, t = g.tex.data;
      tintDamageCells(f, this.colorMask);
      for (let i = 0; i < f.length; i += 4) {
        f[i] = (f[i]! * t[i]!) / 255; f[i + 1] = (f[i + 1]! * t[i + 1]!) / 255; f[i + 2] = (f[i + 2]! * t[i + 2]!) / 255;
        f[i + 3] = (f[i + 3]! * t[i + 3]!) / 255;
      }
      ctx.putImageData(fill, 0, 0);
      g.drawn = g.morph.shown;
    }
  }

  // ── capacitor ──

  /** Rebuild only the colored sprites when the reading changes. The sweep and
   * any outgoing columns use those same sprites on the normal HUD clock. */
  private drawCapacitor(now = performance.now()): void {
    const ctx = this.capCtx, cell = this.capCellTex, glowTex = this.capGlowTex;
    if (ctx.isContextLost?.() || !cell || !glowTex) return;
    const layout = capacitorLayout(this.capMax, this.capRatio);
    const current = this.capLayers.current;
    if (this.capDirty || layout.columns !== current?.columns || layout.proportion !== current?.proportion) {
      const resetBlink = this.capDirty || layout.columns !== current?.columns;
      this.capDirty = false;
      const { proportion, width } = layout;
      const charged = hudColor(COLOR_ORANGE, this.colorMask);
      const glow = (k: number) => COLOR_DARK_ORANGE[k]! * (1 - proportion) + charged[k]! * proportion;
      // Approximate the local glow by adding it to the cell's own gray.
      const bright = (k: number) => Math.min(1, .125 + glow(k));
      this.capLayers.set(this.capShip, {
        ...layout,
        full: tinted(cell, [bright(0), bright(1), bright(2), 1]),
        shadow: tinted(cell, [0, 0, 0, .5]),
        empty: tinted(cell, [.5, .5, .5, .5]),
      }, now, this.reducedMotion.matches);

      // Move one sprite as charge changes. Hiding it at either limit keeps its clock running.
      if (resetBlink || !this.capBlink) {
        this.capBlinkHost.replaceChildren();
        const col = div(this.capBlinkHost, mid(60, width), mid(60, 56), width, 56, "powerColumn");
        const sprite = additive(glowTex, glowTex.naturalWidth, glowTex.naturalHeight,
          (r, g, b) => [r * charged[0] * 2, g * charged[1] * 2, b * charged[2] * 2]);
        sprite.className = "add cap-blink";
        col.appendChild(sprite);
        this.capBlink = { col, sprite };
      }
      const active = capacitorBlinkCell(layout);
      this.capBlinkHost.style.visibility = active ? "" : "hidden";
      if (active) {
        this.capBlink.col.style.transform = `rotate(${active.rotation}deg)`;
        place(this.capBlink.sprite, mid(width, active.width), active.top, active.width, 7);
      }
    } else if (!this.capLayers.animating) return;

    const dpr = ctx.canvas.width / 60;
    ctx.resetTransform();
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    this.capLayers.paint(now, (ring, opacity) => {
      const { width, columns, degrees, visible, blink } = ring;
      const cx = mid(60, width) + width / 2;
      const firstFull = 4 * columns - visible;
      // Client sprites run from the last column to the first, inside to out.
      for (const shadow of [true, false]) {
        for (let col = columns - 1; col >= 0; col--) {
          const alpha = opacity(col);
          if (!alpha || (shadow && 4 * col + 3 < firstFull)) continue;
          ctx.globalAlpha = alpha;
          ctx.setTransform(dpr, 0, 0, dpr, 0, shadow ? dpr : 0);
          ctx.translate(cx, 30);
          ctx.rotate(col * degrees * Math.PI / 180);
          for (let row = 3; row >= 0; row--) {
            const full = col * 4 + row >= firstFull;
            if (shadow && !full) continue;
            const w = 10 - row * 2;
            ctx.drawImage(shadow ? ring.shadow : full ? ring.full : ring.empty,
              mid(width, w) - width / 2, row * 5 - 28, w, 7);
          }
        }
      }
      if (ring === this.capLayers.current)
        this.capBlinkHost.style.opacity = blink === null ? "" : String(opacity(Math.floor(blink / 4)));
    });
    ctx.globalAlpha = 1;
    ctx.resetTransform();
  }

  // ── HUD shape light ──

  /**
   * TR2_SFX_DOT: mainDOT.png's channels are lit by a dot product (the fitting window's fittingbase_dotproduct
   * glints as the pointer moves). The shader is native and not in the client's res files; the light is taken
   * here as the direction from the HUD's centre to the pointer: red from the right, green from below, blue
   * from the front.
   */
  private light(x: number | null, y: number | null): void {
    if (this.dot.length < 3) return;
    let lx = 0, ly = -0.8, lz = 0.6; // pointer unknown: as if it were above the HUD, at the screen's middle
    if (x !== null && y !== null) {
      const r = this.root.getBoundingClientRect();
      const dx = x - (r.left + SHAPE.left + 80), dy = y - (r.top + SHAPE.top + 80);
      const n = Math.hypot(dx, dy, 300);
      lx = dx / n; ly = dy / n; lz = 300 / n;
    }
    this.dot[0]!.style.opacity = Math.max(0, lx).toFixed(3);
    this.dot[1]!.style.opacity = Math.max(0, ly).toFixed(3);
    this.dot[2]!.style.opacity = Math.max(0, lz).toFixed(3);
  }

  // ── slots ──

  private slotsBox: HTMLElement | null = null;
  // The 64px buttons overlap. A remapped shortcut or larger label can
  // cross into the next slot. Keep a two-pixel margin on each side.
  private readonly shortcutSizes = new ResizeObserver(entries => {
    const available = SLOT_STEP_X - 4;
    for (const { target, contentRect } of entries) {
      if (target instanceof HTMLElement) {
        target.style.transform = contentRect.width > available ? `scaleX(${available / contentRect.width})` : "";
      }
    }
  });
  private readonly rackReveal = new RackReveal();
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private retiringRack: HTMLElement | null = null;
  private removeRackAt = 0;

  private updateRackMotion(state: ShipHudState, now: number): void {
    const reduced = this.reducedMotion.matches;
    if (this.retiringRack && (reduced || now >= this.removeRackAt)) {
      this.retiringRack.remove();
      this.retiringRack = null;
    }
    const before = this.rackReveal.opacity;
    if (this.rackReveal.step(state.shipID ?? null, state.rackReady !== false, now, reduced) && this.slotsBox) {
      this.endReorder();
      this.retiringRack?.remove();
      this.retiringRack = fadeOldRack(this.slotsBox);
      this.removeRackAt = now + 1000;
    }
    if (this.slotsBox && this.rackReveal.opacity !== before) this.showRack(this.slotsBox);
  }

  private showRack(box: HTMLElement): void {
    const opacity = this.rackReveal.opacity;
    box.style.opacity = opacity === 1 ? "" : String(opacity);
    box.style.visibility = opacity === 0 ? "hidden" : "";
    box.inert = opacity === 0;
  }

  private readonly unbindShortcuts = onShortcutsChanged(() => {
    this.slotsBox?.querySelectorAll<HTMLElement>("[data-rack-command]").forEach(hint => {
      hint.textContent = shortcutOf(hint.dataset.rackCommand!) || "_";
    });
  });
  private modulesSig = "";
  private glows = new Map<number, HTMLElement>();
  private moduleBlinkStart: number | null = null;
  private sweeps = new Map<number, HTMLElement>();

  private slotCounts: RackCounts = { high: 0, mid: 0, low: 0 };
  private slotOrder = DEFAULT_SLOT_ORDER;

  setSlotCounts(counts: RackCounts): void { this.slotCounts = counts; }
  setSlotOrder(order: readonly number[]): void { this.slotOrder = order; }

  refuseIfUnavailable(itemID: number): boolean {
    const module = this.overloadButtons.get(itemID)?.module;
    return !!module && rackSlotBusy(module, { wall: Date.now(), sim: this.effectSimNow?.() });
  }

  onOverloadLocked: () => void = () => this.onRackDisabled();

  /** Return true when the command was handled, including the lock warning. */
  toggleRackOverload(rack: "Hi" | "Med" | "Lo"): boolean {
    // SlotsContainer has no rack heat controls in a structure seat. Consume
    // the shortcut silently, including the frame before the new fit arrives.
    if (this.controllingStructure) return true;
    const b = this.rackButtons.get(rack);
    if (!b || b.activationID === null || !this.overload) return false;
    void playUiEvent("ui_button_soft4_play");
    const order = heatOrder(b.active ? "On" : "Off", hudSettingNow("lockOverload"), this.overloadAllowed());
    if (order === "disabled") return false;
    if (order === "locked") this.onOverloadLocked();
    else this.overload.rack(b.activationID, order === "start");
    return true;
  }

  toggleModuleOverload(itemID: number): void {
    const entry = this.overloadButtons.get(itemID);
    if (!entry || !this.overload) return this.onRackDisabled();
    const m = entry.module;
    const order = heatOrder(slotHeatState(m), hudSettingNow("lockOverload"), this.overloadAllowed(), m.overloadPending != null);
    if (order === "locked") return this.onOverloadLocked();
    if (order === "disabled") return this.onRackDisabled();
    const on = order === "start";
    void playUiEvent(on ? "hud_module_overload_play" : "hud_module_overload_stop");
    this.overload.module(m, on);
  }

  setModules(modules: readonly HudModule[], onModule: (m: HudModule, ctrlRepeat?: boolean) => void, overload?: HudOverload): void {
    this.activations.observe(modules);
    const { high, mid, low } = this.slotCounts;
    const layout = [high, mid, low, this.slotCounts.vacant?.join('.'), ...this.slotOrder, hudSettingNow("showPassiveModules"), hudSettingNow("showEmptySlots"), hudSettingNow("lockModules")];
    const sig = layout.join(",") + "|" + modules.map((m) => `${m.family}${m.index}:${m.itemID}:${m.typeID}:${m.groupID}:${m.online}:${!!m.passive}:${m.groupSize ?? 1}`).join("|");
    if (sig !== this.modulesSig) {
      this.modulesSig = sig;
      this.endReorder();
      this.clearModuleTip();
      if (this.slotsBox?.matches(":hover")) this.onModuleHover?.(null);
      this.hoveredSlot = null;
      this.slotsBox?.remove();
      this.glows.clear();
      this.slotIcons.clear();
      this.sweeps.clear();
      this.overloadButtons.clear();
      this.rackButtons.clear();
      this.damageStates.clear();
      this.buildSlots(this.slotCounts, modules, onModule);
    }
    this.overload = overload ?? null;
    this.checkOverload(modules);
    // Reloads, heat and effects can change reach under a stationary pointer.
    if (this.rangePreview !== null) this.previewRange(this.rangePreview);
    for (const m of modules) {
      const slot = this.slotIcons.get(m.itemID);
      if (slot) {
        if (this.hoveredSlot && this.hoveredSlot === slot.icon.parentElement && performance.now() >= this.nextSafetyRead) {
          this.updateSafetyGlow(this.hoveredSlot, m);
        }
        if (slot.icon.getAttribute("src") !== m.icon) slot.icon.src = m.icon;
        const count = m.charge && !m.charge.crystal && m.charge.quantity > 0 ? fmtAmt(m.charge.quantity) : "";
        if (slot.qty.textContent !== count) slot.qty.textContent = count;
        slot.qty.style.display = count ? "" : "none";
      }
      this.drawSweep(m, Date.now());
    }
  }

  /** A target order can start or end between rack samples. Keep the cached
   * module and its icon in step with a click, a refused lock or an unlock. */
  setWaitingForTarget(itemID: number, waiting: boolean): void {
    const module = this.overloadButtons.get(itemID)?.module;
    if (!module || module.waitingForTarget === waiting) return;
    module.waitingForTarget = waiting;
    this.drawSweep(module, Date.now());
  }

  /** Reuse the last equipment reading, advancing its timers on each frame. */
  stepModuleTimers(): void {
    const clock = { wall: Date.now(), sim: this.effectSimNow?.() };
    const drag = this.drag;
    if (drag?.rings.length && clock.wall - drag.sampled >= 200) {
      drag.box.style.setProperty("--group-pulse", String(groupPulse(drag.start, clock)));
      drag.sampled = clock.wall;
    }
    for (const { module: m } of this.overloadButtons.values()) {
      if (m.repair) {
        const damage = this.damageStates.get(m.itemID);
        if (damage) this.setRepair(m, damage);
      }
      if (advanceRackTimers(m, clock)) this.drawSweep(m, clock.wall);
    }
  }

  private drawSweep(m: HudModule, now: number): void {
    const slot = this.slotIcons.get(m.itemID);
    if (slot) {
      slot.icon.classList.toggle("slot-target-blink", !!m.waitingForTarget || !!m.reload);
      const dial = !m.active && !m.repair && m.reactivation;
      if (slot.dial.hidden === !!dial) slot.dial.hidden = !dial;
      if (dial && slot.dial.style.getPropertyValue("--time-left") !== dial.angle) {
        slot.dial.style.setProperty("--time-left", dial.angle);
      }
    }
    const window = m.windingDown;
    const remaining = window && window.durationMs > 0 ? (now - window.startedAtMs) / window.durationMs : -1;
    const winding = remaining >= 0 && remaining < 1;
    const button = slot?.icon.parentElement;
    button?.classList.toggle("pressable", !m.passive && !winding);
    button?.classList.toggle("activating", this.activations.pending(m.itemID));
    const g = this.glows.get(m.itemID);
    if (g) {
      const visible = m.active || m.repair || winding;
      if (visible && g.style.display === "none") {
        // BlinkSpriteA shares a wall clock across the rack, independent of cycle speed.
        const time = Number(document.timeline.currentTime ?? performance.now());
        this.moduleBlinkStart ??= time;
        g.style.animationDelay = `${this.moduleBlinkStart - time}ms`;
      }
      g.style.display = visible ? "" : "none";
      g.classList.toggle("winding-down", winding);
      g.classList.toggle("repairing", !!m.repair);
    }
    // The cycle, as the client's ramps sweep round a running module (ShipModuleButtonRamps): a share of the ring.
    const sw = this.sweeps.get(m.itemID);
    if (sw) {
      const reload = reloadRamp(m.reload, now, m.reactivation);
      sw.classList.toggle("reloading", reload !== null);
      const p = reload ?? (winding ? remaining : m.active && typeof m.cycle === "number" ? Math.max(0, Math.min(1, m.cycle)) : null);
      sw.style.display = p === null ? "none" : "";
      if (p !== null) sw.style.setProperty("--p", `${(p * 360).toFixed(1)}deg`);
    }
  }

  /** The slots' overload buttons and the racks' (by "Hi" / "Med" / "Lo"), with what they stand for now. */
  private readonly slotIcons = new Map<number, { icon: HTMLImageElement; qty: HTMLDivElement; dial: HTMLElement }>();
  private readonly overloadButtons = new Map<number, { img: HTMLImageElement; module: HudModule; state: string }>();
  /** The slots' damage states (DamageStateCont), with the damage they show. */
  private readonly damageStates = new Map<number, SlotDamageState>();
  private readonly rackButtons = new Map<string, { img: HTMLImageElement; activationID: number | null; active: boolean }>();
  private overload: HudOverload | null = null;

  /**
   * shipmodulebutton.py CheckOverload: a module with an overload effect has its button 1 px higher (top 5), On where
   * the effect is active, Off where not, Disabled while the module is offline; one with none Disabled (top 6).
   * slotsContainer.py CheckOverloadRackBtnState: each rack's button stands for the rack's first module
   * (activationID), On (StopOverloadingRack) where the rack has overload effects and none is off, else Off.
   */
  private checkOverload(modules: readonly HudModule[]): void {
    for (const m of modules) {
      this.setDamage(m);
      const b = this.overloadButtons.get(m.itemID);
      if (!b) continue;
      b.module = m;
      // UpdateOverloadState: while an overload asked for is pending, the button blinks - BlinkIn from 1.8 to 1 going
      // on, from 0.2 to 1 going off, 0.5 s, round and round - until the server's state says it is done
      const state = slotHeatState(m);
      const pending = state === "Disabled" ? null : m.overloadPending;
      b.img.classList.toggle("ol-pending-on", pending === true);
      b.img.classList.toggle("ol-pending-off", pending === false);
      const hintState = pending == null ? state : pending ? "On" : "Off";
      const hint = hintState === "Disabled" ? "" : this.word(HEAT_LABELS[hintState]) ?? (hintState === "On" ? "Turn off overload" : "Turn on overload");
      const key = `${state}:${m.overloadable ? 5 : 6}`;
      if (b.img.title !== hint) b.img.title = hint;
      if (key === b.state) continue;
      b.state = key;
      b.img.src = TEX.slotOverload(state);
      b.img.style.top = `${m.overloadable ? 5 : 6}px`;
      // A locked strip must still catch the click. Passing it through activates the module.
      b.img.style.pointerEvents = state === "Disabled" ? "none" : "auto";
    }
    for (const [key, family] of [["Hi", "high"], ["Med", "mid"], ["Lo", "low"]] as const) {
      const b = this.rackButtons.get(key);
      if (!b) continue;
      const { activationID, active } = rackHeatControl(modules.filter(m => m.family === family));
      if (b.activationID !== activationID) {
        b.activationID = activationID;
        b.img.style.pointerEvents = activationID === null ? "none" : "auto";
      }
      const hint = active ? this.word(HEAT_LABELS.stopRack) ?? "Stop Overloading Rack" : this.word(HEAT_LABELS.startRack) ?? "Overload Rack";
      if (b.img.title !== hint) b.img.title = hint;
      if (active === b.active) continue;
      b.active = active;
      b.img.src = TEX.overloadBtn(key, active);
    }
  }

  /**
   * shipmodulebutton.py SetDamage and ramps.py DamageStateCont: no damage (under 0.0001) hides it; else
   * slotDamage_<max(1, int(damage x 8))>.png over the whole slot, and at each new damage the sprite blinks twice
   * (BlinkSpriteA(ramp, 1.0, 2000 - 1000 x damage, 2): its alpha 1 -> 0 -> 1 each period, ending at 1).
   */
  private setDamage(m: HudModule): void {
    const d = this.damageStates.get(m.itemID);
    if (!d) return;
    this.setRepair(m, d);
    const damage = m.damage ?? 0;
    if (damage === d.damage) return;
    d.damage = damage;
    if (!(damage >= 0.0001)) {
      d.img.style.display = "none";
      d.img.removeAttribute("title");
      d.img.classList.remove("slot-damage-blink");
      return;
    }
    d.img.src = TEX.slotDamage(Math.max(1, Math.trunc(damage * 8)));
    for (const t of d.turns) t.tex.src = d.img.src;
    d.img.style.display = "";
    d.img.title = this.wordWith?.(HEAT_LABELS.damaged, { preText: "", amount: damage * 100 }) ?? `${(damage * 100).toFixed(1)}% damaged`;
    d.img.classList.remove("slot-damage-blink");
    void d.img.offsetWidth;
    d.img.style.setProperty("--t", `${Math.max(1, 2000 - 1000 * damage)}ms`);
    d.img.classList.add("slot-damage-blink");
  }

  /**
   * SetRepairing and ramps.py AnimateRepair: while a repair runs the glow is white and blinks (BlinkSpriteA 0.9, 2.5 s,
   * no end), and the damage state is drawn through its two half ramps (spriteEffect 64: the texture by halfMask32,
   * the mask turned): hp = (hp - damage x (1 - done)) / hp; the left ramp's mask turned -0.8 pi (2 hp - 1) for hp in
   * [0.5, 1], the right's 0.8 pi (1 - 2 hp) for hp in [0, 0.5] (carbonui's turn is anticlockwise on the screen) - the
   * damage left shown shrinking to nothing. RemoveRepairing (OnModuleRepaired) puts it back.
   */
  private setRepair(m: HudModule, d: SlotDamageState): void {
    const r = m.repair ?? null;
    if (!r) {
      if (d.repair) { d.repair = null; d.ramps.style.display = "none"; d.img.style.visibility = ""; }
      return;
    }
    if (d.repair?.timer !== r) d.repair = { timer: r, share: m.damage ?? d.damage };
    if (!(d.repair.share > 0) || !(r.durationMs > 0)) return;
    const done = Math.max(0, Math.min(1, moduleElapsed(r, Date.now(), this.effectSimNow?.()) / r.durationMs));
    const hp = 1 - d.repair.share * (1 - done);
    const left = -0.8 * (2 * Math.min(1, Math.max(0.5, hp)) - 1) * Math.PI;
    const right = 0.8 * (1 - 2 * Math.max(0, Math.min(0.5, hp))) * Math.PI;
    [left, right].forEach((turn, i) => {
      const t = d.turns[i]!;
      t.mask.style.transform = `rotate(${(-turn).toFixed(4)}rad)`;
      t.tex.style.transform = `rotate(${turn.toFixed(4)}rad)`;
    });
    d.img.style.visibility = "hidden";
    d.ramps.style.display = "";
  }

  private drag: {
    box: HTMLElement; source: HTMLElement; flag: number; rings: HTMLElement[]; start: RackClock; sampled: number;
    finishUnload?: () => void;
  } | null = null;

  private startReorder(box: HTMLElement, source: HTMLElement, flag: number, module: HudModule): void {
    this.endReorder();
    const rings: HTMLElement[] = [];
    const start = { wall: Date.now(), sim: this.effectSimNow?.() };
    this.drag = { box, source, flag, rings, start, finishUnload: rackUnload.start(this.rackShipID, flag, module), sampled: start.wall };
    box.classList.add("dragging");
    for (const { module: other } of this.overloadButtons.values()) {
      const role = groupDragRole(module, other);
      if (role === "source") source.classList.add("link-source");
      if (role !== "target") continue;
      const slot = this.slotElement(other.itemID);
      if (!slot) continue;
      const ring = document.createElement("i");
      ring.className = "legacy-cycle group-highlight";
      ring.setAttribute("aria-hidden", "true");
      slot.appendChild(ring);
      rings.push(ring);
    }
    window.addEventListener("blur", this.endReorder);
  }

  private readonly endReorder = (): void => {
    if (!this.drag) return;
    const { box, source, rings } = this.drag;
    this.drag.finishUnload?.();
    this.drag = null;
    window.removeEventListener("blur", this.endReorder);
    box.classList.remove("dragging");
    box.style.removeProperty("--group-pulse");
    source.classList.remove("link-source");
    for (const ring of rings) ring.remove();
  };

  private bindReorder(box: HTMLElement, slot: HTMLElement, flag: number, module: HudModule | null): void {
    const inventory = (data: DataTransfer) => !slot.classList.contains("drag-only") && this.onDropInventory && data.types.includes(INV_ITEMS_DRAG_TYPE) && data.types.includes(INV_FROM_DRAG_TYPE);
    slot.draggable = !!module && !hudSettingNow("lockModules");
    slot.addEventListener("dragstart", e => {
      if (box !== this.slotsBox || !module || !this.onDropSlot || hudSettingNow("lockModules") || !e.dataTransfer) {
        e.preventDefault();
        return;
      }
      hideLabelShortcutTooltip();
      // Reloads can change the icon without rebuilding the slot.
      const current = this.overloadButtons.get(module.itemID)?.module ?? module;
      startRackDrag(e.dataTransfer, flag, current);
      this.startReorder(box, slot, flag, current);
    });
    slot.addEventListener("dragend", () => {
      if (this.drag?.source === slot) this.endReorder();
    });
    slot.addEventListener("dragover", e => {
      if (e.dataTransfer && inventory(e.dataTransfer)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        slot.classList.add("inventory-over");
        return;
      }
      if (this.drag?.box === box && e.dataTransfer?.types.includes(HUD_SLOT_DRAG_TYPE) && !hudSettingNow("lockModules")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    });
    slot.addEventListener("dragleave", () => slot.classList.remove("inventory-over"));
    slot.addEventListener("drop", e => {
      if (box !== this.slotsBox) return;
      const drag = this.drag;
      this.endReorder();
      slot.classList.remove("inventory-over");
      const data = e.dataTransfer;
      if (data && inventory(data)) {
        e.preventDefault();
        e.stopPropagation();
        hideLabelShortcutTooltip();
        const drop = rackInventoryDrop(data.getData(INV_ITEMS_DRAG_TYPE), data.getData(INV_FROM_DRAG_TYPE));
        if (drop) this.onDropInventory?.(flag, module?.itemID ?? null, drop, e.shiftKey);
        return;
      }
      const from = Number(e.dataTransfer?.getData(HUD_SLOT_DRAG_TYPE));
      if (drag?.box !== box || from !== drag.flag || flag === from || hudSettingNow("lockModules")) return;
      e.preventDefault();
      e.stopPropagation();
      this.onDropSlot?.(flag, from, e.shiftKey);
    });
  }

  private buildSlots(counts: RackCounts, modules: readonly HudModule[] = [], onModule?: (m: HudModule, ctrlRepeat?: boolean) => void): void {
    this.shortcutSizes.disconnect();
    const box = div(this.root, SLOTS_CONTAINER_LEFT - 8, mid(SHIP_UI_HEIGHT, SLOTS_CONTAINER_HEIGHT) + SLOTS_CONTAINER_TOP,
      LEGACY_RACK_WIDTH, SLOTS_CONTAINER_HEIGHT, "slotsContainer");
    this.slotsBox = box;
    this.showRack(box);
    box.dataset.uiPointer = HUD_POINTERS.slots;
    this.groupAll.el.dataset.uiPointer = HUD_POINTERS.group;
    box.append(this.groupAll.el);
    const fitted = legacySlots(modules, counts, this.slotOrder, hudSettingNow("showPassiveModules"), !onModule || hudSettingNow("showEmptySlots"));
    // InitSlots: xstep = int(ICONSIZE * 1.6), ystep = int(ICONSIZE * 1.4), grid [[1, 0], [1.5, 1], [1, 2]]
    const xstep = SLOT_STEP_X, ystep = Math.trunc(32 * 1.4);
    const grid = [[1.0, 0.0], [1.5, 1.0], [1.0, 2.0]] as const;
    const hints = ["Empty high power slot", "Empty medium power slot", "Empty low power slot"];
    // Later children are drawn on top in the DOM; in the client the overload buttons come after the slots, so under them.
    for (const [i, key] of (["Hi", "Med", "Lo"] as const).entries()) {
      const [x, y] = ([[13, 52], [20, 66], [13, 80]] as const)[i]!;
      const b = sprite(box, TEX.overloadBtn(key), x, y, 20, 20, `overloadBtn${key}`);
      b.className = "legacy-hit rack-overload";
      b.title = "Overload rack";
      b.style.pointerEvents = "none";
      b.addEventListener("mouseenter", () => { void playUiEvent("ui_button_soft1_play"); });
      const rack = { img: b, activationID: null as number | null, active: false };
      this.rackButtons.set(key, rack);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!this.toggleRackOverload(key)) this.onRackDisabled();
      });
    }
    for (let r = 0; r < 3; r++) {
      const [x, y] = grid[r]!;
      for (let i = 0; i < 8; i++) {
        const { module, visible, flag, family } = fitted[r * 8 + i]!;
        const slot = div(box, Math.trunc((x + i) * xstep - 40), Math.trunc(ystep * y), 64, 64, `inFlight${["High", "Medium", "Low"][r]}Slot${i + 1}`);
        slot.className = visible ? "legacy-hit module-slot" : "legacy-hit module-slot drag-only";
        if (!module) slot.classList.add("empty-slot");
        slot.dataset.flag = String(flag);
        const pointer = modulePointerName(flag);
        if (pointer) slot.dataset.uiPointer = pointer;
        if (visible && !module) slot.title = hints[["high", "mid", "low"].indexOf(family)]!;
        this.bindReorder(box, slot, flag, module);
        sprite(slot, TEX.slotMain, 0, 0, 64, 64, "mainshape");
        const ol = sprite(slot, TEX.slotOverload("Disabled"), 16, 6, 32, 16, "overloadBtn");
        const hint = document.createElement("div");
        hint.className = "label";
        hint.dataset.rackCommand = rackCommand(r * 8 + i);
        hint.textContent = shortcutOf(hint.dataset.rackCommand) || "_";
        hint.style.color = "rgba(255,255,255,0.25)";
        hint.style.textShadow = "none"; // shadowOffset (0, 0)
        place(hint, 32, 30);
        slot.appendChild(hint);
        if (!module) this.shortcutSizes.observe(hint);
        if (module) {
          slot.setAttribute("aria-label", module.name ?? hint.textContent);
          hint.hidden = true;
          const dial = document.createElement("i");
          dial.className = "legacy-reactivation";
          dial.setAttribute("aria-hidden", "true");
          dial.hidden = true;
          slot.appendChild(dial);
          const button = document.createElement("img");
          button.draggable = false;
          button.src = module.icon;
          button.alt = "";
          place(button, 8, 8, 48, 48);
          button.style.opacity = module.online ? "1" : "0.25";
          slot.appendChild(button);
          button.className = "module-icon";
          const qty = div(slot, 26, 35, 24, 10, "quantityParent");
          qty.className = "slot-readout";
          this.slotIcons.set(module.itemID, { icon: button, qty, dial });
          // slotGlow.png tinted GLOWCOLOR, as a mask over the colour
          const glow = document.createElement("div");
          place(glow, 0, 0, 64, 64);
          glow.className = "slot-glow";
          glow.style.setProperty("--glow", `url("${TEX.slotGlow}")`);
          slot.appendChild(glow);
          glow.style.display = "none";
          this.glows.set(module.itemID, glow);
          const sweep = document.createElement("div");
          sweep.className = "slot-sweep legacy-cycle";
          sweep.style.display = "none";
          slot.appendChild(sweep);
          this.sweeps.set(module.itemID, sweep);
          if ((module.groupSize ?? 1) > 1) {
            const badge = div(slot, 14, 35, 12, 10, "weaponGroupSize");
            badge.textContent = String(module.groupSize);
            badge.className = "slot-readout bank-size";
          }
          // its overload button (ToggleOverload), above the slot's own click
          const entry = { img: ol, module, state: "" };
          this.moduleTip(slot, () => entry.module);
          // ShipModuleButton.OnClick is the pointer path. F-keys enter Click directly.
          slot.addEventListener("mousedown", () => {
            slot.classList.toggle("activating", this.activations.pending(entry.module.itemID));
          });
          slot.addEventListener("mouseover", e => {
            // The module and its heat strip each receive one hover on entry.
            if (!this.drag && !e.buttons) void playUiEvent("ui_button_soft1_play");
          });
          slot.addEventListener("click", e => {
            e.stopPropagation();
            const m = entry.module;
            if (this.drag || box !== this.slotsBox || rackStopping(m, { wall: Date.now(), sim: this.effectSimNow?.() })) return;
            void playUiEvent("ui_button_soft4_play");
            if (e.shiftKey) { this.toggleModuleOverload(m.itemID); return; }
            if (!this.refuseIfUnavailable(m.itemID)) onModule?.(m, e.ctrlKey);
          });
          slot.addEventListener("mouseenter", e => {
            this.hoveredSlot = slot;
            slot.classList.toggle("shift-heat", e.shiftKey);
            this.updateSafetyGlow(slot, entry.module);
            this.onModuleHover?.(entry.module);
          });
          slot.addEventListener("mouseleave", () => {
            this.hoveredSlot = null;
            slot.classList.remove("shift-heat");
            delete slot.dataset.safety;
            slot.style.removeProperty("--risk");
            this.onModuleHover?.(null);
          });
          slot.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.onModuleMenu?.(entry.module, e.clientX, e.clientY);
          });
          this.overloadButtons.set(module.itemID, entry);
          ol.style.zIndex = "2";
          ol.addEventListener("click", (e) => {
            e.stopPropagation();
            this.toggleModuleOverload(entry.module.itemID);
          });
          // its damage state (SetDamage: made at the first damage, under the overload button)
          const damage = sprite(slot, TEX.slotDamage(1), 0, 0, 64, 64, "damageState");
          damage.style.display = "none";
          damage.style.zIndex = "1";
          // its two half ramps (leftRampCont / rightRampCont: each half of the slot, clipped, the whole texture in it)
          const ramps = div(slot, 0, 0, 64, 64, "damageRamps");
          ramps.style.zIndex = "1";
          ramps.style.display = "none";
          const turns = [0, 32].map((x) => {
            const half = div(ramps, x, 0, 32, 64, x === 0 ? "leftRampCont" : "rightRampCont");
            half.style.overflow = "hidden";
            const mask = div(half, -x, 0, 64, 64, "ramp");
            mask.style.setProperty("-webkit-mask", `url("${TEX.halfMask}") 0 0 / 64px 64px no-repeat`);
            mask.style.setProperty("mask", `url("${TEX.halfMask}") 0 0 / 64px 64px no-repeat`);
            const tex = sprite(mask, TEX.slotDamage(1), 0, 0, 64, 64, "rampTexture");
            return { mask, tex };
          });
          this.damageStates.set(module.itemID, { img: damage, damage: 0, ramps, turns, repair: null });
          continue;
        }
        if (!visible) continue;
        const icon = sprite(slot, TEX.emptySlotIcon[["high", "mid", "low"].indexOf(family)]!, mid(64, 24), 13, 24, 24, "emptySlotIcon");
        icon.style.opacity = "0.25";
      }
    }
  }
}

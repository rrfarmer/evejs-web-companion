import { retimeTargetLockStart } from "./targetLock.ts";
import type { TargetWeapon } from "./targetWeapons.ts";
import { playUiEvent } from "./uiAudio.ts";
import { cancelGenericHint, scheduleGenericHint } from "./labelShortcutTooltip.ts";
import type { MiningSurveyProgress } from "../store/types.ts";
import { hudSettingNow } from "../store/hudSettings.ts";
import { ContextMenu } from "./contextMenu.ts";
import { holdToOpen } from "./radialMenu.ts";
import { TargetCardDrag, TargetListAnchor } from "./targetListAnchor.ts";
import { ASSIGNED_HEIGHT, MAX_TARGET_WIDTH, layoutTargetList, reorderTarget, targetBarOrigin, targetCorner, targetGridSize,
  type CompactTargets, type TargetBarAnchor, type TargetGrid } from "./targetBarLayout.ts";
export { arrangeTargetRows, targetBarOrigin, type TargetBarAnchor } from "./targetBarLayout.ts";

// The target bar: the retail client's locked targets, ported from its own Python and drawn with its own textures
// (served by the BFF at /client-res). Sizes are the client's pixels at its default UI scale of 1.0.
//
// What comes from where (eve/client/script/):
//   parklife/targetMgr.py   The origin defaults to Selected Item. Its saved position determines which corner
//                           the list grows from. TargetListAnchor handles dragging and the menu. targetBarLayout
//                           places each card in the first available row or column, with shared padding on each
//                           line. Normal cards are 110 px wide and Combat View uses 160 px.
//                           tallest target (at least MIN_TARGET_HEIHT 170) plus TARGET_PADDING 10 (AdjustRowSize).
//   ui/inflight/bracketsAndTargets/targetInBar.py
//                           TargetInBar: the 100 px barAndImageCont with the 94 px icon container, the 50 px type
//                           icon modulated by shipMask.png, the health bars, outerCircle.png (white 0.5 active, 0.25
//                           not), the container's opacity (1.0 active, 0.8 not), the hover underlay; the labels
//                           (EveLabelSmall, centred, the name broken at the last space that fits, the ship type for
//                           a player's ship, the distance as FmtDist gives it); a click selects and makes it active.
//                           TargetHealthBars: per layer a left and a right half modulated by gaugeColor.png, turned
//                           as SetDamage turns them, a change run linearly over max(0.1, 0.4 * |change|) s;
//                           targetBackground(NoShield).png under them; damage read every 750-1000 ms.
//   ui/inflight/bracketsAndTargets/activeTargetIndicator.py
//                           ActiveTargetIndicator: spinCorners.png turning once in 3.5 s and pulsing 0.2-0.5 over 3 s,
//                           selectedTargetedItem.png at 0.15. TargetedIndicator's targeting parts (the in-space
//                           bracket's, not the bar's: a target being locked is not in the bar): spinCorners.png
//                           shrinking from 120 to 0 px every 0.33 s, timerLeft/Right.png counting the lock down, the
//                           seconds left, then "Locked" blinking (inSpaceBracket.CountDown).
//
// Rotation sign, as in shipHud.ts: the client's sprite and secondary-texture rotations turn counter-clockwise on
// screen, CSS and canvas clockwise. In carbonui the first child is drawn on top; the DOM order here is reversed.

const res = (path: string): string => `/client-res/${path.replace(/^res:\//i, "").toLowerCase()}`;
const T = "res:/UI/Texture/classes/Target/";
const TEX = {
  underlay: res(`${T}targetUnderlay.png`),
  outerCircle: res(`${T}outerCircle.png`),
  shipMask: res(`${T}shipMask.png`),
  gaugeColor: res(`${T}gaugeColor.png`),
  background: res(`${T}targetBackground.png`),
  backgroundNoShield: res(`${T}targetBackgroundNoShield.png`),
  bars: [
    [res(`${T}shieldLeft.png`), res(`${T}shieldRight.png`)],
    [res(`${T}armorLeft.png`), res(`${T}armorRight.png`)],
    [res(`${T}hullLeft.png`), res(`${T}hullRight.png`)],
  ] as const,
  spinCorners: res(`${T}spinCorners.png`),
  selectedTargeted: res(`${T}selectedTargetedItem.png`),
  timerLeft: res(`${T}timerLeft.png`),
  timerRight: res(`${T}timerRight.png`),
};
/** A type's picture from the client's own files (src/server.js /client-res/type-picture). */
const typeIcon = (typeID: number): string => `/client-res/type-picture/${typeID}/64.png`;

const TARGET_HEIGHT = 150; // OnTargetAdded: height=150 (the target sizes itself to its content: ContainerAutoSize)
// targetInBar.py
const ICON_SIZE = 94;
const MASK_SIZE = 50;
const BAR_HEIGHT = 100;
const LINE_HEIGHT = 12; // EveLabelSmall: 10 px
// TargetInBar's labelContainer lines (gridcheck on a locked Veldspar in 3698585: EveLabelSmall 12 px, each 16 high, the
// name at 100 and the distance at 116, the assigned row at 132)
const LABEL_LINE = 16;
const HEALTH_READ_MS = [750, 1000] as const;
const MINING_DEPARTURE_MS = 1750;
const MINING_REMOVAL_GRACE_MS = 5000;

const FONT = `"EVE Sans Neue Expanded", "EveSansNeue-Expanded", "Eve Sans Neue", "Barlow Semi Condensed", "Segoe UI", sans-serif`;

// ── formatting ──────────────────────────────────────────────────────────────────────────────────────────

const AU = 149_597_870_700;
const grouped = (n: number, decimals?: number): string =>
  n.toLocaleString("en-US", decimals === undefined ? { maximumFractionDigits: 0 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** carbon/common/script/util/format.py FmtDist: metres under 10 km, km under 10^10 m, else AU to two places. */
export function fmtDist(dist: number, maxDecimals = 2): string {
  dist = Math.max(0, dist);
  if (dist < 10000) {
    if (dist === 0 || dist >= 1) return `${grouped(Math.round(dist))} m`;
    return `${grouped(dist, maxDecimals)} m`;
  }
  if (dist < 10_000_000_000) return `${grouped(Math.round(dist / 1000))} km`;
  return `${grouped(Math.round((dist / AU) * 10 ** maxDecimals) / 10 ** maxDecimals, maxDecimals)} AU`;
}

// ── textures ────────────────────────────────────────────────────────────────────────────────────────────

const images = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string): Promise<HTMLImageElement> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`texture ${url}`));
      img.src = url;
    });
    images.set(url, p);
  }
  return p;
}
const DPR = (): number => Math.max(1, Math.min(3, globalThis.devicePixelRatio || 1));
const pixelCache = new Map<string, ImageData>();
function texturePixels(url: string, img: CanvasImageSource, w: number, h: number): ImageData {
  const key = `${url}@${w}x${h}`;
  let d = pixelCache.get(key);
  if (!d) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    d = ctx.getImageData(0, 0, w, h);
    pixelCache.set(key, d);
  }
  return d;
}

/**
 * A sprite drawn TR2_SFX_MODULATE: its texture times a secondary texture turned by `rotation` (the client's sign)
 * about the centre, times its colour's alpha.
 */
function modulate(ctx: CanvasRenderingContext2D, url: string, primary: HTMLImageElement, secondary: HTMLImageElement, rotation: number): void {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "copy";
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-rotation);
  ctx.drawImage(secondary, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const out = ctx.getImageData(0, 0, w, h);
  const o = out.data, t = texturePixels(url, primary, w, h).data;
  for (let i = 0; i < o.length; i += 4) {
    o[i] = (o[i]! * t[i]!) / 255; o[i + 1] = (o[i + 1]! * t[i + 1]!) / 255; o[i + 2] = (o[i + 2]! * t[i + 2]!) / 255;
    o[i + 3] = (o[i + 3]! * t[i + 3]!) / 255;
  }
  ctx.putImageData(out, 0, 0);
}

function place(e: HTMLElement, left: number, top: number, w?: number, h?: number): void {
  e.style.position = "absolute";
  e.style.left = `${left}px`;
  e.style.top = `${top}px`;
  if (w !== undefined) e.style.width = `${w}px`;
  if (h !== undefined) e.style.height = `${h}px`;
}
function div(parent: HTMLElement, left: number, top: number, w: number, h: number, cls?: string): HTMLDivElement {
  const d = document.createElement("div");
  place(d, left, top, w, h);
  if (cls) d.className = cls;
  parent.appendChild(d);
  return d;
}
function sprite(parent: HTMLElement, url: string, left: number, top: number, w: number, h: number, opacity = 1, cls?: string): HTMLImageElement {
  const img = document.createElement("img");
  img.src = url; img.alt = ""; img.draggable = false;
  place(img, left, top, w, h);
  // (its own size, not the page's img max-width: 100% - the outer circle is wider than the icon box it sits in)
  img.style.maxWidth = "none";
  if (opacity !== 1) img.style.opacity = String(opacity);
  if (cls) img.className = cls;
  parent.appendChild(img);
  return img;
}
function canvas(parent: HTMLElement, left: number, top: number, w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  const dpr = DPR();
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  place(c, left, top, w, h);
  parent.appendChild(c);
  return c.getContext("2d")!;
}
const mid = (parent: number, size: number): number => Math.floor((parent - size) / 2);

const STYLE_ID = "target-bar-style";
const CSS = `
.target-bar { position: absolute; inset: 0; pointer-events: none; user-select: none; -webkit-user-select: none; }
.target-bar img, .target-bar canvas { display: block; }
.target-bar :is(.tb-target, .tb-target-depleted) { position: absolute; width: ${MAX_TARGET_WIDTH}px; }
.target-bar .tb-bar { pointer-events: auto; touch-action: none; }
.target-bar .tb-origin { position: absolute; box-sizing: border-box; width: 16px; height: 16px; min-width: 0; min-height: 0; padding: 0; margin: 0;
  border: 0; appearance: none; color: #fff; background: transparent url("/client-res/ui/texture/icons/38_16_72.png") center / 16px 16px no-repeat;
  pointer-events: auto; opacity: .75; touch-action: none; z-index: 2; }
.target-bar .tb-origin.dragging { opacity: 1; cursor: none; }
.target-bar .tb-origin::before, .target-bar .tb-origin::after { content: ""; position: absolute; background: currentColor; }
.target-bar .tb-origin::before { left: 15px; top: 7px; width: 4px; height: 1px; }
.target-bar .tb-origin::after { left: 7px; top: 15px; width: 1px; height: 4px; }
.target-bar .tb-origin.to-left::before { left: -4px; }
.target-bar .tb-origin.to-top::after { top: -4px; }
.target-bar .tb-target.tb-moving { opacity: .3; }
.target-bar .tb-insert { position: absolute; background: rgba(255,255,255,.5); pointer-events: none; z-index: 1; }
.target-bar .tb-insert.full { background: rgba(255,128,0,.5); }
.target-bar .tb-target .tb-weapon { pointer-events: auto; }
.target-bar .tb-target .tb-weapon.tb-linked { filter: brightness(1.5); }
.target-bar .tb-fighter { min-height: 0; min-width: 0; border: none; padding: 0; background: transparent; color: #fff; }
.target-bar .tb-fighter img { width: 100%; height: 100%; pointer-events: none; }
.target-bar .tb-fighter::after { content: attr(data-squadron); position: absolute; top: -1px; left: -2px; padding: 0 3px; background: #152734ee; font: bold 11px/14px ${FONT}; }
.target-bar .tb-fighter:disabled { opacity: .5; }
.target-bar .tb-fighter:enabled:hover, .target-bar .tb-fighter:focus-visible { outline: 1px solid #99dcec; }
.target-bar .tb-target-depleted .tb-bar { pointer-events: none; }
.target-bar .tb-mining { pointer-events: none; text-align: center; font: 10px/14px ${FONT}; color: #e9f8ff; }
.target-bar .tb-ecm > img { display: block; width: 100%; height: 100%; opacity: 0.3; pointer-events: none; }
.target-bar .tb-ecm.tb-jamming > img, .target-bar .tb-ecm:is(:hover, .tb-linked) > img { opacity: 1; }
.target-bar .tb-jamming::after {
  content: ""; position: absolute; inset: 0; border-radius: 50%; pointer-events: none;
  background: conic-gradient(#e3f9ff var(--remaining), transparent 0);
  mask: radial-gradient(closest-side, transparent 81%, #000 86% 96%, transparent);
}
.target-bar .tb-hilite { display: none; }
.target-bar .tb-bar:is(:hover, .hovered, :focus-visible) .tb-hilite { display: block; }
.target-bar .tb-bar:focus-visible { outline: 1px solid #99dcec; outline-offset: 1px; }
.target-bar .tb-fleet-tag { position: absolute; left: calc(50% + 15px); bottom: 8px; transform: translateX(-50%);
  color: rgba(255,255,255,.75); font: bold 13px/16px ${FONT}; text-shadow: 1px 1px 0 #000; pointer-events: none; }
.target-bar .tb-icon { -webkit-mask: url("${TEX.shipMask}") center / 100% 100% no-repeat; mask: url("${TEX.shipMask}") center / 100% 100% no-repeat; }
.target-bar .tb-label { position: absolute; left: 0; width: ${MAX_TARGET_WIDTH}px; height: ${LABEL_LINE}px; line-height: ${LABEL_LINE}px;
  font-size: 12px; font-family: ${FONT}; color: rgba(255,255,255,0.75); text-align: center; white-space: nowrap; overflow: hidden;
  text-shadow: 1px 1px 0 rgba(0,0,0,0.6); }
.target-bar .tb-label.fade { text-align: left; -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 10px), transparent 100%);
  mask-image: linear-gradient(to right, #000 calc(100% - 10px), transparent 100%); }
.target-bar .tb-packed .tb-bar { height: var(--tb-body) !important; background: rgba(7,14,20,.42); }
.target-bar .tb-packed .tb-bar:is(:hover, .hovered, :focus-visible) { background: rgba(27,48,60,.7); }
.target-bar .tb-packed .tb-icons { transform-origin: top center; scale: var(--tb-scale); }
.target-bar .tb-packed .tb-labels { top: calc(var(--tb-body) - 28px) !important; height: 28px !important; }
.target-bar .tb-packed .tb-label:not(:last-child) { display: none !important; }
.target-bar .tb-packed .tb-labels::before, .target-bar .tb-packed .tb-label:last-child {
  display: block; position: static !important; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  width: 100% !important; height: 14px !important; color: #ecf5fc; text-align: center; font: 12px/14px ${FONT}; text-shadow: 1px 1px 1px #000; }
.target-bar .tb-packed .tb-labels::before { content: attr(data-name); }
.target-bar .tb-packed .tb-assigned { top: var(--tb-body) !important; transform-origin: top center; scale: var(--tb-weapon); }
.target-bar .tb-inline .tb-icons { left: 2px !important; top: 50% !important; translate: 0 -50%; transform-origin: center left; }
.target-bar .tb-inline .tb-labels { left: var(--tb-text) !important; width: calc(100% - var(--tb-text) - 2px) !important; top: calc(var(--tb-body) / 2 - 14px) !important; }
.target-bar .tb-inline .tb-labels::before, .target-bar .tb-inline .tb-label:last-child { text-align: left; }
.target-bar .tb-inline .tb-bar[aria-pressed="true"] { box-shadow: inset 2px 0 #b5e5ff; background-color: rgba(30,58,76,.8); }
.target-bar .tb-strip .tb-labels { top: 0 !important; height: var(--tb-body) !important; display: flex; align-items: center; gap: 3px;
  box-sizing: border-box; padding-right: 7px; }
.target-bar .tb-strip .tb-labels::before, .target-bar .tb-strip .tb-label:last-child {
  height: 100% !important; font-size: 11px; line-height: var(--tb-body); }
.target-bar .tb-strip .tb-label:last-child { flex: none; width: auto !important; max-width: 53%; }
@keyframes tb-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes tb-pulse { 0%, 100% { opacity: 0.2; } 50% { opacity: 0.5; } }
.target-bar .tb-spin { animation: tb-spin 3.5s linear infinite, tb-pulse 3s cubic-bezier(0.3333, 0, 0.6667, 1) infinite; }
/* TargetedIndicator's targeting parts, for the in-space bracket */
@keyframes tb-lock-shrink { from { width: 120px; height: 120px; opacity: 0.1; } to { width: 0; height: 0; opacity: 1; } }
.tb-locking { position: absolute; left: calc(50% - ${ICON_SIZE / 2}px); top: calc(50% - ${ICON_SIZE / 2}px); width: ${ICON_SIZE}px; height: ${ICON_SIZE}px; pointer-events: none; }
.tb-locking img, .tb-locking canvas { display: block; }
.tb-locking .tb-arrows { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%) rotate(-45deg);
  animation: tb-lock-shrink 0.33s linear infinite; }
.tb-locking .tb-lock-text { position: absolute; left: -20px; top: 64px; width: ${ICON_SIZE + 40}px; text-align: center; white-space: nowrap;
  font-size: 10px; line-height: ${LINE_HEIGHT}px; font-family: ${FONT}; color: rgba(255,255,255,0.75); text-shadow: 1px 1px 0 rgba(0,0,0,0.6); }
@keyframes tb-blink { 0%, 49% { opacity: 0; } 50%, 100% { opacity: 1; } }
.tb-locking.locked .tb-lock-text { animation: tb-blink 0.1s linear infinite; }
.tb-locking.locked .tb-timer { animation: tb-blink 0.1s linear infinite; }
`;
function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string): number {
  measureCtx ??= document.createElement("canvas").getContext("2d")!;
  measureCtx.font = `12px ${FONT}`;
  return measureCtx.measureText(text).width;
}

// ── one target ──────────────────────────────────────────────────────────────────────────────────────────

export interface TargetBarEntry {
  itemID: number;
  typeID: number | null;
  name: string | null;
  /** The ship type's name, shown for a player's ship (SetTargetLabel). */
  typeName?: string | null;
  /** SetStandingIcon: the state flag's markup (overview.flagMarkup), at the icon's bottom centre. */
  flagHtml?: string | null;
  fleetTag?: string;
  hovered?: boolean;
  /** SetBracketIcon (an NPC entity): its bracket texture and GetIconColor, at the icon's bottom centre. */
  bracket?: { readonly url: string; readonly colour: string } | null;
  /** Surface distance in metres. */
  distance: number;
  shieldRatio: number | null;
  armorRatio: number | null;
  hullRatio: number | null;
  /** Being locked: not in the bar yet; its in-space indicator is lockingIndicator(itemID). */
  locking: boolean;
  active: boolean;
  /** How long the lock takes (bracket.GetScanSpeed), for the countdown; without it only the arrows show. */
  lockTimeMs?: number | null;
  /** When locking began on the view's simulation clock. */
  lockStartedAt?: number | null;
  mining?: MiningTargetReading;
  /**
   * TargetInBar.has_damage_bar false - an asteroid (category 25), a fighter (87), a harvestable cloud (group 711), an
   * orbital target (1198) or a mineable type: no TargetHealthBars (their background with them).
   */
  noDamageBar?: boolean;
  /** TargetInBar.activeModules: the modules running on it, each shown by its icon in the assigned box. */
  weapons?: readonly TargetWeapon[];
  /** TargetInBar.UpdateDrones: one's drones busy with this target (fighting, repairing, mining, salvaging) - an icon
   *  among the weapons, its hint UI/Inflight/Target/DroneHintLabel of a DroneHintLine per drone type; null for none. */
  drones?: { readonly hint: string } | null;
}

export interface MiningTargetReading extends MiningSurveyProgress {
  readonly remainingQuantity: number;
}

/** Positions on the quantity track. A positive change gets at least two percent of the track. */
export function miningGaugeSegments(reading: MiningTargetReading, flash: boolean) {
  const { originalQuantity, remainingQuantity, extraction } = reading;
  const remaining = originalQuantity > 0 ? Math.min(1, remainingQuantity / originalQuantity) : 0;
  let start = remaining;
  const segments: { kind: "yield" | "residue" | "critical"; left: number; width: number }[] = [];
  if (flash && extraction && originalQuantity > 0) {
    const parts = [
      ["yield", extraction.yieldQuantity],
      ["residue", extraction.residueQuantity],
      ["critical", extraction.criticalQuantity],
    ] as const;
    for (const [kind, quantity] of parts) {
      if (quantity <= 0 || start >= 1) continue;
      const end = Math.min(1, start + Math.max(0.02, quantity / originalQuantity));
      segments.push({ kind, left: start, width: end - start });
      start = end;
    }
  }
  return { remaining, segments };
}

interface Half { ctx: CanvasRenderingContext2D; url: string; img: HTMLImageElement | null; drawn: number }
interface Layer { box: HTMLDivElement; left: Half; right: Half; shown: number | null; from: number; to: number; start: number; duration: number }

class TargetInBar {
  readonly itemID: number;
  readonly root: HTMLDivElement;
  private readonly owner: TargetBar;
  readonly bar: HTMLDivElement;
  private readonly iconContainer: HTMLDivElement;
  private readonly circle: HTMLImageElement;
  private readonly indicator: HTMLDivElement;
  private readonly background: HTMLImageElement;
  private readonly icon: HTMLImageElement;
  private readonly layers: Layer[] = [];
  private readonly labels: HTMLDivElement[] = [];
  private readonly labelBox: HTMLDivElement;
  private miningReading: MiningTargetReading | undefined;
  private health!: HTMLDivElement;
  private hintRatios: (number | null)[] = [1, 1, 1];
  private miningGauge: {
    root: HTMLDivElement;
    arcs: { asteroid: SVGPathElement; yieldArc: SVGPathElement; waste: SVGPathElement; crit: SVGPathElement };
    critIcon: HTMLSpanElement;
    resetTimer: ReturnType<typeof setTimeout> | null;
  } | undefined;
  private readonly assigned: HTMLDivElement;
  private weaponsKey = "";
  private assignedHeight = ASSIGNED_HEIGHT;
  private name: string | null = null;
  private typeName: string | null = null;
  private badges: HTMLDivElement | null = null;
  private badgeKey = "";
  private typeID: number | null = null;
  private active: boolean | null = null;
  private lastDistance: number | null = null;
  private nextRead = 0;
  height = TARGET_HEIGHT;
  private width = MAX_TARGET_WIDTH;

  constructor(itemID: number, owner: TargetBar) {
    this.itemID = itemID;
    this.owner = owner;
    this.root = document.createElement("div");
    this.root.className = "tb-target";
    this.root.dataset.itemId = String(itemID);
    // barAndImageCont: TOTOP, 100 px
    this.bar = div(this.root, 0, 0, MAX_TARGET_WIDTH, BAR_HEIGHT, "tb-bar");
    // iconPar: 94 px, CENTERTOP
    this.iconContainer = div(this.bar, mid(MAX_TARGET_WIDTH, ICON_SIZE), 0, ICON_SIZE, ICON_SIZE, "tb-icons");
    const ic = this.iconContainer;
    // bottom first: hilite, active indicator, circle, health bars, icon
    sprite(ic, TEX.underlay, -3, -3, 100, 100, 0.05, "tb-hilite");
    this.indicator = div(ic, mid(ICON_SIZE, 120), mid(ICON_SIZE, 120), 120, 120, "tb-active");
    sprite(this.indicator, TEX.selectedTargeted, mid(120, 80), mid(120, 80), 80, 80, 0.15);
    sprite(this.indicator, TEX.spinCorners, 0, 0, 120, 120, 0.2, "tb-spin");
    this.circle = sprite(ic, TEX.outerCircle, mid(ICON_SIZE, ICON_SIZE + 2), mid(ICON_SIZE, ICON_SIZE + 2), ICON_SIZE + 2, ICON_SIZE + 2, 0.5);
    const health = div(ic, 0, 0, ICON_SIZE, ICON_SIZE, "tb-health");
    this.health = health;
    this.background = sprite(health, TEX.background, 0, 0, ICON_SIZE, ICON_SIZE);
    // hull, armour, shield: the client adds shield first, so it is on top; within a layer the right half is on top
    for (const i of [2, 1, 0]) {
      const box = div(health, 0, 0, ICON_SIZE, ICON_SIZE);
      const half = (url: string): Half => {
        const h: Half = { ctx: canvas(box, 0, 0, ICON_SIZE, ICON_SIZE), url, img: null, drawn: NaN };
        void loadImage(url).then((img) => { h.img = img; h.drawn = NaN; this.drawHealth(); }).catch(() => {});
        return h;
      };
      const left = half(TEX.bars[i]![0]);
      const right = half(TEX.bars[i]![1]);
      this.layers[i] = { box, left, right, shown: null, from: 1, to: 1, start: 0, duration: 0 };
    }
    this.icon = sprite(ic, "", mid(ICON_SIZE, MASK_SIZE), mid(ICON_SIZE, MASK_SIZE), MASK_SIZE, MASK_SIZE, 1, "tb-icon");
    this.icon.style.visibility = "hidden";
    this.icon.onload = () => { this.icon.style.visibility = ""; };
    this.icon.onerror = () => { this.icon.style.visibility = "hidden"; };
    // The labels sit below the ring, followed by the assigned module, drone and fighter icons.
    this.labelBox = div(this.root, 0, BAR_HEIGHT, MAX_TARGET_WIDTH, 0, "tb-labels");
    for (let i = 0; i < 4; i++) {
      const l = div(this.labelBox, 0, 0, MAX_TARGET_WIDTH, LABEL_LINE, "tb-label");
      this.labels.push(l);
    }
    // assignedPar / assigned: the Weapon icons (weaponIcons.Weapon), laid out by ArrangeWeapons
    this.assigned = div(this.root, 0, BAR_HEIGHT, MAX_TARGET_WIDTH, ASSIGNED_HEIGHT, "tb-assigned");
    this.assigned.addEventListener("click", (e) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>("[data-module]");
      if (w) {
        e.stopPropagation();
        if (w.dataset.module !== "drones") this.owner.onWeaponClick?.(Number(w.dataset.module));
      }
    });
    this.bar.addEventListener("click", (e) => { e.stopPropagation(); this.owner.onSelect(this.itemID); });
    // OnTargetMouseHover (every HOVERTIME 250 ms while the mouse is on barAndImageCont): from the icon container's centre,
    // more than 55 px below it no hint; outside the ring (28 - 42 px) no hint; between 45 and 135 degrees (the ring's
    // gap at the bottom) the hint left as it is; else SetHintText - each layer's remaining share, floor(100 x),
    // UI/Inflight/Target/Gauge{Shield,Armor,Structure}Remaining, one a line. None with no health bars.
    this.bar.addEventListener("mousemove", (e) => {
      const text = this.root.classList.contains("tb-packed") ? [this.name, this.typeName].filter(Boolean).join("\n") : "";
      if (this.health.hidden) { this.setHint(text); return; }
      const r = this.iconContainer.getBoundingClientRect();
      const scale = r.width / ICON_SIZE || 1;
      const x = (e.clientX - r.left - r.width / 2) / scale, y = (e.clientY - r.top - r.height / 2) / scale;
      if (y > 55) { this.setHint(text); return; }
      const length2 = x * x + y * y;
      if (length2 < 28 * 28 || length2 > 42 * 42) { this.setHint(text); return; }
      let degrees = Math.atan2(y, x) * 180 / Math.PI;
      if (degrees < 0) degrees += 360;
      if (degrees > 45 && degrees < 135) return;
      const lines: string[] = [];
      (["Shield", "Armor", "Structure"] as const).forEach((layer, i) => {
        const v = this.hintRatios[i];
        if (v === null || v === undefined) return;
        const percentage = Math.floor(100 * v);
        lines.push(this.owner.word?.(`UI/Inflight/Target/Gauge${layer}Remaining`, { percentage }) ?? `${percentage}% ${layer.toLowerCase()} remaining`);
      });
      this.setHint(lines.join(String.fromCharCode(10)));
    });
    this.bar.tabIndex = 0;
    this.bar.setAttribute("role", "button");
    this.bar.setAttribute("aria-haspopup", "menu");
    this.bar.addEventListener("mouseenter", () => this.owner.hoverCard(this.itemID, true));
    this.bar.addEventListener("mouseleave", () => {
      this.setHint("");
      this.owner.hoverCard(this.itemID, false);
    });
    this.bar.addEventListener("keydown", e => {
      const menu = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
      if (!menu && (e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || (e.key !== "Enter" && e.key !== " "))) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (!menu) { this.owner.onSelect(this.itemID); return; }
      const box = this.bar.getBoundingClientRect();
      this.owner.openMenu(this.itemID, box.left, box.bottom);
    });
  }

  /**
   * barAndImageCont.SetHint: the hint the generic tooltip shows for the bar, set as the mouse moves over it - a new text
   * shown after the hint delay (or its renew time), none closing it.
   */
  private hintText = "";
  private setHint(text: string): void {
    if (text === this.hintText) return;
    this.hintText = text;
    if (!text) { cancelGenericHint(); return; }
    const esc = text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    scheduleGenericHint(this.bar, esc.split(String.fromCharCode(10)).join("<br>"));
  }

  /** Returns true when the target's height changed (the row is then laid out again). */
  update(e: TargetBarEntry, now: number): boolean {
    if (this.health.hidden !== !!e.noDamageBar) this.health.hidden = !!e.noDamageBar;
    this.bar.classList.toggle("hovered", !!e.hovered);
    // damageValuseForTooltip: each layer's share, unknown as 1.0 (GetDamageHint's default)
    this.hintRatios = [e.shieldRatio ?? 1, e.armorRatio ?? 1, e.hullRatio ?? 1];
    if (e.typeID !== this.typeID) {
      this.typeID = e.typeID;
      this.icon.style.visibility = "hidden";
      if (e.typeID) this.icon.src = typeIcon(e.typeID);
    }
    if (e.active !== this.active) {
      this.active = e.active;
      this.bar.setAttribute("aria-pressed", String(e.active));
      // ActiveTarget
      this.iconContainer.style.opacity = e.active ? "1" : "0.8";
      this.circle.style.opacity = e.active ? "0.5" : "0.25";
      this.indicator.style.display = e.active ? "" : "none";
    }
    // SetStandingIcon (AddAndSetFlagIcon CENTERBOTTOM top 8, the 10 px FlagIconWithState) and, for an NPC, SetBracketIcon
    // (a 16 px Sprite CENTERBOTTOM top 5 in its icon colour), both in the icon's container
    const badgeKey = `${e.fleetTag ?? ""}|${e.flagHtml ?? ""}|${e.bracket?.url ?? ""}|${e.bracket?.colour ?? ""}`;
    if (badgeKey !== this.badgeKey) {
      this.badgeKey = badgeKey;
      this.badges?.remove();
      this.badges = null;
      if (e.flagHtml || e.bracket || e.fleetTag) {
        const b = document.createElement("div");
        b.className = "tb-badges";
        if (e.bracket) {
          const br = document.createElement("span");
          br.className = "tb-bracket";
          Object.assign(br.style, { left: `${(ICON_SIZE - 16) / 2}px`, top: `${ICON_SIZE - 5 - 16}px`, background: e.bracket.colour,
            webkitMask: `url(${e.bracket.url}) center / 16px 16px no-repeat`, mask: `url(${e.bracket.url}) center / 16px 16px no-repeat` });
          b.appendChild(br);
        }
        if (e.flagHtml) {
          const fl = document.createElement("span");
          fl.className = "tb-flag";
          Object.assign(fl.style, { left: `${(ICON_SIZE - 10) / 2}px`, top: `${ICON_SIZE - 8 - 10}px` });
          fl.innerHTML = e.flagHtml;
          b.appendChild(fl);
        }
        if (e.fleetTag) {
          const tag = document.createElement("span");
          tag.className = "tb-fleet-tag";
          tag.textContent = e.fleetTag;
          b.appendChild(tag);
        }
        this.iconContainer.appendChild(b);
        this.badges = b;
      }
    }
    let resized = false;
    const name = e.name ?? "";
    const typeName = e.typeName ?? null;
    if (name !== this.name || typeName !== this.typeName) {
      this.bar.setAttribute("aria-label", name || typeName || String(this.itemID));
      this.name = name; this.typeName = typeName;
      resized = this.setLabels();
    }
    // UpdateData and UpdateDamage run on 750-1000 ms timers
    if (now >= this.nextRead) {
      this.nextRead = now + HEALTH_READ_MS[0] + Math.random() * (HEALTH_READ_MS[1] - HEALTH_READ_MS[0]);
      const meters = Math.trunc(e.distance);
      if (meters !== this.lastDistance) {
        this.lastDistance = meters;
        this.labels[3]!.textContent = fmtDist(e.distance);
      }
      this.setDamage([e.shieldRatio, e.armorRatio, e.hullRatio], now);
    }
    this.stepHealth(now);
    this.updateMining(e.mining);
    const modules = e.weapons ?? [];
    if (this.arrangeWeapons(modules, e.drones ?? null)) { this.setLabels(); resized = true; }
    // A successful roll can change independently of module activation. Keep
    // the element under the pointer while the ring and hint count down.
    modules.forEach(({ ecm }, i) => {
      if (!ecm) return;
      const icon = this.assigned.children[i] as HTMLElement;
      icon.classList.toggle("tb-jamming", ecm.fraction > 0);
      const left = Math.ceil(ecm.fraction * 360) + "deg";
      if (icon.style.getPropertyValue("--remaining") !== left) icon.style.setProperty("--remaining", left);
      if (icon.title !== ecm.hint) icon.title = ecm.hint;
    });
    return resized;
  }

  /**
   * TargetInBar.ArrangeWeapons: 32 px icons, 24 px from three on, four to a row; the box at least 32 high. Returns true
   * when the space needed for controls changed.
   */
  private arrangeWeapons(modules: readonly TargetWeapon[], drones: { readonly hint: string } | null = null): boolean {
    // the drones' icon (res:/UI/Texture/Icons/56_64_5.png, moduleID 'drones') after the modules'
    const weapons: { itemID: number | "drones"; typeID: number; hint?: string; ecm?: TargetWeapon["ecm"]; fighter?: TargetWeapon["fighter"] }[] = [...modules, ...(drones ? [{ itemID: "drones" as const, typeID: 0, hint: drones.hint }] : [])];
    const key = weapons.map((w) => `${w.itemID}:${w.typeID}:${w.ecm ? 1 : 0}:${w.hint ?? ""}:${w.fighter ? JSON.stringify(w.fighter) : ""}`).join(",");
    if (key === this.weaponsKey) return false;
    this.weaponsKey = key;
    const size = weapons.length > 2 ? 24 : 32;
    const countChanged = this.assigned.childElementCount !== weapons.length;
    this.assigned.replaceChildren(...weapons.map((w, i) => {
      const img = document.createElement("img");
      let icon: HTMLElement = img;
      if (w.fighter && w.itemID !== "drones") {
        const fighterID = w.itemID, { slot, squadron, hint, disabled } = w.fighter;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "tb-weapon tb-fighter";
        button.dataset.fighter = String(fighterID);
        button.dataset.ability = String(slot);
        button.dataset.squadron = String(squadron);
        button.title = hint;
        button.setAttribute("aria-label", hint);
        button.disabled = disabled;
        button.addEventListener("click", event => {
          event.stopPropagation();
          this.owner.onFighterClick?.(fighterID, slot, this.itemID);
        });
        button.appendChild(img);
        img.src = w.fighter.icon ? res(w.fighter.icon) : typeIcon(w.typeID);
        icon = button;
      } else {
        if (w.ecm) {
          icon = document.createElement("span");
          icon.appendChild(img);
        }
        icon.className = w.ecm ? "tb-weapon tb-ecm" : "tb-weapon";
        icon.dataset.module = String(w.itemID);
        img.src = w.itemID === "drones" ? "/client-res/ui/texture/icons/56_64_5.png" : typeIcon(w.typeID);
      }
      img.alt = "";
      if (w.hint) img.title = w.hint;
      img.draggable = false;
      Object.assign(icon.style, { position: "absolute", left: `${(i % 4) * size}px`, top: `${Math.floor(i / 4) * size}px`, width: `${size}px`, height: `${size}px`, cursor: w.itemID === "drones" ? "default" : "pointer" });
      return icon;
    }));
    const rows = Math.max(1, Math.ceil(weapons.length / 4));
    const width = weapons.length > 4 ? 4 * size : size * weapons.length;
    this.assigned.style.width = `${width}px`;
    this.assigned.style.left = `calc(50% - ${width / 2}px)`;
    const height = Math.max(32, size * rows);
    const changed = countChanged || height !== this.assignedHeight;
    this.assignedHeight = height;
    this.assigned.style.height = `${height}px`;
    return changed;
  }

  /** The weapon icon of a module (TargetInBar.GetWeapon), for its hairline. */
  weaponElement(moduleID: number): HTMLElement | null { return this.assigned.querySelector<HTMLElement>(`[data-module="${moduleID}"]`); }

  /**
   * AsteroidQuantityGaugeCircular (mining/client/ui, in TargetInBar's icon_container, centred): 80 x 80, a 270 degree arc
   * from 0.75 pi (DonutSegment, line 3) - the bg arc white 0.2 under the crit (DESTINATION_YELLOW), waste (DANGER_RED)
   * and yield (SUCCESS_GREEN) arcs and the asteroid arc (white) on top, each from the start to its cumulative share
   * (_get_proportional: at least 0.02 of the original for a yield, crit or waste), the gauge_overlay sprite (black 0.35)
   * over them and the crit_success icon (16, CENTERBOTTOM) fading 1.5 to 0 over 2.2 s on a crit. A mined cycle shows
   * its diff for 1 s (_reset_value), then the asteroid's own share alone.
   */
  private updateMining(reading: MiningTargetReading | undefined): void {
    const previous = this.miningReading;
    this.miningReading = reading;
    if (!reading) {
      if (this.miningGauge) this.miningGauge.root.hidden = true;
      return;
    }
    if (previous?.remainingQuantity === reading.remainingQuantity && previous.originalQuantity === reading.originalQuantity &&
        previous.extraction === reading.extraction) return;
    const SIZE = 80, R = SIZE / 2 - 1.5, LEN = R * 1.5 * Math.PI;
    if (!this.miningGauge) {
      const root = div(this.iconContainer, (ICON_SIZE - SIZE) / 2, (ICON_SIZE - SIZE) / 2, SIZE, SIZE, "tb-mining");
      root.setAttribute("role", "meter");
      root.setAttribute("aria-label", "Resource quantity");
      root.setAttribute("aria-valuemin", "0");
      root.style.pointerEvents = "none";
      const NS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("width", String(SIZE));
      svg.setAttribute("height", String(SIZE));
      svg.style.position = "absolute";
      const a0 = 0.75 * Math.PI, a1 = a0 + 1.5 * Math.PI;
      const pt = (t: number) => `${(SIZE / 2 + R * Math.cos(t)).toFixed(3)} ${(SIZE / 2 + R * Math.sin(t)).toFixed(3)}`;
      const d = `M ${pt(a0)} A ${R} ${R} 0 1 1 ${pt(a1)}`;
      const arc = (colour: string) => {
        const path = document.createElementNS(NS, "path");
        path.setAttribute("d", d);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", colour);
        path.setAttribute("stroke-width", "3");
        path.setAttribute("stroke-dasharray", `0 ${LEN}`);
        path.style.transition = "stroke-dasharray 0.5s";
        svg.appendChild(path);
        return path;
      };
      const bg = arc("rgba(255,255,255,0.2)");
      bg.setAttribute("stroke-dasharray", `${LEN} ${LEN}`);
      const crit = arc("rgb(240,255,69)"), waste = arc("rgb(255,69,75)"), yieldArc = arc("rgb(141,193,105)"), asteroid = arc("#fff");
      const overlay = document.createElement("span");
      Object.assign(overlay.style, { position: "absolute", inset: "0", background: "rgba(0,0,0,0.35)",
        webkitMask: `url(/client-res/ui/texture/classes/mining/gauge_overlay.png) center / 100% 100% no-repeat`,
        mask: `url(/client-res/ui/texture/classes/mining/gauge_overlay.png) center / 100% 100% no-repeat` });
      const critIcon = document.createElement("span");
      Object.assign(critIcon.style, { position: "absolute", left: `${SIZE / 2 - 8}px`, bottom: "0", width: "16px", height: "16px", opacity: "0",
        background: "rgb(240,255,69)", webkitMask: "url(/client-res/ui/texture/eveicon/category_icons/crit_success_16px.png) center / 16px no-repeat",
        mask: "url(/client-res/ui/texture/eveicon/category_icons/crit_success_16px.png) center / 16px no-repeat" });
      root.append(svg, overlay, critIcon);
      this.miningGauge = { root, arcs: { asteroid, yieldArc, waste, crit }, critIcon, resetTimer: null };
    }
    const g = this.miningGauge;
    const quantity = grouped(reading.remainingQuantity);
    g.root.hidden = false;
    g.root.setAttribute("aria-valuemax", String(Math.max(1, reading.originalQuantity, reading.remainingQuantity)));
    g.root.setAttribute("aria-valuenow", String(reading.remainingQuantity));
    g.root.setAttribute("aria-valuetext", `${quantity} units remaining`);
    const original = reading.originalQuantity;
    const share = (q: number, min = 0.02) => (original > 0 ? Math.max(min, q / original) : 0);
    const set = (path: SVGPathElement, v: number) => path.setAttribute("stroke-dasharray", `${Math.min(1, v) * LEN} ${LEN}`);
    const remaining = share(reading.remainingQuantity, 0);
    set(g.arcs.asteroid, remaining);
    const extraction = previous && previous.extraction !== reading.extraction ? reading.extraction : null;
    if (g.resetTimer) { clearTimeout(g.resetTimer); g.resetTimer = null; }
    if (extraction && original > 0) {
      let v = remaining + share(extraction.yieldQuantity);
      set(g.arcs.yieldArc, v);
      if (extraction.residueQuantity) { v += share(extraction.residueQuantity); set(g.arcs.waste, v); } else set(g.arcs.waste, 0);
      if (extraction.criticalQuantity) {
        v += share(extraction.criticalQuantity);
        set(g.arcs.crit, v);
        g.critIcon.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 2200, easing: "linear" });
      } else set(g.arcs.crit, 0);
      g.resetTimer = setTimeout(() => {
        if (!this.miningGauge) return;
        for (const arc of [g.arcs.yieldArc, g.arcs.waste, g.arcs.crit]) set(arc, 0);
      }, 1000);
    } else {
      for (const arc of [g.arcs.yieldArc, g.arcs.waste, g.arcs.crit]) set(arc, 0);
    }
  }

  hasMiningGauge(): boolean {
    return this.miningReading !== undefined;
  }

  hasEmptyMiningGauge(): boolean {
    return this.miningReading?.remainingQuantity === 0;
  }

  showDepleted(): void {
    this.root.classList.replace("tb-target", "tb-target-depleted");
    this.root.removeAttribute("data-item-id");
    this.root.dataset.depletedItemId = String(this.itemID);
    if (this.miningGauge) this.miningGauge.root.hidden = true;
    // TargetInBar.anim_asteroid_depleted: the discSprite (target_killed, 94 px) SUCCESS_GREEN from alpha 0 to 0.4 over
    // 0.6 s (SpColorMorphTo, ANIM_SMOOTH); the icon BlinkOut (1 -> 0 over 0.1 s, twice, linear); the remove_animation_icon
    // checkmark_claimReward (36 px, additive) faded in over 0.6 s and SpMaskIn swept over 0.3 s, both 0.1 s in; the active
    // target indicator Tr2DScaleOut over 0.3 s from 0.1 s; then, 1.6 s in, the whole FadeOut over 0.15 s
    const E = "cubic-bezier(0.3333, 0, 0.6667, 1)";
    const disc = div(this.iconContainer, 0, 0, ICON_SIZE, ICON_SIZE, "tb-depleted-disc");
    const killed = "url(/client-res/ui/texture/icons/target_killed.png) center / 100% 100% no-repeat";
    Object.assign(disc.style, { background: "rgb(141, 193, 105)", webkitMask: killed, mask: killed, opacity: "0", pointerEvents: "none" });
    disc.animate([{ opacity: 0 }, { opacity: 0.4 }], { duration: 600, easing: E, fill: "forwards" });
    this.icon.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, iterations: 2, fill: "forwards" });
    const check = sprite(this.iconContainer, res("res:/UI/Texture/classes/Seasons/Agency/ContentCard/checkmark_claimReward.png"), mid(ICON_SIZE, 36), mid(ICON_SIZE, 36), 36, 36, 0, "tb-depleted-check");
    check.style.mixBlendMode = "plus-lighter";
    check.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 100, easing: E, fill: "forwards" });
    // (SpMaskIn: a wipe at 0.75 pi, from fully masked to fully shown)
    check.animate([
      { webkitMaskImage: "linear-gradient(135deg, #000 -100%, transparent -100%)", maskImage: "linear-gradient(135deg, #000 -100%, transparent -100%)" },
      { webkitMaskImage: "linear-gradient(135deg, #000 100%, transparent 100%)", maskImage: "linear-gradient(135deg, #000 100%, transparent 100%)" },
    ] as Keyframe[], { duration: 300, delay: 100, easing: E, fill: "backwards" });
    this.indicator.animate([{ transform: "scale(1)" }, { transform: "scale(0)" }], { duration: 300, delay: 100, easing: E, fill: "forwards" });
    this.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, delay: 1600, easing: E, fill: "forwards" });
  }

  /**
   * anim_death: after a random 0-0.2 s, target_destroy_play; the discSprite (target_killed, 94 px) red from alpha 0 to 0.2
   * over 0.1 s, the remove_animation_icon target_killed_skull (64 px, additive) shown; the whole BlinkIn (0 -> 1 over 0.2 s,
   * 6 loops, linear); then the icon container Tr2DScaleTo (1, 1) -> (1, 0) over 0.04 s and hidden.
   */
  showDeath(): void {
    this.root.classList.replace("tb-target", "tb-target-depleted");
    this.root.removeAttribute("data-item-id");
    const wait = Math.random() * 200;
    window.setTimeout(() => void playUiEvent("target_destroy_play"), wait);
    const disc = div(this.iconContainer, 0, 0, ICON_SIZE, ICON_SIZE, "tb-depleted-disc");
    const killed = "url(/client-res/ui/texture/icons/target_killed.png) center / 100% 100% no-repeat";
    Object.assign(disc.style, { background: "rgb(255, 0, 0)", webkitMask: killed, mask: killed, opacity: "0", pointerEvents: "none" });
    disc.animate([{ opacity: 0 }, { opacity: 0.2 }], { duration: 100, delay: wait, fill: "forwards" });
    const skull = sprite(this.iconContainer, res("res:/UI/Texture/Icons/target_killed_skull.png"), mid(ICON_SIZE, 64), mid(ICON_SIZE, 64), 64, 64, 1, "tb-death-skull");
    skull.style.mixBlendMode = "plus-lighter";
    this.root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, iterations: 6, delay: wait });
    this.iconContainer.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(0)" }], { duration: 40, delay: wait + 1200, fill: "forwards" });
  }

  /** SetNameLabels: the name on one line, broken at the last space that fits, the rest on a second; then the ship type. */
  setWidth(width: number): void {
    if (this.width === width) return;
    this.width = width;
    for (const part of [this.root, this.bar, this.labelBox, ...this.labels]) part.style.width = `${width}px`;
    this.iconContainer.style.left = `${mid(width, ICON_SIZE)}px`;
    this.setLabels();
  }

  get weaponRows(): number {
    return Math.ceil(this.assigned.childElementCount / 4);
  }

  fitToLane(compact: CompactTargets | null): void {
    const inline = !!compact && compact.body < 84;
    this.root.classList.toggle("tb-packed", !!compact);
    this.root.classList.toggle("tb-inline", inline);
    this.root.classList.toggle("tb-strip", !!compact && compact.body < 30);
    if (!compact) return;
    // Scale only the ring and its overlays. Labels and the selectable area
    // stay in desktop pixels, including when the ring moves beside the text.
    const body = Math.min(132, compact.body - (compact.body < 16 ? 0 : 2));
    const ring = Math.min(inline ? 44 : ICON_SIZE, body - (body < 24 ? 1 : inline ? 4 : 32));
    this.root.style.setProperty("--tb-body", body + "px");
    this.root.style.setProperty("--tb-scale", String(ring / ICON_SIZE));
    this.root.style.setProperty("--tb-text", (ring + 5) + "px");
    this.root.style.setProperty("--tb-weapon", String(compact.weapon / (this.assigned.childElementCount > 2 ? 24 : 32)));
  }

  private setLabels(): boolean {
    const [label, label2, shipLabel] = this.labels as [HTMLDivElement, HTMLDivElement, HTMLDivElement, HTMLDivElement];
    const full = this.name ?? "";
    this.labelBox.dataset.name = full || this.typeName || String(this.itemID);
    let first = full, rest = "";
    if (textWidth(full) > this.width) {
      // GetIndexUnderPos(width): the characters that fit
      let fit = 0;
      while (fit < full.length && textWidth(full.slice(0, fit + 1)) <= this.width) fit++;
      // strippedLabel.rfind(' ', 0, index): a space before the index
      const lastBreak = fit > 0 ? full.lastIndexOf(" ", fit - 1) : -1;
      if (lastBreak !== -1) { first = full.slice(0, lastBreak); rest = full.slice(lastBreak).trim(); }
      else { first = full; rest = full.slice(-1).trim(); /* no space: the client's [lastBreak:] with -1 is the last character */ }
    }
    label.textContent = first;
    label2.textContent = rest;
    label2.classList.toggle("fade", textWidth(rest) > this.width - 10);
    label2.style.display = rest ? "" : "none";
    shipLabel.textContent = this.typeName ?? "";
    shipLabel.classList.toggle("fade", textWidth(this.typeName ?? "") > this.width - 10);
    shipLabel.style.display = this.typeName ? "" : "none";
    let top = 0;
    for (const l of this.labels) {
      if (l.style.display === "none") continue;
      l.style.top = `${top}px`;
      top += LABEL_LINE;
    }
    this.labelBox.style.height = `${top}px`;
    this.assigned.style.top = `${BAR_HEIGHT + top}px`;
    const height = BAR_HEIGHT + top + this.assignedHeight;
    const changed = height !== this.height;
    this.height = height;
    return changed;
  }

  // ── health (TargetHealthBars.SetDamage) ──

  private setDamage(state: (number | null)[], now: number): void {
    let visible = 0;
    state.forEach((v, i) => {
      const layer = this.layers[i]!;
      if (v === null || !Number.isFinite(v)) { layer.box.style.display = "none"; layer.shown = null; return; }
      const health = Math.max(0, v);
      layer.box.style.display = "";
      visible++;
      if (layer.shown === null || !layer.to) {
        // no last state: set at once
        layer.shown = layer.from = layer.to = health; layer.duration = 0;
      } else if (health !== layer.to) {
        layer.from = layer.shown;
        layer.duration = Math.max(0.1, 0.4 * Math.abs(health - layer.to)) * 1000;
        layer.to = health; layer.start = now;
      }
    });
    this.background.style.display = visible === 0 ? "none" : "";
    const bg = visible === 2 ? TEX.backgroundNoShield : TEX.background;
    if (this.background.getAttribute("src") !== bg) this.background.src = bg;
    this.drawHealth();
  }

  private stepHealth(now: number): void {
    let moved = false;
    for (const l of this.layers) {
      if (l.shown === null || l.shown === l.to) continue;
      const t = l.duration > 0 ? Math.min(1, (now - l.start) / l.duration) : 1;
      l.shown = t >= 1 ? l.to : l.from + (l.to - l.from) * t; // ANIM_LINEAR
      moved = true;
    }
    if (moved) this.drawHealth();
  }

  /**
   * The halves' secondary rotations for a health h (SetDamage): at or under half, the right half is all damage
   * (rotation 0) and the left turns from 0 by (0.5 - h) / 0.5 * 0.75 pi; over half, the left is whole (its base
   * - 0.02) and the right turns from -0.75 pi by (1 - h) / 0.5 * 0.75 pi.
   */
  private drawHealth(): void {
    for (const l of this.layers) {
      if (l.shown === null) continue;
      const h = l.shown;
      const left = h <= 0.5 ? ((0.5 - h) / 0.5) * 0.75 * Math.PI : -0.02;
      const right = h <= 0.5 ? 0 : -0.75 * Math.PI + ((1 - h) / 0.5) * 0.75 * Math.PI;
      this.drawHalf(l.left, left);
      this.drawHalf(l.right, right);
    }
  }

  /** Draws the bars again (the gauge colour texture has come). */
  redraw(): void {
    for (const l of this.layers) { l.left.drawn = NaN; l.right.drawn = NaN; }
    this.drawHealth();
  }

  private drawHalf(half: Half, rotation: number): void {
    const gauge = this.owner.gaugeColor;
    if (!half.img || !gauge || half.drawn === rotation) return;
    modulate(half.ctx, half.url, half.img, gauge, rotation);
    half.drawn = rotation;
  }
}

// ── the in-space targeting indicator ────────────────────────────────────────────────────────────────────

/**
 * TargetedIndicator's targeting parts (activeTargetIndicator.py, inSpaceBracket.CountDown): 94 px, centred on the
 * bracket. Its root is to be put inside the bracket's element, centred on it.
 */
export class LockingIndicator {
  readonly root = document.createElement("div");
  private readonly text: HTMLDivElement;
  private readonly timers: { ctx: CanvasRenderingContext2D; url: string; img: HTMLImageElement | null; drawn: number }[] = [];
  private lockTimeMs: number | null = null;
  private requestedAt: number | null | undefined;
  private startedAt = 0;
  private done = false;

  constructor() {
    ensureStyle();
    this.root.className = "tb-locking";
    // outerCircle at 0.1 (TargetedIndicator.circle)
    sprite(this.root, TEX.outerCircle, mid(ICON_SIZE, 96), mid(ICON_SIZE, 96), 96, 96, 0.1);
    for (const url of [TEX.timerLeft, TEX.timerRight]) {
      const ctx = canvas(this.root, mid(ICON_SIZE, 76), mid(ICON_SIZE, 76), 76, 76);
      ctx.canvas.classList.add("tb-timer");
      ctx.canvas.style.opacity = "0.4";
      ctx.canvas.style.display = "none";
      const t = { ctx, url, img: null as HTMLImageElement | null, drawn: NaN };
      void loadImage(url).then((img) => { t.img = img; }).catch(() => {});
      this.timers.push(t);
    }
    // targetingArrows: spinCorners at rotation pi/4, shrinking 120 -> 0 px every 0.33 s (ShowTargetingIndicators)
    const arrows = document.createElement("img");
    arrows.src = TEX.spinCorners; arrows.alt = ""; arrows.className = "tb-arrows";
    this.root.appendChild(arrows);
    // lockingText: EveLabelSmall, CENTERTOP, top 64
    this.text = document.createElement("div");
    this.text.className = "tb-lock-text";
    this.root.appendChild(this.text);
  }

  /** Called each frame while locking. */
  update(lockTimeMs: number | null, startedAt: number | null, now: number, lockedText: string): void {
    const newRequest = startedAt !== this.requestedAt;
    if (newRequest) {
      this.requestedAt = startedAt;
      this.startedAt = startedAt ?? now;
      this.done = false;
      this.root.classList.remove("locked");
    }
    if (newRequest || lockTimeMs !== this.lockTimeMs) {
      if (!newRequest && lockTimeMs && this.lockTimeMs && !this.done) {
        this.startedAt = retimeTargetLockStart(this.startedAt, now, this.lockTimeMs, lockTimeMs);
      }
      this.lockTimeMs = lockTimeMs;
      for (const t of this.timers) t.ctx.canvas.style.display = lockTimeMs ? "" : "none";
      if (!lockTimeMs) this.text.textContent = "";
    }
    if (!this.lockTimeMs || this.done) return;
    const dt = now - this.startedAt;
    if (dt > this.lockTimeMs) {
      this.done = true;
      this.text.textContent = lockedText;
      this.drawTimers(0, 0);
      this.root.classList.add("locked"); // BlinkArrowsAndText
      return;
    }
    this.text.textContent = ((this.lockTimeMs - dt) / 1000).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const ratio = (this.lockTimeMs - dt) / this.lockTimeMs;
    if (ratio > 0.5) this.drawTimers(Math.PI, Math.PI + ratio * 2 * Math.PI);
    else this.drawTimers(ratio * 2 * Math.PI, 0);
  }

  private drawTimers(left: number, right: number): void {
    [left, right].forEach((rot, i) => {
      const t = this.timers[i]!;
      // a timer half modulated by itself, turned: the arc left to run
      const r = Math.round(rot * 1000) / 1000;
      if (!t.img || t.drawn === r) return;
      modulate(t.ctx, t.url, t.img, t.img, rot);
      t.drawn = r;
    });
  }
}

// ── the bar ─────────────────────────────────────────────────────────────────────────────────────────────

export class TargetBar {
  readonly root = document.createElement("div");
  onSelect: (itemID: number) => void = () => {};
  /** Weapon.ClickWeapon (the module clicked) and OnMouseEnterWeapon / Exit (its hairline the other way). */
  onWeaponClick: ((moduleID: number) => void) | null = null;
  onFighterClick: ((fighterID: number, slot: number, targetID: number) => void) | null = null;
  onWeaponHover: ((moduleID: number | null) => void) | null = null;
  private hoveredWeapon: HTMLElement | null = null;
  private hoverWeapon(weapon: HTMLElement | null): void {
    if (this.hoveredWeapon === weapon) return;
    this.hoveredWeapon = weapon;
    this.onWeaponHover?.(weapon ? Number(weapon.dataset.module) : null);
  }
  /** The target bar owns the assignment, including a confirmed ECM cycle. */
  linkedWeapon(moduleID: number): { targetID: number; icon: HTMLElement } | null {
    for (const [targetID, target] of this.targets) {
      const icon = target.weaponElement(moduleID);
      if (icon) return { targetID, icon };
    }
    return null;
  }
  onHover: (itemID: number, over: boolean) => void = () => {};
  onMenu: (id: number, x: number, y: number, menu: ContextMenu, anchor: HTMLElement) => void = () => {};
  onRadial: (id: number, x: number, y: number, button: number, broadcast?: boolean) => void = () => {};
  radialNow: () => boolean = () => false;
  private hoverID: number | null = null;
  private menuID: number | null = null;
  private readonly menu = new ContextMenu();
  private readonly unhold: () => void;
  onUnlockAll: () => void = () => {};
  canMoveTarget: () => boolean = () => true;
  gaugeColor: HTMLImageElement | null = null;
  /** The client's words (the health ring's hint lines). */
  word: ((label: string, args: Readonly<Record<string, string | number>>) => string | null) | null = null;

  private readonly targets = new Map<number, TargetInBar>();
  private readonly depleted = new Set<number>();
  private readonly awaitingMiningRemoval = new Map<number, { target: TargetInBar; expires: number }>();
  private readonly retiring = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  /** Targets lost in the last second, kept for a TerminalPlayDestructionEffect explosion (OnTargetLost 'Exploding'). */
  private readonly awaitingExplosion = new Map<number, { target: TargetInBar; expires: number }>();
  private readonly exploded = new Set<number>();
  /** Rows of itemIDs, in the order the client's rowDict holds them. */
  private rows: number[][] = [];
  private readonly locking = new Map<number, LockingIndicator>();
  private anchor: TargetBarAnchor | null = null;
  private grid: TargetGrid | null = null;
  private readonly handle = new TargetListAnchor(
    (key, fallback) => this.word?.(key, {}) || fallback, () => this.onUnlockAll(), () => this.layout(true),
  );
  private readonly drag = new TargetCardDrag(this.root, () => this.grid, () => this.canMoveTarget(), (id, drop) => {
    reorderTarget(this.rows, id, drop);
    this.layout(true);
  });

  /** targetMgr.GetSortedTargetList uses visible row order for keyboard cycling. */
  orderedTargets(): number[] {
    return this.rows.flat().filter(id => !this.exploded.has(id));
  }

  closeControls(): void {
    this.handle.close();
    this.drag.cancel();
    if (this.hoverID !== null) this.hoverCard(this.hoverID, false);
    this.closeMenu();
  }

  private layoutKey = "";
  private observing = false;

  setObserving(observing: boolean): void {
    if (this.observing === observing) return;
    this.observing = observing;
    this.rows = [];
    this.closeControls();
    this.layout(true);
  }

  constructor() {
    ensureStyle();
    this.root.className = "target-bar";
    this.root.append(this.handle.root);
    this.root.addEventListener("mouseover", event => {
      const weapon = (event.target as Element).closest<HTMLElement>(".tb-target .tb-weapon[data-module]");
      this.hoverWeapon(weapon?.dataset.module === "drones" ? null : weapon);
    });
    this.root.addEventListener("mouseout", event => {
      if (this.hoveredWeapon && !(event.relatedTarget instanceof Node && this.hoveredWeapon.contains(event.relatedTarget))) {
        this.hoverWeapon(null);
      }
    });
    void loadImage(TEX.gaugeColor).then((img) => { this.gaugeColor = img; for (const t of this.targets.values()) t.redraw(); }).catch(() => {});
    // Keep a right-button hold and its release together when the wheel is remapped.
    // Assigned modules have their own buttons, outside the target's ring.
    this.unhold = holdToOpen(this.root, (_x, _y, e) => {
      const bar = (e.target as Element).closest(".tb-bar");
      return Number(bar?.closest<HTMLElement>(".tb-target")?.dataset.itemId) || null;
    }, (id, x, y, button, broadcast) => {
      if (!this.targets.has(id)) return;
      if (button === 2 && !broadcast) this.openMenu(id, x, y);
      else this.onRadial(id, x, y, button, broadcast);
    }, true, () => this.radialNow());
  }

  /** Where the Selected Item window is: the client places the target bar's origin from it. Null: no window. */
  setAnchor(anchor: TargetBarAnchor | null): void {
    this.anchor = anchor;
  }

  /** The in-space indicator of a target being locked, to be put in its bracket; null when it is not locking. */
  lockingIndicator(itemID: number): HTMLElement | null {
    return this.locking.get(itemID)?.root ?? null;
  }

  markMiningDepleted(itemID: number): void {
    const pending = this.awaitingMiningRemoval.get(itemID);
    if (pending) {
      this.awaitingMiningRemoval.delete(itemID);
      this.showMiningDeparture(pending.target);
    } else if (this.targets.get(itemID)?.hasMiningGauge()) {
      this.depleted.add(itemID);
    }
  }

  /**
   * TargetInBar.OnDamageMessage: a hit of ours on the target (attackType 'me', damage > 0) - DoBlink, FadeTo(1.3 -> 1.0,
   * 0.75 s, ANIM_OVERSHOT): HERMITE keys 1.3 at 0, 0.97 at OVERSHOT_TIME 0.4 of it (the end overshot by 0.1 of the
   * change), 1.0 at the end; the opacity above 1 a brightening here
   */
  blinkTarget(itemID: number): void {
    const t = this.targets.get(itemID);
    if (!t) return;
    const E = "cubic-bezier(0.3333, 0, 0.6667, 1)";
    t.root.animate([{ filter: "brightness(1.3)", easing: E }, { offset: 0.4, filter: "brightness(0.97)", easing: E }, { filter: "brightness(1)" }], { duration: 750 });
  }

  /**
   * targetMgr.OnTargetLost(reason 'Exploding') -> ClearDeadTarget -> TargetInBar.anim_disappear: a target that is not an
   * asteroid plays anim_death as it goes (the page hears the explosion as TerminalPlayDestructionEffect).
   */
  markExploded(itemID: number): void {
    const pending = this.awaitingExplosion.get(itemID);
    if (pending) { this.awaitingExplosion.delete(itemID); this.showDeath(pending.target); }
    else if (this.targets.has(itemID) && !this.targets.get(itemID)!.hasMiningGauge()) this.exploded.add(itemID);
  }

  private showDeath(target: TargetInBar): void {
    const root = target.root;
    target.showDeath();
    if (!root.parentElement) this.root.appendChild(root);
    this.retiring.set(root, setTimeout(() => { root.remove(); this.retiring.delete(root); }, 1500));
  }

  clearMiningDepartures(): void {
    this.depleted.clear();
    this.awaitingMiningRemoval.clear();
    for (const [root, timer] of this.retiring) {
      clearTimeout(timer);
      root.remove();
    }
    this.retiring.clear();
  }

  private showMiningDeparture(target: TargetInBar): void {
    const root = target.root;
    target.showDepleted();
    if (!root.parentElement) this.root.appendChild(root);
    this.retiring.set(root, setTimeout(() => {
      root.remove();
      this.retiring.delete(root);
    }, MINING_DEPARTURE_MS));
  }

  update(entries: TargetBarEntry[], lockNow = performance.now(), lockedText = "Locked", grid?: { has(itemID: number): boolean }): void {
    const now = performance.now();
    const seen = new Set<number>();
    let changed = false;
    for (const e of entries) {
      if (e.locking) {
        let ind = this.locking.get(e.itemID);
        if (!ind) { ind = new LockingIndicator(); this.locking.set(e.itemID, ind); }
        ind.update(e.lockTimeMs ?? null, e.lockStartedAt ?? null, lockNow, lockedText);
        continue;
      }
      seen.add(e.itemID);
      this.awaitingMiningRemoval.delete(e.itemID);
      let t = this.targets.get(e.itemID);
      if (!t) {
        t = new TargetInBar(e.itemID, this);
        this.targets.set(e.itemID, t);
        this.root.appendChild(t.root);
        changed = true;
      }
      if (t.update(e, now)) changed = true;
    }
    for (const [id, ind] of this.locking) {
      if (!entries.some((e) => e.locking && e.itemID === id)) { ind.root.remove(); this.locking.delete(id); }
    }
    for (const [id, t] of this.targets) {
      if (seen.has(id)) continue;
      t.root.inert = true;
      this.hoverCard(id, false);
      if (this.menuID === id) this.closeMenu();
      if (this.depleted.delete(id) || (t.hasEmptyMiningGauge() && grid?.has(id) === false)) {
        this.showMiningDeparture(t);
      } else if (this.exploded.delete(id)) {
        this.showDeath(t);
      } else {
        t.root.remove();
        if (!t.hasMiningGauge()) this.awaitingExplosion.set(id, { target: t, expires: now + 1000 });
        // The lock can disappear before the native terminal cue or the next valid grid.
        if (t.hasMiningGauge()) this.awaitingMiningRemoval.set(id, { target: t, expires: now + MINING_REMOVAL_GRACE_MS });
      }
      this.targets.delete(id);
      changed = true;
    }
    for (const [id, pending] of this.awaitingExplosion) if (now >= pending.expires) this.awaitingExplosion.delete(id);
    for (const [id, pending] of this.awaitingMiningRemoval) {
      if (now >= pending.expires) {
        this.awaitingMiningRemoval.delete(id);
      } else if (pending.target.hasEmptyMiningGauge() && grid?.has(id) === false) {
        this.awaitingMiningRemoval.delete(id);
        this.showMiningDeparture(pending.target);
      }
    }
    // Removing the icon under a stationary pointer does not fire mouseout.
    // A departing target can also linger in the bar for its fade animation.
    if (this.hoveredWeapon && (!this.root.contains(this.hoveredWeapon) || !this.hoveredWeapon.closest(".tb-target"))) {
      this.hoverWeapon(null);
    }
    this.layout(changed);
  }

  // ── layout (targetMgr.ArrangeTargets) ──

  private layout(force: boolean): void {
    const W = innerWidth, H = innerHeight;
    const horizontal = hudSettingNow("alignHorizontally");
    const { baseLeft, baseTop, toLeft, toTop } = targetBarOrigin(this.anchor, W, H, this.handle.position);
    const space = H - baseTop - (toTop ? this.anchor?.reservedTop ?? 0 : 0);
    const inset = toLeft && !this.handle.position && !this.observing ? this.anchor?.reservedLeft ?? 0 : 0;
    const width = W - baseLeft;
    const bottom = toTop ? 0 : this.anchor?.reservedBottom ?? 0;
    const key = `${W}x${H}:${inset},${bottom},${baseLeft},${baseTop},${toLeft},${toTop},${space},${horizontal}`;
    const reflow = !!inset && key !== this.layoutKey;
    if (!force && key === this.layoutKey) return;
    this.layoutKey = key;

    const x = toLeft ? W - baseLeft : baseLeft, y = toTop ? H - baseTop : baseTop;
    this.handle.update(!this.observing && this.targets.size > 0, x, y, toLeft, toTop);
    if (!this.targets.size) {
      this.rows = [];
      this.grid = null;
      this.drag.cancel();
      return;
    }
    const { cardWidth } = targetGridSize(width, space, this.observing, horizontal);
    for (const target of this.targets.values()) target.setWidth(cardWidth);
    const ordered = new Set(this.rows.flat().filter(id => this.targets.has(id)));
    for (const id of this.targets.keys()) ordered.add(id);
    const { rows, capacity, tracks, compact } = layoutTargetList(
      [...ordered], reflow ? [] : this.rows, width, space, horizontal, this.observing,
      id => this.targets.get(id)!.height, id => this.targets.get(id)!.weaponRows,
      inset ? { left: inset, bottom } : undefined,
    );
    this.rows = rows;
    this.grid = { x, y, toLeft, toTop, horizontal, cardWidth, capacity, tracks };
    for (const track of tracks) {
      for (const card of track.cards) {
        const t = this.targets.get(card.id)!;
        t.fitToLane(compact);
        const pos = targetCorner(this.grid, card.offset, track.start, cardWidth, card.height);
        t.root.style.left = `${pos.left}px`;
        t.root.style.top = `${pos.top}px`;
        t.root.style.display = "";
      }
    }
    for (const [id, t] of this.targets) if (!this.rows.some((r) => r.includes(id))) t.root.style.display = "none";
  }

  hoverCard(id: number, over: boolean): void {
    if (over ? !this.targets.has(id) || this.hoverID === id : this.hoverID !== id) return;
    this.hoverID = over ? id : null;
    this.onHover(id, over);
  }

  /** TargetInBar.GetTargetMenu asks for the same CelestialMenu as the bracket. */
  openMenu(id: number, x: number, y: number): void {
    const target = this.targets.get(id);
    if (!target) return;
    cancelGenericHint();
    this.menuID = id;
    this.onMenu(id, x, y, this.menu, target.bar);
  }

  private closeMenu(): void {
    this.menu.close();
    this.menuID = null;
  }

  dispose(): void {
    this.hoverWeapon(null);
    this.clearMiningDepartures();
    this.unhold();
    this.closeControls();
    this.root.remove();
  }
}

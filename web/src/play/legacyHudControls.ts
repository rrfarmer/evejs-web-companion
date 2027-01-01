import { get } from "svelte/store";
import { combatMovingMode } from "../ui/combatSettings.ts";
import { hudSetting, hudSettingNow, setHudSetting, type HudSettingName } from "../store/hudSettings.ts";
import { drawModuleTooltip, followLegacyEffects } from "./moduleTooltipPanel.ts";
import { GAUGE_LABELS, HEALTH_POOLS, gaugeReadings, healthReadout } from "./gaugeReadings.ts";
import { fullSpeedHint, LEGACY_SPEED_WORDS, speedReading, SPEED_HINT } from "./legacySpeed.ts";
import { GaugeTooltip } from "./gaugeTooltip.ts";
import { ContextMenu, type ContextEntry } from "./contextMenu.ts";
import {
  fadePanelIn, foldPanelAway, hideLabelShortcutTooltip, notePanelClosed, panelDelay,
  showLabelShortcutTooltip, tooltipDue, type TooltipValue,
} from "./labelShortcutTooltip.ts";
import { moduleTooltipDelay } from "./radialSettings.ts";
import { alternateCamerasAllowed, CAMERA_WORDS, cameraChoices, cameraHints, TRACK_COMMAND, type CameraMode } from "./flightCamera.ts";
import { lockedOrbit } from "./cameraZoomLimits.ts";
import { TacticalOverlayPreference } from "./tacticalOverlayPreference.ts";
import { shortcutOf } from "./shortcutKeys.ts";
import { gaugeSpeedFraction, utilityPosition, type UtilityButton } from "./legacyHudLayout.ts";
import { LegacyHudPosition } from "./legacyHudPosition.ts";
import { HUD_POINTERS } from "./legacyHudPointers.ts";
import type { HudHold, HudModule, ShipHudState } from "./shipHud.ts";
import type { ModuleTooltipRow } from "./moduleTooltip.ts";
import { safetyWarningRow, type SafetyWarning } from "./targetSafety.ts";
import { playUiEvent } from "./uiAudio.ts";
import { HEAT_LABELS } from "./legacyHeat.ts";
import { holdChanged, holdGlow, holdKey, holdMenu, holdRows, trackedHold, TRACK_HOLD, TRACKED_HOLD } from "./legacyHold.ts";
import { COMPASS_STYLE, LegacyCompass } from "./legacyCompass.ts";
import { bindSensorFilters, SENSOR_FILTER_STYLE, SENSOR_FILTER_WORDS } from "./sensorFilters.ts";
import type { SensorPreferences } from "./sensorPreferences.ts";
import { LegacySafetyButton, LEGACY_SAFETY_STYLE } from "./legacySafetyButton.ts";
import { SAFETY_HINT_WORDS } from "./legacySafety.ts";
import type { SafetyLockReason } from "../space/crimewatch.ts";
import { HudScannerMenu, scannerActions, scannerButtonDisabled, SCANNER_STYLE } from "./hudScannerMenu.ts";
import { HUD_OPTIONS_STYLE, type HudOption, toggleHudOptions } from "./legacyHudOptions.ts";

const ship = "/client-res/ui/texture/classes/shipui/";
const icons = "/client-res/ui/texture/icons/";
const H = "UI/Inflight/HUDOptions/";
const ABOVE_FULLSCREEN = "/Carbon/UI/Controls/Window/AlwaysAboveFullScreenViews";
export const LEGACY_HUD_WORDS = [
  ...CAMERA_WORDS,
  ...SAFETY_HINT_WORDS,
  ...GAUGE_LABELS,
  ...LEGACY_SPEED_WORDS,
  ...SENSOR_FILTER_WORDS,
  ...Object.values(HEAT_LABELS),
  ABOVE_FULLSCREEN, "UI/Accessories/Log/EnterMessageMovingMode", "UI/Accessories/Log/ExitMessageMovingMode",
  H + "ClickToToggle", "UI/Inflight/ResetFighterPosition",
  "UI/Inflight/GroupAllWeapons", "UI/Inflight/UngroupAllWeapons", "UI/Inflight/Locked",
  "UI/Crimewatch/SafetyLevel/ModuleRestrictionTooltip",
  H + "DisplaySensorOverlay", H + "DisplayZoomButtons", H + "BlinkCargo", H + "LockOverloadState", H + "ReleaseControl", H + "BoardPreviousShipFromFlex",
  "Tooltips/Hud/Scanners", "Tooltips/Hud/Scanners_description", ...scannerActions.map(a => a.path),
  "UI/Inflight/Options", "Tooltips/Hud/CargoHold", "UI/Inflight/ShowTacticalOverlay", "UI/Inflight/HideTacticalOverview",
  "UI/Inflight/ActivateAutopilot", "UI/Inflight/DeactivateAutopilot", "UI/Inflight/ZoomIn", "UI/Inflight/ZoomOut",
  TRACK_HOLD, TRACKED_HOLD, "Tooltips/Hud/CargoHoldStructure_description",
];

export const LEGACY_CONTROL_STYLE = HUD_OPTIONS_STYLE + COMPASS_STYLE + SENSOR_FILTER_STYLE + SCANNER_STYLE + LEGACY_SAFETY_STYLE + `
.ship-hud-root [hidden] { display: none !important; }
/* Fighter abilities and fitted modules use the same 64px cycle art and 50px reactivation dial.
 * DashedCircle starts at pi / 2, with half a gap at each end of the 18-dash trace. */
.legacy-cycle, .legacy-reactivation {
  position: absolute; top: 50%; left: 50%; translate: -50% -50%; width: 64px; height: 64px; pointer-events: none;
}
.legacy-cycle {
  opacity: .5;
  background: url("${ship}slotrampleft.png") left center / 32px 64px no-repeat,
              url("${ship}slotrampright.png") right center / 32px 64px no-repeat;
  mask: conic-gradient(from 180deg, black var(--p, 0deg), transparent 0);
}
.legacy-reactivation::before {
  content: ""; position: absolute; inset: 0; background: black;
  mask: url("${ship}slotsolidbackground.png") center / contain no-repeat;
}
.legacy-reactivation::after {
  content: ""; position: absolute; inset: 7px; opacity: .3;
  background: repeating-conic-gradient(from 180deg, transparent 1deg, white 3deg 17deg, transparent 19deg 20deg);
  mask: radial-gradient(circle, transparent 18.5px, black 19.5px 24.5px, transparent 25px),
        conic-gradient(from 180deg, black var(--time-left, 0deg), transparent 0);
  mask-composite: intersect;
  animation: legacy-reactivation-pulse 1.5s ease-in-out infinite;
}
@keyframes legacy-reactivation-pulse { 50% { opacity: .18; } }
.ship-hud-root [data-name="CapacitorContainer"] { touch-action: none; cursor: ew-resize; }
.ship-hud-root .legacy-button {
  position: absolute; width: 36px; height: 36px; min-width: 0; min-height: 0; padding: 0; border: 0;
  border-radius: 50%; pointer-events: auto; cursor: pointer; display: grid; place-items: center;
  background: var(--legacy-button-bg);
  color: #e8eef2; box-shadow: none; line-height: 1; clip-path: circle(50%);
}
.ship-hud-root .legacy-button img { pointer-events: none; width: 32px; height: 32px; }
.ship-hud-root .legacy-button:where(:not(.legacy-buttons *)):enabled:is(:hover,:focus-visible) { --button-face: #3e4e58eb; filter: brightness(1.22); }
.ship-hud-root .legacy-button:focus-visible { outline: 1px solid white; outline-offset: -3px; }
.ship-hud-root .fighter-toggle[aria-pressed="true"] { --button-face: #1e465af0; }
.ship-hud-root .legacy-button:where(:not(.legacy-buttons *)):enabled:active { --button-face: #40677bef; }
/* LeftSideButton layers the glyph above a matching, additive copy of the
   base. Keep the glow and cargo level behind both of those layers. */
.ship-hud-root .legacy-buttons .legacy-button {
  isolation: isolate; background: var(--legacy-button-shade);
}
.ship-hud-root .legacy-buttons .legacy-button img { z-index: 3; }
.ship-hud-root .legacy-buttons .utility-face {
  position: absolute; inset: 0; pointer-events: none; background: var(--legacy-button-disc); z-index: 1;
}
.ship-hud-root .legacy-buttons .legacy-button:enabled:is(:hover,:focus-visible) .utility-face::after {
  content: ""; position: absolute; inset: 0; background: var(--legacy-button-disc);
  filter: brightness(.63); mix-blend-mode: plus-lighter;
}
/* LeftSideButton.OnMouseDown moves down two pixels. Keep the pick circle and scanner anchor still. */
.ship-hud-root :is(.legacy-buttons,.flight-mining-control,.legacy-moon-drill) .legacy-button:enabled:hover:active {
  background-position: center calc(50% + 2px);
}
.ship-hud-root :is(.legacy-buttons,.flight-mining-control,.legacy-moon-drill) .legacy-button:enabled:hover:active :is(img,.utility-face,.load,.cargo-blink,.tracking-blink,.pulse),
.ship-hud-root :is(.legacy-buttons,.flight-mining-control,.legacy-moon-drill) .legacy-button:enabled:hover:active::before,
.ship-hud-root :is(.legacy-buttons,.flight-mining-control,.legacy-moon-drill) .legacy-button:enabled:hover:active::after { translate: 0 2px; }
.ship-hud-root .fighter-toggle[aria-pressed="true"]::before {
  content: ""; position: absolute; inset: 2px; border-radius: 50%; border: 1px solid #73c9ff;
  box-shadow: inset 0 0 8px #30b4efad; pointer-events: none;
}
.ship-hud-root .legacy-button:disabled { opacity: .3; cursor: default; }
.ship-hud-root .legacy-button.options { background: transparent; width: 20px; height: 20px; }
.ship-hud-root .legacy-button.options img { width: 16px; height: 16px; }
.ship-hud-root .legacy-button:is(.options,.fighter-toggle) img { filter: drop-shadow(0 1px 1px #000) drop-shadow(0 0 1px #000); }
/* The visible bottom of the 72px-radius, 90-degree release sector.
   The transparent corners must not release control or steal gauge clicks. */
.ship-hud-root .legacy-button.release {
  width: 104px; height: 44px; border-radius: 0;
  clip-path: path("M 24 0 H 80 L 102.912 22.912 A 72 72 0 0 1 1.088 22.912 Z");
  background: url("${ship}buttonbody.png") center / contain no-repeat;
}
.ship-hud-root .legacy-button.release::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  mask: url("${ship}releasearrow.png") center / contain no-repeat;
  background: #ac5428; opacity: .5;
}
.ship-hud-root .legacy-button.release:enabled:is(:hover,:focus-visible) { filter: none; }
.ship-hud-root .legacy-button.release:enabled:is(:hover,:focus-visible)::after { opacity: 1; }
.ship-hud-root .legacy-buttons .legacy-button[aria-pressed="true"]::before,
.ship-hud-root .legacy-button :is(.load,.cargo-blink,.tracking-blink) {
  position: absolute; inset: 0; pointer-events: none;
  mask: url("${ship}utilbtnglow.png") center / contain no-repeat;
  background: var(--theme-focus, #58a7bf);
}
.ship-hud-root .legacy-buttons .legacy-button[aria-pressed="true"]::before { content: ""; opacity: .6; }
.ship-hud-root .legacy-button :is(.load,.cargo-blink,.tracking-blink) { opacity: 0; }
.ship-hud-root .legacy-button :is(.cargo-blink,.tracking-blink) { background: #fff; mix-blend-mode: plus-lighter; }
/* HudReadout ends 122 px left of the dial center. At the left drag limit
   reserve room for the longest number, shortening only the leaders. */
.ship-hud-root .health-readout {
  position: absolute; top: 22px; left: max(278px, 606px - var(--hud-left-room, 600px)); right: 722px;
  min-width: max-content; pointer-events: none;
  text-align: right; color: #efefef; font: var(--eve-small, 12px)/14px var(--font-small); white-space: nowrap;
}
.ship-hud-root .health-readout > div { position: relative; padding-right: 2px; }
.ship-hud-root .health-readout > div::after {
  position: absolute; content: ""; left: 100%; top: 6px; height: 1px;
  width: clamp(0px, var(--hud-left-room, 600px) + 2px - 100%, 130px);
  background: linear-gradient(#ffffff26, #ffffff26), rgb(10% 10% 10% / .5);
}
.ship-hud-root .legacy-speed { cursor: pointer; clip-path: polygon(7% 72%,93% 72%,93% 100%,7% 100%); pointer-events: auto; }
.ship-hud-root button.legacy-throttle { position: absolute; width: 12px; height: 12px; min-width: 0; min-height: 0;
  border: 0; padding: 0; background: transparent center / contain no-repeat; }
.ship-hud-root button.legacy-throttle:focus-visible { outline: 1px solid currentColor; }
.ship-hud-root .legacy-button.fighter-toggle, .ship-hud-root .legacy-button.fighter-toggle img {
  width: 24px; height: 24px; background-image: none;
}
.ship-hud-root.with-compass .fighter-toggle { translate: 16px 0; }
.ship-hud-root.fighters-attached [data-name="slotsContainer"] { display: none; }
.ship-hud-root.fighter-ship-selected::before,
.ship-hud-root.fighter-ship-selected::after {
  content: ""; position: absolute; top: 50%; left: 50%; translate: -50% -50%;
  width: 172px; height: 172px; pointer-events: none;
}
.ship-hud-root.fighter-ship-selected::before {
  background: url("/client-res/ui/texture/classes/shipui/fighters/selectionringlarge.png") center / contain no-repeat;
  animation: fighter-select-in 200ms;
}
.ship-hud-root.fighter-ship-selected::after {
  background: url("/client-res/ui/texture/classes/shipui/fighters/selectionbracketlarge.png") center / contain no-repeat;
  animation: fighter-flash 200ms;
}
.ship-hud-root.with-compass.fighter-ship-selected::before,
.ship-hud-root.with-compass.fighter-ship-selected::after { width: 206px; height: 206px; }
@keyframes fighter-select-in { from { opacity: .2; } }
@keyframes fighter-flash { from { filter: brightness(3); } to { filter: brightness(1); } }
.ship-hud-root .legacy-health { pointer-events:auto; clip-path: polygon(0 0,100% 0,100% 100%,75% 100%,63% 63%,37% 63%,25% 100%,0 100%); }
.ship-hud-root .legacy-heat { pointer-events: auto; clip-path: ellipse(50% 100% at 50% 100%); }
.ship-hud-root .legacy-buttons { position: absolute; right: 680px; top: 49px; width: 64px; height: 132px; }
.ship-hud-root .legacy-buttons.with-readout { top: 64px; }
.ship-hud-root .legacy-buttons.zoom { width: 92px; }
.ship-hud-root .legacy-buttons:not(.zoom) .zoom { display: none; }
`;

type Lines = readonly (string | { text: string; color: string } | TooltipValue)[];

/** Controls arranged around ShipUI's 160 px gauges. The button group is anchored at its right edge. */
export class LegacyHudControls {
  readonly root = document.createElement("div");
  readonly placement = new LegacyHudPosition();
  readonly compass = new LegacyCompass(this.root);
  onSetSpeed: (ratio: number) => void = () => {};
  onDropOnCargo: (data: DataTransfer, shift: boolean) => void = () => {};
  onSafetySelector: (at: DOMRect | null, button?: HTMLButtonElement) => void = () => {};
  onCommand: (cmd: string) => void = () => {};
  onRackDisabled: () => void = () => {};
  overloadAllowed: () => boolean | null = () => null;
  healthFacts: (index: number) => { hp: number; max: number; resists: readonly { icon: string | null; percent: number }[] } | null = () => null;
  tooltipRows: ((module: HudModule) => readonly ModuleTooltipRow[] | null) | null = null;
  moduleWarning: ((module: HudModule) => SafetyWarning | null) | null = null;
  word: (label: string) => string | null = () => null;
  wordWith: ((label: string, args: Readonly<Record<string, unknown>>) => string | null) | null = null;
  onDropSlot: ((toFlag: number, fromFlag: number, peel: boolean) => void) | null = null;
  private readonly buttons = document.createElement("div");
  readonly tacticalOverlay = new TacticalOverlayPreference();
  private tacticalButton!: HTMLButtonElement;
  private scannerButton!: HTMLButtonElement;
  private readonly menu = new ContextMenu();
  private readonly scanner = new HudScannerMenu(cmd => this.onCommand(cmd), path => this.word(path));
  private readonly cameras = new Map<CameraMode, HTMLButtonElement>();
  private readonly trackingBlink = document.createElement("span");
  private readonly off: (() => void)[] = [];
  private readonly readout = document.createElement("div");
  private readonly gaugeTip = new GaugeTooltip();
  private speedPortionAtPointer = .5;
  private readonly load = document.createElement("div");
  private readonly cargoBlink = document.createElement("div");
  private safety!: LegacySafetyButton;
  private release!: HTMLButtonElement;
  private autopilot!: HTMLButtonElement;
  private cargo!: HTMLButtonElement;
  private lastReadout = "";
  private readoutMode: boolean | null = null;
  private lastShip: number | null = null;
  private holds: readonly HudHold[] = [];
  private trackingKey: string | null = null;
  private tracked = "cargo";
  private reading: HudHold | undefined;
  private state: ShipHudState | null = null;
  protected get controllingStructure(): boolean { return !!this.state?.controllingStructure; }
  protected get rackShipID(): number | null { return this.state?.shipID ?? null; }

  private fighters: { toggle: () => void; selectShip: (ctrl: boolean) => void; reset: () => void } | null = null;
  private fighterButton!: HTMLButtonElement;

  /** Only an in-space controller with tubes owns the switch and the navigation highlight. */
  bindFighters(toggle: () => void, selectShip: (ctrl: boolean) => void, reset: () => void): () => void {
    const actions = { toggle, selectShip, reset };
    this.fighters = actions;
    this.placement.carrier(true);
    this.fighterButton.hidden = false;
    return () => {
      if (this.fighters !== actions) return;
      this.fighters = null;
      this.placement.carrier(false);
      this.fighterButton.hidden = true;
      this.showFighters(false, false);
    };
  }

  showFighters(attached: boolean, selected: boolean): void {
    if (attached && !this.root.classList.contains("fighters-attached")) this.clearModuleTip();
    this.root.classList.toggle("fighters-attached", attached);
    this.root.classList.toggle("fighter-ship-selected", selected);
    this.fighterButton.setAttribute("aria-pressed", String(attached));
  }

  get cameraButton(): HTMLButtonElement { return this.cameras.get("orbit")!; }

  private button(position: UtilityButton | readonly [number, number], name: string, path: string | null, click: (event: MouseEvent) => void,
    clickSound = "ui_button_soft4_play"): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "legacy-button";
    b.dataset.name = name;
    const utility = typeof position === "string";
    const parent = utility ? this.buttons : this.root;
    if (utility) {
      Object.assign(b.style, utilityPosition(position));
      const face = document.createElement("span");
      face.className = "utility-face";
      face.setAttribute("aria-hidden", "true");
      b.append(face);
    } else {
      b.style.left = position[0] + "px";
      b.style.top = position[1] + "px";
    }
    b.setAttribute("aria-label", name);
    if (path) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = path;
      b.append(img);
    }
    b.addEventListener("mouseenter", () => { if (!b.disabled) void playUiEvent("ui_button_soft1_play"); });
    b.addEventListener("click", e => {
      e.stopPropagation();
      hideLabelShortcutTooltip();
      void playUiEvent(clickSound);
      click(e);
    });
    parent.append(b);
    return b;
  }

  private tip(el: HTMLElement, title: string | (() => string), cmd = "", lines: () => Lines = () => [], options: { pointer?: "right"; wrap?: boolean } = {}) {
    el.addEventListener("mouseenter", () => tooltipDue(el, () => {
      if (el.matches(":disabled")) return;
      const pointer = options.pointer ?? (hudSettingNow("shipuialigntop") ? "top" : "bottom");
      showLabelShortcutTooltip(el, typeof title === "string" ? title : title(), cmd ? shortcutOf(cmd) : "", lines(), pointer, !options.wrap);
    }));
    el.addEventListener("mouseleave", hideLabelShortcutTooltip);
  }

  protected speedButton(name: "StopButton" | "MaxSpeedButton", left: number, top: number,
    icon: string, command: () => void): void {
    const stop = name === "StopButton";
    const hint = () => stop ? this.word(SPEED_HINT.stop) ?? "Stop the ship"
      : fullSpeedHint(this.state?.maxSpeed ?? null, this.wordWith);
    const el = document.createElement("button");
    el.type = "button";
    el.dataset.name = name;
    el.dataset.uiPointer = stop ? HUD_POINTERS.stop : HUD_POINTERS.fullSpeed;
    el.className = "legacy-hit legacy-throttle";
    el.style.left = left + "px";
    el.style.top = top + "px";
    el.style.backgroundImage = "url(" + icon + ")";
    el.ariaLabel = hint();
    el.addEventListener("mouseenter", () => { void playUiEvent("ui_button_soft1_play"); });
    el.addEventListener("focus", () => { el.ariaLabel = hint(); });
    el.addEventListener("click", e => {
      e.stopPropagation();
      hideLabelShortcutTooltip();
      if (this.controllingStructure) return;
      void playUiEvent("ui_button_soft4_play");
      command();
    });
    this.tip(el, hint);
    this.root.append(el);
  }

  protected buildControls(pick: HTMLElement, hp: HTMLElement, cap: HTMLElement, heatPick: HTMLElement, outline: HTMLElement): void {
    pick.classList.add("legacy-speed");
    pick.setAttribute("aria-label", "Set speed");
    const portion = (e: MouseEvent) => {
      const rect = pick.getBoundingClientRect();
      return gaugeSpeedFraction(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
    };
    const followPointer = (e: MouseEvent) => { this.speedPortionAtPointer = portion(e); };
    pick.addEventListener("mouseenter", followPointer);
    pick.addEventListener("mousemove", followPointer);
    pick.addEventListener("click", e => {
      e.stopPropagation();
      if (!this.state || this.state.warping || this.controllingStructure) return;
      void playUiEvent("ui_button_soft4_play");
      this.onSetSpeed(portion(e));
    });
    this.gaugeTip.bind(pick, "speed", outline);
    hp.classList.add("legacy-health");
    outline.dataset.uiPointer = HUD_POINTERS.center;
    hp.dataset.uiPointer = HUD_POINTERS.health;
    cap.dataset.uiPointer = HUD_POINTERS.capacitor;
    heatPick.className = "legacy-heat";
    this.gaugeTip.bind(hp, "health", outline);
    this.gaugeTip.bind(cap, "capacitor", outline);
    this.gaugeTip.bind(heatPick, "heat", outline);

    this.buttons.className = "legacy-buttons";
    this.buttons.dataset.uiPointer = HUD_POINTERS.buttons;
    this.root.append(this.buttons);
    cameraChoices.forEach(({ mode, command, name, path }, i) => {
      const icon = ["Grid", "Orbit", "FirstPerson"][i];
      const b = this.button(mode, name, ship + "iconcamera" + icon!.toLowerCase() + ".png", () => this.onCommand(command));
      b.dataset.uiPointer = HUD_POINTERS[mode];
      this.cameras.set(mode, b);
      this.tip(b, () => this.word(path) ?? name, command, () => {
        const description = this.word(path + "_description");
        return [
          ...(description ? [description] : []),
          ...cameraHints(mode, this.word, shortcutOf).map(row => ({ ...row, shortcut: true })),
        ];
      }, { pointer: "right", wrap: true });
    });
    this.trackingBlink.className = "tracking-blink";
    this.cameraButton.append(this.trackingBlink);
    this.cameraButton.setAttribute("aria-haspopup", "menu");
    this.cameraButton.setAttribute("aria-expanded", "false");
    this.cameraButton.addEventListener("click", () => this.menu.close());
    this.cameraButton.addEventListener("contextmenu", e => {
      e.preventDefault(); e.stopPropagation();
      hideLabelShortcutTooltip();
      this.menu.open(e.clientX, e.clientY, [{
        label: this.word("UI/Commands/" + TRACK_COMMAND) ?? "Toggle automatic tracking",
        checked: this.cameraButton.dataset.tracking === "true", checkbox: true,
        run: () => this.onCommand(TRACK_COMMAND),
      }], this.cameraButton);
    });
    this.cargo = this.button("cargo", "Holds & Bays", icons + "44_32_10.png", () =>
      this.onCommand("OpenCargoHoldOfActiveShip"));
    this.cargo.dataset.uiPointer = HUD_POINTERS.cargo;
    this.load.className = "load";
    this.cargoBlink.className = "cargo-blink";
    this.cargo.append(this.load, this.cargoBlink);
    this.tip(this.cargo, () => this.word("Tooltips/Hud/CargoHold") ?? "Holds & Bays", "OpenCargoHoldOfActiveShip",
      () => this.state?.controllingStructure
        ? [this.word("Tooltips/Hud/CargoHoldStructure_description") ?? "Open structure cargo"]
        : holdRows(this.holds, this.tracked));
    this.cargo.addEventListener("contextmenu", e => {
      e.preventDefault(); e.stopPropagation();
      hideLabelShortcutTooltip();
      if (!this.holds.length || this.state?.controllingStructure) return;
      const key = this.trackingKey;
      const sub = holdMenu(this.holds, this.tracked,
        name => this.wordWith?.(TRACKED_HOLD, { holdName: name }) ?? `${name} (tracked)`,
        hold => { if (key === this.trackingKey) this.chooseHold(hold); });
      this.menu.open(e.clientX, e.clientY, [{ path: TRACK_HOLD, label: this.word(TRACK_HOLD) ?? "Track Hold / Bay", sub }]);
    });
    this.cargo.addEventListener("dragover", e => { if (e.dataTransfer) e.preventDefault(); });
    this.cargo.addEventListener("drop", e => {
      if (!e.dataTransfer) return;
      e.preventDefault(); e.stopPropagation();
      hideLabelShortcutTooltip();
      this.onDropOnCargo(e.dataTransfer, e.shiftKey);
    });
    const tactical = this.tacticalButton = this.button("overlay", "Tactical overlay", icons + "44_32_42.png",
      () => this.tacticalOverlay.toggle());
    tactical.dataset.uiPointer = HUD_POINTERS.tacticalOverlay;
    this.tip(tactical, () => this.tacticalOverlay.active
      ? this.word("UI/Inflight/HideTacticalOverview") ?? "Hide Tactical Overlay"
      : this.word("UI/Inflight/ShowTacticalOverlay") ?? "Show Tactical Overlay", "CmdToggleTacticalOverlay");
    const scan: HTMLButtonElement = this.scannerButton = this.button("scanner", "Scanner", "/client-res/ui/texture/classes/sensorsuite/radar.png",
      e => { if (e.detail === 0) this.scanner.open(scan); });
    scan.dataset.uiPointer = HUD_POINTERS.scanner;
    scan.classList.add("scanner");
    scan.setAttribute("aria-haspopup", "menu");
    scan.setAttribute("aria-expanded", "false");
    scan.addEventListener("keydown", e => {
      // Let Space activate the focused button on keyup before the desktop
      // can redirect focus to chat. Ctrl+Space still stops the ship.
      if (e.key === " " && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) e.stopPropagation();
    });
    scan.addEventListener("pointerdown", e => {
      if (scan.disabled || !e.isPrimary || e.button !== 0) return;
      e.stopPropagation();
      this.menu.close();
      this.scanner.open(scan, e);
    });
    this.tip(scan, () => this.word("Tooltips/Hud/Scanners") ?? "Scanners", "", () => [{
      text: this.word("Tooltips/Hud/Scanners_description") ?? "Select a scanner or open the solar system map. Press and drag to choose a tool, or click to keep the menu open.",
      color: "rgb(153,153,153)",
    }], { wrap: true });
    this.autopilot = this.button("autopilot", "Autopilot", icons + "44_32_12.png", () => this.onCommand("CmdToggleAutopilot"));
    this.autopilot.dataset.uiPointer = HUD_POINTERS.autopilot;
    this.tip(this.autopilot, () => this.autopilot.getAttribute("aria-pressed") === "true"
      ? this.word("UI/Inflight/DeactivateAutopilot") ?? "Deactivate Autopilot"
      : this.word("UI/Inflight/ActivateAutopilot") ?? "Activate Autopilot", "CmdToggleAutopilot");
    for (const [name, command, icon, button] of [["Zoom in", "CmdZoomIn", 43, "zoomIn"], ["Zoom out", "CmdZoomOut", 44, "zoomOut"]] as const) {
      const b = this.button(button, name, icons + "44_32_" + icon + ".png", () => this.onCommand(command));
      b.classList.add("zoom");
      b.setAttribute("data-window-zoom", "");
      this.tip(b, () => this.word(command === "CmdZoomIn" ? "UI/Inflight/ZoomIn" : "UI/Inflight/ZoomOut") ?? name, command);
    }

    const safety = this.button([520, 10], "Safety", null, () => {
      if (safety.getAttribute("aria-expanded") === "true") return;
      this.onSafetySelector(safety.getBoundingClientRect(), safety);
    }, "ui_expand_play");
    safety.dataset.uiPointer = HUD_POINTERS.safety;
    this.safety = new LegacySafetyButton(safety, () => this.wordWith);

    this.release = this.button([547, 127], "Release control", null,
      () => this.onCommand("ReleaseControl"));
    this.release.hidden = true;
    this.release.dataset.uiPointer = HUD_POINTERS.release;
    this.release.classList.add("release");
    this.tip(this.release, () => this.releaseLabel());

    const switcher = this.fighterButton = this.button([658, 142], "Toggle fighter controls",
      "/client-res/ui/texture/classes/shipui/fighters/togglemodules_up.png", () => this.fighters?.toggle());
    switcher.hidden = true;
    switcher.dataset.uiPointer = HUD_POINTERS.fighters;
    switcher.classList.add("fighter-toggle");
    this.tip(switcher, () => this.word(H + "ClickToToggle") ?? "Switch between ship modules and fighters");
    switcher.addEventListener("contextmenu", e => {
      e.preventDefault();
      e.stopPropagation();
      if (!hudSettingNow("detachFighterUI")) return;
      hideLabelShortcutTooltip();
      this.menu.open(e.clientX, e.clientY, [
        { label: this.word("UI/Inflight/ResetFighterPosition") ?? "Reset fighter position", run: () => this.fighters?.reset() },
      ]);
    });
    this.off.push(this.placement.bind(this.root, cap, ctrl => this.fighters?.selectShip(ctrl)));

    const gear: HTMLButtonElement = this.button([659, 164], "HUD options", icons + "73_16_50.png", () => this.options(gear), "ui_expand_play");
    gear.classList.add("options");
    gear.setAttribute("aria-haspopup", "menu");
    gear.setAttribute("aria-expanded", "false");
    gear.dataset.uiPointer = HUD_POINTERS.settings;
    this.tip(gear, () => this.word("UI/Inflight/Options") ?? "HUD options");
    this.readout.className = "health-readout";
    this.readout.dataset.uiPointer = HUD_POINTERS.readout;
    for (const { name } of HEALTH_POOLS) {
      const value = document.createElement("div");
      value.dataset.name = name.toLowerCase();
      value.setAttribute("aria-label", name);
      this.readout.append(value);
    }
    this.root.append(this.readout);
    this.off.push(
      hudSetting("showSensorOverlay").subscribe(on => this.compass.enabled(on)),
      hudSetting("hudButtonsExpanded").subscribe(on => { this.buttons.hidden = !on; }),
      hudSetting("showZoomBtns").subscribe(on => this.buttons.classList.toggle("zoom", on)),
      hudSetting("viewTactical").subscribe(() => this.syncTacticalButton()),
      hudSetting("viewTactical_camTactical").subscribe(() => this.syncTacticalButton()),
      hudSetting("showReadout").subscribe(on => {
        this.readout.hidden = !on;
        this.readoutMode = null;
        this.buttons.classList.toggle("with-readout", on);
      }),
      hudSetting("showModuleTooltips").subscribe(on => { if (!on) this.clearModuleTip(); }),
      hudSetting("shipuialigntop").subscribe(on => {
        this.clearModuleTip();
        this.gaugeTip.clear();
        this.root.style.top = on ? "0" : "";
        this.root.style.bottom = on ? "auto" : "";
      }),
    );
  }

  private sensorFilters?: ReturnType<typeof bindSensorFilters>;

  bindSensorFilters(settings: SensorPreferences) {
    this.sensorFilters?.dispose();
    this.sensorFilters = bindSensorFilters(this.compass.filters, settings, path => this.word(path), () => this.onCommand("CmdToggleSensorOverlay"));
  }

  /** Reads the same state as the Log window and the message frame's close button. */
  private moveMessages(): ContextEntry {
    const moving = get(combatMovingMode);
    const command = moving ? "ExitMessageMovingMode" : "EnterMessageMovingMode";
    const fallback = moving ? "Exit Moving Mode for Messages" : "Enter Moving Mode for Messages";
    return { label: this.word("UI/Accessories/Log/" + command) ?? fallback, run: () => this.onCommand(command) };
  }

  private options(anchor: HTMLButtonElement): void {
    const check = (key: HudSettingName, label: string, text: string, disabled?: string): HudOption => ({
      label: this.word(label.startsWith("/") ? label : H + label) ?? text, checked: hudSettingNow(key), checkbox: true, disabled, reload: key !== "shipuialigntop",
      run: () => {
        const on = !hudSettingNow(key);
        setHudSetting(key, on);
        if (key === "hudButtonsExpanded") void playUiEvent(on ? "ui_expand_play" : "ui_collapse_play");
      },
    });
    toggleHudOptions(this.menu, anchor, () => [
      check("showPassiveModules", "DisplayPassiveModules", "Display Passive Modules"),
      check("showEmptySlots", "DisplayEmptySlots", "Display Empty Slots"),
      check("showReadout", "DisplayReadout", "Display Readout"),
      check("readoutType", "DisplayReadoutAsPercentage", "Display Readout as Percentage",
        hudSettingNow("showReadout") ? undefined : "Enable Display Readout first"),
      check("hudButtonsExpanded", "DisplayUtilityButtons", "Display Utility Buttons"),
      check("showZoomBtns", "DisplayZoomButtons", "Display Zoom Buttons",
        hudSettingNow("hudButtonsExpanded") ? undefined : "Enable Display Utility Buttons first"),
      check("showModuleTooltips", "DisplayModuleTooltips", "Display Module Tooltips"),
      { ...check("showSensorOverlay", "DisplaySensorOverlay", "Display Sensor Overlay"), pointer: HUD_POINTERS.sensorSetting },
      null,
      check("lockModules", "LockModulesInPlace", "Lock Modules in Place"),
      check("BlinkCargoHudIcon", "BlinkCargo", "Blink Cargo Button"),
      check("lockOverload", "LockOverloadState", "Lock Overload State"),
      check("shipuialigntop", "AlignHUDToTop", "Align HUD to Top"),
      check("shipHudAboveFullscreen", ABOVE_FULLSCREEN, "Always Above Fullscreen Views"),
      null,
      { label: this.word("UI/Inflight/NotifySettingsWindow/DamageAlertSettings") ?? "Configure Ship Health Alert Settings",
        run: () => this.onCommand("OpenDamageAlertSettings") },
      this.moveMessages(),
      null,
      { label: "Enable new HUD preview", run: () => this.onCommand("ToggleNewHud") },
    ]);
  }

  private syncTacticalButton(): void {
    this.tacticalButton.disabled = this.tacticalOverlay.setting === null;
    this.tacticalButton.setAttribute("aria-pressed", String(this.tacticalOverlay.active));
  }

  cameraChanged(mode: CameraMode, tracking: boolean, system: number | null): void {
    this.syncTacticalButton();
    this.scannerButton.disabled = scannerButtonDisabled(system);
    if (this.scannerButton.disabled) this.scanner.close();
    const alternates = alternateCamerasAllowed(system);
    const locked = this.tacticalOverlay.camera === "jump" || lockedOrbit(system);
    for (const [id, button] of this.cameras) {
      button.setAttribute("aria-pressed", String(id === mode));
      button.disabled = locked || (!alternates && id !== "orbit");
    }
    const orbit = this.cameraButton;
    const previous = orbit.dataset.tracking;
    if (previous === String(tracking)) return;
    orbit.dataset.tracking = String(tracking);
    orbit.querySelector("img")!.src = ship + (tracking ? "iconcameratracking.png" : "iconcameraorbit.png");
    if (previous === undefined || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const pulse of this.trackingBlink.getAnimations()) pulse.cancel();
    this.trackingBlink.animate([
      { opacity: 0 }, { opacity: .9, offset: 1 / 7 }, { opacity: 0, offset: 1 / 7 },
      { opacity: .9, offset: 2 / 7 }, { opacity: 0, offset: 2 / 7 }, { opacity: .9, offset: 3 / 7 }, { opacity: 0 },
    ], { duration: 1050 });
  }

  setSafetyLevel(level: 0 | 1 | 2 | null, reason: SafetyLockReason = null): void {
    this.safety.set(level, reason);
  }
  blinkSafety(alert = true): void { this.safety.blink(alert); }

  setHolds(holds: readonly HudHold[], shipTypeID: number | null, pilotID?: number): void {
    this.holds = holds;
    const key = holdKey(pilotID, shipTypeID);
    if (this.trackingKey !== key) {
      this.trackingKey = key;
      this.tracked = "cargo";
      this.reading = undefined;
      try {
        if (key) this.tracked = localStorage.getItem(key) || localStorage.getItem("companion.ui.trackedHold." + shipTypeID) || "cargo";
      } catch { /* Keep the default hold. */ }
    }
    this.updateCargo();
  }

  private chooseHold(key: string): void {
    if (!this.holds.some(h => h.key === key)) return;
    this.tracked = key;
    try { if (this.trackingKey) localStorage.setItem(this.trackingKey, key); }
    catch { /* The selection lasts for this hull. */ }
    this.updateCargo();
  }

  private updateCargo(): void {
    const current = trackedHold(this.holds, this.tracked);
    const last = this.reading;
    if (last?.key === current?.key && last?.used === current?.used && last?.capacity === current?.capacity) return;
    this.reading = current;
    const { top, opacity } = holdGlow(current);
    this.load.style.clipPath = `inset(${top}px 0 0)`;
    this.load.style.opacity = String(opacity);
    if (holdChanged(last, current) && hudSettingNow("BlinkCargoHudIcon")) {
      this.cargoBlink.getAnimations().forEach(animation => animation.cancel());
      this.cargoBlink.animate([{ opacity: 0 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 1250 });
    }
  }

  setAutopilot(on: boolean): void {
    if (this.autopilot.getAttribute("aria-pressed") !== String(on)) this.autopilot.setAttribute("aria-pressed", String(on));
  }

  private releaseLabel(): string {
    return this.state?.controllingFlex
      ? this.word(H + "BoardPreviousShipFromFlex") ?? "Board Previous Ship"
      : this.word(H + "ReleaseControl") ?? "Release Control";
  }

  protected updateControls(state: ShipHudState, now: number, healthSampled: boolean): void {
    this.state = state;
    const fixed = !!state.controllingStructure;
    if (fixed) {
      const label = this.releaseLabel();
      if (this.release.ariaLabel !== label) this.release.ariaLabel = label;
    }
    if (this.release.hidden === fixed || this.lastShip !== (state.shipID ?? null)) {
      this.gaugeTip.clear();
      this.reading = undefined;
      this.load.hidden = this.cargoBlink.hidden = fixed;
      this.lastShip = state.shipID ?? null;
      this.autopilot.disabled = fixed;
      this.release.hidden = !fixed;
      this.root.classList.toggle("structure-control", fixed);
      for (const selector of ["StopButton", "MaxSpeedButton"]) {
        const b = this.root.querySelector<HTMLElement>('[data-name="' + selector + '"]');
        if (b) b.hidden = fixed;
      }
    }
    if (this.gaugeTip.active) {
      this.gaugeTip.update(now, kind => kind === "speed"
        ? speedReading(state, this.speedPortionAtPointer, this.wordWith)
        : gaugeReadings(kind, state, (label, args) => this.wordWith?.(label, args) ?? null, this.healthFacts),
        hudSettingNow("shipuialigntop"));
    }
    if (this.readout.hidden) return;
    const percent = hudSettingNow("readoutType");
    if (!healthSampled && this.readoutMode === percent) return;
    this.readoutMode = percent;
    const rows = healthReadout(state, percent, this.wordWith);
    const text = rows.join("|");
    if (text === this.lastReadout) return;
    this.lastReadout = text;
    rows.forEach((row, i) => { this.readout.children[i]!.textContent = row; });
  }

  private modulePanel: HTMLDivElement | null = null;
  private modulePosition: ReturnType<typeof followLegacyEffects> | null = null;
  private moduleTimer: ReturnType<typeof setTimeout> | null = null;

  clearModuleTip(fade = false): void {
    if (this.moduleTimer !== null) clearTimeout(this.moduleTimer);
    this.moduleTimer = null;
    this.modulePosition?.disconnect();
    this.modulePosition = null;
    const panel = this.modulePanel;
    if (!panel) return;
    this.modulePanel = null;
    notePanelClosed();
    if (fade) foldPanelAway(panel, () => panel.remove());
    else panel.remove();
  }

  /** Ability buttons and module slots share the same delayed, live panel. */
  showRackTip(el: HTMLElement, read: () => readonly ModuleTooltipRow[], top = () => hudSettingNow("shipuialigntop")) {
    this.clearModuleTip();
    if (!hudSettingNow("showModuleTooltips")) return;
    hideLabelShortcutTooltip();
    let previous = "";
    const refresh = () => {
      if (!el.isConnected || !el.matches(":hover") || !hudSettingNow("showModuleTooltips")) {
        this.clearModuleTip();
        return;
      }
      const contents = read();
      if (!contents.length) { this.clearModuleTip(); return; }
      const key = JSON.stringify(contents);
      const fresh = this.modulePanel === null;
      const panel = this.modulePanel ??= document.createElement("div");
      if (fresh) {
        panel.className = "legacy-module-tooltip";
        panel.setAttribute("role", "tooltip");
      }
      if (previous !== key) {
        drawModuleTooltip(panel, contents);
        previous = key;
      }
      this.modulePosition ??= followLegacyEffects(panel, el);
      this.modulePosition.update(top());
      if (fresh) fadePanelIn(panel);
      this.moduleTimer = setTimeout(refresh, 1000);
    };
    this.moduleTimer = setTimeout(refresh, panelDelay(false, moduleTooltipDelay()));
  }

  protected moduleTip(el: HTMLElement, current: () => HudModule): void {
    el.addEventListener("mouseenter", () => this.showRackTip(el, () => {
      const mod = current();
      const rows = this.tooltipRows?.(mod);
      const contents: readonly ModuleTooltipRow[] = rows?.length ? rows : [{ icon: mod.icon, iconSize: 26, text: mod.name ?? "Module" }];
      const warning = this.moduleWarning?.(mod);
      return warning ? [...contents, safetyWarningRow(warning, this.wordWith)] : contents;
    }));
    el.addEventListener("mouseleave", () => this.clearModuleTip(true));
    el.addEventListener("contextmenu", () => this.clearModuleTip());
    el.addEventListener("dragstart", () => this.clearModuleTip());
  }

  /** Popups live on the document, outside the layer hidden by Ctrl+F9 and fullscreen views. */
  closePopups(): void {
    this.clearModuleTip();
    this.gaugeTip.clear();
    if (this.safety.element.getAttribute("aria-expanded") === "true") this.onSafetySelector(null);
    this.sensorFilters?.close();
    this.scanner.close();
    this.menu.close();
    hideLabelShortcutTooltip();
  }

  protected disposeControls(): void {
    this.closePopups();
    this.sensorFilters?.dispose();
    for (const off of this.off) off();
  }
}

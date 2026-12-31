import type { SafetyLevel, SafetyLockReason } from "../space/crimewatch.ts";
import type { TooltipWord } from "./moduleTooltip.ts";
import { hideLabelShortcutTooltip, showLabelShortcutTooltip, tooltipDue } from "./labelShortcutTooltip.ts";
import { hudSettingNow } from "../store/hudSettings.ts";
import { playUiEvent } from "./uiAudio.ts";
import { SAFETY_SOUNDS, safetyHint } from "./legacySafety.ts";
import { hudTint, SAFETY_TINTS } from "./hudColors.ts";

export const LEGACY_SAFETY_STYLE = `
.ship-hud-root .legacy-button.safety {
  width: 24px; height: 24px; clip-path: none; overflow: visible; isolation: isolate;
  --legacy-button-size: 24px;
}
.ship-hud-root .safety > * { position: absolute; pointer-events: none; }
.ship-hud-root .safety::before {
  content: ""; position: absolute; inset: 0; background: #000c; z-index: -1;
  mask: url("/client-res/ui/texture/classes/shipui/utilbtnglow.png") center / contain no-repeat;
}
.ship-hud-root .safety .led {
  inset: -4px; background: var(--led);
  mask: url("/client-res/ui/texture/charactercreation/radiobuttoncolor.dds") center / contain no-repeat;
}
.ship-hud-root .safety .bezel {
  inset: -4px; opacity: .4;
  background: url("/client-res/ui/texture/charactercreation/radiobuttonback.dds") center / contain no-repeat,
              url("/client-res/ui/texture/charactercreation/radiobuttonshadow.dds") center / contain no-repeat;
}
.ship-hud-root .safety:enabled:active { background-position: center calc(50% + 1px); }
.ship-hud-root .safety:enabled:active :is(.bezel,.led) { translate: 0 1px; }
.ship-hud-root .safety .safety-lock {
  inset: -2px; opacity: 0; transition: opacity 300ms; z-index: 1;
}
.ship-hud-root .safety[data-locked] .safety-lock { opacity: 1; }
.ship-hud-root .safety .safety-lock i {
  position: absolute; inset: 0; background: var(--hud-safe, #29f24b); opacity: 0;
  mask: var(--stage) center / contain no-repeat;
}
.ship-hud-root .safety .safety-lock i:nth-child(1) {
  --stage: url("/client-res/ui/texture/classes/shipui/sectrans00.png"); inset: 1px;
}
.ship-hud-root .safety .safety-lock i:nth-child(2) {
  --stage: url("/client-res/ui/texture/classes/shipui/sectrans01.png");
}
.ship-hud-root .safety .safety-lock i:nth-child(3) {
  --stage: url("/client-res/ui/texture/classes/shipui/sectrans02.png");
}
.ship-hud-root .safety .safety-lock i:nth-child(4) {
  --stage: url("/client-res/ui/texture/classes/shipui/sectrans03.png");
}
.ship-hud-root .safety[data-locked] i:nth-child(1) { animation: lock-outer 600ms 200ms both; }
.ship-hud-root .safety[data-locked] i:nth-child(2) { animation: lock-middle 300ms 600ms both; }
.ship-hud-root .safety[data-locked] i:nth-child(3) { animation: lock-inner 300ms 1200ms both; }
.ship-hud-root .safety[data-locked] i:nth-child(4) { animation: lock-center 200ms 1800ms both; }
@keyframes lock-outer { 0%,100% { opacity: 0 } 33%,66% { opacity: .6 } }
@keyframes lock-middle { from { opacity: 0; rotate: 0deg } 67% { opacity: 1; rotate: 45deg } to { opacity: .5; rotate: 45deg } }
@keyframes lock-inner { from { opacity: 0; rotate: 45deg } to { opacity: 1; rotate: 0deg } }
@keyframes lock-center { from { opacity: 0 } to { opacity: 1 } }
`;

/** The round HUD has a hint on hover and a persistent selector on click. */
export class LegacySafetyButton {
  readonly element: HTMLButtonElement;
  private readonly led = document.createElement("span");
  private level: SafetyLevel | null = null;
  private reason: SafetyLockReason = null;
  private blinkAnimation: Animation | null = null;

  constructor(button: HTMLButtonElement, words: () => TooltipWord | null) {
    this.element = button;
    button.classList.add("safety");
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.disabled = true;
    const bezel = document.createElement("span"), lock = document.createElement("span");
    bezel.className = "bezel";
    this.led.className = "led";
    lock.className = "safety-lock";
    for (let index = 0; index < 4; index++) lock.appendChild(document.createElement("i"));
    button.append(bezel, this.led, lock);
    const hint = () => tooltipDue(button, () => {
      if (this.level === null || button.getAttribute("aria-expanded") === "true" || !button.matches(":hover,:focus-visible")) return;
      const { title, lines } = safetyHint(this.level, this.reason, words());
      showLabelShortcutTooltip(button, title, "", lines, hudSettingNow("shipuialigntop") ? "top" : "bottom", "wrap");
    }, 800);
    button.addEventListener("mouseenter", hint);
    button.addEventListener("focus", hint);
    button.addEventListener("mouseleave", hideLabelShortcutTooltip);
    button.addEventListener("blur", hideLabelShortcutTooltip);
  }

  set(level: SafetyLevel | null, lock: SafetyLockReason): void {
    if (level === this.level && lock === this.reason) return;
    const changed = this.level !== null && level !== null && this.level !== level;
    this.level = level;
    this.reason = lock;
    const button = this.element;
    if (lock) button.dataset.locked = lock;
    else delete button.dataset.locked;
    button.disabled = level === null;
    button.style.setProperty("--led", level === null ? "#888" : hudTint(SAFETY_TINTS[level]));
    const state = level === null ? "unknown" : ["disabled", "partial", "enabled"][level];
    button.setAttribute("aria-label", lock ? "Safety locked to full" : "Safety " + state);
    if (changed) void playUiEvent(SAFETY_SOUNDS[level]);
  }

  blink(alert: boolean): void {
    if (this.blinkAnimation?.playState === "running") return;
    this.blinkAnimation = this.led.animate([{ filter: "brightness(0)" }, { filter: "brightness(1)" }],
      { duration: 500, iterations: 2, easing: "ease-in-out" });
    if (alert) void playUiEvent("crimewatch_locked_play");
  }
}

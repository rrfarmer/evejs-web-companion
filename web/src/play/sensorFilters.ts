import { hudSetting, hudSettingNow } from "../store/hudSettings.ts";
import { fadePanelIn, foldPanelAway, hideLabelShortcutTooltip, notePanelClosed, panelDelay, placePointerPanel } from "./labelShortcutTooltip.ts";
import { tooltipFrame } from "./moduleTooltipPanel.ts";
import type { SensorPreferences } from "./sensorPreferences.ts";
import { siteDisplay, siteKinds, type SiteKind } from "./sensorSites.ts";
import { commandForKey, shortcutOf } from "./shortcutKeys.ts";
import { playUiEvent } from "./uiAudio.ts";
import { clientTexture } from "./window.ts";

const titlePath = "UI/Commands/CmdToggleSensorOverlay";
const onPath = "UI/Inflight/Scanner/SensorOverlayOn";
export const SENSOR_FILTER_WORDS = [titlePath, onPath, ...siteKinds.map(k => siteDisplay[k].label),
  "UI/Commands/ToggleProbeScanner", "UI/Inflight/Scanner/IngoreResult", "UI/Inflight/Scanner/IgnoreOtherResults"];

export const SENSOR_FILTER_STYLE = `
.ship-hud-root .legacy-compass .filters:focus-visible { background: #c6e6ff44; }
.legacy-sensor-options { box-sizing: border-box; max-width: calc(100vw - 12px); }
.legacy-sensor-options .sensor-options-body { position: relative; }
.legacy-sensor-options .sensor-heading { display: flex; align-items: center; gap: 14px; margin-bottom: 8px; }
.legacy-sensor-options .sensor-toggle { display: flex; align-items: center; gap: 4px; cursor: pointer; }
.legacy-sensor-options .sensor-toggle input { margin: 0; width: 14px; height: 14px; accent-color: #c8e7f7; cursor: pointer; }
.legacy-sensor-options kbd { margin-left: auto; font: inherit; font-size: 12px; padding: 1px 4px; border-radius: 2px; border: 1px solid #ffffff3b; }
.legacy-sensor-options .sensor-list { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0 4px; }
.legacy-sensor-options .sensor-kind { cursor: pointer; background: none; border: 0; padding: 0 6px 0 0; color: inherit;
  display: flex; align-items: center; gap: 4px; font: inherit; line-height: 16px; text-align: left; min-height: 36px; white-space: normal; }
.legacy-sensor-options .sensor-kind:hover, .legacy-sensor-options .sensor-kind:focus-visible { background: #ffffff14; color: white; }
.legacy-sensor-options .sensor-kind > span { transition: opacity 100ms; }
.legacy-sensor-options .sensor-kind[aria-pressed=false] > span { opacity: .4; transition-duration: 300ms; }
.legacy-sensor-options .sensor-kind[aria-pressed=false] > .sensor-glyph { opacity: .3; }
.legacy-sensor-options .sensor-glyph { position: relative; flex: 0 0 36px; height: 36px; pointer-events: none; }
.legacy-sensor-options .sensor-glyph img { position: absolute; width: 20px; height: 20px; left: 8px; top: 8px; opacity: .5; }
.legacy-sensor-options .sensor-glyph i { position: absolute; width: 22px; height: 22px; left: 7px; top: 7px; background: currentColor; }
@media (max-width: 445px) {
  .legacy-sensor-options .sensor-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .legacy-sensor-options .sensor-heading { gap: 6px; white-space: normal; }
}
`;

function siteIcon(kind: SiteKind) {
  const data = siteDisplay[kind];
  const icon = document.createElement("span");
  icon.className = "sensor-glyph";
  icon.style.color = data.color;
  const inner = new Image();
  inner.alt = "";
  inner.src = clientTexture(data.icon);
  icon.append(inner);
  for (const [i, [x, y]] of ([[1, -1], [-1, -1], [-1, 1], [1, 1]] as const).entries()) {
    const corner = document.createElement("i");
    const texture = clientTexture("res:/UI/Texture/classes/SensorSuite/" + data.outer + "_" + (i + 1) + ".png");
    corner.style.mask = "url(" + texture + ") center / contain no-repeat";
    corner.style.transform = "translate(" + x * 11 + "px," + y * 11 + "px)";
    icon.append(corner);
  }
  return icon;
}

/** The compass opens a pickable pointer panel. Changing the overlay or a
 * filter leaves the other controls in reach, even when toggled by shortcut. */
export function bindSensorFilters(
  anchor: HTMLElement, settings: SensorPreferences, word: (path: string) => string | null, toggle: () => void,
): { close: () => void; dispose: () => void } {
  const life = new AbortController();
  const listen = { signal: life.signal };
  let panel: HTMLDivElement | null = null;
  let pending: ReturnType<typeof setTimeout> | null = null;
  let clearOpen = () => {};
  const cancel = () => {
    if (pending !== null) clearTimeout(pending);
    pending = null;
  };
  function close() {
    cancel();
    const old = panel;
    if (!old) return;
    panel = null;
    clearOpen();
    clearOpen = () => {};
    anchor.setAttribute("aria-expanded", "false");
    notePanelClosed();
    old.inert = true;
    old.style.pointerEvents = "none";
    foldPanelAway(old, () => old.remove());
  }
  function leave() {
    cancel();
    if (panel) pending = setTimeout(() => {
      if (!panel?.querySelector(":focus-visible")) close();
    }, 300);
  }

  function open() {
    cancel();
    if (settings.suppressed || panel || !anchor.checkVisibility({ visibilityProperty: true })) return;
    hideLabelShortcutTooltip();
    const box = document.createElement("div");
    panel = box;
    box.className = "legacy-sensor-options";
    box.setAttribute("role", "dialog");
    const body = document.createElement("div");
    body.className = "sensor-options-body";
    const heading = document.createElement("div");
    heading.className = "sensor-heading";
    const title = word(titlePath) ?? "Toggle sensor overlay";
    box.setAttribute("aria-label", title);
    const label = document.createElement("label");
    label.className = "sensor-toggle";
    const check = document.createElement("input");
    check.type = "checkbox";
    check.addEventListener("change", toggle);
    check.addEventListener("keydown", ev => {
      if (commandForKey(ev) !== "CmdToggleSensorOverlay") return;
      ev.stopPropagation();
      ev.preventDefault();
      if (!ev.repeat) toggle();
    });
    label.append(check, word(onPath) ?? "On");
    heading.append(title, label);
    const shortcut = shortcutOf("CmdToggleSensorOverlay");
    if (shortcut) {
      const hint = document.createElement("kbd");
      hint.textContent = shortcut;
      heading.append(hint);
    }

    const list = document.createElement("div");
    list.className = "sensor-list";
    const buttons = siteKinds.map(kind => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sensor-kind";
      button.dataset.kind = kind;
      const text = document.createElement("span");
      text.textContent = word(siteDisplay[kind].label) ?? siteDisplay[kind].fallback;
      button.append(siteIcon(kind), text);
      button.addEventListener("mouseenter", () => void playUiEvent("ui_button_soft1_play"));
      button.addEventListener("click", () => {
        void playUiEvent("ui_button_soft4_play");
        settings.toggle(kind);
      });
      list.append(button);
      return { button, kind };
    });
    const refresh = () => {
      check.checked = settings.enabled;
      for (const { button, kind } of buttons) button.setAttribute("aria-pressed", String(settings.includes(kind)));
    };
    refresh();
    body.append(heading, list);
    box.append(tooltipFrame(box), body);
    box.style.pointerEvents = "auto";
    box.style.width = "max-content";
    const rect = anchor.getBoundingClientRect();
    const top = hudSettingNow("shipuialigntop");
    const point = new DOMRect(rect.left + rect.width / 2, top ? rect.bottom - 7 : rect.top + 9, 0, 0);
    placePointerPanel(box, point, top ? "TOP_2" : "BOTTOM_2");
    fadePanelIn(box);
    anchor.setAttribute("aria-expanded", "true");

    const active = new AbortController();
    const capture = { signal: active.signal, capture: true };
    box.addEventListener("mouseenter", cancel);
    box.addEventListener("mouseleave", leave);
    box.addEventListener("focusin", cancel);
    box.addEventListener("focusout", ev => { if (!box.contains(ev.relatedTarget as Node | null)) leave(); });
    box.addEventListener("contextmenu", ev => ev.preventDefault());
    // Keep native keyboard activation of the focused control. The flight
    // shortcut for Space would otherwise consume the key and focus chat.
    box.addEventListener("keydown", ev => {
      if (ev.key === " " || ev.key === "Enter") ev.stopPropagation();
    });
    window.addEventListener("keydown", ev => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (box.contains(document.activeElement)) anchor.focus({ preventScroll: true });
      close();
    }, capture);
    window.addEventListener("pointerdown", ev => {
      const target = ev.target as Node;
      if (!anchor.contains(target) && !box.contains(target)) close();
    }, capture);
    const unsubscribe = settings.subscribe(refresh);
    const observer = new IntersectionObserver(([entry]) => { if (entry && !entry.isIntersecting) close(); });
    observer.observe(anchor);
    clearOpen = () => { unsubscribe(); active.abort(); observer.disconnect(); };
  }

  function availability() {
    anchor.hidden = settings.suppressed;
    if (settings.suppressed) close();
  }
  availability();
  const offAvailability = settings.subscribe(availability);
  anchor.tabIndex = 0;
  anchor.setAttribute("role", "button");
  anchor.setAttribute("aria-haspopup", "dialog");
  anchor.setAttribute("aria-expanded", "false");
  anchor.addEventListener("mouseenter", () => {
    cancel();
    if (!panel) pending = setTimeout(open, panelDelay(false));
  }, listen);
  anchor.addEventListener("mouseleave", leave, listen);
  anchor.addEventListener("keydown", ev => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.stopPropagation();
    ev.preventDefault();
    open();
    panel?.querySelector("input")?.focus({ preventScroll: true });
  }, listen);
  for (const event of ["click", "contextmenu"]) anchor.addEventListener(event, ev => {
    ev.stopPropagation();
    ev.preventDefault();
    open();
  }, listen);
  window.addEventListener("blur", close, listen);
  window.addEventListener("resize", close, listen);
  const offDisplay = hudSetting("showSensorOverlay").subscribe(on => { if (!on) close(); });
  const offAlign = hudSetting("shipuialigntop").subscribe(close);
  return { close, dispose: () => { close(); offAvailability(); offDisplay(); offAlign(); life.abort(); } };
}

import { hudSettingNow } from "../store/hudSettings.ts";
import { playUiEvent } from "./uiAudio.ts";

type GroupState = { canGroup: boolean; readiness: number };
type Word = (path: string, args?: Readonly<Record<string, string | number>>) => string | null;

/** Classic and preview HUDs share GroupAllIcon's lock, hint and per-action delay. */
export class WeaponGroupButton {
  readonly el = document.createElement("button");
  private readonly icon = document.createElement("img");
  private state: GroupState | null = null;
  onClick: ((link: boolean) => void) | null = null;
  word?: Word;

  constructor(left: number, top: number) {
    const { el, icon } = this;
    el.type = "button";
    el.dataset.groupAll = "";
    Object.assign(el.style, { position: "absolute", left: `${left}px`, top: `${top}px`, width: "16px", height: "16px",
      display: "none", background: "none", padding: "0", border: "none", zIndex: "3" });
    icon.alt = "";
    icon.draggable = false;
    Object.assign(icon.style, { width: "16px", height: "16px", display: "block", opacity: "0.75" });
    el.append(icon);
    el.addEventListener("mouseenter", () => { icon.style.opacity = "0.9"; void playUiEvent("ui_button_soft1_play"); });
    el.addEventListener("mouseleave", () => { icon.style.opacity = "0.75"; });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const state = this.state;
      if (!state || state.readiness <= 0.999 || hudSettingNow("lockModules")) return;
      void playUiEvent("ui_button_soft4_play");
      void playUiEvent(state.canGroup ? "hud_group_weapons_play" : "hud_ungroup_weapons_play");
      this.onClick?.(state.canGroup);
    });
  }

  refresh(state: GroupState | null): void {
    this.state = state;
    const { el, icon } = this;
    if (!state) { el.style.display = "none"; return; }
    el.style.display = "";
    const path = `/client-res/ui/texture/icons/73_16_${state.canGroup ? 252 : 251}.png`;
    if (icon.getAttribute("src") !== path) icon.src = path;
    const locked = hudSettingNow("lockModules");
    let hint = state.canGroup ? this.word?.("UI/Inflight/GroupAllWeapons") || "Group All Weapons"
      : this.word?.("UI/Inflight/UngroupAllWeapons") || "Ungroup All Weapons";
    if (locked) hint = this.word?.("UI/Inflight/Locked", { unit: hint }) || `${hint} (Locked)`;
    // installClientHints reads this on hover and observes changes in place.
    if (el.dataset.clientHint !== hint) {
      el.dataset.clientHint = hint;
      el.setAttribute("aria-label", hint);
    }
    const ready = state.readiness > 0.999;
    el.disabled = !ready || locked;
    el.style.opacity = ready ? "1" : String(0.2 + state.readiness * 0.6);
    el.style.pointerEvents = ready ? "auto" : "none";
    el.style.cursor = locked ? "default" : "pointer";
  }
}

import type { ContextEntry, ContextMenu } from "./contextMenu.ts";
import { hudOptionsPosition } from "./legacyHudLayout.ts";
import { playUiEvent } from "./uiAudio.ts";

const images = "/client-res/ui/texture/classes/utilmenu/";
export const HUD_OPTIONS_STYLE = `
.legacy-hud-options {
  position: fixed; left: 0; top: 0; z-index: 100001; box-sizing: border-box; padding: 8px; width: max-content;
  max-width: 100vw; max-height: 100vh; overflow: auto; scrollbar-width: thin; user-select: none;
  color: white; background: rgba(6,10,12,.86); backdrop-filter: blur(8px);
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.12);
  font: 13px/16px "EVE Sans Neue","Segoe UI",sans-serif;
}
.legacy-hud-options [data-entry] {
  position: relative; padding: 2px 12px 2px 22px; opacity: .8; white-space: nowrap; cursor: pointer;
}
.legacy-hud-options [data-entry]::before {
  content: ""; position: absolute; left: 3px; top: 2px; height: 16px; width: 16px; background: currentColor;
  mask: url("${images}bulleticon.png") center / contain no-repeat;
}
.legacy-hud-options [aria-checked="true"]::before { mask-image: url("${images}checkboxactive.png"); }
.legacy-hud-options [aria-checked="false"]::before { mask-image: url("${images}checkboxinactive.png"); }
.legacy-hud-options [aria-checked="false"] { opacity: .6; }
.legacy-hud-options [data-entry]:is(:hover, :focus-visible):not([aria-disabled]) { opacity: 1; }
.legacy-hud-options [data-entry]:is(:hover, :focus-visible):not([aria-disabled])::after {
  content: ""; position: absolute; inset: 0; opacity: .2; background: url("${images}entryhilite.png") center / 100% 100%;
}
.legacy-hud-options [data-entry][aria-disabled] { opacity: .2; cursor: default; }
.legacy-hud-options [data-divider] { margin: 6px 0; height: 1px; background: rgba(255,255,255,.2); }
`;

export interface HudOption extends ContextEntry { reload?: boolean }

/** UtilMenuCheckBox refreshes the open list. The alignment entry and ordinary
 * actions close it, as in ShipUI.GetHUDOptionMenu. */
export function toggleHudOptions(menu: ContextMenu, anchor: HTMLButtonElement,
  entries: () => readonly (HudOption | null)[]): void {
  if (anchor.getAttribute("aria-expanded") === "true") { menu.close(true); return; }

  const panel = document.createElement("div");
  panel.className = "eve-context-menu legacy-hud-options";
  const place = () => {
    if (!panel.isConnected) return;
    if (!anchor.isConnected || !anchor.getClientRects().length) { menu.close(); return; }
    const { left, top } = hudOptionsPosition(anchor.getBoundingClientRect(), panel.getBoundingClientRect(), innerWidth, innerHeight);
    panel.style.left = left + "px";
    panel.style.top = top + "px";
  };
  const draw = () => {
    const rows = entries().map((entry, index) => {
      const row = document.createElement("div");
      if (!entry) { row.dataset.divider = ""; return row; }
      row.textContent = row.dataset.entry = entry.label;
      if (entry.pointer) row.dataset.uiPointer = entry.pointer;
      row.setAttribute("role", entry.checkbox ? "menuitemcheckbox" : "menuitem");
      if (entry.checkbox) row.setAttribute("aria-checked", String(entry.checked));
      if (entry.disabled || !entry.run) {
        row.setAttribute("aria-disabled", "true");
        if (entry.disabled) row.title = entry.disabled;
        return row;
      }
      row.tabIndex = -1;
      row.addEventListener("mouseenter", () => void playUiEvent("ui_button_soft2_play"));
      row.addEventListener("click", e => {
        e.stopPropagation();
        void playUiEvent("ui_button_soft4_play");
        if (!entry.reload) menu.close(true);
        entry.run?.(e);
        if (!entry.reload || !panel.isConnected) return;
        const scroll = panel.scrollTop;
        draw();
        place();
        panel.scrollTop = scroll;
        (panel.children[index] as HTMLElement | undefined)?.focus({ preventScroll: true });
      });
      return row;
    });
    panel.replaceChildren(...rows);
  };
  draw();
  window.addEventListener("resize", place);
  menu.openPanel(anchor, panel, () => window.removeEventListener("resize", place));
  place();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) panel.animate([{ opacity: 0 }, { opacity: 1 }], 200);
}

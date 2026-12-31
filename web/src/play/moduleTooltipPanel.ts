import { labelColorCss, labelLines } from "../bridge/labelMarkup.ts";
import { drawPointer, placePointerPanel } from "./labelShortcutTooltip.ts";
import type { ModuleTooltipRow } from "./moduleTooltip.ts";
import { clientTexture } from "./window.ts";
import { clearEffectTimers } from "./legacyTooltipPosition.ts";

/** Shared backing for HUD details that follow a module or a gauge. */
export function tooltipFrame(panel: HTMLDivElement): HTMLDivElement {
  if (!panel.isConnected) {
    Object.assign(panel.style, {
      position: "fixed", pointerEvents: "none", zIndex: "100000",
      font: "14px 'EVE Sans Neue','Segoe UI',sans-serif", color: "rgba(255,255,255,0.75)", whiteSpace: "nowrap",
    });
    document.body.append(panel);
  }
  panel.style.padding = "16px";
  panel.style.display = "";
  const frame = document.createElement("div");
  Object.assign(frame.style, {
    position: "absolute", inset: "0", opacity: "0.75", borderStyle: "solid", borderWidth: "0",
    borderImageSource: `url(${clientTexture("res:/UI/Texture/classes/FrameWithPointer/background_04.png")})`,
    borderImageSlice: "19 fill", borderImageWidth: "19px", borderImageOutset: "15px",
  });
  return frame;
}

/** ModuleButtonTooltip uses the same type, charge, attribute and shortcut cells on both HUDs. */
export function drawModuleTooltip(panel: HTMLDivElement, rows: readonly ModuleTooltipRow[]): void {
  const frame = tooltipFrame(panel);
  const grid = document.createElement("div");
  Object.assign(grid.style, {
    position: "relative", display: "grid", gridTemplateColumns: "30px auto auto", alignItems: "center",
    width: "max-content", maxWidth: "calc(100vw - 64px)", whiteSpace: "normal", overflowWrap: "anywhere",
  });
  for (const row of rows) {
    const iconCell = document.createElement("div");
    Object.assign(iconCell.style, { width: "30px", minHeight: "30px", display: "grid", placeItems: "center" });
    if (row.icon && row.iconTint) {
      const mark = document.createElement("span");
      Object.assign(mark.style, { width: row.iconSize + "px", height: row.iconSize + "px",
        background: row.iconTint, mask: "url(" + row.icon + ") center / contain no-repeat" });
      iconCell.append(mark);
    } else if (row.icon) {
      const icon = document.createElement("img");
      icon.src = row.icon;
      icon.alt = "";
      Object.assign(icon.style, { width: `${row.iconSize}px`, height: `${row.iconSize}px`, maxWidth: "none" });
      if (row.tech) {
        // AddTypeAndIcon: the techIcon 16 x 16 TOPLEFT in the 26 px icon's container
        const box = document.createElement("span");
        Object.assign(box.style, { position: "relative", display: "block", width: `${row.iconSize}px`, height: `${row.iconSize}px` });
        const tech = document.createElement("img");
        tech.src = row.tech.src;
        tech.alt = "";
        tech.title = row.tech.hint;
        Object.assign(tech.style, { position: "absolute", left: "0", top: "0", width: "16px", height: "16px", maxWidth: "none" });
        box.append(icon, tech);
        iconCell.append(box);
      } else iconCell.append(icon);
    }
    const text = document.createElement("div");
    text.dataset.tipRow = "";
    Object.assign(text.style, { padding: "8px 4px", lineHeight: "18px" });
    if (row.wrapWidth) text.style.maxWidth = row.wrapWidth + "px";
    if (row.header) {
      // AddRowWithIconAndText(minRowSize=24), the label at the foot
      iconCell.style.minHeight = "24px";
      Object.assign(text.style, { padding: "4px 4px 0", alignSelf: "end" });
    }
    if (row.progress !== undefined) {
      Object.assign(text.style, { display: "grid", gridColumn: "2 / 4", gridTemplateColumns: "minmax(80px, 1fr) auto", gap: "8px", alignItems: "center", padding: "0 4px" });
      const track = document.createElement("div");
      track.setAttribute("role", "progressbar");
      track.setAttribute("aria-label", row.progressLabel ?? "Damage ramp-up");
      track.setAttribute("aria-valuenow", String(Math.round(100 * row.progress)));
      Object.assign(track.style, { height: "6px", background: "rgba(255,255,255,0.15)" });
      const fill = document.createElement("div");
      Object.assign(fill.style, { height: "100%", width: `${100 * row.progress}%`, background: "var(--theme-accent, #79abc3)" });
      track.append(fill);
      text.append(track);
    }
    if (row.values) {
      // AddAttributeRow: AttributeValueRowContainer, each value its 24 px icon and its label, about 65 px apart
      // (the cells share the label column: on the Ibis's gun two values 102 px apart)
      Object.assign(text.style, { display: "flex", flexWrap: "wrap", gap: "0", padding: "4px 0", gridColumn: "2 / 4", marginLeft: "-4px" });
      for (const v of row.values) {
        const cell = document.createElement("span");
        Object.assign(cell.style, { display: "inline-flex", alignItems: "center", flex: "1 1 0", minWidth: "65px", gap: "0" });
        if (v.icon) {
          const vi = document.createElement("img");
          vi.src = v.icon;
          vi.alt = "";
          Object.assign(vi.style, { width: "24px", height: "24px" });
          cell.append(vi);
        }
        const vt = document.createElement("span");
        vt.textContent = v.text;
        cell.append(vt);
        text.append(cell);
      }
    }
    for (const line of labelLines(row.text.split("\n").join("<br>"))) {
      const div = document.createElement("div");
      for (const run of line.tabs.flat()) {
        const span = document.createElement("span");
        span.textContent = run.text;
        if (run.bold) span.style.fontWeight = "bold";
        if (run.color !== null) span.style.color = labelColorCss(run.color);
        div.append(span);
      }
      text.append(div);
    }
    const hint = document.createElement("div");
    if (row.value) {
      hint.textContent = row.value;
      Object.assign(hint.style, { marginLeft: "10px", padding: "8px 4px", lineHeight: "18px", textAlign: "right" });
    } else if (row.shortcut) {
      hint.textContent = row.shortcut;
      Object.assign(hint.style, { alignSelf: "start", marginLeft: "10px", padding: "0 13px", height: "18px", lineHeight: "18px", background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.5)", fontWeight: "bold" });
    }
    if (row.values || row.progress !== undefined) grid.append(iconCell, text);
    else grid.append(iconCell, text, hint);
  }
  panel.replaceChildren(frame, grid);
}

/** The legacy bar stays mounted even with no effects. Follow its 250 ms
 * reveal and collapse without refreshing the module's readings each frame. */
export function followLegacyEffects(panel: HTMLDivElement, slot: HTMLElement) {
  const bar = document.querySelector<HTMLElement>(".fly-buffs .legacy-effects");
  let alignTop = false;
  const place = () => {
    if (slot.isConnected && panel.isConnected) placeModuleTooltip(panel, slot, alignTop, bar?.getBoundingClientRect());
  };
  const observer = bar && typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
  if (bar) observer?.observe(bar);
  return {
    update(top: boolean) { alignTop = top; place(); },
    disconnect() { observer?.disconnect(); },
  };
}

/** Reposition even with unchanged rows, for instance after moving the rack. */
export function placeModuleTooltip(panel: HTMLDivElement, slot: HTMLElement, alignTop = false, effects?: DOMRect): void {
  const at = slot.getBoundingClientRect();
  placePointerPanel(panel, at, alignTop ? "TOP_2" : "BOTTOM_2");
  // A translated row can be wider than any of the normal pointer placements.
  const rect = panel.getBoundingClientRect();
  const left = Math.min(Math.max(rect.left, 0), Math.max(0, innerWidth - rect.width));
  const move = effects && clearEffectTimers({ left, top: rect.top, width: rect.width, height: rect.height },
    at, effects, { width: innerWidth, height: innerHeight });
  if (!move && left === rect.left) return;
  panel.style.left = Math.round(move?.left ?? left) + "px";
  if (move) panel.style.top = Math.round(move.top) + "px";
  if (move?.side) drawPointer(panel, move.side);
  const pointer = panel.querySelector<HTMLElement>(":scope > .pp-pointer");
  if (!pointer) return;
  if (move?.pointerLeft !== undefined) pointer.style.left = move.pointerLeft + "px";
  else if (left !== rect.left && (pointer.style.top === "-16px" || pointer.style.bottom === "-16px")) {
    const x = at.left + at.width / 2 - left - pointer.offsetWidth / 2;
    pointer.style.left = Math.round(Math.max(0, Math.min(x, rect.width - pointer.offsetWidth))) + "px";
  }
  if (move?.pointerTop !== undefined) pointer.style.top = move.pointerTop + "px";
}

import { clientTexture } from "./window.ts";
import { fadePanelIn, foldPanelAway, hideLabelShortcutTooltip, notePanelClosed, panelDelay } from "./labelShortcutTooltip.ts";
import { placeModuleTooltip, tooltipFrame } from "./moduleTooltipPanel.ts";
import type { GaugeKind, gaugeReadings } from "./gaugeReadings.ts";

type Details = ReturnType<typeof gaugeReadings>;
function draw(panel: HTMLDivElement, data: Details) {
  const frame = tooltipFrame(panel);
  panel.style.padding = "4px 8px 4px 6px";
  const grid = document.createElement("div");
  Object.assign(grid.style, {
    position: "relative", display: "grid", gridTemplateColumns: data.title ? "repeat(3, auto)" : "auto minmax(100px,auto) auto",
    alignItems: "center", gap: data.title ? "4px 14px" : "1px 6px", lineHeight: "17px",
  });
  if (data.title) {
    const header = document.createElement("strong");
    header.style.gridColumn = "1 / -1";
    header.textContent = data.title;
    grid.append(header);
    for (const label of data.heat) {
      const value = document.createElement("strong");
      value.style.textAlign = "right";
      value.textContent = label;
      grid.append(value);
    }
  }
  for (const row of data.pools) {
    const icon = document.createElement("img");
    icon.width = icon.height = data.pools.length === 1 ? 40 : 36;
    icon.src = clientTexture(`res:/UI/Texture/Icons/${row.icon}.png`);
    icon.alt = "";
    const text = document.createElement("div"), name = document.createElement("strong");
    name.textContent = row.name;
    text.append(name, document.createElement("br"), row.amount);
    const percent = document.createElement("strong");
    Object.assign(percent.style, { fontSize: "16px", textAlign: "right", marginTop: "-2px" });
    percent.textContent = row.percent;
    grid.append(icon, text, percent);
  }
  panel.replaceChildren(frame, grid);
}

/** Update only when the displayed readings change. The HUD already interpolates its gauges every frame. */
export class GaugeTooltip {
  private panel: HTMLDivElement | null = null;
  private anchor: HTMLElement | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private kind: GaugeKind | null = null;
  private previous = "";
  private bounds: HTMLElement | null = null;
  private lastPosition = "";
  private last = -Infinity;

  get active() { return this.anchor !== null; }

  bind(el: HTMLElement, kind: GaugeKind, bounds: HTMLElement) {
    el.addEventListener("mouseenter", () => {
      this.clear();
      hideLabelShortcutTooltip();
      this.pending = setTimeout(() => {
        this.pending = null;
        if (!el.isConnected || !el.matches(":hover")) return;
        this.anchor = el;
        this.bounds = bounds;
        this.kind = kind;
        this.last = -Infinity;
      }, panelDelay(false));
    });
    el.addEventListener("mouseleave", () => this.clear(true));
    for (const event of ["pointerdown", "contextmenu", "dragstart"]) el.addEventListener(event, () => this.clear());
  }

  update(now: number, read: (kind: GaugeKind) => Details, alignTop: boolean) {
    if (!this.bounds || !this.anchor || !this.kind || now - this.last < 50) return;
    if (!this.anchor.isConnected || !this.anchor.matches(":hover")) {
      this.clear();
      return;
    }
    this.last = now;
    const readings = read(this.kind);
    const key = JSON.stringify(readings);
    const fresh = this.panel === null;
    const panel = this.panel ??= document.createElement("div");
    if (fresh) {
      panel.setAttribute("role", "tooltip");
      panel.className = "legacy-gauge-tooltip";
      panel.dataset.gauge = this.kind;
    }
    if (this.previous !== key) {
      draw(panel, readings);
      this.previous = key;
    }
    const rect = this.bounds.getBoundingClientRect();
    const position = [rect.left, rect.top, innerWidth, innerHeight, alignTop, key].join("|");
    if (this.lastPosition !== position) {
      this.lastPosition = position;
      placeModuleTooltip(panel, this.bounds, alignTop);
    }
    if (fresh) fadePanelIn(panel);
  }

  clear(fade = false) {
    if (this.pending !== null) clearTimeout(this.pending);
    this.pending = null;
    this.anchor = null;
    this.kind = null;
    this.previous = "";
    this.bounds = null;
    this.lastPosition = "";
    const panel = this.panel;
    if (!panel) return;
    this.panel = null;
    notePanelClosed();
    if (fade) foldPanelAway(panel, () => panel.remove());
    else panel.remove();
  }
}

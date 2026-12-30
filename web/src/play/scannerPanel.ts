import { clientTexture, type PlayWindow } from "./window.ts";
import {
  readScannerDock, saveScannerDock, scannerPanelSize, scannerShortcutTarget, scannerSplitSize,
  setScannerPanel, type ScannerDock, type ScannerKind,
} from "./scannerDock.ts";

interface ScannerPanelOptions {
  caption: string;
  description: string;
  floatLabel: string;
  closeLabel: string;
  float(): void;
  close(): void;
}

function scannerHeader(actions: ScannerPanelOptions): HTMLElement {
  const head = document.createElement("header");
  head.className = "ssm-scanner-head";
  const name = document.createElement("span");
  name.textContent = actions.caption;
  const info = document.createElement("img");
  info.src = clientTexture("res:/UI/Texture/eveicon/system_icons/info_16px.png");
  info.alt = "";
  info.title = actions.description;
  const button = (action: string, icon: string, label: string, run: () => void) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ssm-scanner-" + action;
    btn.title = label;
    btn.setAttribute("aria-label", label);
    const img = document.createElement("img");
    img.alt = "";
    img.src = clientTexture("res:/UI/Texture/classes/DockPanel/" + icon + ".png");
    btn.append(img);
    btn.addEventListener("click", run);
    return btn;
  };
  head.append(name, info,
    button("float", "floatButton", actions.floatLabel, actions.float),
    button("close", "closeButton", actions.closeLabel, actions.close));
  return head;
}

/** MapViewSolarSystem has a single resizable area. Probe results go above
 * directional results in either opening order. Both palettes keep their
 * own DOM, selection and scan operations while they move. */
export class ScannerPanels {
  private readonly side = document.createElement("div");
  private readonly panels = new Map<ScannerKind, HTMLElement>();
  private readonly observer = new ResizeObserver(() => this.place());
  private readonly width = this.divider("width");
  private readonly height = this.divider("height");
  private pilot: number | null = null;
  private settings: ScannerDock | null = null;
  private inDirectional = false;

  readonly map: PlayWindow;
  private readonly characterID: () => number | null;

  constructor(map: PlayWindow, characterID: () => number | null) {
    this.map = map;
    this.characterID = characterID;
    this.side.className = "ssm-scanner-side";
    this.side.append(this.width);
  }

  get layout(): ScannerDock {
    const pilot = this.characterID();
    if (!this.settings || this.pilot !== pilot) {
      this.pilot = pilot;
      this.settings = readScannerDock(pilot);
    }
    return this.settings;
  }

  has(kind: ScannerKind): boolean { return this.panels.has(kind); }

  private readonly focus = (e: Event) => {
    this.inDirectional = !!this.panels.get("directional")?.contains(e.target as Node);
  };

  get shortcutTarget(): ScannerKind | null {
    return scannerShortcutTarget(this.has("probe"), this.has("directional"), this.inDirectional);
  }

  show(kind: ScannerKind, palette: HTMLElement, actions: ScannerPanelOptions): void {
    if (this.has(kind)) return;
    if (!this.panels.size) {
      this.map.body.append(this.side);
      this.map.root.addEventListener("pointerdown", this.focus, true);
      this.map.root.addEventListener("focusin", this.focus);
      this.observer.observe(this.map.body);
    }
    const panel = document.createElement("section");
    panel.className = "ssm-scanner-panel ssm-" + kind;
    panel.setAttribute("aria-label", actions.caption);
    panel.append(scannerHeader(actions), palette);
    this.panels.set(kind, panel);
    if (kind === "probe") this.side.prepend(panel);
    else this.side.append(panel);
    setScannerPanel(this.layout, kind, "open");
    this.save();
    this.arrange();
  }

  remove(kind: ScannerKind, reason: "close" | "float" | "map"): void {
    const panel = this.panels.get(kind);
    if (!panel) return;
    panel.remove();
    this.panels.delete(kind);
    if (reason !== "map") {
      setScannerPanel(this.layout, kind, reason);
      this.save();
    }
    if (this.panels.size) this.arrange();
    else {
      this.map.root.removeEventListener("pointerdown", this.focus, true);
      this.map.root.removeEventListener("focusin", this.focus);
      this.observer.disconnect();
      this.side.remove();
      this.map.body.style.removeProperty("--scanner-width");
    }
  }

  private save(): void {
    if (this.settings) saveScannerDock(this.pilot, this.settings);
  }

  private get first(): HTMLElement | undefined {
    return this.panels.get("probe") ?? this.panels.get("directional");
  }

  private arrange(): void {
    const first = this.first;
    if (!first) return;
    this.inDirectional = false;
    first.append(this.height);
    const caption = first.getAttribute("aria-label") ?? "";
    for (const grip of [this.width, this.height]) grip.setAttribute("aria-label", caption);
    this.place();
  }

  private place(): void {
    const body = this.map.body;
    const top = this.first;
    if (!top) return;
    const measure = this.panels.size === 2 ? scannerSplitSize : scannerPanelSize;
    const size = measure(this.layout, body.clientWidth, body.clientHeight);
    body.style.setProperty("--scanner-width", size.width + "px");
    top.style.height = size.height + "px";
    top.style.marginTop = "";
    if ("lower" in size && "gap" in size) {
      const lower = this.panels.get("directional")!;
      lower.style.height = size.lower + "px";
      lower.style.marginTop = size.gap + "px";
    }
  }

  private divider(axis: "width" | "height"): HTMLDivElement {
    const vertical = axis === "width";
    const grip = document.createElement("div");
    grip.className = "ssm-scanner-" + axis;
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-orientation", vertical ? "vertical" : "horizontal");
    let initial: { x: number; y: number; width: number; height: number } | null = null;
    grip.addEventListener("pointerdown", e => {
      const first = this.first;
      if (e.button !== 0 || initial || !first) return;
      e.preventDefault();
      initial = { x: e.clientX, y: e.clientY, width: this.side.offsetWidth, height: first.offsetHeight };
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener("pointermove", e => {
      if (!initial || !grip.hasPointerCapture(e.pointerId)) return;
      if (vertical) this.layout.width = Math.min(600, Math.max(362, initial.width + initial.x - e.clientX));
      else {
        const available = Math.max(1, this.map.body.clientHeight - 34);
        const max = this.panels.size === 2 ? 0.8 : 1;
        this.layout.fraction = Math.min(max, Math.max(0.32, (initial.height + e.clientY - initial.y) / available));
      }
      this.place();
    });
    grip.addEventListener("lostpointercapture", () => {
      if (!initial) return;
      initial = null;
      this.save();
    });
    return grip;
  }
}

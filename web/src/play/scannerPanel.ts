import { clientTexture, type PlayWindow } from "./window.ts";
import { scannerPanelSize, type ScannerDock } from "./scannerDock.ts";

interface ScannerPanelOptions {
  caption: string;
  description: string;
  floatLabel: string;
  closeLabel: string;
  float(): void;
  close(): void;
  save(): void;
}

/** MapViewSolarSystem's right-hand scan area. The palette is the same
 * DOM tree in both locations, including its scroll position and inputs. */
export class ScannerPanel {
  readonly map: PlayWindow;
  private readonly sidebar = document.createElement("div");
  private readonly observer: ResizeObserver;

  constructor(map: PlayWindow, palette: HTMLElement, size: ScannerDock, actions: ScannerPanelOptions) {
    this.map = map;
    const side = this.sidebar;
    side.className = "ssm-scanner-side";
    const panel = document.createElement("section");
    panel.className = "ssm-scanner-panel";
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
    panel.append(head, palette);
    side.append(panel);
    map.body.append(side);
    const place = () => {
      const { width, height } = scannerPanelSize(size, map.body.clientWidth, map.body.clientHeight);
      map.body.style.setProperty("--scanner-width", width + "px");
      panel.style.height = height + "px";
    };
    const divider = (axis: "width" | "height", parent: HTMLElement) => {
      const vertical = axis === "width";
      const grip = document.createElement("div");
      grip.className = "ssm-scanner-" + axis;
      grip.setAttribute("role", "separator");
      grip.setAttribute("aria-orientation", vertical ? "vertical" : "horizontal");
      grip.setAttribute("aria-label", actions.caption);
      parent.append(grip);
      let initial: { x: number; y: number; width: number; height: number } | null = null;
      grip.addEventListener("pointerdown", e => {
        if (e.button !== 0 || initial) return;
        e.preventDefault();
        initial = { x: e.clientX, y: e.clientY, width: side.offsetWidth, height: panel.offsetHeight };
        grip.setPointerCapture(e.pointerId);
      });
      grip.addEventListener("pointermove", e => {
        if (!initial || !grip.hasPointerCapture(e.pointerId)) return;
        if (vertical) size.width = Math.min(600, Math.max(362, initial.width + initial.x - e.clientX));
        else size.fraction = Math.min(1, Math.max(0.32, (initial.height + e.clientY - initial.y) / Math.max(1, map.body.clientHeight - 34)));
        place();
      });
      grip.addEventListener("lostpointercapture", () => {
        if (!initial) return;
        initial = null;
        actions.save();
      });
    };
    divider("width", side);
    divider("height", panel);
    this.observer = new ResizeObserver(place);
    this.observer.observe(map.body);
    place();
  }

  remove(): void {
    this.observer.disconnect();
    this.sidebar.remove();
    this.map.body.style.removeProperty("--scanner-width");
  }
}

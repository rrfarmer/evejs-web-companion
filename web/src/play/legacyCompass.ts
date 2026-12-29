import { hudSettingNow } from "../store/hudSettings.ts";

export type SiteKind = "anomaly" | "signature" | "bookmark" | "sharedBookmark" | "mission";
type Point = { x: number; y: number; z: number };
interface CompassSite {
  readonly targetID: string;
  readonly kind: SiteKind;
  readonly position?: readonly [number, number, number] | null;
}

interface CompassSweep {
  readonly start: number;
  readonly viewAngle: number;
  readonly delays: ReadonlyMap<string, number>;
}

/** Local space uses a reflected Z axis. Our camera faces -Z when looking along simulation +Z. */
export function compassBearing(position: readonly [number, number, number], ego: Point, camera: Point) {
  const x = position[0] - ego.x, y = position[1] - ego.y, z = position[2] - ego.z;
  if (!Number.isFinite(x + y + z) || x === 0 && y === 0 && z === 0) return null;
  const yaw = Math.atan2(camera.x, -camera.z);
  const pitch = Math.atan2(camera.y, Math.hypot(camera.x, camera.z));
  const bearing = Math.atan2(x, z) - yaw;
  const inclination = Math.atan2(y, Math.hypot(x, z)) - pitch;
  return {
    bearing: Math.atan2(Math.sin(bearing), Math.cos(bearing)),
    offset: Math.min(6, Math.max(-6, -inclination * 12 / Math.PI)),
    opacity: .5 + .4 * Math.max(0, 1 - Math.abs(inclination) * 8 / Math.PI),
  };
}

export const siteKinds = ["anomaly", "signature", "bookmark", "sharedBookmark", "mission"] as const;
export const siteLabels: Readonly<Record<SiteKind, string>> = {
  anomaly: "Cosmic anomalies", signature: "Cosmic signatures", bookmark: "Personal locations",
  sharedBookmark: "Shared locations", mission: "Mission locations",
};
const color: Readonly<Record<SiteKind, string>> = {
  anomaly: "#8dda26", signature: "#ff3300", bookmark: "#29b5bf", sharedBookmark: "#29b5bf", mission: "#00ffff",
};
const key = "companion.ui.sensorSite.";
const base = "/client-res/ui/texture/classes/sensorsuite/";

export const COMPASS_STYLE = `
.ship-hud-root .legacy-compass { position: absolute; left: 499px; top: 0; width: 200px; height: 200px; pointer-events: none; }
.ship-hud-root .legacy-compass .compass-ring { position: absolute; inset: 0; background-position: center; background-size: contain;
  background-repeat: no-repeat; transition: opacity 200ms; }
.ship-hud-root .legacy-compass .dial { position: absolute; inset: 0; transition: opacity 200ms; }
.ship-hud-root .legacy-compass.off .frame { opacity: .1; transition-duration: 750ms; }
.ship-hud-root .legacy-compass.off .dial { opacity: .15; transition-duration: 400ms; }
.ship-hud-root .legacy-compass .mark { position: absolute; inset: 8px; }
.ship-hud-root .legacy-compass .mark::before, .ship-hud-root .legacy-compass .mark::after {
  content: ""; position: absolute; top: 0; left: calc(50% - 7.5px); width: 15px; height: 18px;
  background: currentColor; mix-blend-mode: plus-lighter; mask: url("${base}big_tick.png") center / contain no-repeat; opacity: .5;
}
.ship-hud-root .legacy-compass .mark::after {
  top: var(--offset); opacity: var(--alpha); mask-image: url("${base}small_tick.png");
}
.ship-hud-root .legacy-compass .filters { position: absolute; inset: 0; pointer-events: auto; cursor: pointer;
  clip-path: polygon(evenodd, 50% 2%, 84% 16%, 98% 50%,84% 84%,50% 98%,16% 84%,2% 50%,16% 16%,50% 2%,
    50% 8%,20% 20%,8% 50%,20% 80%,50% 92%,80% 80%,92% 50%,80% 20%,50% 8%); }
.ship-hud-root.with-compass [data-name="slotsContainer"] { translate: 16px 0; }
.ship-hud-root.with-compass .safety { translate: -10px -10px; }
.ship-hud-root.with-compass .options { translate: 10px 10px; }
.ship-hud-root.with-compass .legacy-buttons { right: 690px; }
`;

function ring(parent: HTMLElement, texture: string): HTMLDivElement {
  const layer = document.createElement("div");
  layer.className = "compass-ring";
  layer.style.backgroundImage = 'url("' + base + texture + '.png")';
  parent.append(layer);
  return layer;
}

/** The compass toggle is independent of Ctrl-O. Site visibility is shared with the in-space brackets. */
export class LegacyCompass {
  private readonly root = document.createElement("div");
  private readonly dots: HTMLElement;
  private readonly sweep: HTMLElement;
  private readonly dial = document.createElement("div");
  readonly filters = document.createElement("div");
  private readonly marks = new Map<string, HTMLElement>();
  private readonly hiddenKinds = new Set<SiteKind>();
  private last = -Infinity;
  get visible(): boolean { return !this.root.hidden; }

  private readonly parent: HTMLElement;
  constructor(parent: HTMLElement) {
    this.parent = parent;
    this.root.className = "legacy-compass";
    this.dial.className = "dial";
    const frame = ring(this.root, "compass_underlay");
    frame.classList.add("frame");
    const line = ring(frame, "compass_centerline");
    line.style.mixBlendMode = "plus-lighter";
    this.dots = ring(this.dial, "compass_dots");
    this.sweep = ring(this.dial, "scan_sweep");
    this.sweep.style.mixBlendMode = "plus-lighter";
    this.sweep.hidden = true;
    this.filters.className = "filters";
    this.filters.setAttribute("aria-label", "Sensor overlay filters");
    this.root.append(this.dial, this.filters);
    parent.prepend(this.root);
    this.enabled(hudSettingNow("showSensorOverlay"));
    try {
      for (const kind of siteKinds) if (localStorage.getItem(key + kind) === "0") this.hiddenKinds.add(kind);
    } catch { /* Default to all sites. */ }
  }

  enabled(on: boolean): void {
    this.parent.classList.toggle("with-compass", on);
    this.root.hidden = !on;
    if (!on) this.prune(new Set());
    this.last = -Infinity;
  }

  includes(kind: SiteKind): boolean { return !this.hiddenKinds.has(kind); }
  toggle(kind: SiteKind): void {
    if (this.hiddenKinds.has(kind)) this.hiddenKinds.delete(kind);
    else this.hiddenKinds.add(kind);
    try { localStorage.setItem(key + kind, this.includes(kind) ? "1" : "0"); } catch { /* Session only. */ }
  }

  private prune(seen: Set<string>): void {
    for (const [id, mark] of this.marks) if (!seen.has(id)) {
      mark.remove();
      this.marks.delete(id);
    }
  }

  update(now: number, on: boolean, ego: Point | null, camera: Point, sites: readonly CompassSite[], sweep: CompassSweep | null): void {
    if (!this.visible || now - this.last < 40) return;
    this.last = now;
    this.root.classList.toggle("off", !on);
    const yaw = Math.atan2(camera.x, -camera.z);
    this.dots.style.transform = "rotate(" + (-yaw) + "rad)";
    const elapsed = sweep ? (now - sweep.start) / 1000 : 0;
    this.sweep.hidden = !sweep || elapsed < 5 || elapsed >= 13;
    if (sweep && !this.sweep.hidden) {
      this.sweep.style.transform = "rotate(" + (sweep.viewAngle + Math.PI / 2 - yaw + Math.PI / 4 * (elapsed - 5)) + "rad)";
    }
    const keep = new Set<string>();
    if (ego) for (const site of sites) {
      if (!site.position) continue;
      const v = compassBearing(site.position, ego, camera);
      if (!v) continue;
      keep.add(site.targetID);
      let mark = this.marks.get(site.targetID);
      if (!mark) {
        mark = document.createElement("div");
        mark.className = "mark";
        mark.dataset.site = site.targetID;
        mark.style.color = color[site.kind];
        this.marks.set(site.targetID, mark);
        this.dial.append(mark);
      }
      mark.style.transform = "rotate(" + v.bearing + "rad)";
      mark.style.setProperty("--offset", v.offset + "px");
      mark.style.setProperty("--alpha", String(v.opacity));
      const delay = sweep?.delays.get(site.targetID);
      mark.style.opacity = delay == null ? "" : String(Math.min(1, Math.max(0, (elapsed - delay) / .2)));
    }
    this.prune(keep);
  }
}

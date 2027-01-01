import { clientTexture } from "../ui/skillGroupIcons.ts";
import { siteDisplay, type SensorMark } from "./sensorSites.ts";
import type { SensorSweepFrame } from "./sensorSweep.ts";

const orientations = [[1, -1], [-1, -1], [-1, 1], [1, 1]] as const;
const offset = (x: number, y: number, d: number) => `translate(${x * d}px,${y * d}px)`;
const corners = orientations.map(([x, y]) =>
  `<span class="ss-outer" style="transform:${offset(x, y, 11)}"></span>`).join("");
const pulseTexture = clientTexture("res:/UI/Texture/classes/SensorSuite/PulseRing_Clean.png");

export function createSensorBracket(site: SensorMark, structureIcon: string | null): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "sensor-site " + site.kind;
  el.style.setProperty("--site-color", siteDisplay[site.kind].color);
  el.dataset.site = site.targetID;
  const spinners = site.kind === "signature"
    ? `<img class="ss-spin ss-spin-in" src="${clientTexture("res:/UI/Texture/classes/SensorSuite/CircleDots_Inner.png")}" alt=""><img class="ss-spin ss-spin-out" src="${clientTexture("res:/UI/Texture/classes/SensorSuite/CircleDots_Outer.png")}" alt="">`
    : "";
  el.innerHTML = `${spinners}<span class="ss-pulse"><img width="125" height="125" src="${pulseTexture}" alt=""><img width="175" height="175" src="${pulseTexture}" alt=""></span>
    <img class="ss-inner" alt="">${corners}<div class="ss-label"><div class="ss-code"><b></b><span></span></div><div class="ss-name"></div></div>`;
  el.querySelector<HTMLImageElement>(".ss-inner")!.src = structureIcon ?? clientTexture(siteDisplay[site.kind].icon);
  return el;
}

const frameOpacity = [0, .495, .5, .62, .625, .745, .75, .87, .875, 1].map((offset, i) => ({ offset, opacity: i % 2 }));
const pulseOpacity = [0, .3, .7, 1].map((offset, i) => ({ offset, opacity: i === 1 || i === 2 ? .25 : 0 }));

/** SensorSuiteBracket uses real time for the short effects. The sweep and
 * permission to use the bracket stay on the park's simulation clock. */
function enter(el: HTMLElement, enable: boolean) {
  const center = el.querySelector<HTMLElement>(".ss-inner")!;
  if (enable) center.animate({ opacity: [0, .5] }, { duration: 200, iterations: 4, delay: 1800, fill: "backwards" });

  // Start this last so it wins during the delayed enable's backwards fill.
  center.animate({ opacity: [.5, 0] }, { duration: 200, iterations: 4 });
  const pulse = el.querySelector<HTMLElement>(".ss-pulse")!;
  pulse.animate({ transform: ["scale(.2)", "scale(1.5)"] }, { duration: 700, delay: 200, easing: "ease-in-out" });
  pulse.firstElementChild!.animate(pulseOpacity, { duration: 500, delay: 200 });
  pulse.lastElementChild!.animate(pulseOpacity, { duration: 500, delay: 350 });
  el.querySelectorAll<HTMLElement>(".ss-spin").forEach(ring => {
    ring.animate({ opacity: [0, .15] }, { duration: 500, delay: 300, fill: "backwards" });
  });
  el.querySelectorAll<HTMLElement>(".ss-outer").forEach((piece, i) => {
    const [x, y] = orientations[i]!;
    piece.animate({ transform: [offset(x, y, 51), offset(x, y, 11)] }, { duration: 500, delay: 1000, easing: "ease-in-out" });
    piece.animate(frameOpacity, { duration: 800, delay: 1000, fill: "backwards" });
  });
}

/** A newly filtered-in site is available right away. During entry, only
 * bookmarked sites and mission objectives are immediately interactive. */
export function showSensorBracket(el: HTMLElement, first: boolean, sweep: SensorSweepFrame | null, reduced: boolean): void {
  const delay = sweep?.delays.get(el.dataset.site!);
  if (sweep && delay !== undefined) {
    const age = sweep.elapsed - delay;
    el.style.pointerEvents = "none";
    el.style.opacity = String(Math.max(0, Math.min(1, age / .25)));
    if (age < 0 || el.classList.contains("ss-detected")) return;
    el.classList.add("ss-detected");
    if (!reduced) enter(el, false);
    return;
  }
  if (el.style.pointerEvents === "none") {
    el.style.pointerEvents = "";
    el.style.opacity = "";
    el.classList.remove("ss-detected");
    if (!reduced) el.querySelector(".ss-inner")!.animate({ opacity: [0, .5] }, { duration: 200, iterations: 4 });
  } else if (first && !reduced && !sweep) {
    enter(el, true);
  }
}

type Position = NonNullable<SensorMark["position"]>;

/** A disappearing bracket tracks its site for 1.1 seconds of simulation
 * time. It has already left the input, sound, tracking and overlap lists. */
export class DepartingSites {
  private readonly leaving = new Map<string, { el: HTMLElement; position: Position; until: number }>();

  start(id: string, el: HTMLElement, position: Position, simMs: number): void {
    this.remove(id);
    if (el.style.display === "none" || el.style.opacity === "0") {
      el.remove();
      return;
    }
    el.inert = true;
    el.style.pointerEvents = "none";
    delete el.dataset.site;
    const center = el.querySelector<HTMLElement>(".ss-inner")!;
    for (const animation of center.getAnimations()) animation.cancel();
    center.animate({ opacity: [.5, 0] }, { duration: 200, iterations: 3, fill: "forwards" });
    el.querySelector(".ss-label")!.animate({ opacity: [1, 0] }, { duration: 200, delay: 400, fill: "forwards" });
    el.animate({ opacity: [Number(el.style.opacity || 1), 0] }, { duration: 500, delay: 600, fill: "forwards" });
    this.leaving.set(id, { el, position, until: simMs + 1100 });
  }

  remove(id: string): void {
    this.leaving.get(id)?.el.remove();
    this.leaving.delete(id);
  }

  clear(): void {
    for (const { el } of this.leaving.values()) el.remove();
    this.leaving.clear();
  }

  update(simMs: number, project: (el: HTMLElement, position: Position) => void): void {
    for (const [id, { el, position, until }] of this.leaving) {
      if (simMs >= until) this.remove(id);
      else project(el, position);
    }
  }
}

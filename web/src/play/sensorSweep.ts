import { waitsForSweep, type SensorMark } from "./sensorSites.ts";

type Point = { x: number; z: number };
const TAU = 2 * Math.PI;
const GRACE = 5;
const CYCLE = 8;
const END = GRACE + CYCLE;
const SKY_FADE = .25;

export interface SkySwipe { readonly angle: number; readonly opacity: number; }

export interface SensorSweepFrame {
  readonly elapsed: number;
  readonly viewAngle: number;
  readonly delays: ReadonlyMap<string, number>;
}

/** One revolution after the grace period, with the compass fading in and out over the outer 5%. */
export function compassSwipe(elapsed: number) {
  const progress = (elapsed - GRACE) / CYCLE;
  if (progress < 0 || progress >= 1) return null;
  return { angle: TAU * progress, opacity: Math.min(1, 20 * progress, 20 * (1 - progress)) };
}

function delayAt(position: readonly [number, number, number], ego: Point, viewAngle: number) {
  const angle = Math.atan2(ego.z - position[2], position[0] - ego.x) - viewAngle;
  return GRACE + CYCLE * ((angle % TAU + TAU) % TAU) / TAU;
}

/** SensorSuiteService starts on a ready park, independently of the arrival of
 * the site list. The result one second after the sweep belongs to this visit. */
export class SensorSweep {
  private pending = true;
  private scan: {
    start: number; viewAngle: number; elapsed: number; delays: Map<string, number>;
    played: Set<string>; found: boolean; skyStopped: boolean;
  } | null = null;
  private readonly play: (name: string) => void;

  constructor(play: (name: string) => void) { this.play = play; }

  get running() { return this.scan !== null && this.scan.elapsed < END; }

  /** The scanner backdrop fades for a quarter second beyond the compass.
   * Warp and Hide UI stop this pass without changing the marker or result clock. */
  sky(suppressed: boolean): SkySwipe | null {
    const s = this.scan;
    if (!s || s.elapsed < GRACE || s.elapsed >= END + SKY_FADE) return null;
    if (suppressed) s.skyStopped = true;
    if (s.skyStopped) return null;
    const elapsed = s.elapsed - GRACE;
    return {
      angle: s.viewAngle + TAU * Math.min(1, elapsed / CYCLE),
      opacity: Math.min(1, elapsed / SKY_FADE, (END + SKY_FADE - s.elapsed) / SKY_FADE),
    };
  }

  reset(): void {
    if (this.running) this.play("ui_scanner_stop");
    this.scan = null;
    this.pending = true;
  }

  /** Supply simulation milliseconds with the park's cumulative clock adjustment removed. */
  advance(
    simMs: number, ready: boolean, enabled: boolean, ego: Point | null, camera: Point,
    sites: readonly SensorMark[],
  ): SensorSweepFrame | null {
    if (!ready || !ego || !Number.isFinite(simMs)) return null;
    if (this.pending) {
      this.pending = false;
      if (!enabled) return null;
      this.scan = {
        start: simMs, viewAngle: Math.atan2(camera.x, -camera.z), elapsed: 0,
        delays: new Map(), played: new Set(), found: false, skyStopped: false,
      };
      this.play("ui_scanner_start");
    }
    const s = this.scan;
    if (!s) return null;
    const running = this.running;
    s.elapsed = Math.max(s.elapsed, (simMs - s.start) / 1000);
    if (s.elapsed >= END) {
      if (running) this.play("ui_scanner_stop");
      if (s.elapsed >= END + 1) {
        this.play(s.found ? "ui_scanner_result_positive" : "ui_scanner_result_negative");
        this.scan = null;
      }
      return null;
    }

    for (const site of sites) {
      if (!site.position) continue;
      s.found = true;
      if (!waitsForSweep(site.kind)) continue;
      const id = site.targetID;
      let delay = s.delays.get(id);
      if (delay === undefined) {
        delay = delayAt(site.position, ego, s.viewAngle);
        s.delays.set(id, delay);
      }
      if (s.elapsed < delay || s.played.has(id)) continue;
      s.played.add(id);
      if (site.kind === "anomaly") this.play("ui_scanner_result_anomaly");
      if (site.kind === "signature") this.play("ui_scanner_result_signature");
    }
    return s;
  }
}

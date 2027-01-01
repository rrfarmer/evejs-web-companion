import { overshot } from "./hudAnimation.ts";

/** Cells fill in reverse order, starting from the inside of the last column. */
export function capacitorLayout(maximum: number | null, ratio: number | null) {
  // Capacity can arrive with the fit before the first damage-state sample.
  // An unknown charge during undock must not appear as an empty capacitor.
  const columns = maximum && Number.isFinite(maximum) && maximum > 0 && ratio !== null && Number.isFinite(ratio)
    ? Math.min(18, Math.floor(maximum / 50)) : 0;
  const proportion = ratio && Number.isFinite(ratio) ? Math.max(0, Math.min(1, Math.round(ratio * 100) / 100)) : 0;
  const visible = Math.floor(columns * 4 * proportion);
  const blink = visible && visible < 4 * columns ? 4 * columns - visible : null;
  return {
    columns, proportion, visible, blink,
    width: Math.max(12, Math.min(16, columns ? Math.trunc(192 / columns) : 0)),
    degrees: 360 / Math.max(1, columns),
  };
}

/** CapacitorContainer reads charge every half second. Graphics refreshes can
 * redraw the cells between samples without changing the warning thresholds. */
export class LegacyCapacitorSample {
  private lastRead = -Infinity;
  private maximum: number | null = null;
  shipID: number | null = null;
  layout = capacitorLayout(null, null);
  level: number | null = null;

  update(shipID: number | null, maximum: number | null, ratio: number | null, now: number): boolean {
    const available = maximum !== null && maximum > 0 && Number.isFinite(maximum) && ratio !== null && Number.isFinite(ratio);
    if (shipID === this.shipID && maximum === this.maximum && now - this.lastRead < 500 &&
        !(available && this.level === null)) return false;
    this.lastRead = now;
    this.maximum = maximum;
    this.shipID = shipID;
    this.layout = capacitorLayout(maximum, ratio);
    this.level = available ? this.layout.proportion : null;
    return true;
  }
}

/** The additive glow follows the last charged cell, including its column rotation. */
export function capacitorBlinkCell({ blink, degrees }: ReturnType<typeof capacitorLayout>) {
  if (blink === null) return null;
  const row = blink % 4;
  return { rotation: Math.floor(blink / 4) * degrees, top: row * 5, width: 10 - row * 2 + 3 };
}

/** One layer per hull. Charge updates replace the artwork while keeping the
 * current sweep. A switch during a reveal fades only columns already visible. */
export class CapacitorLayers<T extends { columns: number }> {
  current: T | null = null;
  private ship: number | null = null;
  private started: number | null = null;
  private lastFrame = 0;
  private previous: { ring: T; at: number; opacity: number[]; delay: number[] } | null = null;

  get animating() { return this.started !== null || !!this.previous; }

  set(ship: number | null, ring: T, now: number, reduced: boolean, random = Math.random) {
    const old = this.current;
    if (reduced) {
      this.started = this.previous = null;
    } else {
      if (ship !== this.ship && old?.columns) {
        this.previous = {
          ring: old, at: now,
          opacity: Array.from({ length: old.columns }, (_, i) => this.opacity(i, this.lastFrame)),
          delay: Array.from({ length: old.columns }, () => random() * 375),
        };
      }
      if (!ring.columns) this.started = null;
      else if (ship !== this.ship || !old?.columns) {
        this.started = ship ? now : null;
        this.lastFrame = now;
      }
    }
    this.ship = ship;
    this.current = ring;
  }

  private opacity(i: number, now: number) {
    if (this.started === null || !this.current?.columns) return 1;
    const elapsed = (now - this.started) / 1000;
    return Math.min(1, overshot(elapsed - 1 - i / this.current.columns));
  }

  paint(now: number, draw: (ring: T, opacity: (column: number) => number) => void) {
    const old = this.previous;
    if (old) {
      const age = now - old.at;
      if (age >= 500) this.previous = null;
      else draw(old.ring, i => {
        const t = Math.min(1, Math.max(0, (age - old.delay[i]!) / 100));
        return old.opacity[i]! * (1 - t * t * (3 - 2 * t));
      });
    }
    const ring = this.current;
    if (!ring) return;
    if (this.started !== null) {
      // Loading the first grid can block the render loop for several seconds.
      // Count the initial delay normally, then show at least four frames of
      // the sweep even if a single expensive frame covers its whole duration.
      const visibleStep = now - Math.max(this.lastFrame, this.started + 1000);
      this.started += Math.max(0, visibleStep - 250);
      this.lastFrame = now;
      if (now - this.started >= 3000 - 1000 / ring.columns) this.started = null;
    }
    draw(ring, i => this.opacity(i, now));
  }
}

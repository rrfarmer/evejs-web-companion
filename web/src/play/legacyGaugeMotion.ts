import { healthPercent } from "./gaugeReadings.ts";

/** ShipUI.UpdateGauges samples every 500 wall ms. The HP and heat animations
 * also take 500 ms, so the previous animation has finished by the next sample
 * even if no intermediate frame was painted. */
const INTERVAL = 500;

export class GaugeMotion {
  private readonly kind: "health" | "heat";
  private ship: number | null = null;
  private start = -Infinity;
  private from = 0;
  to = 0;
  shown = 0;
  sampled = false;

  constructor(kind: "health" | "heat") { this.kind = kind; }
  get ready() { return this.start !== -Infinity; }

  /** Return whether the mask or needle needs drawing. Heat underlays follow
   * the sampled reading (to) while the needle moves toward it (shown). */
  step(value: number | null | undefined, now: number, ship: number | null): boolean {
    const first = !this.ready || ship !== this.ship;
    this.sampled = first || now - this.start >= INTERVAL;
    if (this.sampled) {
      const raw = value ?? (this.kind === "health" ? 1 : 0);
      const ratio = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
      const reading = this.kind === "health" ? healthPercent(ratio) / 100 : ratio;
      // ShipHudSpriteGauge sets the first value immediately. A new heat
      // needle starts cold. Neither inherits the previous ship's reading.
      this.from = first ? (this.kind === "health" ? reading : 0) : this.to;
      this.to = reading;
      this.ship = ship;
      this.start = now;
    }
    const t = Math.min(1, Math.max(0, (now - this.start) / INTERVAL));
    const next = this.from + (this.to - this.from) * t * t * (3 - 2 * t);
    if (next === this.shown) return false;
    this.shown = next;
    return true;
  }
}

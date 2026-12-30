import { filetimeToUnixMs } from "./activity.ts";
import type { DogmaTypeFacts } from "./dogma/location.ts";
import { readDictEntry, readPlainJsonField, unwrapLong } from "./wire.ts";

export const REACTIVATION_DELAY = 669;

type Fitted = {
  shipID: number;
  characterID: number;
  /** The fitted attribute at the stop, including a zero override. */
  delayMs: number | null;
};

type Stamp = { at: number; stopped: boolean; delayMs: number | null };
type Period = readonly [number, number];

function integer(value: unknown): number {
  const result = Number(unwrapLong(value) ?? NaN);
  return Number.isSafeInteger(result) ? result : NaN;
}

/**
 * godma.TryRecordLastStopTime. The cycle command and the end of the paid cycle can be
 * seconds apart. Only the ordinary ship-effect delivery starts a clock. Keep the last
 * notice per effect so unrelated passive and heat changes cannot rewrite that clock.
 */
export class ModuleReactivations {
  private readonly stamps = new Map<number, Map<number, Stamp>>();
  private readonly recovered = new Map<number, Period>();
  private readonly fitted: (itemID: number) => Fitted | null;

  constructor(fitted: (itemID: number) => Fitted | null) { this.fitted = fitted; }

  reset(): void {
    this.stamps.clear();
    this.recovered.clear();
  }

  observe(args: readonly unknown[]): void {
    const id = integer(args[0]), effect = integer(args[1]), at = filetimeToUnixMs(unwrapLong(args[2]));
    const toggle = integer(args[3]);
    if (!(id > 0 && effect > 0) || effect === 16 || effect === 3001 || !at || (toggle !== 0 && toggle !== 1)) return;
    const env = Array.isArray(args[5]) ? args[5] : readPlainJsonField(args[5], "items");
    if (!Array.isArray(env) || integer(env[0]) !== id) return;
    const fit = this.fitted(id);
    if (!fit || integer(env[1]) !== fit.characterID || integer(env[2]) !== fit.shipID) return;
    const effects = this.stamps.get(id) ?? new Map<number, Stamp>();
    const last = effects.get(effect);
    if (last && (at < last.at || (at === last.at && last.stopped))) return;
    effects.set(effect, { at, stopped: toggle === 0, delayMs: fit.delayMs });
    this.stamps.set(id, effects);
  }

  /** ModuleReactivationDelayed2 can restore a missed stop on reconnect.
   * timeSinceLastStop is in milliseconds, the outstanding delay in 100ns ticks. */
  delayed(values: unknown, now: number | undefined): void {
    if (now == null || !Number.isFinite(now) || now <= 0) return;
    const field = (key: string) => integer(readDictEntry(values, key) ?? readPlainJsonField(values, key));
    const id = field("itemID"), elapsed = field("timeSinceLastStop"), left = field("delay") / 10_000;
    if (!(id > 0 && elapsed >= 0 && elapsed < now && left > 0) || !this.fitted(id)) return;
    const previous = this.recovered.get(id);
    if (!previous || previous[1] <= now) this.recovered.set(id, [now - elapsed, now + left]);
  }

  /** Use only the module's activatable effects, once local type data has loaded.
   * This is a display reading. The server still receives activation attempts. */
  period(id: number, facts: DogmaTypeFacts | null, now: number): Period | null {
    const effects = this.stamps.get(id);
    const recovered = this.recovered.get(id);
    if ((!effects && !recovered) || !(now > 0) || !Number.isFinite(now)) return null;
    let last: Stamp | undefined;
    if (effects && facts) {
      for (const [effect, stamp] of effects) {
        if (effect !== facts.defaultEffectID && !facts.defaultEffectIDs?.includes(effect)) continue;
        if (!last || stamp.at > last.at) last = stamp;
      }
    }
    if (last?.stopped) {
      const delay = last.delayMs ?? facts?.attributes.find(([attr]) => attr === REACTIVATION_DELAY)?.[1];
      if (delay && delay > 0 && Number.isFinite(delay) && last.at + delay > now) {
        // The retry reply may arrive a fraction of a tick late. Never extend a known stop at expiry.
        if (recovered) this.recovered.delete(id);
        return [last.at, last.at + delay];
      }
    }
    if (recovered && (!last || last.at < recovered[0]) && recovered[1] > now) return recovered;
    return null;
  }
}

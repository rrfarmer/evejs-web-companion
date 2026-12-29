import type { DogmaLayerDamage } from "../bridge/boundDogma.ts";
import { isListValue, unwrapLong } from "../bridge/wire.ts";

const ratio = (n: number) => Math.min(1, Math.max(0, n));

function remaining(damage: number | null, capacity: number | null, known: number | null) {
  if (damage === 0) return 1;
  if (capacity !== null && capacity > 0 && damage !== null) return ratio(1 - damage / capacity);
  return known === null ? null : ratio(known);
}

/** The damage tracker reads absolute damage against this drone's effective
 * attributes. Shield samples instead contain a fraction, tau in ms and a
 * simulation timestamp. Waiting for attributes must never imply full health. */
export function droneHealth(d: DogmaLayerDamage, nowMs: number | null,
  attribute: (id: number) => number | null): readonly [number, number, number] | null {
  let shield = d.shieldRatio;
  const sample = d.shieldSample;
  if (sample) {
    shield = ratio(sample.fraction);
    if (sample.atMs !== null && nowMs !== null && nowMs > sample.atMs && sample.tauMs > 0) {
      shield = (1 + (Math.sqrt(shield) - 1) * Math.exp(-(nowMs - sample.atMs) / sample.tauMs)) ** 2;
    }
  } else if (d.shield?.max && d.shield.current !== null) {
    shield = d.shield.current / d.shield.max;
  }
  const armor = remaining(d.armorDamage, d.armorMax ?? (d.armorDamage ? attribute(265) : null), d.armorRatio);
  const hull = remaining(d.hullDamage, d.hullMax ?? (d.hullDamage ? attribute(9) : null), d.hullRatio);
  if (shield === null || armor === null || hull === null) return null;
  return [ratio(shield), armor, hull];
}

export function invalidatedDrones(method: string, args: unknown): number[] {
  if (!Array.isArray(args)) return [];
  const first = args[0];
  const ids = method === "OnRepairDone" ? (isListValue(first) ? first.items : Array.isArray(first) ? first : []) :
    method === "OnDroneControlLost" || method === "OnDamageStateChange" ? [first] : [];
  return ids.map(id => Number(unwrapLong(id))).filter(id => Number.isSafeInteger(id) && id > 0);
}

type Read = (ids: number[]) => Promise<ReadonlyMap<number, DogmaLayerDamage>>;

/** A repair or launch invalidates outstanding reads, even when a drone
 * returns to the bay with the same item ID before a previous reply. */
export class DroneBayTracker {
  private readonly active = new Map<number, { sample?: DogmaLayerDamage; pending?: boolean }>();
  private readonly read: Read;
  private readonly changed: () => void;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ship: number | null = null;

  constructor(read: Read, changed: () => void) {
    this.read = read;
    this.changed = changed;
  }

  setBay(ship: number | null, ids: number[]): void {
    if (ship !== this.ship) this.clear();
    this.ship = ship;
    const current = new Set(ship ? ids : []);
    for (const id of this.active.keys()) if (!current.has(id)) this.active.delete(id);
    for (const id of current) if (!this.active.has(id)) this.active.set(id, {});
    if (!this.active.size && this.retry) { clearTimeout(this.retry); this.retry = null; }
    void this.fetch();
  }

  invalidate(ids: number[]): void {
    let any = false;
    for (const id of ids) if (this.active.has(id)) {
      this.active.set(id, {});
      any = true;
    }
    if (any) { this.changed(); void this.fetch(); }
  }

  sample(id: number) { return this.active.get(id)?.sample; }

  clear(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.active.clear();
    this.ship = null;
  }

  private async fetch(): Promise<void> {
    const batch = [...this.active].filter(([, entry]) => !entry.pending && !entry.sample);
    if (!batch.length) return;
    for (const [, entry] of batch) entry.pending = true;
    const reply = await this.read(batch.map(([id]) => id)).catch(() => null);
    let updated = false, missing = false;
    for (const [id, entry] of batch) {
      if (entry !== this.active.get(id)) continue;
      entry.pending = false;
      entry.sample = reply?.get(id);
      if (entry.sample) updated = true;
      else missing = true;
    }
    if (updated) this.changed();
    if (missing && !this.retry) this.retry = setTimeout(() => {
      this.retry = null;
      void this.fetch();
    }, 5000);
  }
}

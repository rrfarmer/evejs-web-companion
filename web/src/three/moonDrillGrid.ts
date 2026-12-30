import { decodeMoonDrillEffect, type MoonDrillEffect } from "../bridge/moonDrillFx.ts";
import { createSignal } from "../store/signals.ts";

/**
 * SetState replays the current phase for every visible chunk. A structure and
 * its chunk have separate balls, and the chunk can disappear without another
 * phase event. Publish a target only after applying the whole Destiny update.
 */
export class MoonDrillGrid {
  readonly controlled = createSignal<MoonDrillEffect | null>(null);
  readonly effects = new Map<number, MoonDrillEffect>();

  onEffect(args: readonly unknown[]): void {
    const effect = decodeMoonDrillEffect(args);
    if (effect) this.effects.set(effect.structureID, effect);
  }

  sync(ego: number | null, balls: ReadonlyMap<number | bigint, unknown>): void {
    for (const [id, effect] of this.effects) {
      if (!balls.has(effect.chunkID) && !balls.has(BigInt(effect.chunkID))) this.effects.delete(id);
    }
    this.controlled.set(ego === null ? null : this.effects.get(ego) ?? null);
  }

  reset(): void {
    this.effects.clear();
    this.controlled.set(null);
  }
}

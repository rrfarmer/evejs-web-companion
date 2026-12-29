import { buffSlotOf, type EwarNotice } from "../bridge/buffBar.ts";
import { effectCaption } from "./overviewEffects.ts";

export interface SquadronEffect {
  readonly slot: string;
  readonly iconID: number;
  readonly hint: string;
  readonly caption: string;
  readonly sources: ReadonlyMap<number, number>;
}

/** One icon per graphic on this fighter, with the number of contributing modules per ship. */
export function squadronEffects(incoming: readonly EwarNotice[], targetID: number): SquadronEffect[] {
  const graphics = new Map<number, SquadronEffect & { sources: Map<number, number> }>();
  for (const n of incoming) {
    if (n.targetID !== targetID || !n.started) continue;
    const slot = buffSlotOf(n.jammingType);
    const caption = effectCaption(n.jammingType);
    if (!slot || !caption) continue;
    let effect = graphics.get(slot.iconID);
    if (!effect) {
      effect = { slot: slot.slot, iconID: slot.iconID, hint: slot.hint, caption, sources: new Map() };
      graphics.set(slot.iconID, effect);
    }
    effect.sources.set(n.sourceID, (effect.sources.get(n.sourceID) ?? 0) + 1);
  }
  return [...graphics.values()];
}

export interface EffectSource {
  readonly itemID: number;
  readonly name: string;
  readonly text: string;
}

const names = new Intl.Collator("en", { sensitivity: "base" });

export function sourceRows(effect: SquadronEffect, lookup: (itemID: number, count: number) => EffectSource | null) {
  const all: EffectSource[] = [];
  for (const [itemID, count] of effect.sources) {
    const row = lookup(itemID, count);
    if (row) all.push(row);
  }
  all.sort((a, b) => names.compare(a.name, b.name) || a.itemID - b.itemID);
  return { all, lines: all.slice(0, 6).map(row => row.text), more: Math.max(0, all.length - 6) };
}

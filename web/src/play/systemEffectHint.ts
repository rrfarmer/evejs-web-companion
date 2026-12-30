import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import type { ShipTraits, ShipTraitsHeld } from "../bridge/hullBrowser.ts";
import { traitBonusValue } from "../bridge/shipTraitLines.ts";

export const NUMBERED_EFFECT = "UI/SystemWideEffects/BonusWithNumber";
export const PLAIN_EFFECT = "UI/SystemWideEffects/BonusWithoutNumber";

export interface EffectLine {
  prefix: string;
  value: string;
  suffix: string;
  tone: "bonus" | "penalty" | "neutral";
}

/** Only the value (or bullet) carries a tint. The sign of the number alone
 * does not say whether a modifier benefits the ship. */
export function systemEffectHint(traits: ShipTraits, held: ShipTraitsHeld,
    words: Readonly<Record<string, string | null | undefined>>): EffectLine[] {
  const message = (id: number | null | undefined) => id ? plainText(words[`#${id}`] ?? "") : "";
  const lines: EffectLine[] = [];
  for (const row of [...traits.misc].sort((a, b) => a.importance - b.importance)) {
    const bonusText = message(row.nameID);
    if (!bonusText) continue;
    const amount = row.bonus;
    const template = amount === null
      ? words[PLAIN_EFFECT] || "<color>·</color> {bonusText}"
      : words[NUMBERED_EFFECT] || "<color>{[numeric]value, decimalPlaces=1}{unit}</color> {bonusText}";
    const unit = message(held.unitNameIDs.get(row.unitID ?? 0));
    const text = formatTemplate(template, {
      color: "white", bonusText, value: amount === null ? "" : traitBonusValue(amount), unit,
    }, { nameOf: () => "" });
    const parts = /<color(?:=[^>]*)?>(.*?)<\/color>/i.exec(text);
    const tone = amount === null || row.isPositive === undefined ? "neutral" : row.isPositive ? "bonus" : "penalty";
    lines.push(parts ? {
      prefix: plainText(text.slice(0, parts.index)), value: plainText(parts[1]!),
      suffix: plainText(text.slice(parts.index + parts[0].length)), tone,
    } : { prefix: "", value: "", suffix: plainText(text), tone });
  }
  return lines;
}

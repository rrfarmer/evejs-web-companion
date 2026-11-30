// A hull's traits as the lines of a hint (traits.TraitsContainer), shared by the windows that show them in a
// tooltip: the fitting window's hull browser (HullTypeListGroup.LoadTooltipPanel) and the create contract window's
// Pick Items rows (listentry.Item.LoadTooltipPanel: HasTraits, then TraitsContainer).
import { formatTemplate, plainText } from "./clientWords.ts";
import type { ShipTraitBonus, ShipTraits, ShipTraitsHeld } from "./hullBrowser.ts";
import type { JsonValue } from "./wire.ts";

/** What the lines are written with: the client's words by label (and a message by `#<number>`), and names. */
export interface ShipTraitWords {
  /** The install's template for a label, where the page has it. */
  readonly template: (label: string) => string | undefined;
  /** The page's own words for a label the install's are not to hand for. */
  readonly fallback: (label: string) => string;
  /** A name by its kind and number, for a template's tags. */
  readonly nameOf: (kind: string, id: number) => string;
  /** A skill's type name for its caption ('' where the page has not got it). */
  readonly typeName: (typeID: number) => string;
}

/** The labels the lines are written with (a window asks them with its other words). */
export const SHIP_TRAIT_LABELS = [
  "UI/ShipTree/SkillNameCaption", "UI/ShipTree/RoleBonus", "UI/ShipTree/MiscBonus",
  "UI/InfoWindow/TraitWithNumber", "UI/InfoWindow/TraitWithoutNumber",
] as const;
/** The page's own words for them, where the install's are not to hand (the fitting window's, as it has them). */
export const SHIP_TRAIT_FALLBACKS: Readonly<Record<string, string>> = {
  "UI/ShipTree/SkillNameCaption": "With each level of {skillName}:",
  "UI/ShipTree/RoleBonus": "By its role:",
  "UI/ShipTree/MiscBonus": "Besides:",
  "UI/InfoWindow/TraitWithNumber": "{value}{unit} {bonusText}",
  "UI/InfoWindow/TraitWithoutNumber": "- {bonusText}",
};

/**
 * TraitsContainer (traits.py 34 to 125) as lines of a hint: a caption for each skill the bonuses go with, by the
 * skill's number (SkillNameCaption), then for the role's (RoleBonus) and the others (MiscBonus); under each its bonuses
 * by importance (_GetBonusText: TraitWithNumber, the bonus rounded to a tenth and a whole one as such, with its unit's
 * name; TraitWithoutNumber where it has no number). The markup is made plain, its tab a space.
 */
export function shipTraitLines(traits: ShipTraits, held: ShipTraitsHeld, words: ShipTraitWords): string[] {
  const text = (label: string): string => {
    const template = words.template(label);
    return typeof template === "string" && template !== "" ? template : words.fallback(label);
  };
  const messageText = (messageID: number | null): string => {
    const template = messageID === null ? undefined : words.template(`#${messageID}`);
    return typeof template === "string" ? plainText(template) : "";
  };
  const traitWords = (label: string, args: Record<string, JsonValue>): string =>
    plainText(formatTemplate(text(label).split("<t>").join(" "), args, { nameOf: (kind, id) => words.nameOf(kind, id) }));
  const bonusLine = (bonus: ShipTraitBonus): string => {
    const bonusText = messageText(bonus.nameID);
    if (bonus.bonus === null) return traitWords("UI/InfoWindow/TraitWithoutNumber", { color: "", bonusText });
    // round(bonus, 1), and an int where int(bonus) == bonus (Python 2 rounds a half away from nought): given as a long,
    // which the numeric tag writes as an int ("5", where the float would be "5.0").
    const value: JsonValue = Number.isInteger(bonus.bonus)
      ? { type: "long", value: String(bonus.bonus) }
      : (Math.sign(bonus.bonus) * Math.round(Math.abs(bonus.bonus) * 10)) / 10;
    const unit = messageText(bonus.unitID === null ? null : held.unitNameIDs.get(bonus.unitID) ?? null);
    return traitWords("UI/InfoWindow/TraitWithNumber", { color: "", value, unit, bonusText });
  };
  const lines: string[] = [];
  const add = (caption: string, bonuses: readonly ShipTraitBonus[]): void => {
    lines.push(caption);
    for (const bonus of [...bonuses].sort((left, right) => left.importance - right.importance)) lines.push(`  ${bonusLine(bonus)}`);
  };
  for (const skill of [...traits.skills].sort((left, right) => left.skillTypeID - right.skillTypeID)) {
    add(traitWords("UI/ShipTree/SkillNameCaption", { skillName: words.typeName(skill.skillTypeID) }), skill.bonuses);
  }
  if (traits.role.length > 0) add(plainText(text("UI/ShipTree/RoleBonus")), traits.role);
  if (traits.misc.length > 0) add(plainText(text("UI/ShipTree/MiscBonus")), traits.misc);
  return lines;
}

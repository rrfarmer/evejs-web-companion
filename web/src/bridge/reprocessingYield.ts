// What a type's reprocessing yield is made of, as the client's reprocessing window lists it (reprocessing/ui/util.py
// GetTypeSkillBonuses, efficiencyCalculator.py): the station's share, then each skill and implant that adds to it.

/** dogma/const.py: attributeRefiningYieldMutator, attributeReprocessingSkillType. */
export const REFINING_YIELD_MUTATOR = 379;
export const REPROCESSING_SKILL_TYPE = 790;
/** inventorycommon/const.py: typeReprocessing, typeReprocessingEfficiency, typeScrapmetalProcessing. */
const REPROCESSING = 3385, REPROCESSING_EFFICIENCY = 3389, SCRAPMETAL_PROCESSING = 12196;
export const GENERAL_REPROCESSING_SKILLS: readonly number[] = [REPROCESSING, REPROCESSING_EFFICIENCY, SCRAPMETAL_PROCESSING];

/** One line of the yield: the skill or implant, and its bonus in percent. */
export interface YieldBonus {
  readonly typeID: number;
  readonly bonus: number;
}
/** A type's bonuses: the skill of its own ore (null for a type with none), the general skills, the pilot's implants. */
export interface YieldBonuses {
  readonly ore: YieldBonus | null;
  readonly skills: readonly YieldBonus[];
  readonly implants: readonly YieldBonus[];
}

type Attributes = Readonly<Record<number, Readonly<Record<number, number>>>>;

/** `levels` the pilot's level of each skill, `attributes` the types' dogma (the ores', the skills' and the implants'). */
export function yieldBonuses(
  typeID: number,
  attributes: Attributes,
  levels: (skillTypeID: number) => number,
  implantTypeIDs: readonly number[],
): YieldBonuses {
  const bonusOf = (skill: number): YieldBonus => ({ typeID: skill, bonus: levels(skill) * (attributes[skill]?.[REFINING_YIELD_MUTATOR] ?? 0) });
  const own = attributes[typeID]?.[REPROCESSING_SKILL_TYPE] ?? 0;
  if (own <= 0) return { ore: null, skills: [bonusOf(SCRAPMETAL_PROCESSING)], implants: [] };
  return {
    ore: bonusOf(own),
    skills: [bonusOf(REPROCESSING), bonusOf(REPROCESSING_EFFICIENCY)],
    implants: implantTypeIDs.map((implant) => ({ typeID: implant, bonus: attributes[implant]?.[REFINING_YIELD_MUTATOR] ?? 0 })).filter((each) => each.bonus > 0),
  };
}

/** CalculateTheoreticalEfficiency: the types' bonuses averaged, over the station's share, never above 1. */
export function theoreticalEfficiency(bonuses: readonly YieldBonuses[], stationEfficiency: number): number {
  if (bonuses.length === 0) return stationEfficiency;
  const totals = bonuses.map(({ ore, skills, implants }) =>
    100 * ([...(ore ? [ore] : []), ...skills, ...implants].reduce((total, each) => total * (1 + each.bonus / 100), 1) - 1));
  return Math.min(1, stationEfficiency * (100 + totals.reduce((sum, each) => sum + each, 0) / totals.length) / 100);
}

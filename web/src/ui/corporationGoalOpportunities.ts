import type { CorporationGoal, CorporationGoals } from "../app/flow.ts";
import { closestSolarSystem, contentTagWeight, contributionContentTags, relevanceTagType, type SystemParents } from "../bridge/jobBoardTags.ts";

export const CORPORATION_GOAL_FEATURE = "feature_corporation_projects";
export const CORPORATION_GOAL_NOTICES = new Set([
  "eve_public.goal.api.CreatedNotice", "eve_public.goal.api.ClosedNotice", "eve_public.goal.api.DeletedNotice",
  "eve_public.goal.api.CompletedNotice", "eve_public.goal.api.ProgressedNotice", "eve_public.corporationgoal.api.ExpiredNotice",
  "eve_public.corporationgoal.api.RedeemedNotice",
]);

export function corporationGoalTags(goal: CorporationGoal, methodTags: readonly string[]): readonly string[] {
  return contributionContentTags(CORPORATION_GOAL_FEATURE, goal.careerPath, methodTags);
}

export function corporationGoalProfile(tags: readonly string[], tagType = relevanceTagType): ReadonlyMap<string, number> {
  return new Map(tags.map(id => [id, id === CORPORATION_GOAL_FEATURE ? 15 : contentTagWeight(id, tagType(id))]));
}

export function canContributeToCorporationGoal(goal: CorporationGoal): boolean {
  return goal.state === 1 && goal.current < goal.desired && (!goal.participationLimit || goal.myProgress < goal.participationLimit);
}

export function corporationGoalSystem(
  goal: CorporationGoal, origin: number | null, parents: SystemParents | null, jumps: (systemID: number) => number | null,
): number | null {
  if (origin !== null && goal.locations.includes(origin)) return origin;
  return parents ? closestSolarSystem(origin, goal.locations, parents, jumps) : null;
}

export interface RelatedCorporationGoals {
  readonly entries: readonly { readonly goal: CorporationGoal; readonly tags: readonly string[]; readonly systemID: number | null }[];
  readonly methods: CorporationGoals["methods"];
  readonly open: (goalID: string, separate: boolean) => void;
}

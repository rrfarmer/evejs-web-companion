import type { CorporationGoal, CorporationGoals } from "../app/flow.ts";
import { contributionContentTags } from "../bridge/jobBoardTags.ts";

export const CORPORATION_GOAL_FEATURE = "feature_corporation_projects";

export function corporationGoalTags(goal: CorporationGoal, methodTags: readonly string[]): readonly string[] {
  return contributionContentTags(CORPORATION_GOAL_FEATURE, goal.careerPath, methodTags);
}

export interface RelatedCorporationGoals {
  readonly entries: readonly { readonly goal: CorporationGoal; readonly tags: readonly string[]; readonly systemID: number | null }[];
  readonly methods: CorporationGoals["methods"];
  readonly open: (goalID: string) => void;
}

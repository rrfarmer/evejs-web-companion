import { loadContributionMethods } from "../app/api.ts";
import type { AppFlow, DailyGoal } from "../app/flow.ts";
import { contributionContentTags, DAILY_CONTRIBUTION_METHODS } from "../bridge/jobBoardTags.ts";
import { uuidFromBytes } from "../bridge/skillPlans.ts";
import { mount, unmount } from "svelte";
import type { ClientStore } from "../store/clientStore.ts";
import OpportunityClaimLocation from "./OpportunityClaimLocation.svelte";
import { clientTexture } from "./skillGroupIcons.ts";
import { typeIconUrl } from "./typeIcons.ts";

export const DAILY_GOAL_FEATURE = "feature_daily_goals";
export const dailyGoalJobKey = (goalID: string): string => `daily_goals:${uuidFromBytes(goalID) ?? goalID}`;
export const DAILY_GOAL_NOTICES = new Set([
  "eve_public.dailygoal.api.CurrentGoalsNotice",
  "eve_public.dailygoal.api.ProgressedNotice",
  "eve_public.dailygoal.api.CompletedNotice",
  "eve_public.dailygoal.api.RedeemedNotice",
]);

export async function contributionMethodTags(flow: AppFlow): Promise<ReadonlyMap<string, readonly string[]>> {
  const [table, definitions] = await Promise.all([
    loadContributionMethods().catch(() => null),
    flow.freelanceDefinitions().catch(() => null),
  ]);
  const tags = new Map<string, readonly string[]>((definitions?.methods ?? []).map(method => [method.name, method.contentTags]));
  for (const [key, row] of Object.entries(table ?? {})) {
    if (Array.isArray(row?.contentTags)) tags.set(key, row.contentTags);
  }
  return tags;
}

export function dailyGoalTags(goal: DailyGoal, tags: ReadonlyMap<string, readonly string[]> | null): readonly string[] {
  const method = goal.method ? DAILY_CONTRIBUTION_METHODS[goal.method] ?? goal.method : null;
  return contributionContentTags(DAILY_GOAL_FEATURE, goal.careerPath, method ? tags?.get(method) ?? [] : []);
}

export function dailyGoalRewardIcon(reward: DailyGoal["rewards"][number], size: 16 | 32): string {
  if (reward.kind === "item") {
    return reward.typeID === 83639
      ? clientTexture("res:/UI/Texture/Icons/Inventory/nanocoating_64.png")
      : typeIconUrl(reward.typeID) ?? "";
  }
  if (reward.kind === "sp") {
    const thousands = [10, 25, 50, 100, 150, 250, 500, 750].find(value => reward.amount <= value * 1000);
    const name = thousands ? thousands + "k" : "1m";
    return clientTexture("res:/UI/Texture/Icons/SkillPoints/" + name + ".png");
  }
  const name = reward.kind === "isk" ? "isk" : "evermark";
  return clientTexture("res:/UI/Texture/eveicon/category_icons/" + name + "_" + size + "px.png");
}

export function hasDailyGoalItems(goal: DailyGoal): boolean {
  return goal.rewards.some(reward => reward.kind === "item");
}

export function chooseDailyRewardLocation(store: ClientStore, flow: AppFlow, goals: readonly DailyGoal[]): Promise<boolean | null> {
  const items = new Map<number, number>();
  for (const goal of goals) {
    for (const reward of goal.rewards) {
      if (reward.kind === "item") items.set(reward.typeID, (items.get(reward.typeID) ?? 0) + reward.amount);
    }
  }
  if (!items.size) return Promise.resolve(false);
  return new Promise(resolve => {
    const modal = mount(OpportunityClaimLocation, {
      target: document.body,
      props: { store, flow, items, done: (selection: boolean | null) => { void unmount(modal); resolve(selection); } },
    });
  });
}

export function dailyGoalDone(goal: DailyGoal): boolean {
  return goal.target > 0 && goal.current >= goal.target;
}

export function canClaimDailyGoal(goal: DailyGoal, cloneGrade: number | null): boolean {
  return goal.claimable && (!goal.rewardRequiresOmega || cloneGrade !== 0);
}

export function isDailyGoalInBrowse(goal: DailyGoal, cloneGrade: number | null): boolean {
  return goal.category === "CATEGORY_DAILY" && (goal.activeUntilMs === null || goal.activeUntilMs > Date.now())
    && (!dailyGoalDone(goal) || canClaimDailyGoal(goal, cloneGrade));
}

export interface RelatedDailyGoal {
  readonly goal: DailyGoal;
  readonly tags: readonly string[];
}

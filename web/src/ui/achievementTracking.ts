import type { AchievementDefinition, AchievementProgress } from "../bridge/achievements.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";

export const TRACKED_ACHIEVEMENT_LIMIT = 5;
type WithMilestones = Pick<AchievementDefinition, "milestones">;

export function achievementMilestone(achievement: WithMilestones, progress?: AchievementProgress) {
  const goals = achievement.milestones;
  if (progress?.completed) return goals.at(-1);
  const history = progress?.reached;
  if (history?.length) return goals.find(goal => !history.some(row => row.id === goal.id)) ?? goals.at(-1);
  return goals.find(row => row.target > (progress?.current ?? 0)) ?? goals.at(-1);
}

/** Browsing another milestone changes only the expanded view. */
export function achievementStep(achievement: WithMilestones, progress?: AchievementProgress, selected?: string | null) {
  const current = achievementMilestone(achievement, progress);
  const goal = achievement.milestones.find(row => row.id === selected) ?? current;
  if (!goal) return null;
  const award = progress?.reached?.find(row => row.id === goal.id);
  const reached = Boolean(award || progress?.completed || (!progress?.reached?.length && progress && progress.current >= goal.target));
  return {
    goal, reached, current: current?.id === goal.id,
    value: reached ? goal.target : Math.min(goal.target, progress?.current ?? 0),
    points: award?.points ?? goal.points ?? 0, reachedAt: award?.reachedAt ?? null,
  };
}

export const HIDDEN_ACHIEVEMENT_GOAL = "UI/Achievements/Window/Card/DiscoverableAchievementDescription";

/** The login supplies its own text for high message IDs. Its goal syntax
 * uses an amount and a singular/plural pair. Installed messages retain
 * the ordinary client template renderer. */
export function achievementGoal(
  row: Pick<AchievementDefinition, "visibility" | "description" | "milestones">,
  progress: AchievementProgress | undefined,
  templates: Readonly<Record<string, string | null | undefined>>,
  amount = achievementMilestone(row, progress)?.target ?? 0,
): string {
  if (row.visibility === 1 && !progress?.completed) {
    return plainText(templates[HIDDEN_ACHIEVEMENT_GOAL] ?? "") || "Discover this achievement by completing it.";
  }
  const template = templates[`#${row.description}`] ?? "";
  if (row.description < 2_000_000_000) {
    return plainText(formatTemplate(template, { amount }, { nameOf: () => "" }));
  }
  const number = Number.isInteger(amount) ? amount.toLocaleString("en-US") : amount.toFixed(2);
  return plainText(template.replace(/\{([^{}|]*)\|([^{}|]*)\}/g, (_, single, multiple) => amount === 1 ? single : multiple)
    .replaceAll("{amount}", number));
}

interface Tracking {
  readonly ids: readonly string[];
  readonly expanded: string | null;
}

type LocalSettings = Pick<Storage, "getItem" | "setItem">;

/** The activity repository's ordered tracked list and the info panel's expanded row are pilot UI settings. */
export function createAchievementTracking(characterID: number | null, storage?: LocalSettings) {
  const key = `companion.play.${characterID}.trackedAchievements`;
  let initial: Tracking = { ids: [], expanded: null };
  if (characterID) try {
    const raw = JSON.parse(storage?.getItem(key) ?? "null");
    if (Array.isArray(raw?.ids)) {
      const ids = [...new Set<string>(raw.ids.filter((id: unknown) => typeof id === "string"))].slice(0, TRACKED_ACHIEVEMENT_LIMIT);
      initial = { ids, expanded: ids.includes(raw.expanded) ? raw.expanded : null };
    }
  } catch { /* optional storage */ }
  const state = createSignal(initial);
  function save(next: Tracking) {
    try { storage?.setItem(key, JSON.stringify(next)); } catch { /* the session keeps it */ }
    state.set(next);
  }
  return {
    state: readonlySignal(state),
    track(id: string): boolean {
      const { ids } = state.get();
      if (!characterID || ids.length >= TRACKED_ACHIEVEMENT_LIMIT || ids.includes(id)) return false;
      save({ ids: [...ids, id], expanded: id });
      return true;
    },
    untrack(id: string): void {
      const { ids, expanded } = state.get();
      if (ids.includes(id)) save({ ids: ids.filter(item => item !== id), expanded: expanded === id ? null : expanded });
    },
    toggleExpanded(id: string): void {
      const { ids, expanded } = state.get();
      if (ids.includes(id)) save({ ids, expanded: expanded === id ? null : id });
    },
  };
}

const emptyTracking = createAchievementTracking(null);
const pilots = new Map<number, ReturnType<typeof createAchievementTracking>>();
export function achievementTrackingFor(characterID: number | null) {
  if (characterID === null) return emptyTracking;
  let tracking = pilots.get(characterID);
  if (!tracking) {
    let storage: LocalSettings | undefined;
    try { storage = globalThis.localStorage; } catch { /* optional storage */ }
    tracking = createAchievementTracking(characterID, storage);
    pilots.set(characterID, tracking);
  }
  return tracking;
}

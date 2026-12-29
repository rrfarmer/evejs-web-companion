import { uuidFromBytes } from "./skillPlans.ts";

// The local bridge reads definitions from the ACHV catalogue and progress from the gateway.
export interface AchievementReward {
  readonly id: string;
  readonly kind: "ISK" | "SP" | "item" | "title" | null;
  readonly description: number;
  readonly omega: boolean;
  readonly amount: number | null;
  readonly typeID: number | null;
  readonly titleID: string | null;
}

export interface AchievementMilestone {
  readonly id: string;
  readonly target: number;
  readonly points?: number;
  readonly rewards: readonly AchievementReward[];
}

export interface AchievementCategory {
  readonly id: string;
  readonly parent: string | null;
  readonly name: number;
  readonly description: number;
  readonly icon: string;
  readonly style: string;
  readonly featured: number;
  readonly categories: readonly string[];
  readonly achievements: readonly string[];
  readonly milestones: readonly AchievementMilestone[];
}

export interface AchievementDefinition {
  readonly id: string;
  readonly category: string;
  readonly name: number;
  readonly description: number;
  readonly flavor: number;
  readonly icon: string;
  readonly milestones: readonly AchievementMilestone[];
  readonly releasedAt: number;
  readonly expiresAt: number;
  readonly archived: boolean;
  readonly visibility: number;
  readonly featured: boolean;
}

export interface AchievementCatalogue {
  readonly roots: Readonly<{ career: string; challenges: string; timeLimited?: string; manual?: string }>;
  readonly categories: readonly AchievementCategory[];
  readonly achievements: readonly AchievementDefinition[];
}

export interface ReachedAchievementMilestone {
  readonly id: string;
  readonly reachedAt: number | null;
  readonly points: number | null;
}

export interface AchievementProgress {
  readonly current: number;
  readonly completed: boolean;
  readonly reached?: readonly ReachedAchievementMilestone[];
}

const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** GetResponse reports cumulative or checklist progress plus the awarded milestones. */
export function decodeAchievementProgress(body: Record<string, unknown>): AchievementProgress {
  const entries = fields(body.checklist).values;
  const checked = (Array.isArray(entries) ? entries : []).reduce((count, entry) => {
    const values = fields(entry).values;
    return count + (Array.isArray(values) ? values.length : 0);
  }, 0);
  const current = Number(body.progress_value ?? checked);
  const reached = new Map<string, ReachedAchievementMilestone>();
  for (const item of Array.isArray(body.reached_milestones) ? body.reached_milestones : []) {
    const row = fields(item);
    const bytes = fields(row.milestone).uuid;
    const id = typeof bytes === "string" && bytes ? uuidFromBytes(bytes) : null;
    if (!id) continue;
    const time = Number(fields(row.reached_date).seconds) * 1000;
    const points = Number(row.category_points_awarded);
    reached.set(id, {
      id, reachedAt: time > 0 && time < 8.64e15 ? time : null,
      points: Number.isSafeInteger(points) && points >= 0 ? points : null,
    });
  }
  return { completed: Boolean(body.completed_date), current: Number.isFinite(current) && current >= 0 ? current : 0,
    reached: [...reached.values()] };
}

export interface UnclaimedAchievementReward {
  readonly kind: "achievement" | "category";
  readonly source: string;
  readonly milestone: string;
  readonly rewards: readonly string[];
}

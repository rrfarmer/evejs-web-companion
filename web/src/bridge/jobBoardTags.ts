// The job board's content tags (3698585 jobboard/client): each job's content_tag_ids and the browse page's filter.
//
// A job's tags are its kind's _get_content_tag_ids: agent missions [feature_agent_missions] and the mission's own
// contentTags, else content_tags_by_agent_mission_template[the mission's contentTemplate]; freelance projects
// [feature_freelance_projects], CAREER_PATH_TO_CONTENT_TAG_ID[career path] and the contribution method's tags but the
// four career ones; corporation projects (goalsUtil.get_content_tags_for_corp_goal) and daily goals the same with
// feature_corporation_projects / feature_daily_goals; dungeons GetDungeonContentTags(dungeon); mercenary tactical
// operations [feature_mercenary_tactical_ops] and their dungeon's tags; epic arcs [feature_epic_arcs].
// The browse page keeps a job where util.check_content_tags(filters, its tags): no filters, or every filter among them.

/** metadata.common.content_tags.const CAREER_PATH_TO_CONTENT_TAG_ID (careerpathconst 4 explorer, 5 industrialist,
 * 6 enforcer, 7 soldier of fortune). */
export const CAREER_PATH_TO_CONTENT_TAG_ID: Readonly<Record<number, string>> = {
  6: "career_path_enforcer", 4: "career_path_explorer", 5: "career_path_industrialist", 7: "career_path_soldier_of_fortune",
};
const CAREER_TAGS = new Set(Object.values(CAREER_PATH_TO_CONTENT_TAG_ID));

/** agent_missions/job.py content_tags_by_agent_mission_template. */
export const CONTENT_TAGS_BY_AGENT_MISSION_TEMPLATE: Readonly<Record<string, readonly string[]>> = {
  "agent.missionTemplatizedContent_BasicCourierMission": ["career_path_industrialist", "activity_hauling"],
  "agent.missionTemplatizedContent_StorylineCourierMission": ["career_path_industrialist", "activity_hauling"],
  "agent.missionTemplatizedContent_GenericStorylineCourierMission": ["career_path_industrialist", "activity_hauling"],
  "agent.missionTemplatizedContent_ResearchCourierMission": ["career_path_industrialist", "activity_hauling"],
  "agent.missionTemplatizedContent_BasicTradeMission": ["career_path_industrialist", "activity_trading", "activity_hauling"],
  "agent.missionTemplatizedContent_StorylineTradeMission": ["career_path_industrialist", "activity_trading", "activity_hauling"],
  "agent.missionTemplatizedContent_GenericStorylineTradeMission": ["career_path_industrialist", "activity_trading", "activity_hauling"],
  "agent.missionTemplatizedContent_ResearchTradeMission": ["career_path_industrialist", "activity_trading", "activity_hauling"],
  "agent.missionTemplatizedContent_BasicKillMission": ["career_path_enforcer", "activity_combat"],
  "agent.missionTemplatizedContent_StorylineKillMission": ["career_path_enforcer", "activity_combat"],
  "agent.missionTemplatizedContent_GenericStorylineKillMission": ["career_path_enforcer", "activity_combat"],
  "agent.missionTemplatizedContent_ResearchKillMission": ["career_path_enforcer", "activity_combat"],
  "agent.missionTemplatizedContent_BasicMiningMission": ["career_path_industrialist", "career_path_enforcer", "activity_mining", "activity_combat"],
  "agent.missionTemplatizedContent_StorylineAgentInteractionMission": ["career_path_enforcer", "career_path_explorer", "career_path_industrialist", "activity_travel"],
  "agent.missionTemplatizedContent_EpicArcKillMission": ["feature_epic_arcs", "career_path_enforcer", "activity_combat"],
  "agent.missionTemplatizedContent_EpicArcAgentInteractionMission": ["feature_epic_arcs", "career_path_enforcer", "career_path_explorer", "career_path_industrialist", "activity_travel"],
  "agent.missionTemplatizedContent_EpicArcTalkToAgentMission": ["feature_epic_arcs", "career_path_enforcer", "career_path_explorer", "career_path_industrialist", "activity_travel"],
  "agent.missionTemplatizedContent_EpicArcCourierMission": ["feature_epic_arcs", "career_path_industrialist", "activity_hauling"],
  "agent.missionTemplatizedContent_EpicArcTradeMission": ["feature_epic_arcs", "career_path_industrialist", "activity_trading", "activity_hauling"],
  "agent.missionTemplatizedContent_HeraldryMission": ["career_path_industrialist", "feature_paragon_missions", "activity_trading", "activity_hauling"],
};

/** util.sort_content_tags: by type (feature 1, career_path 2, activity 3, other 4), the important (primary feature)
 * tags first, then the title. */
export function sortContentTags<T extends { readonly id: string; readonly type: string | null; readonly title: string }>(tags: readonly T[], important: ReadonlySet<string>): T[] {
  const order: Readonly<Record<string, number>> = { feature: 1, career_path: 2, activity: 3 };
  return [...tags].sort((a, b) => ((order[a.type ?? ""] ?? 4) - (order[b.type ?? ""] ?? 4))
    || (Number(!important.has(a.id)) - Number(!important.has(b.id))) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
}

/** What BaseJob._check_keywords and FilteredPage._get_sorted_jobs read of a job. */
export interface JobSortInfo { readonly key: string; readonly title: string; readonly systemName: string; readonly jumps: number | null; readonly expiry: number | null;
  /** BaseJob.get_player_relevance_score (relevanceScore below); 0 where not worked out. */
  readonly score?: number }

/** relevance_profile.content_tag_type_weights and content_tag_weights (_get_weighted_score). */
export function contentTagWeight(tagID: string, tagType: string | null): number {
  if (tagID === "activity_fleet") return 10;
  return ({ career_path: 10, feature: 8, activity: 5 } as Readonly<Record<string, number>>)[tagType ?? ""] ?? 0;
}

/** The built-in tag categories that contribute to the native relevance score. */
export function relevanceTagType(id: string): string | null {
  if (id.startsWith("feature_")) return "feature";
  if (id.startsWith("career_path_")) return "career_path";
  if (id.startsWith("activity_")) return "activity";
  return null;
}

/** achievement_system CAREER_PROGRAM_CATEGORIES: each career path tag's career program category. */
export const CAREER_PROGRAM_CATEGORIES: Readonly<Record<string, string>> = {
  career_path_enforcer: "d8b3800a-6010-52d7-80e1-661e034abcf4", career_path_explorer: "11786b48-9096-5848-aea7-9e285b80f707",
  career_path_industrialist: "427140cd-eb91-59e7-b365-42e282a672ce", career_path_soldier_of_fortune: "6d08010e-1470-5abd-b7a4-a80ac6297a08",
};

/** relevance_profile._get_score_from_acp._get_score: floor(min(score, highest milestone target) / that target x 25) or 1;
 * 1 where the category or its milestones are not known. */
export function careerProgramScore(score: number | null, highestTarget: number | null): number {
  if (score === null || !highestTarget) return 1;
  return Math.floor(Math.min(score, highestTarget) / highestTarget * 25) || 1;
}

/** relevance_profile._get_jump_score: 15 at 0 jumps (or a system not known), 10 within 2, 5 within 5, else 0. */
export function jumpScore(jumps: number | null): number {
  const j = jumps ?? 0;
  return j === 0 ? 15 : j <= 2 ? 10 : j <= 5 ? 5 : 0;
}

/** PlayerRelevanceProfile.calculate_relevance_score: the highest profile score per tag type among the job's tags,
 * summed; when that is not 0, plus the jump score from the pilot's system to the job's. */
export function relevanceScore(profile: ReadonlyMap<string, number>, tagIDs: readonly string[], tagType: (id: string) => string | null, jumps: number | null): number {
  const byType = new Map<string, number>();
  for (const [tag, score] of profile) {
    if (!tagIDs.includes(tag)) continue;
    const type = tagType(tag) ?? "";
    if (score > (byType.get(type) ?? 0)) byType.set(type, score);
  }
  const score = [...byType.values()].reduce((a, b) => a + b, 0);
  return score ? score + jumpScore(jumps) : score;
}

/** BaseJob._check_keywords: every keyword in the lowered title or the lowered system name. The keywords are not
 * lowered (PageFilters._search_submitted adds the text as typed), so a keyword with a capital never matches. */
export function checkKeywords(keywords: readonly string[], job: Pick<JobSortInfo, "title" | "systemName">): boolean {
  const title = job.title.toLowerCase(), system = job.systemName.toLowerCase();
  return keywords.every((keyword) => title.includes(keyword) || (system !== "" && system.includes(keyword)));
}

/** job_board_settings.sort_by_setting (BrowseSortBy, default relevance). */
export const JOB_SORTS = ["relevance", "name", "name_reversed", "num_jumps", "num_jumps_reversed", "time_remaining", "time_remaining_reversed"] as const;
export type JobSort = typeof JOB_SORTS[number];

/** FilteredPage._get_sorted_jobs: Python's stable sorted (reverse=True keeps equal jobs in their order); relevance
 * keeps the page's own order, util.sort_jobs. A job without jumps known sorts as Infinity (the page has no route for it). */
export function sortJobs<T extends JobSortInfo>(jobs: readonly T[], sort: JobSort): T[] {
  const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
  const by = (rows: readonly T[], key: (job: T) => readonly (string | number)[], reverse: boolean) => [...rows].sort((x, y) => {
    const a = key(x), b = key(y);
    for (let i = 0; i < a.length; i++) { const c = cmp(a[i]!, b[i]!); if (c) return reverse ? -c : c; }
    return 0;
  });
  const name = (job: T) => [job.title.toLowerCase()];
  const jumps = (job: T) => [job.jumps ?? Infinity];
  // util.sort_jobs: (jumps, -get_player_relevance_score(), title.lower()) - the page's own order, kept by Relevance
  const relevance = (job: T) => [job.jumps ?? Infinity, -(job.score ?? 0), job.title.toLowerCase()];
  const time = (job: T) => [job.expiry === null ? 1 : 0, job.expiry ?? 0];
  const ranked = by(jobs, relevance, false);
  switch (sort) {
    case "name": return by(ranked, name, false);
    case "name_reversed": return by(ranked, name, true);
    case "num_jumps": return by(ranked, jumps, false);
    case "num_jumps_reversed": return by(ranked, jumps, true);
    case "time_remaining": return by(ranked, time, false);
    case "time_remaining_reversed": return by(ranked, time, true);
    default: return ranked;
  }
}

/** dailygoals/client/utils._format_contribution_config: the daily goal configuration's field, its method's type
 * (goalConst.ContributionMethodTypes), which keys contributionMethods.fsdbinary (get_contribution_method_authored_data). */
export const DAILY_CONTRIBUTION_METHODS: Readonly<Record<string, string>> = {
  kill_npc: "KillNPC", damage_ship: "DamageShip", mine_ore: "MineOre", fw_capture: "CaptureFWComplex", fw_defend: "DefendFWComplex",
  remote_shield_repair: "RemoteRepairShields", remote_armor_repair: "RemoteRepairArmor", scan_signature: "ScanSignature",
  install_manufacturing_job: "ManufactureItem", complete_daily_goal: "CompleteGoal", salvage_wreck: "SalvageWreck",
  earn_loyalty_points: "EarnLoyaltyPoints", space_jump: "SpaceJump",
};

/** A solar system's constellation and region (map.GetParent, GetConstellationForSolarSystem, GetRegionForSolarSystem). */
export type SystemParents = ReadonlyMap<number, readonly [constellationID: number, regionID: number]>;

/** jobboard/client/util.get_solarsystems_in_location: the systems of each location (a system, a constellation or a
 * region), and the location ids the closest system is looked for among after dropping those whose parent is listed. */
export function locationSolarSystems(locationIDs: readonly number[], parents: SystemParents): number[] {
  const ids = new Set(locationIDs);
  const parentOf = (id: number): number | null => {
    const sys = parents.get(id);
    if (sys) return sys[0];
    for (const [, [constellationID, regionID]] of parents) if (constellationID === id) return regionID;
    return null;
  };
  const kept = [...ids].filter((id) => { const parent = parentOf(id); return parent === null || !ids.has(parent); });
  const out = new Set<number>();
  for (const [systemID, [constellationID, regionID]] of parents) {
    if (kept.includes(systemID) || kept.includes(constellationID) || kept.includes(regionID)) out.add(systemID);
  }
  return [...out];
}

/** get_closest_solarsystem_in_locations_from: the origin when it, its constellation or its region is listed; else
 * the location's system with the fewest autopilot jumps (null while none is known). */
export function closestSolarSystem(origin: number | null, locationIDs: readonly number[], parents: SystemParents, jumps: (systemID: number) => number | null): number | null {
  if (!locationIDs.length) return null;
  if (origin !== null) {
    const here = parents.get(origin);
    if (locationIDs.includes(origin) || (here && (locationIDs.includes(here[0]) || locationIDs.includes(here[1])))) return origin;
  }
  let best: number | null = null, bestJumps = Infinity;
  for (const systemID of locationSolarSystems(locationIDs, parents)) {
    const j = jumps(systemID);
    if (j !== null && j < bestJumps) { bestJumps = j; best = systemID; }
  }
  return best;
}

/** util.check_content_tags: no filters, or every filter among the job's tags. */
export function checkContentTags(filters: readonly string[], tagIDs: readonly string[]): boolean {
  if (!filters.length) return true;
  if (!tagIDs.length) return false;
  return filters.every((tag) => tagIDs.includes(tag));
}

export const PRIMARY_MISSION_FEATURE_TAGS: ReadonlySet<string> = new Set(["feature_agent_missions", "feature_epic_arcs"]);

/** AgentMissionJob._get_content_tag_ids from the client's mission record (contentTags, contentTemplate). */
export function agentMissionContentTags(record: unknown): readonly string[] {
  const row = record && typeof record === "object" && !Array.isArray(record) ? record as Record<string, unknown> : {};
  const own = Array.isArray(row.contentTags) ? row.contentTags.filter((tag): tag is string => typeof tag === "string") : [];
  const template = typeof row.contentTemplate === "string" ? row.contentTemplate : "";
  return ["feature_agent_missions", ...(own.length ? own : CONTENT_TAGS_BY_AGENT_MISSION_TEMPLATE[template] ?? [])];
}

export function isMissionInBrowse(mission: Pick<import("../store/types.ts").JournalMission, "agentID" | "missionState" | "expirationTime">): boolean {
  if (mission.agentID === null || (mission.missionState !== 1 && mission.missionState !== 2)) return false;
  const expiry = mission.expirationTime;
  return !expiry || !/^\d+$/.test(expiry) || BigInt(expiry) > BigInt(Date.now()) * 10_000n + 116_444_736_000_000_000n;
}

/** The contribution-method kinds (freelance projects, corporation projects, daily goals): the feature tag, the career
 * path's tag and the method's own tags but the career ones. */
export function contributionContentTags(feature: string, careerPath: number | null, methodTags: readonly string[]): readonly string[] {
  const career = careerPath !== null ? CAREER_PATH_TO_CONTENT_TAG_ID[careerPath] : undefined;
  return [feature, ...(career ? [career] : []), ...methodTags.filter((tag) => !CAREER_TAGS.has(tag))];
}

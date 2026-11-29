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

/** util.check_content_tags: no filters, or every filter among the job's tags. */
export function checkContentTags(filters: readonly string[], tagIDs: readonly string[]): boolean {
  if (!filters.length) return true;
  if (!tagIDs.length) return false;
  return filters.every((tag) => tagIDs.includes(tag));
}

/** AgentMissionJob._get_content_tag_ids from the client's mission record (contentTags, contentTemplate). */
export function agentMissionContentTags(record: unknown): readonly string[] {
  const row = record && typeof record === "object" && !Array.isArray(record) ? record as Record<string, unknown> : {};
  const own = Array.isArray(row.contentTags) ? row.contentTags.filter((tag): tag is string => typeof tag === "string") : [];
  const template = typeof row.contentTemplate === "string" ? row.contentTemplate : "";
  return ["feature_agent_missions", ...(own.length ? own : CONTENT_TAGS_BY_AGENT_MISSION_TEMPLATE[template] ?? [])];
}

/** The contribution-method kinds (freelance projects, corporation projects, daily goals): the feature tag, the career
 * path's tag and the method's own tags but the career ones. */
export function contributionContentTags(feature: string, careerPath: number | null, methodTags: readonly string[]): readonly string[] {
  const career = careerPath !== null ? CAREER_PATH_TO_CONTENT_TAG_ID[careerPath] : undefined;
  return [feature, ...(career ? [career] : []), ...methodTags.filter((tag) => !CAREER_TAGS.has(tag))];
}

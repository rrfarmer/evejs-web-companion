<script lang="ts">
  import { agentDialogue } from "./agentDialogue.ts";
  import { filetimeToUnixMs } from "../bridge/activity.ts";
  // jobboard ui/job_board_window.JobBoardWindow (OpenJobBoardWindow, Alt-J; caption UI/Opportunities/WindowTitle,
  // 720 x 960): the header's tabs - the browse page (WindowTitle), Active (TabNameActive, with its count) and Unclaimed
  // Rewards (TabNameUnclaimedRewards, with its count) - and a job's page (the details page) in place of the tab's
  // content, Back to it. Here only the freelance jobs' feature (features/freelance_projects: FreelanceProjectsProvider
  // - the projects broadcast within 6 jumps, the committed and the unredeemed ones) is on the board: Browse lists the
  // jobs FreelanceProjectJob.is_available_in_browse takes (NoJobsDiscovered where none), Active the active committed
  // ones (NoOpportunitiesFound), Unclaimed Rewards the ones with unredeemed units (ClaimAll redeeming each). A card
  // (features/freelance_projects/card): the corporation, the title, the progress % (the overall gauge, the pilot's part
  // inside), YouAreAParticipant where committed, the ISK still to earn (available_amount) or to claim, the deadline;
  // its click opens the job page (FreelanceJobPage.svelte), with the project manager's buttons where the job is the
  // pilot's corporation's and the pilot a project manager (is_project_manager_for_corporation: session.corpid and
  // corpRoleDirector | corpRoleProjectManager): DuplicateProject (open_create_project_window with the job's draft -
  // CorporationFreelanceForm), ViewParticipants (open_participant_view - the Corporation window's Freelance Jobs on
  // the job's admin details) and CloseProject (ConfirmClosure asked; Errors/Close on failure). Not here: the board's
  // other features (corporation projects, the career program), its home page, filters and content tags.
  // The agent missions' feature (features/agent_missions: AgentMissionsJobProvider - the journal,
  // GetMyAgentJournalDetails, each mission an AgentMissionJob): in Browse the active ones not expired
  // (is_available_in_browse), in Active the accepted ones (is_available_in_active - accepted or tracked, and the
  // provider tracks every accepted one), as AgentMissionCard (MissionJobCard.svelte) before the freelance jobs; a card
  // opens the mission's page (AgentMissionPage - MissionJobPage.svelte) with the board's Back.
  // The corporation goals' feature (features/corporation_goals: CorporationGoalsProvider - the active goals and the
  // unclaimed ones, CorporationGoalJob): in Browse the ones the pilot can contribute to (can_contribute_to: active and
  // its share not done), in Active the active ones the pilot has progress in and can still contribute to, in Unclaimed
  // Rewards those with unclaimed rewards (Claim All redeems them too); CorporationGoalCard, its page
  // CorporationGoalPage with the board's Back.
  // The daily goals' feature (features/daily_goals: DailyGoalsProvider - GetAllCurrentRequest, DailyGoalJob): in Browse
  // the daily ones (CATEGORY_DAILY) not expired and not completed unless a reward is claimable, in Active the started
  // and not completed ones, in Unclaimed Rewards the claimable ones (Claim All redeems them); DailyGoalCard, its page
  // DailyGoalPage with the board's Back. Above Browse's cards the reward track (DailyRewardTrack); Unclaimed Rewards
  // holds every daily-goals job with a claimable reward (get_jobs_with_unclaimed_rewards), the bonus and milestones too.
  // Asked from elsewhere (jobBoardRequests: open_freelance_project from Show Info's Freelance Projects tab, its OpenAIR
  // the browse page) the window shows that job's page, or the browse page.
  import { getContext, onMount, setContext } from "svelte";
  import JobBoardSortButton from "./JobBoardSortButton.svelte";
  import FreelanceJobCard from "./FreelanceJobCard.svelte";
  import { canManageFreelanceJob, closeFreelanceJob, FREELANCE_BOARD_NOTICES, freelanceJobLocations, freelanceJobProfile, freelanceJobSystem, freelanceJobTags, type FreelanceStationSystems } from "./freelanceOpportunities.ts";
  import MissionJobCard from "./MissionJobCard.svelte";
  import MissionJobPage from "./MissionJobPage.svelte";
  import CorporationGoalCard from "./CorporationGoalCard.svelte";
  import CorporationGoalPage from "./CorporationGoalPage.svelte";
  import RelatedOpportunities from "./RelatedOpportunities.svelte";
  import { canContributeToCorporationGoal, CORPORATION_GOAL_FEATURE, CORPORATION_GOAL_NOTICES, corporationGoalProfile, corporationGoalSystem, corporationGoalTags } from "./corporationGoalOpportunities.ts";
  import type { CorporationGoal, CorporationGoals, DailyGoal, DungeonJob, EpicArcsRead } from "../app/flow.ts";
  import DailyGoalCard from "./DailyGoalCard.svelte";
  import OpportunityRewardRow from "./OpportunityRewardRow.svelte";
  import ClaimAllRewardButton, { type RewardSummaryGroup } from "./ClaimAllRewardButton.svelte";
  import DailyGoalPage from "./DailyGoalPage.svelte";
  import { canClaimDailyGoal, chooseDailyRewardLocation, contributionMethodTags, DAILY_GOAL_FEATURE, DAILY_GOAL_NOTICES, dailyGoalDone, dailyGoalRewardIcon, dailyGoalTags, hasDailyGoalItems, isDailyGoalInBrowse } from "./dailyGoalOpportunities.ts";
  import DailyRewardTrack from "./DailyRewardTrack.svelte";
  import EpicArcCard from "./EpicArcCard.svelte";
  import EpicArcPage from "./EpicArcPage.svelte";
  import DungeonCard from "./DungeonCard.svelte";
  import DungeonPage from "./DungeonPage.svelte";
  import { DUNGEON_OPPORTUNITIES, dungeonJobProfile, dungeonJobTags, dungeonOpportunityKey, isDungeonInBrowse, type RelatedDungeonJobs } from "./dungeonOpportunities.ts";
  import { MERCENARY_CATEGORY_LABEL, mercenaryOperationName, mercenaryOperationProfile, mercenaryOperationTags, mercenaryOpportunityKey, readMercenaryOperationTags, RELATED_MERCENARY_OPERATIONS, type RelatedMercenaryOperations } from "./mercenaryOpportunities.ts";
  import { SITE_FEATURE_VISIBILITY } from "./siteOpportunityFeatures.ts";
  import { OPPORTUNITY_LINK_LABEL } from "../bridge/opportunityLink.ts";
  import { dragOpportunityLink } from "./opportunityLinkDrag.ts";
  import MercenaryOperationContextMenu from "./MercenaryOperationContextMenu.svelte";
  import MercenaryOperationPage from "./MercenaryOperationPage.svelte";
  import MercenaryOperationTrackButton from "./MercenaryOperationTrackButton.svelte";
  import { completedMercenaryOperationID, mercenaryDenNotice, type MercenaryDenActivity } from "../bridge/mercenaryDens.ts";
  import { ARC_STARTED, isEpicArcInBrowse } from "../bridge/epicArcs.ts";
  import type { JournalMission } from "../store/types.ts";
  import { jobBoardRequests, openCorporationGoalJob, openDailyGoalJob, openFreelanceJob, openMercenaryOperation, serveJobBoardRequest } from "./jobBoardRequests.ts";
  import { openAgencyGroup } from "./agencyRequests.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, FreelanceJob } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import FreelanceJobPage from "./FreelanceJobPage.svelte";
  import MilitiaOpportunity from "./MilitiaOpportunity.svelte";
  import { MILITIA_FACTIONS, militiaIsPirate, militiaOpportunityTitleLabel, type MilitiaFactionID } from "../bridge/militiaEnlistment.ts";
  import { isAgentMissionTracked, trackedJobsChanged, trackedMilitiaJob, trackedDungeonJobs } from "./jobTracking.ts";
  import { dungeonJobID, type DungeonOpportunityIdentity } from "../bridge/dungeonJobs.ts";
  import { agentMissionContentTags, PRIMARY_MISSION_FEATURE_TAGS, CAREER_PROGRAM_CATEGORIES, locationSolarSystems, type SystemParents, careerProgramScore, checkContentTags, checkKeywords, contentTagWeight, JOB_SORTS, relevanceScore, relevanceTagType, sortContentTags, sortJobs, type JobSort, type JobSortInfo } from "../bridge/jobBoardTags.ts";
  import * as api from "../app/api.ts";
  import { relevanceProfileRevision, storedRelevanceProfile } from "./jobBoardRelevanceProfile.ts";
  import { isMissionInBrowse } from "../bridge/jobBoardTags.ts";
  import CorporationFreelanceForm from "./CorporationFreelanceForm.svelte";
  import type { FreelanceProject } from "../app/flow.ts";
  let { store, flow, openCorporation, showAgents, onShowSystem, onShowMapBrowser, openOmegaUpsell }: {
    store: ClientStore; flow: AppFlow; openCorporation?: () => void; showAgents?: () => void; onShowSystem?: (systemID: number) => void;
    onShowMapBrowser?: (systemID: number) => void; openOmegaUpsell?: () => void;
  } = $props();
  const startDialogue = agentDialogue();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const activeDungeon = flow.activeDungeon;
  // svelte-ignore state_referenced_locally
  const anomaliesChanged = flow.agencyAnomaliesChanged;
  // svelte-ignore state_referenced_locally
  const epicArcsChanged = flow.epicArcsChanged;
  // svelte-ignore state_referenced_locally
  const waypoints = flow.waypoints;
  const health = $derived(store.health);
  const missionsAvailable = $derived(($health.jobBoardMode ?? "full") === "full");
  const militia = $derived.by(() => { void $trackedJobsChanged; return $station.online?.warFactionID ? null : trackedMilitiaJob($station.online?.characterID ?? null); });
  const O = "UI/Opportunities/", N = "UI/Corporations/FreelanceProjects/NoJobs/";
  const REWARDS_COUNT = "UI/Achievements/Window/Rewards/RewardsCount";
  const OMEGA_REWARDS_COUNT = "UI/Achievements/Window/Rewards/OmegaLockedRewardsCount";
  const UPGRADE_TO_CLAIM = "UI/CloneState/UpgradeToClaim";
  const REWARD_ITEM_QUANTITY = "UI/InfoWindow/FittingItemLabelWithQuantity";
  const DAILY_CLAIM_ERROR = "UI/Inflight/JumpThroughError";
  const MTO = MERCENARY_CATEGORY_LABEL;
  const MTO_READY = "UI/Agency/MercDen/ReadyToStart", MTO_STARTED = "UI/Agency/MercDen/InProgress";
  const LABELS = [O + "OpportunitiesAmount", "UI/Generic/Filters", "UI/Common/Search", "UI/Common/SortBy", "UI/Inventory/List", "UI/Inventory/Icons", O + "DefaultSortName", "UI/Common/Name", "UI/Inventory/NameReversed",
    "UI/Corporations/Goals/NumJumps", "UI/Corporations/Goals/NumJumpsReversed", "UI/Common/TimeRemainingFilter", "UI/Common/TimeRemainingReversedFilter", O + "WindowTitle", O + "TabNameActive", O + "TabNameUnclaimedRewards", O + "VisibilityFreelanceProjects", O + "VisibilityAgentMissions", O + "VisibilityEpicArcs", ...[...SITE_FEATURE_VISIBILITY.values()].flatMap(label => label ? [O + label] : []), O + "NoOpportunitiesFound", O + "ClaimAll", O + "FailedToLoad", OPPORTUNITY_LINK_LABEL, REWARD_ITEM_QUANTITY, "#722238",
    N + "NoJobsDiscoveredTitle", N + "NoJobsDiscoveredDescription", "UI/Corporations/FreelanceProjects/Dialogs/ConfirmClosureHeader", "UI/Corporations/FreelanceProjects/Dialogs/ConfirmClosureBody", "UI/Corporations/FreelanceProjects/YouAreAParticipant", "UI/Corporations/Goals/ClaimValue", "UI/Common/ISK", "UI/Common/Track", "UI/Common/Untrack", REWARDS_COUNT, OMEGA_REWARDS_COUNT, UPGRADE_TO_CLAIM, DAILY_CLAIM_ERROR, MTO, MTO_READY, MTO_STARTED, "#1056273", "#1056274"];
  const nameAny = (k: Parameters<typeof resolvedName>[1], id: number) => resolvedName($names.resolved, k, id, "");
  const word = (label: string, values: Record<string, unknown> = {}) => plainText(formatTemplate($words.templates[label] ?? "", values as never, { nameOf: nameAny }));
  let tab = $state<"browse" | "active" | "unclaimed">("browse"), open = $state<string | null>(null), busy = $state(false);
  let board = $state<Awaited<ReturnType<AppFlow["freelanceBoard"]>> | undefined>(undefined);
  let seasonVisible = $state(false);
  let goals = $state<CorporationGoals | null>(null), openGoal = $state<string | null>(null);
  let daily = $state<readonly DailyGoal[]>([]), openDaily = $state<string | null>(null);
  let dailyRead = 0;
  let dailyRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  let operations = $state.raw<readonly MercenaryDenActivity[] | null | undefined>(undefined);
  let operationsCharacter: number | null = null;
  let operationID = $state<string | null>(null);
  let operationsRevision = $state(0);
  let completedPage = $state.raw<{ operation: MercenaryDenActivity; name: string; characterID: number } | null>(null);
  // The browse page's content tag filter (FilteredPageController.content_tag_ids; open_browse_page(content_tag_id) sets
  // it), each job kept by check_content_tags against its kind's _get_content_tag_ids (bridge/jobBoardTags.ts). A filter
  // chip per tag (PageFilters._update_filter_chips: ContentTagChip selected, its click removes the tag).
  let contentTagFilter = $state.raw<readonly string[]>([]);
  let browsePrimaryTag: string | null = null;
  let browseFeature = $state<string | null>(null);
  const visibilityLabel = $derived(browseFeature !== null && SITE_FEATURE_VISIBILITY.has(browseFeature) ? SITE_FEATURE_VISIBILITY.get(browseFeature)
    : browseFeature === "feature_epic_arcs" ? "VisibilityEpicArcs"
    : browseFeature === "feature_agent_missions" ? "VisibilityAgentMissions" : "VisibilityFreelanceProjects");
  let featureFilters = new Map<string, { tags: readonly string[]; keywords: readonly string[]; search: string }>();
  function leaveBrowseFeature(): void {
    if (browseFeature !== null) {
      featureFilters.set(browseFeature, { tags: contentTagFilter, keywords, search: searchText });
      browseFeature = null;
    }
  }
  let tagInfo = $state.raw<Readonly<Record<string, api.ContentTagFacts | null>>>({});
  // PageFilters._toggle_filters: settings.char.ui opportunitiesFiltersExpanded (default False)
  const FILTERS_SHOWN_KEY = "companion.jobBoard.opportunitiesFiltersExpanded";
  let filtersShown = $state((() => { try { return localStorage.getItem(FILTERS_SHOWN_KEY) === "1"; } catch { return false; } })());
  function toggleFilters(): void {
    filtersShown = !filtersShown;
    try { localStorage.setItem(FILTERS_SHOWN_KEY, filtersShown ? "1" : "0"); } catch { /* the setting is a convenience */ }
  }
  const viewSettingKey = $derived($station.online ? "companion.play." + $station.online.characterID + ".opportunities_list_view" : null);
  const savedListView = $derived.by(() => {
    try { return viewSettingKey !== null && localStorage.getItem(viewSettingKey) === "1"; }
    catch { return false; }
  });
  let selectedView = $state<{ key: string; list: boolean } | null>(null);
  const listView = $derived(selectedView && selectedView.key === viewSettingKey ? selectedView.list : savedListView);
  function toggleListView(): void {
    const key = viewSettingKey;
    if (!key) return;
    const list = !listView;
    selectedView = { key, list };
    try { localStorage.setItem(key, list ? "1" : "0"); } catch { /* retain the live choice */ }
  }
  const viewLabel = $derived(listView ? word("UI/Inventory/Icons") || "Grid view" : word("UI/Inventory/List") || "List view");
  let methodTags = $state.raw<ReadonlyMap<string, readonly string[]> | null>(null);
  let missionTags = $state.raw<ReadonlyMap<number, readonly string[]>>(new Map());
  const missionTagsAsked = new Set<number>();
  let methodTagsAsked = false;
  // FilteredPageController.keywords (PageFilters: a selected Chip each, its click removes it) and BaseJob.check_filters'
  // _check_keywords against each job's title and system (sortInfo below)
  let keywords = $state.raw<readonly string[]>([]);
  let searchText = $state("");
  type BoardFilters = { tags: readonly string[]; keywords: readonly string[] };
  const emptyFilters: BoardFilters = { tags: [], keywords: [] };
  const activeFilterKey = $derived($station.online ? "companion.play." + $station.online.characterID + ".opportunities_active_page_filter" : null);
  const savedActiveFilters = $derived.by((): BoardFilters => {
    if (!activeFilterKey) return emptyFilters;
    try {
      const data: { tags?: unknown; keywords?: unknown } | null = JSON.parse(localStorage.getItem(activeFilterKey) ?? "null");
      const strings = (values: unknown) => Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : [];
      return { tags: strings(data?.tags), keywords: strings(data?.keywords) };
    } catch { return emptyFilters; }
  });
  let changedActiveFilters = $state.raw<{ key: string; value: BoardFilters } | null>(null);
  let activeSearchText = $state("");
  const activeFilters = $derived(changedActiveFilters?.key === activeFilterKey ? changedActiveFilters.value : savedActiveFilters);
  const pageFilters = $derived(tab === "active" ? activeFilters : { tags: contentTagFilter, keywords });
  const normalizedKeywords = $derived(pageFilters.keywords.map(keyword => keyword.toLowerCase()));
  const filtering = $derived(tab !== "unclaimed" && (pageFilters.tags.length > 0 || pageFilters.keywords.length > 0));

  function setPageFilters(filters: BoardFilters): void {
    if (tab === "active") {
      const key = activeFilterKey;
      if (!key) return;
      changedActiveFilters = { key, value: filters };
      try { localStorage.setItem(key, JSON.stringify(filters)); } catch { /* retain the live choice */ }
    } else {
      contentTagFilter = filters.tags;
      keywords = filters.keywords;
    }
  }
  function setSearchText(value: string): void {
    if (tab === "active") activeSearchText = value;
    else searchText = value;
  }
  // EpicArcsFeaturePage reads only ProviderType.EPIC_ARCS, including when a mission shares its category tag.
  const keep = (tags: readonly string[], info: JobSortInfo, fromEpicArcs = false) =>
    (tab !== "browse" || browseFeature !== "feature_epic_arcs" || fromEpicArcs) &&
    (!filtering || checkContentTags(pageFilters.tags, tags) && checkKeywords(normalizedKeywords, info));
  // PageFilters._search_submitted: a typed title of an available tag adds the tag, any other text a keyword; cleared
  function searchSubmitted(): void {
    const text = tab === "active" ? activeSearchText : searchText;
    setSearchText("");
    if (!text) return;
    const tag = availableTags.find((t) => t.title === text);
    if (tag) setPageFilters({ ...pageFilters, tags: [...pageFilters.tags, tag.id] });
    else if (!pageFilters.keywords.includes(text)) setPageFilters({ ...pageFilters, keywords: [...pageFilters.keywords, text] });
  }
  // job_board_settings.sort_by_setting (BrowseSortBy) and PageFilters._get_sort_menu's radio items
  const sortSettingKey = $derived($station.online ? "companion.play." + $station.online.characterID + ".BrowseSortBy" : null);
  const savedSort = $derived.by((): JobSort => {
    if (!sortSettingKey) return "relevance";
    try {
      const saved = localStorage.getItem(sortSettingKey) ?? localStorage.getItem("companion.jobBoard.BrowseSortBy");
      return JOB_SORTS.find(value => value === saved) ?? "relevance";
    } catch { return "relevance"; }
  });
  let selectedSort = $state<{ key: string; value: JobSort } | null>(null);
  const sortBy = $derived(selectedSort?.key === sortSettingKey ? selectedSort.value : savedSort);
  function setSort(value: JobSort): void {
    const key = sortSettingKey;
    if (!key) return;
    selectedSort = { key, value };
    try { localStorage.setItem(key, value); } catch { /* retain the live choice */ }
  }
  const SORT_LABELS: Readonly<Record<JobSort, string>> = { relevance: O + "DefaultSortName", name: "UI/Common/Name", name_reversed: "UI/Inventory/NameReversed",
    num_jumps: "UI/Corporations/Goals/NumJumps", num_jumps_reversed: "UI/Corporations/Goals/NumJumpsReversed", time_remaining: "UI/Common/TimeRemainingFilter",
    time_remaining_reversed: "UI/Common/TimeRemainingReversedFilter" };
  // The job's title, system name, jumps (BaseJob.get_jumps_away: 0.5 without a system; the page knows the count only
  // for dungeon sites) and expiration, per kind
  const systemName = (id: number | null | undefined) => (id ? nameAny("system", id) : "");
  // BaseJob.jumps = get_jumps_away(session.solarsystemid2): 0.5 without a system, else
  // clientPathfinderService.GetAutopilotJumpCount (flow.requestAutopilotJumps works it out the same way, into
  // names.autopilotJumps "from:to"); the pilot's own system is 0
  const hereSystem = $derived($flight.status?.solarSystemID ?? null);
  const jumpsTo = (system: number | null | undefined): number | null => {
    if (!system) return 0.5;
    if (hereSystem === null) return null;
    if (system === hereSystem) return 0;
    return $names.autopilotJumps?.[`${hereSystem}:${system}`] ?? null;
  };
  // AgentMissionJob / EpicArcJob.solar_system_id: the agent's (the arc's active agent's) system
  const agentSystem = (agentID: number | null | undefined) => (agentID ? $agentsStore.agentSolarSystems[agentID] ?? null : null);
  const missionExpiry = (m: JournalMission) => (m.expirationTime && /^\d+$/.test(m.expirationTime) ? Number((BigInt(m.expirationTime) - 116_444_736_000_000_000n) / 10_000n) : null);
  const arcInfo = (a: { epicArcID: number; nameID: number | null; activeAgentID?: number | null }): JobSortInfo => {
    const system = agentSystem(a.activeAgentID);
    return { key: `arc:${a.epicArcID}`, title: a.nameID ? word(`#${a.nameID}`) : "", systemName: systemName(system), jumps: jumpsTo(system), expiry: null };
  };
  const missionInfo = (m: JournalMission): JobSortInfo => { const system = agentSystem(m.agentID);
    return { key: `mission:${m.agentID}`, title: m.missionTitle || (m.missionTitleID ? word(`#${m.missionTitleID}`) : ""), systemName: systemName(system), jumps: jumpsTo(system), expiry: missionExpiry(m) }; };
  const dailyInfo = (d: DailyGoal): JobSortInfo => ({ key: `daily:${d.goalID}`, title: d.nameID ? word(`#${d.nameID}`) : "", systemName: "", jumps: 0.5, expiry: d.activeUntilMs ?? null });
  const dungeonInfo = (d: DungeonJob): JobSortInfo => { const nameID = ("nameID" in d ? d.nameID : null) ?? d.data?.nameID ?? null;
    return { key: `dungeon:${d.kind}:${d.instanceID}`, title: nameID ? word(`#${nameID}`) : "", systemName: systemName(d.solarSystemID), jumps: d.jumps,
      expiry: d.kind === "escalation" ? filetimeToUnixMs(d.expiryTime) : null }; };
  const operationInfo = (o: MercenaryDenActivity): JobSortInfo => ({ key: `op:${o.id}`, title: operationName(o), systemName: systemName(o.solarSystemID), jumps: jumpsTo(o.solarSystemID), expiry: o.expiresAt ?? null });
  // The systems the browse page's jobs are in: their agents' systems asked, then the jump counts to them
  $effect(() => {
    if (tab === "unclaimed") return;
    const missionRows = tab === "active" ? missions.active : missions.browse;
    const arcs = tab === "active" ? epicLists.active : epicLists.browse;
    const agentIDs = [...missionRows.map(m => m.agentID), ...arcs.map(a => a.activeAgentID)];
    for (const id of agentIDs) if (id) flow.requestAgentSolarSystem(id);
    const systems = [...agentIDs.map(agentSystem), ...(tab === "browse" ? operations ?? [] : []).map(o => o.solarSystemID)]
      .filter((id): id is number => typeof id === "number" && id > 0);
    for (const id of systems) flow.requestNames([{ kind: "system", id }]);
    if (hereSystem !== null && systems.length) flow.requestAutopilotJumps(hereSystem, systems);
  });
  // CorporationGoal.get_closest_solar_system_id (_update_closest_location): the closest of the solar_system parameter's
  // locations (get_closest_solarsystem_in_locations_from), none without one (0.5 jumps)
  const goalSystem = (g: CorporationGoal): number | null => corporationGoalSystem(g, hereSystem, systemParents, jumpsTo);
  const goalInfo = (g: CorporationGoal): JobSortInfo => {
    const system = goalSystem(g);
    return { key: `goal:${g.goalID}`, title: g.name, systemName: systemName(system), jumps: !g.locations.length ? 0.5 : jumpsTo(system), expiry: g.due ?? null };
  };
  // FreelanceJob.solar_system_id = _update_closest_solar_system: get_closest_solarsystem_in_locations_from(the pilot's
  // system, project.get_location_ids()) - the contribution method's location parameters' systems once committed (the
  // DeliverItem stations: NPC stations' systems from api.loadAgentPlaces; a structure's is not known here), else the
  // broadcast location ids; no location, no system (0.5 jumps)
  let systemParents = $state.raw<SystemParents | null>(null);
  let stationSystems = $state.raw<FreelanceStationSystems | null>(null);
  let placesAsked = false;
  const projectLocations = (j: FreelanceJob) => freelanceJobLocations(j, stationSystems);
  const projectSystem = (j: FreelanceJob) => freelanceJobSystem(projectLocations(j), hereSystem, systemParents, jumpsTo);
  const projectInfo = (j: FreelanceJob): JobSortInfo => {
    const system = projectSystem(j);
    return { key: `job:${j.project.projectID}`, title: j.project.name, systemName: systemName(system), jumps: system === null && !projectLocations(j).length ? 0.5 : jumpsTo(system), expiry: null };
  };
  $effect(() => {
    if (!(board?.browse.length || board?.active.length || [...goalLists.browse, ...goalLists.active].some(g => g.locations.length)) || placesAsked) return;
    placesAsked = true;
    void flow.loadStarMap().then((map) => { systemParents = new Map(map.systems.map((row) => [row[0], [row[6], row[5]] as const])); }).catch(() => {});
    void api.loadAgentPlaces().then((places) => { stationSystems = places?.stations ?? {}; }).catch(() => {});
  });
  $effect(() => {
    if (!systemParents || hereSystem === null || tab === "unclaimed") return;
    const projectRows = board?.[tab] ?? [];
    const goalRows = goalLists[tab];
    const systems = [...projectRows.flatMap((j) => locationSolarSystems(projectLocations(j), systemParents!)),
      ...goalRows.flatMap((g) => locationSolarSystems(g.locations ?? [], systemParents!))];
    if (systems.length) flow.requestAutopilotJumps(hereSystem, systems.slice(0, 500));
  });
  const methodTagsOf = (method: string | null | undefined) => (method && methodTags?.get(method)) || [];
  const dailyTags = (goal: DailyGoal) => dailyGoalTags(goal, methodTags);
  $effect(() => {
    if (!methodTagsAsked) {
      methodTagsAsked = true;
      void contributionMethodTags(flow).then(tags => { methodTags = tags; });
    }
    const requested = tab === "unclaimed" ? [CORPORATION_GOAL_FEATURE, DAILY_GOAL_FEATURE]
      : [...pageFilters.tags, ...shownTagSets.flat()];
    const ids = [...new Set(requested)].filter(id => !(id in tagInfo));
    if (ids.length) void api.loadContentTags(ids).then((got) => {
      tagInfo = { ...tagInfo, ...got };
      flow.requestWords(Object.values(got).flatMap(tag =>
        [tag?.title, tag?.description].flatMap(id => id ? [`#${id}`] : [])));
    }).catch(() => {});
  });
  $effect(() => {
    if (tab === "unclaimed") return;
    for (const m of (tab === "active" ? missions.active : missions.browse)) {
      const id = m.missionID;
      if (id === null || missionTagsAsked.has(id)) continue;
      missionTagsAsked.add(id);
      void api.loadClientMission(id).then((record) => { missionTags = new Map(missionTags).set(id, agentMissionContentTags(record)); })
        .catch(() => { missionTags = new Map(missionTags).set(id, agentMissionContentTags(null)); });
    }
  });
  // mercenary_tactical_operations/job.py _get_content_tag_ids: [feature_mercenary_tactical_ops] + GetDungeonContentTags
  // of the operation's dungeon (the dungeons' own tags, api.loadDungeons)
  let operationDungeonTags = $state.raw<ReadonlyMap<number, readonly string[]>>(new Map());
  const operationDungeonsAsked = new Set<number>();
  $effect(() => {
    const ids = [...new Set((operations ?? []).map((o) => o.dungeonID))].filter((id) => id > 0 && !operationDungeonsAsked.has(id));
    if (!ids.length) return;
    for (const id of ids) operationDungeonsAsked.add(id);
    void readMercenaryOperationTags(ids).then(tags => {
      operationDungeonTags = new Map([...operationDungeonTags, ...tags]);
    }).catch(() => { for (const id of ids) operationDungeonsAsked.delete(id); });
  });
  const operationTags = (o: MercenaryDenActivity) => mercenaryOperationTags(o, operationDungeonTags);
  const relatedOperations = $derived((operations ?? []).map(operation => ({
    operation, name: operationName(operation), tags: operationTags(operation),
  })));
  setContext<() => RelatedMercenaryOperations>(RELATED_MERCENARY_OPERATIONS, () => ({ entries: relatedOperations, open: openOperation }));
  const tagTitle = (id: string) => { const title = tagInfo[id]?.title; return (title ? word("#" + title) : "") || id; };
  const shownOperations = $derived(tab === "browse" ? (operations ?? []).filter((o) => keep(operationTags(o), operationInfo(o))) : []);
  const completed = $derived(completedPage?.operation.id === operationID && completedPage?.characterID === $station.online?.characterID
    ? completedPage : null);
  const operationOpen = $derived(completed?.operation ?? operations?.find(operation => operation.id === operationID) ?? null);
  function operationName(row: MercenaryDenActivity) {
    return mercenaryOperationName(row, operations ?? [], word);
  }
  $effect(() => {
    const character = $station.online?.characterID ?? null;
    if (character !== operationsCharacter) {
      operationsCharacter = character;
      operations = undefined;
    }
    if (character === null) return;
    void operationsRevision;
    let current = true;
    void flow.loadMercenaryOperations().then(rows => { if (current) operations = rows; }, () => { if (current) operations = null; });
    return () => { current = false; };
  });
  $effect(() => {
    if (completedPage && !completed) completedPage = null;
  });
  const dailyCanClaim = (d: DailyGoal) => canClaimDailyGoal(d, $station.cloneGrade);
  const lockedRewards = $derived($station.cloneGrade === 0
    ? daily.filter(goal => goal.omega && goal.rewardRequiresOmega && goal.claimable) : []);
  const dailyLists = $derived.by(() => {
    const own = daily.filter((d) => d.category === "CATEGORY_DAILY");
    return { browse: own.filter(d => isDailyGoalInBrowse(d, $station.cloneGrade)), active: own.filter(d => d.current > 0 && !dailyGoalDone(d)), unclaimed: daily.filter(dailyCanClaim) };
  });
  const shownDaily = $derived(tab === "unclaimed" ? [] : dailyLists[tab].filter(d => keep(dailyTags(d), dailyInfo(d))));
  type BoardReward =
    | { kind: "daily"; id: string; goal: DailyGoal }
    | { kind: "corporation"; id: string; goal: CorporationGoal }
    | { kind: "freelance"; id: string; job: FreelanceJob };
  let claimedRewards = $state.raw<readonly BoardReward[]>([]);
  let rewardVisit = 0;
  const rewardKey = (row: BoardReward) => row.kind + ":" + row.id;
  const claimedKeys = $derived(new Set(claimedRewards.map(rewardKey)));
  const availableRewards = $derived([
    ...dailyLists.unclaimed.map((goal): BoardReward => ({ kind: "daily", id: goal.goalID, goal })),
    ...goalLists.unclaimed.map((goal): BoardReward => ({ kind: "corporation", id: goal.goalID, goal })),
    ...(board?.unclaimed ?? []).map((job): BoardReward => ({ kind: "freelance", id: job.project.projectID, job })),
  ]);
  const unclaimedRewards = $derived(tab === "unclaimed" ? availableRewards.filter(row => !claimedKeys.has(rewardKey(row))) : availableRewards);

  function rewardDetails(row: BoardReward): {
    title: string; rewards: DailyGoal["rewards"]; completed: boolean; state: boolean;
    progress?: number; systemName?: string; corporationID?: number;
  } {
    if (row.kind === "daily") {
      return { title: row.goal.nameID ? word("#" + row.goal.nameID) : "", rewards: row.goal.rewards, completed: true, state: true };
    }
    if (row.kind === "corporation") {
      const goal = row.goal;
      return { title: goal.name, rewards: [{ kind: "isk", amount: goal.myUnclaimed * (goal.amountPerUnit ?? 0) }],
        completed: goal.state === 3, state: goal.state !== 1,
        progress: goal.state === 1 && goal.desired > 0 ? goal.current / goal.desired : undefined,
        systemName: systemName(goalSystem(goal)) };
    }
    const { project } = row.job;
    return { title: project.name, rewards: [{ kind: "isk", amount: row.job.unredeemed * project.iskPerUnit }],
      completed: project.state === 3 || project.current >= project.target, state: project.state !== 1 || project.current >= project.target,
      progress: project.state === 1 && project.target > 0 ? project.current / project.target : undefined,
      systemName: systemName(projectSystem(row.job)), corporationID: row.job.corporationID };
  }

  const rewardRows = $derived([...unclaimedRewards, ...claimedRewards].map(row => ({ row, details: rewardDetails(row) }))
    .sort((a, b) => Number(b.details.state) - Number(a.details.state)
      || (a.details.title < b.details.title ? -1 : a.details.title > b.details.title ? 1 : 0)));

  const claimSummary = $derived.by((): RewardSummaryGroup[] => {
    const earned = { corporation: new Map<string, RewardSummaryGroup["entries"][number]>(),
      daily: new Map<string, RewardSummaryGroup["entries"][number]>() };
    for (const row of unclaimedRewards) {
      if (row.kind === "freelance") continue;
      const totals = earned[row.kind];
      for (const reward of rewardDetails(row).rewards) {
        const key = reward.kind === "item" ? String(reward.typeID) : reward.kind;
        const existing = totals.get(key);
        const amount = (existing?.amount ?? 0) + reward.amount;
        const itemName = reward.kind === "item" ? nameAny("type", reward.typeID) : "";
        const text = reward.kind === "item"
          ? word(REWARD_ITEM_QUANTITY, { quantity: amount, itemName }) || `${amount} × ${itemName}`
          : undefined;
        totals.set(key, { key, kind: reward.kind, amount, text, icon: existing?.icon ?? dailyGoalRewardIcon(reward, 16) });
      }
    }
    const group = (id: keyof typeof earned, feature: string, fallback: string): RewardSummaryGroup => ({
      id, label: tagTitle(feature) || fallback, icon: tagInfo[feature]?.icon ?? null,
      entries: [...earned[id].values()],
    });
    return [group("corporation", CORPORATION_GOAL_FEATURE, "Corporation Projects"),
      group("daily", DAILY_GOAL_FEATURE, "Daily Goals")].filter(row => row.entries.length);
  });

  function openReward(row: BoardReward, separate: boolean): void {
    if (row.kind === "freelance") openFreelanceJobPage(row.job, separate);
    else if (row.kind === "corporation") openCorporationGoalPage(row.id, separate);
    else if (separate) openDailyGoalJob(row.id, true);
    else openDailyGoalPage(row.id);
  }
  const relatedDaily = $derived(dailyLists.browse.map(goal => ({ goal, tags: dailyTags(goal) })));
  // The epic arcs (features/epic_arcs: EpicArcJob): in Browse those available, started or replayable; in Active the
  // started ones. Not trackable, no rewards to claim.
  let epic = $state<EpicArcsRead | null>(null), openArc = $state<number | null>(null);
  $effect(() => {
    void $epicArcsChanged;
    let current = true;
    void flow.epicArcs().then((arcs) => { if (current && arcs) epic = arcs; }, () => {});
    return () => { current = false; };
  });
  const epicLists = $derived.by(() => {
    const arcs = epic?.arcs ?? [];
    return { browse: arcs.filter(isEpicArcInBrowse), active: arcs.filter((a) => a.state === ARC_STARTED) };
  });
  const shownArcs = $derived(tab === "unclaimed" ? [] : epicLists[tab].filter(a => keep(["feature_epic_arcs"], arcInfo(a), true)));
  const arcOpen = $derived(openArc === null ? null : epic?.arcs.find((a) => a.epicArcID === openArc) ?? null);
  // The dungeons (features/dungeons: the combat anomalies', ore anomalies', ice belts', Homefront operations' and
  // cosmic signatures' providers, DungeonJob; a signature never in Browse): in
  // Browse jobs allowed by each provider, and Active jobs the pilot is tracking or inside.
  let dungeons = $state<readonly DungeonJob[]>([]);
  let nowForExpeditions = $state(Date.now());
  const availableDungeons = $derived(dungeons.filter(job => job.kind !== "escalation" || job.active ||
    job.expiryTime > BigInt(nowForExpeditions) * 10_000n + 116_444_736_000_000_000n));
  $effect(() => {
    if (!dungeons.some(job => job.kind === "escalation")) return;
    nowForExpeditions = Date.now();
    const timer = setInterval(() => { nowForExpeditions = Date.now(); }, 1_000);
    return () => clearInterval(timer);
  });
  let openDungeon = $state<Pick<DungeonJob, "kind" | "instanceID"> | null>(null);
  const trackedDungeonIDs = $derived.by(() => {
    void $trackedJobsChanged;
    return new Set(trackedDungeonJobs($station.online?.characterID ?? null).map(dungeonJobID));
  });
  const activeDungeons = $derived(availableDungeons.filter((d) => d.active || d.kind === "escalation" || trackedDungeonIDs.has(dungeonJobID(d))));
  const expeditionsChanged = $derived(flow.expeditionsChanged);
  const browseDungeons = $derived(availableDungeons.filter(isDungeonInBrowse));
  const shownDungeons = $derived(tab === "unclaimed" ? [] : (tab === "active" ? activeDungeons : browseDungeons)
    .filter(d => keep(dungeonJobTags(d), dungeonInfo(d))));
  const dungeonOpen = $derived(availableDungeons.find((d) => d.kind === openDungeon?.kind && d.instanceID === openDungeon.instanceID) ?? null);
  setContext<() => RelatedDungeonJobs>(DUNGEON_OPPORTUNITIES, () => ({ jobs: browseDungeons, open: openDungeonPage }));
  $effect(() => {
    void $trackedJobsChanged;
    void $activeDungeon?.instanceID;
    void $expeditionsChanged;
    void $anomaliesChanged;
    void $waypoints;
    void $flight.status?.solarSystemID;
    void $flight.status?.docked;
    void $station.online?.characterID;
    void $station.online?.warFactionID;
    let current = true;
    void flow.dungeonJobs().then((rows) => { if (current) dungeons = rows; }, () => {});
    return () => { current = false; };
  });
  const dailyOpen = $derived(openDaily === null ? null : daily.find((d) => d.goalID === openDaily) ?? null);
  async function refreshDaily(): Promise<void> {
    clearTimeout(dailyRefreshTimer);
    const read = ++dailyRead;
    const rows = await flow.dailyGoals().catch(() => null);
    if (read === dailyRead && rows) {
      daily = rows;
      flow.requestWords(rows.flatMap(goal => goal.nameID ? ["#" + goal.nameID] : []));
    }
  }
  async function claimDaily(goalID: string): Promise<void> {
    const goal = dailyLists.unclaimed.find(row => row.goalID === goalID);
    if (!goal) return;
    const row: BoardReward = { kind: "daily", id: goalID, goal };
    if (tab === "unclaimed") {
      if (!claimedKeys.has(rewardKey(row))) await claimBoardRewards([row]);
    } else await claimDailyRewards([goal]);
  }
  // The reward track's Claim All (DailyGoalsFeaturePage._claim_all): every daily goal's claimable reward.
  async function claimDailyRewards(goals: readonly DailyGoal[]): Promise<void> {
    if (busy || !goals.length) return;
    busy = true;
    notice = "";
    const pilot = $station.online?.characterID;
    try {
      const current = await chooseDailyRewardLocation(store, flow, goals.filter(dailyCanClaim));
      for (const goal of goals) {
        if ($station.online?.characterID !== pilot) return;
        if (current === null && hasDailyGoalItems(goal)) continue;
        if (dailyCanClaim(goal) && !await flow.redeemDailyGoal(goal.goalID, current === true)) notice = DAILY_CLAIM_ERROR;
      }
      await refreshDaily();
    } finally { busy = false; }
  }
  let boardRefreshTimer: ReturnType<typeof setTimeout> | undefined, goalsRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  async function load(): Promise<void> {
    void flow.agencySeason().then(s => { seasonVisible = s !== null; }, () => { seasonVisible = false; });
    if (missionsAvailable) void flow.loadJournal().catch(() => {});
    void flow.corporationGoals(null).then((g) => { goals = g; }, () => { goals = null; });
    void refreshDaily();
    board = await flow.freelanceBoard();
  }
  const goalLists = $derived.by(() => {
    const active = goals?.active ?? [];
    const all = [...active, ...(goals?.inactive ?? [])];
    return { browse: active.filter(canContributeToCorporationGoal), active: active.filter(g => g.myProgress > 0 && canContributeToCorporationGoal(g)), unclaimed: all.filter(g => g.myUnclaimed > 0) };
  });
  const goalTags = (goal: CorporationGoal) => corporationGoalTags(goal, methodTagsOf(goal.methodID));
  const shownGoals = $derived(tab === "unclaimed" ? goalLists.unclaimed : goalLists[tab].filter(g => keep(goalTags(g), goalInfo(g))));
  const goalOpen = $derived(openGoal === null ? null : [...(goals?.active ?? []), ...(goals?.inactive ?? [])].find((g) => g.goalID === openGoal) ?? null);
  const relatedTagType = (id: string) => tagInfo[id]?.type ?? relevanceTagType(id);
  const goalProfile = $derived(corporationGoalProfile(goalOpen ? goalTags(goalOpen) : [], relatedTagType));
  const relatedCorporation = $derived({
    entries: goalLists.browse.map(goal => ({ goal, tags: goalTags(goal), systemID: goalSystem(goal) })),
    methods: goals?.methods ?? {},
    open: openCorporationGoalPage,
  });
  const freelanceTags = (job: FreelanceJob) => freelanceJobTags(job, methodTagsOf(job.project.method));
  const relatedFreelance = $derived({
    entries: (board?.browse ?? []).map(job => ({ job, tags: freelanceTags(job), systemID: projectSystem(job) })),
    open: openFreelanceJobPage,
  });
  // svelte-ignore state_referenced_locally
  const agentsStore = store.agents;
  let openMission = $state<number | null>(null);
  const missions = $derived.by(() => {
    void $trackedJobsChanged;
    const j = $agentsStore.journal;
    if (!missionsAvailable || !j) return { browse: [] as JournalMission[], active: [] as JournalMission[] };
    const all = [...j.active, ...j.offered].filter((m) => m.agentID !== null);
    return { browse: all.filter(isMissionInBrowse),
      active: all.filter(m => m.missionState === 2 || isAgentMissionTracked($station.online?.characterID ?? null, m)) };
  });
  const tagsForMission = (mission: JournalMission) => (mission.missionID === null ? undefined : missionTags.get(mission.missionID))
    ?? ["feature_agent_missions"];
  const shownMissions = $derived(tab === "unclaimed" ? [] : missions[tab].filter(m => keep(tagsForMission(m), missionInfo(m))));
  const openSeparateMission = getContext<((flow: AppFlow, agentID: number) => void) | undefined>("openSeparateMissionDetails");
  const openSeparateArc = getContext<((flow: AppFlow, arcID: number) => void) | undefined>("openSeparateEpicArc");
  function openArcPage(arcID: number, separate: boolean): void {
    if (separate && openSeparateArc) {
      openSeparateArc(flow, arcID);
      return;
    }
    if (openMission !== null) flow.closeMissionDetails();
    operationID = null;
    openArc = arcID;
    open = null;
    openMission = null;
    openGoal = null;
    openDaily = null;
    openDungeon = null;
  }
  async function openMissionPage(agentID: number, separate = false): Promise<void> {
    if (separate && openSeparateMission) {
      openSeparateMission(flow, agentID);
      return;
    }
    operationID = null;
    openArc = null;
    openGoal = null;
    openDaily = null;
    openMission = agentID;
    open = null;
    openDungeon = null;
    await flow.openMissionDetails(agentID);
  }
  function viewArcMission(agentID: number, separate: boolean): void {
    if (!separate || !openSeparateMission) {
      openArc = null;
      openDaily = null;
      openGoal = null;
    }
    void openMissionPage(agentID, separate);
  }

  function openDailyGoalPage(goalID: string): void {
    if (openMission !== null) flow.closeMissionDetails();
    operationID = null;
    openDaily = goalID;
    openMission = null;
    openArc = null;
    openGoal = null;
    openDungeon = null;
    open = null;
  }

  function openCorporationGoalPage(goalID: string, separate = false): void {
    if (separate) {
      openCorporationGoalJob(goalID, true);
      return;
    }
    if (openMission !== null) flow.closeMissionDetails();
    operationID = null;
    openGoal = goalID;
    openMission = null;
    openDaily = null;
    openArc = null;
    openDungeon = null;
    open = null;
  }

  function openFreelanceJobPage(job: FreelanceJob, separate = false): void {
    if (separate) {
      openFreelanceJob(job.project.projectID, job.corporationID, true);
      return;
    }
    if (openMission !== null) flow.closeMissionDetails();
    openMission = null;
    openGoal = null;
    openDaily = null;
    openArc = null;
    openDungeon = null;
    operationID = null;
    notice = "";
    openCorp = job.corporationID;
    open = job.project.projectID;
  }

  const openSeparateDungeon = getContext<((flow: AppFlow, job: DungeonJob) => void) | undefined>("openSeparateDungeon");
  function openDungeonPage(job: DungeonJob, separate: boolean): void {
    if (separate && openSeparateDungeon) openSeparateDungeon(flow, job);
    else showDungeonPage(job);
  }

  function showDungeonPage(job: DungeonOpportunityIdentity): void {
    if (openMission !== null) flow.closeMissionDetails();
    openDungeon = { kind: job.kind, instanceID: job.instanceID };
    openMission = null;
    openGoal = null;
    openDaily = null;
    openArc = null;
    operationID = null;
    open = null;
  }
  async function talkToEpicAgent(agentID: number): Promise<void> {
    await startDialogue(flow, agentID, showAgents);
  }
  onMount(() => {
    flow.requestWords(LABELS);
    void load();
    const notices = flow.gatewayNotices;
    let lastSeen = notices.get()?.n;
    const stop = notices.subscribe(next => {
      if (!next || next.n === lastSeen) return;
      lastSeen = next.n;
      const completedID = completedMercenaryOperationID(next.typeName, next.payload);
      const characterID = $station.online?.characterID;
      if (completedID && characterID && operationOpen?.id === completedID && !completed) {
        completedPage = { operation: operationOpen, name: operationName(operationOpen), characterID };
      }
      if (mercenaryDenNotice(next.typeName, next.payload)?.operations) operationsRevision++;
      // freelanceprojects/client/listener.py: the project notices the repository takes (a created project added to
      // the managed storage, a completed, closed or expired one's state and storages changed, progress and
      // participants counted); the board is read again (several notices of one change in one read)
      if (FREELANCE_BOARD_NOTICES.has(next.typeName)) {
        clearTimeout(boardRefreshTimer);
        boardRefreshTimer = setTimeout(() => { void flow.freelanceBoard().then((b) => { board = b; }).catch(() => {}); }, 100);
      }
      // the corporation projects' notices (goal created, closed, deleted, completed, progressed, expired): read again
      if (CORPORATION_GOAL_NOTICES.has(next.typeName)) {
        clearTimeout(goalsRefreshTimer);
        goalsRefreshTimer = setTimeout(() => { void flow.corporationGoals(null).then((g) => { goals = g; }).catch(() => {}); }, 100);
      }
      if (!DAILY_GOAL_NOTICES.has(next.typeName)) return;
      // Two daily completions can also progress the bonus and all eight milestones in one burst.
      clearTimeout(dailyRefreshTimer);
      dailyRefreshTimer = setTimeout(() => void refreshDaily(), 50);
    });
    return () => { stop(); clearTimeout(dailyRefreshTimer); clearTimeout(boardRefreshTimer); clearTimeout(goalsRefreshTimer); ++dailyRead; };
  });
  const jobs = $derived(board ? (tab === "unclaimed" ? board.unclaimed : board[tab].filter(j => keep(freelanceTags(j), projectInfo(j)))) : []);
  // PlayerRelevanceProfile: settings.char.ui opportunitiesRelevanceProfile (here the page's storage, per character;
  // add_content_tag_scores - OnIndustryJobClient, OnDungeonCompleted - is not ported, so it stays as stored) and
  // _build_profile's career program scores, each career path tag weighted (10) x careerProgramScore
  // (the stored profile: ui/jobBoardRelevanceProfile.ts)
  let careerScores = $state.raw<Readonly<Record<string, number>> | null>(null);
  onMount(() => {
    void (async () => {
      const catalogue = await flow.achievementCatalogue().catch(() => null);
      const out: Record<string, number> = {};
      for (const [tag, categoryID] of Object.entries(CAREER_PROGRAM_CATEGORIES)) {
        const category = catalogue?.categories.find((c) => c.id === categoryID) ?? null;
        const highest = category && category.milestones.length ? Math.max(...category.milestones.map((m) => m.target)) : null;
        const score = category ? await flow.achievementCategoryScore(categoryID).catch(() => null) : null;
        out[tag] = careerProgramScore(score, highest);
      }
      careerScores = out;
    })();
  });
  const relevanceProfile = $derived.by(() => {
    void $relevanceProfileRevision;
    const profile = storedRelevanceProfile($station.online?.characterID ?? null);
    for (const [tag, count] of Object.entries(careerScores ?? {})) profile.set(tag, (profile.get(tag) ?? 0) + contentTagWeight(tag, "career_path") * count);
    return profile;
  });
  const scored = (info: JobSortInfo, tags: readonly string[]): JobSortInfo => ({ ...info, score: relevanceScore(relevanceProfile, tags, (id) => tagInfo[id]?.type ?? null, info.jumps === 0.5 ? null : info.jumps) });
  // FilteredPage._get_sorted_jobs over every kind's kept jobs: each card's place (CSS order in the grid); Relevance is
  // the page's own order, util.sort_jobs
  const sortOrder = $derived.by(() => {
    if (tab === "unclaimed") return new Map<string, number>();
    const infos = [
      ...shownArcs.map((a) => scored(arcInfo(a), ["feature_epic_arcs"])),
      ...shownMissions.map(m => scored(missionInfo(m), tagsForMission(m))),
      ...shownDaily.map(d => scored(dailyInfo(d), dailyTags(d))),
      ...shownDungeons.map(d => scored(dungeonInfo(d), dungeonJobTags(d))),
      ...shownOperations.map((o) => scored(operationInfo(o), operationTags(o))),
      ...shownGoals.map(g => scored(goalInfo(g), goalTags(g))),
      ...jobs.map(j => scored(projectInfo(j), freelanceTags(j))),
    ];
    return new Map(sortJobs(infos, sortBy).map((info, i) => [info.key, i]));
  });
  const place = (key: string) => sortOrder.get(key) ?? null;
  // FilteredPage._update_job_count / _update_available_content_tags: the kept jobs' count (OpportunitiesAmount) and
  // get_content_tags_for_jobs of them; PageFilters.set_available_content_tags leaves out the filter's own tags, and
  // with the filters shown each one is an unselected ContentTagChip in sort_content_tags order (its icon only for a
  // primary feature tag - the providers' feature tags), a click adding it to the filter.
  const shownTagSets = $derived(tab === "unclaimed" ? [] : [
    ...(shownMilitia === null ? [] : [militiaTags(shownMilitia)]),
    ...shownArcs.map(() => ["feature_epic_arcs"]),
    ...shownMissions.map(tagsForMission),
    ...shownDaily.map(dailyTags),
    ...shownDungeons.map(dungeonJobTags),
    ...shownOperations.map(operationTags),
    ...shownGoals.map(goalTags),
    ...jobs.map(freelanceTags),
  ] as readonly (readonly string[])[]);
  const availableTags = $derived(sortContentTags(
    [...new Set(shownTagSets.flat())].filter((id) => !pageFilters.tags.includes(id) && tagInfo[id])
      .map((id) => ({ id, type: tagInfo[id]?.type ?? null, title: tagTitle(id), icon: tagInfo[id]?.icon ?? null })),
    new Set(Object.keys(tagInfo).filter((id) => tagInfo[id]?.type === "feature"))));
  const activeCount = $derived((board?.active.length ?? 0) + missions.active.length + goalLists.active.length + dailyLists.active.length + epicLists.active.length + activeDungeons.length + (militia === null ? 0 : 1));
  const militiaTags = (id: MilitiaFactionID) => [
    militiaIsPirate(id) ? "feature_pirate_insurgencies" : "feature_factional_warfare", "career_path_soldier_of_fortune",
  ];
  let militiaOffice = $state.raw<{ factionID: MilitiaFactionID; systemID: number | null } | null>(null);
  function onMilitiaOffice(factionID: MilitiaFactionID, systemID: number | null): void {
    militiaOffice = { factionID, systemID };
    if (systemID) flow.requestNames([{ kind: "system", id: systemID }]);
  }
  const shownMilitia = $derived.by(() => {
    if (tab !== "active" || militia === null) return null;
    const title = word(militiaOpportunityTitleLabel(militia)) || "Enlist with " + MILITIA_FACTIONS[militia].name;
    const system = militiaOffice?.factionID === militia ? militiaOffice.systemID : null;
    return keep(militiaTags(militia), { key: "militia:" + militia, title, systemName: systemName(system), jumps: jumpsTo(system), expiry: null })
      ? militia : null;
  });
  const unclaimedCount = $derived(unclaimedRewards.length);
  // freelanceprojects util.is_project_manager_for_corporation.
  const managerOf = (corporationID: number) => canManageFreelanceJob(corporationID, $station.online?.corporationID, $station.online?.corpRole);
  let openCorp = $state<number | null>(null), duplicating = $state<FreelanceProject | null>(null), notice = $state("");
  function openOperation(id: string, separate: boolean): void {
    if (separate) openMercenaryOperation(id, true);
    else showOperation(id);
  }

  function showOperation(id: string) {
    if (openMission !== null) flow.closeMissionDetails();
    operationID = id;
    tab = "browse";
    open = null; openMission = null; openGoal = null; openDaily = null; openArc = null; openDungeon = null;
  }
  $effect(() => {
    const r = $jobBoardRequests;
    if (!r || r.separateEpicArc || r.separateDailyGoal || r.separateCorporationGoal || r.separateFreelanceJob || r.separateMercenaryOperation || r.separateDungeon) return;
    serveJobBoardRequest(r.n);
    notice = "";
    if (r.mercenaryOperationID) {
      showOperation(r.mercenaryOperationID);
      return;
    }
    operationID = null;
    if (r.dungeon) {
      tab = r.page;
      showDungeonPage(r.dungeon);
      return;
    }
    openDungeon = null;
    if (r.corporationGoalID !== undefined) {
      tab = r.page;
      openCorporationGoalPage(r.corporationGoalID);
      return;
    }
    if (r.dailyGoalID !== undefined) {
      tab = r.page;
      openDailyGoalPage(r.dailyGoalID);
      return;
    }
    if (r.epicArcID !== undefined) {
      if (openMission !== null) flow.closeMissionDetails();
      tab = r.page;
      open = null;
      openMission = null;
      openGoal = null;
      openDaily = null;
      openArc = r.epicArcID;
      return;
    }
    if (r.missionAgentID !== undefined) {
      tab = r.page;
      openGoal = null;
      openDaily = null;
      openArc = null;
      void openMissionPage(r.missionAgentID);
      return;
    }
    // open_browse_page(content_tag_id): the browse page's filter becomes the tag (set_page_arguments -> set_filters)
    if (r.contentTag) {
      if (openMission !== null) flow.closeMissionDetails();
      open = null;
      openMission = null;
      openGoal = null;
      openDaily = null;
      openArc = null;
      tab = "browse";
      const target = r.contentTag;
      if (browseFeature !== target) {
        const wasFeature = browseFeature !== null;
        leaveBrowseFeature();
        if (PRIMARY_MISSION_FEATURE_TAGS.has(target) || SITE_FEATURE_VISIBILITY.has(target)) {
          const saved = featureFilters.get(target);
          browseFeature = target;
          contentTagFilter = saved?.tags ?? [target];
          keywords = saved?.keywords ?? [];
          searchText = saved?.search ?? "";
        } else if (wasFeature || browsePrimaryTag !== target) {
          browsePrimaryTag = target;
          contentTagFilter = [target];
          keywords = [];
          searchText = "";
        }
      }
      return;
    }
    if (r.projectID) {
      if (openMission !== null) flow.closeMissionDetails();
      tab = "browse";
      openMission = null;
      openGoal = null;
      openDaily = null;
      openArc = null;
      open = r.projectID;
      openCorp = r.corporationID;
    } else { tab = r.page; open = null; }
  });
  async function closeJob(p: FreelanceProject): Promise<void> {
    const result = await closeFreelanceJob(flow, p, word);
    if (result === "cancelled") return;
    if (result !== "closed") { flow.requestWords([result.label]); notice = result.label; return; }
    open = null; await load();
  }
  async function claimBoardRewards(rows: readonly BoardReward[]): Promise<void> {
    if (busy || !rows.length) return;
    busy = true;
    notice = "";
    claimedRewards = claimedRewards.filter(row => row.kind !== "daily");
    const visit = rewardVisit;
    const pilot = $station.online?.characterID;
    try {
      const current = await chooseDailyRewardLocation(store, flow, rows.flatMap(row => row.kind === "daily" ? [row.goal] : []));
      for (const row of rows) {
        if ($station.online?.characterID !== pilot) break;
        if (row.kind === "daily" && (current === null && hasDailyGoalItems(row.goal) || !dailyCanClaim(row.goal))) continue;
        const claimed = row.kind === "daily" ? await flow.redeemDailyGoal(row.id, current === true)
          : row.kind === "corporation" ? await flow.redeemCorporationGoalReward(row.id)
          : await flow.freelanceJobAction("redeem", row.id) === null;
        if (!claimed) {
          notice = DAILY_CLAIM_ERROR;
          continue;
        }
        if (tab === "unclaimed" && visit === rewardVisit && $station.online?.characterID === pilot) {
          claimedRewards = [...claimedRewards, row];
        }
      }
      if ($station.online?.characterID !== pilot) return;
      const [jobs, corporation] = await Promise.all([
        flow.freelanceBoard().catch(() => null), flow.corporationGoals(null).catch(() => null), refreshDaily(),
      ]);
      if ($station.online?.characterID === pilot) {
        if (jobs) board = jobs;
        if (corporation) goals = corporation;
      }
    } finally { busy = false; }
  }
</script>

{#snippet freelanceRelatedPage(job: FreelanceJob)}
  <RelatedOpportunities {store} {flow} sourceKey={`freelance_projects:${job.project.projectID}`} sourceAgentID={null}
    sourceSystemID={projectSystem(job)} profile={freelanceJobProfile(freelanceTags(job), relatedTagType)} tagType={relatedTagType}
    arcs={epic?.arcs ?? []} featureTag={epic?.featureTag ?? null} daily={relatedDaily} corporation={relatedCorporation} freelance={relatedFreelance}
    onClaimDaily={claimDaily} onOpenArc={openArcPage} onViewMission={viewArcMission} onTalk={talkToEpicAgent}
    {onShowSystem} {onShowMapBrowser} />
{/snippet}

<div class="jb">
  <div class="jb-tabs">
    <button class:on={tab === "browse"} onclick={() => {
      if (browseFeature !== null) {
        leaveBrowseFeature();
        browsePrimaryTag = null;
        contentTagFilter = [];
        keywords = [];
        searchText = "";
      }
      tab = "browse"; open = null; openMission = null; openGoal = null; openDaily = null; openArc = null; openDungeon = null; operationID = null; }}>{word(O + "WindowTitle")}</button>
    <button class:on={tab === "active"} onclick={() => { tab = "active"; open = null; openMission = null; openGoal = null; openDaily = null; openArc = null; openDungeon = null; operationID = null; }}>{word(O + "TabNameActive")}{#if activeCount}<span class="jb-count">{activeCount}</span>{/if}</button>
    <button class:on={tab === "unclaimed"} onclick={() => {
      if (tab !== "unclaimed") {
        rewardVisit++;
        claimedRewards = [];
      }
      tab = "unclaimed"; open = null; openMission = null; openGoal = null; openDaily = null; openArc = null; openDungeon = null; operationID = null; }}>{word(O + "TabNameUnclaimedRewards")}{#if unclaimedCount}<span class="jb-count gold">{unclaimedCount}</span>{/if}</button>
  </div>
  <div class="jb-body">
    {#if operationOpen}
      <MercenaryOperationPage {store} {flow} {onShowSystem} {onShowMapBrowser} operation={operationOpen} name={completed?.name ?? operationName(operationOpen)}
        completed={completed !== null} onBack={() => { operationID = null; }}>
        {#snippet related()}
          {#key operationOpen.id}
            <RelatedOpportunities {store} {flow} sourceKey={mercenaryOpportunityKey(operationOpen.id)} sourceAgentID={null}
              sourceSystemID={operationOpen.solarSystemID} profile={mercenaryOperationProfile(operationTags(operationOpen), relatedTagType)} tagType={relatedTagType}
              arcs={epic?.arcs ?? []} featureTag={epic?.featureTag ?? null} daily={relatedDaily} corporation={relatedCorporation} freelance={relatedFreelance}
              onClaimDaily={claimDaily} onOpenArc={openArcPage} onViewMission={viewArcMission} onTalk={talkToEpicAgent}
              {onShowSystem} {onShowMapBrowser} />
          {/key}
        {/snippet}
      </MercenaryOperationPage>
    {:else if operationID !== null}
      <button type="button" onclick={() => { operationID = null; }}>{word("UI/Commands/Back") || "Back"}</button>
      <p class="jb-hint" role="status">{operations === undefined ? "Loading operation…" : "This operation is unavailable."}</p>
    {:else if dungeonOpen}
      <DungeonPage {store} {flow} {onShowSystem} {onShowMapBrowser} job={dungeonOpen} onBack={() => { openDungeon = null; }}>
        {#snippet related()}
          {#key dungeonOpportunityKey(dungeonOpen)}
            <RelatedOpportunities {store} {flow} sourceKey={dungeonOpportunityKey(dungeonOpen)} sourceAgentID={null}
              sourceSystemID={dungeonOpen.solarSystemID} profile={dungeonJobProfile(dungeonOpen)} tagType={relatedTagType}
              arcs={epic?.arcs ?? []} featureTag={epic?.featureTag ?? null} daily={relatedDaily} corporation={relatedCorporation} freelance={relatedFreelance}
              onClaimDaily={claimDaily} onOpenArc={openArcPage} onViewMission={viewArcMission} onTalk={talkToEpicAgent}
              {onShowSystem} {onShowMapBrowser} />
          {/key}
        {/snippet}
      </DungeonPage>
    {:else if arcOpen}
      <EpicArcPage {store} {flow} {onShowSystem} {onShowMapBrowser} arc={arcOpen} arcs={epic?.arcs ?? []} featureTag={epic?.featureTag ?? null}
        onBack={() => { openArc = null; }} onOpenArc={openArcPage} onViewMission={viewArcMission} onTalk={talkToEpicAgent} />
    {:else if dailyOpen}
      <DailyGoalPage {store} {flow} goal={dailyOpen} tags={dailyTags(dailyOpen)} daily={relatedDaily} {epic}
        corporation={relatedCorporation} freelance={relatedFreelance}
        onBack={() => { openDaily = null; }} onClaim={claimDaily} onViewMission={viewArcMission} onTalk={talkToEpicAgent}
        {onShowSystem} {onShowMapBrowser} />
    {:else if goalOpen}
      <div class="jb-goal"><CorporationGoalPage {store} {flow} goal={goalOpen} methods={goals?.methods ?? {}} canAuthor={goals?.canAuthor ?? false}
        onBack={() => { openGoal = null; }} onClaimed={load}>
        {#snippet related()}
          {#key goalOpen.goalID}
            <RelatedOpportunities {store} {flow} sourceKey={`corporation_goals:${goalOpen.goalID}`} sourceAgentID={null}
              sourceSystemID={goalSystem(goalOpen)} profile={goalProfile} tagType={relatedTagType}
              arcs={epic?.arcs ?? []} featureTag={epic?.featureTag ?? null} daily={relatedDaily} corporation={relatedCorporation} freelance={relatedFreelance}
              onClaimDaily={claimDaily} onOpenArc={openArcPage} onViewMission={viewArcMission} onTalk={talkToEpicAgent}
              {onShowSystem} {onShowMapBrowser} />
          {/key}
        {/snippet}
      </CorporationGoalPage></div>
    {:else if openMission !== null}
      <MissionJobPage {store} {flow} {onShowSystem} {onShowMapBrowser} daily={relatedDaily} corporation={relatedCorporation}
        freelance={relatedFreelance} onClaimDaily={claimDaily}
        onBack={() => { openMission = null; }} />
    {:else if open}
      {#if notice}<p class="jb-notice">{word(notice) || notice}</p>{/if}
      {#key open}
        {#if openCorp !== null && managerOf(openCorp)}
          <FreelanceJobPage {store} {flow} projectID={open} related={freelanceRelatedPage} onBack={() => { open = null; notice = ""; void load(); }} onDuplicate={(p) => { duplicating = p; }}
            onViewParticipants={(p) => { flow.requestFreelanceAdminDetails(p.projectID); openCorporation?.(); }} onCloseJob={closeJob} />
        {:else}<FreelanceJobPage {store} {flow} projectID={open} related={freelanceRelatedPage} onBack={() => { open = null; notice = ""; void load(); }} />{/if}
      {/key}
    {:else if board === undefined && shownMilitia === null && !shownOperations.length}<p class="jb-hint">…</p>
    {:else if board === null && shownMilitia === null && !shownOperations.length}<p class="jb-hint">{word(O + "FailedToLoad")}</p>
    {:else}
      {#if tab === "unclaimed"}
        <div class="jb-claim"><strong>{word(REWARDS_COUNT, { amount: unclaimedCount }) || `${unclaimedCount} rewards`}</strong>
          {#if unclaimedCount > 1}
            <ClaimAllRewardButton label={word(O + "ClaimAll") || "Claim All"} groups={claimSummary} disabled={busy}
              onClaim={() => claimBoardRewards(rewardRows.filter(({ row }) => !claimedKeys.has(rewardKey(row))).map(({ row }) => row))} />
          {/if}
        </div>
      {/if}
      {#if tab === "browse" && browseFeature !== null}
        {@const feature = tagInfo[browseFeature]}
        <header class="jb-feature-heading" data-feature-tag={browseFeature}>
          <h2>{#if feature?.icon}<img alt="" src={clientTexture(feature.icon)} />{/if}{tagTitle(browseFeature)}</h2>
          {#if feature?.description}<p>{word(`#${feature.description}`)}</p>{/if}
        </header>
      {/if}
      {#if tab !== "unclaimed"}<div class="jb-filters">
          <b class="jb-amount">{word(O + "OpportunitiesAmount", { amount: shownTagSets.length })}</b>
          <input class="jb-search" type="search" list="jb-tag-titles" placeholder={word("UI/Common/Search") || "Search"}
            bind:value={() => tab === "active" ? activeSearchText : searchText, setSearchText}
            onkeydown={(e) => { if (e.key === "Enter") searchSubmitted(); }} />
          <datalist id="jb-tag-titles">{#each availableTags as tag (tag.id)}<option value={tag.title}></option>{/each}</datalist>
          <button type="button" class="jb-filters-toggle" aria-expanded={filtersShown} onclick={toggleFilters}>{word("UI/Generic/Filters") || "Filters"}
            <img alt="" src={clientTexture(`res:/UI/Texture/eveicon/system_icons/${filtersShown ? "caret_up" : "caret_down"}_16px.png`)} /></button>
        {#key tab}
          <JobBoardSortButton selected={sortBy} onSelect={setSort} label={word("UI/Common/SortBy") || "Sort By"}
            labels={SORT_LABELS} {word} />
        {/key}
        <button class="jb-view-toggle" type="button" title={viewLabel} aria-label={viewLabel} onclick={toggleListView}>
          <img alt="" src={clientTexture(`res:/UI/Texture/eveicon/system_icons/${listView ? "grid_view" : "details_view"}_16px.png`)} />
        </button>
      </div>{/if}
      {#if tab !== "unclaimed" && (filtering || filtersShown && availableTags.length)}
        <div class="jb-chips">
          {#each pageFilters.keywords as keyword (keyword)}
            <button type="button" class="jb-chip selected" data-keyword={keyword}
              onclick={() => setPageFilters({ ...pageFilters, keywords: pageFilters.keywords.filter(k => k !== keyword) })}>
              {keyword} <span aria-hidden="true">×</span>
            </button>
          {/each}
          {#each pageFilters.tags.filter(tag => tab === "active" || tag !== browseFeature) as tag (tag)}
            <button type="button" class="jb-chip selected" data-content-tag={tag}
              onclick={() => setPageFilters({ ...pageFilters, tags: pageFilters.tags.filter(t => t !== tag) })}>
              {#if tagInfo[tag]?.type === "feature" && tagInfo[tag]?.icon}<img alt="" src={clientTexture(tagInfo[tag]!.icon!)} />{/if}
              {tagTitle(tag)} <span aria-hidden="true">×</span>
            </button>
          {/each}
          {#if filtersShown}
            {#each availableTags as tag (tag.id)}
              <button type="button" class="jb-chip" data-available-tag={tag.id}
                onclick={() => setPageFilters({ ...pageFilters, tags: [...pageFilters.tags, tag.id] })}>
                {#if tag.type === "feature" && tag.icon}<img alt="" src={clientTexture(tag.icon)} />{/if}{tag.title}
              </button>
            {/each}
          {/if}
        </div>
      {/if}
      {#if tab === "browse" && browseFeature === null && seasonVisible}
        <button class="jb-season" type="button" style:background-image={`linear-gradient(transparent, #000b), url('${clientTexture("res:/UI/Texture/classes/Opportunities/CH26_Air-Opportunities-Window_700x242.png")}')`}
          onclick={() => openAgencyGroup(34)}><strong>{word("#1056273")}</strong><span>{word("#1056274")}</span></button>
      {/if}
      {#if tab === "unclaimed" ? !rewardRows.length : shownMilitia === null && !jobs.length && !shownMissions.length
        && !shownGoals.length && !shownDaily.length && !shownArcs.length && !shownDungeons.length && !shownOperations.length}
        {#if tab === "browse"}<div class="jb-empty"><b>{word(N + "NoJobsDiscoveredTitle")}</b><span>{word(N + "NoJobsDiscoveredDescription")}</span></div>
        {:else}<p class="jb-hint">{word(O + "NoOpportunitiesFound")}</p>{/if}
      {/if}
      {#if tab === "browse" && browseFeature === null}<DailyRewardTrack {store} {flow} goals={daily} {busy} hasClaimable={dailyLists.unclaimed.length > 0}
        onClaimAll={() => void claimDailyRewards(dailyLists.unclaimed)} />{/if}
      <div class="jb-cards" class:list-view={listView || tab === "unclaimed"} title={tab === "browse" && visibilityLabel ? word(O + visibilityLabel) : ""}>
        {#if tab === "active" && militia !== null}
          <div hidden={shownMilitia === null}><MilitiaOpportunity {store} {flow} factionID={militia} onOffice={onMilitiaOffice} /></div>
        {/if}
        {#each shownArcs as a (a.epicArcID)}
          <div class="jb-slot" style:order={place(arcInfo(a).key)}><EpicArcCard {store} {flow} {onShowSystem} {onShowMapBrowser} arc={a}
            featureTag={epic?.featureTag ?? null} onOpen={separate => openArcPage(a.epicArcID, separate)}
            onViewMission={viewArcMission} onTalk={talkToEpicAgent} /></div>
        {/each}
        {#each shownMissions as m (m.agentID)}
          <div class="jb-slot" style:order={place(`mission:${m.agentID}`)}><MissionJobCard {store} {flow} mission={m} onOpen={separate => void openMissionPage(m.agentID!, separate)} /></div>
        {/each}
        {#if tab === "unclaimed"}
          {#each rewardRows as { row, details } (rewardKey(row))}
            <OpportunityRewardRow {store} {flow} id={row.id} kind={row.kind} {...details} {busy} claimed={claimedKeys.has(rewardKey(row))}
              onClaim={() => claimBoardRewards([row])} onOpen={separate => openReward(row, separate)} />
          {/each}
        {/if}
        {#each shownDaily as d (d.goalID)}
          <div class="jb-slot" style:order={place(`daily:${d.goalID}`)}><DailyGoalCard {store} {flow} goal={d}
            onOpen={separate => separate ? openDailyGoalJob(d.goalID, true) : openDailyGoalPage(d.goalID)}
            onClaim={() => claimDaily(d.goalID)} /></div>
        {/each}
        {#each shownDungeons as d (d.kind + ":" + d.instanceID)}
          <div class="jb-slot" style:order={place(`dungeon:${d.kind}:${d.instanceID}`)}><DungeonCard {store} {flow} {onShowSystem} {onShowMapBrowser} job={d} onOpen={separate => openDungeonPage(d, separate)} /></div>
        {/each}
        {#each shownOperations as operation (operation.id)}
          <div class="jb-mto opportunity-list-entry" data-operation={operation.id} style:order={place(`op:${operation.id}`)}>
            <MercenaryOperationContextMenu {store} {flow} {operation} {onShowSystem} {onShowMapBrowser}
              onOpen={separate => openOperation(operation.id, separate)}>
              {#snippet children(menu)}
            <button type="button" class="jb-mto-open opportunity-list-main" draggable="true" aria-haspopup="menu" oncontextmenu={menu.open}
              ondragstart={event => dragOpportunityLink(event, mercenaryOpportunityKey(operation.id), operationName(operation), $words.templates[OPPORTUNITY_LINK_LABEL])}
              onclick={event => openOperation(operation.id, event.shiftKey)}
              onkeydown={event => {
                if (!event.shiftKey || (event.key !== "Enter" && event.key !== " ")) { menu.key(event); return; }
                event.preventDefault();
                openOperation(operation.id, true);
              }}>
              <strong class="opportunity-list-title">{operationName(operation)}</strong>
              <small class="mto-summary"><span class="opportunity-list-location">{nameAny("system", operation.solarSystemID)}</span><span class="mto-separator"> · </span><span class="opportunity-list-detail">{operation.started ? word(MTO_STARTED) || "In Progress" : word(MTO_READY) || "Ready to Start"}</span></small>
            </button>
              {/snippet}
            </MercenaryOperationContextMenu>
            <MercenaryOperationTrackButton {store} {flow} id={operation.id} eligible={!operation.expiresAt || operation.expiresAt > Date.now()} compact />
          </div>
        {/each}
        {#if tab !== "unclaimed"}
        {#each shownGoals as g (g.goalID)}
          <div class="jb-slot" style:order={place(`goal:${g.goalID}`)}><CorporationGoalCard {store} {flow} goal={g} methods={goals?.methods ?? {}}
            onOpen={separate => openCorporationGoalPage(g.goalID, separate)} /></div>
        {/each}
        {#each jobs as j (j.project.projectID)}
          <div class="jb-slot" style:order={place(`job:${j.project.projectID}`)}><FreelanceJobCard {store} job={j} onOpen={separate => openFreelanceJobPage(j, separate)} /></div>
        {/each}
        {/if}
      </div>
      {#if tab === "unclaimed" && lockedRewards.length}
        <section class="jb-omega-rewards" aria-label={word(OMEGA_REWARDS_COUNT, { amount: lockedRewards.length }) || "Omega-locked rewards"}>
          <header class="jb-omega-header">
            <strong>{word(OMEGA_REWARDS_COUNT, { amount: lockedRewards.length }) || `${lockedRewards.length} Omega-locked rewards`}</strong>
            <button type="button" onclick={openOmegaUpsell}>
              <img alt="" src={clientTexture("res:/UI/Texture/eveicon/service_icons/omega_16px.png")} />
              {word(UPGRADE_TO_CLAIM) || "Upgrade to Claim"}
            </button>
          </header>
          <div class="jb-cards list-view">
            {#each lockedRewards as goal (goal.goalID)}
              {@const row = { kind: "daily" as const, id: goal.goalID, goal }}
              <OpportunityRewardRow {store} {flow} id={row.id} kind={row.kind} {...rewardDetails(row)} locked
                onOpen={separate => openReward(row, separate)} />
            {/each}
          </div>
        </section>
      {/if}
    {/if}
  </div>
  {#if duplicating}<CorporationFreelanceForm {store} {flow} original={duplicating} onClose={(made) => { duplicating = null; if (made) void load(); }} />{/if}
</div>

<style>
  .jb-feature-heading { margin: 12px 0 18px; }
  .jb-feature-heading h2 { display: flex; align-items: center; gap: 8px; margin: 0; }
  .jb-feature-heading img { width: 16px; height: 16px; }
  .jb-feature-heading p { max-width: 400px; margin: 8px 0 0; }
  .jb { display: flex; flex-direction: column; height: 100%; }
  .jb-tabs { display: flex; gap: 2px; padding: 4px 8px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); flex: none; }
  .jb-tabs button { all: unset; cursor: pointer; padding: 4px 12px; opacity: 0.7; }
  .jb-tabs button.on { opacity: 1; border-bottom: 2px solid var(--theme-focus, #58a6dc); }
  .jb-mto { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: start; background: #ffffff0d; }
  .jb-mto-open { display: grid; gap: 4px; text-align: left; padding: 10px; background: none; border: 0; }
  .jb-mto small { color: #bcc6ce; }
  .jb-count { margin-left: 6px; padding: 0 5px; border-radius: 8px; background: rgba(88, 166, 220, 0.4); font-size: 11px; }
  .jb-count.gold { background: rgba(212, 170, 60, 0.5); }
  .gold { color: #d4aa3c; }
  .jb-goal { display: flex; flex-direction: column; height: 100%; }
  .jb-body { flex: 1; min-height: 0; overflow: auto; padding: 8px; }
  .jb-hint { text-align: center; opacity: 0.65; }
  .jb-chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 0; }
  .jb-chip.selected { background: rgba(255, 255, 255, 0.25); }
  .jb-chip img { width: 16px; height: 16px; vertical-align: middle; margin-right: 4px; }
  .jb-filters { display: flex; align-items: center; gap: 8px; height: 24px; }
  .jb-amount { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .jb-filters-toggle { display: flex; align-items: center; gap: 4px; background: none; border: 0; color: inherit; cursor: pointer; }
  .jb-filters-toggle img { width: 16px; height: 16px; }
  .jb-search { width: 125px; }
  .jb-view-toggle { display: grid; place-items: center; width: 32px; height: 24px; padding: 0; margin-left: auto;
    border: 0; background: transparent; color: inherit; cursor: pointer; flex: none; }
  .jb-view-toggle:hover { background: #ffffff15; }
  .jb-view-toggle img { width: 16px; height: 16px; }
  .jb-slot { display: flex; flex-direction: column; min-width: 0; }
  .jb-slot > :global(*) { flex: 1; }
  .jb-chip { border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.1); color: inherit; padding: 2px 8px; cursor: pointer; }
  .jb { position: relative; }
  .jb-notice { color: #d4534f; }
  .jb-empty { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-left: 4px solid var(--theme-focus, #58a6dc); background: rgba(255, 255, 255, 0.04); }
  .jb-claim { min-height: 32px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .jb-omega-rewards { margin-top: 16px; padding-top: 16px; border-top: 1px solid #fff3; }
  .jb-omega-header { display: flex; min-height: 32px; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
  .jb-omega-header strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .jb-omega-header button { display: flex; align-items: center; min-height: 24px; gap: 6px; flex: none; border-color: #ffc64a88; color: #ffc64a; background: #ffc64a24; }
  .jb-omega-header button:hover { background: #ffc64a3b; }
  .jb-omega-header img { width: 16px; height: 16px; }
  .jb-season { width: 100%; height: 242px; display: flex; flex-direction: column; align-items: start; justify-content: end; padding: 20px 40px 20px 20px; margin-bottom: 8px; background-size: cover; background-position: center; color: #fff; text-align: left; }
  .jb-season strong { font-size: 24px; }
  .jb-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
  .jb-cards.list-view { grid-template-columns: minmax(0, 1fr); gap: 8px; padding-block: 4px; }
  .list-view .jb-slot { display: block; }
  .list-view :global(.opportunity-list-entry) {
    box-sizing: border-box; display: flex; align-items: center; gap: 8px; height: 46px; min-width: 0;
    padding: 0 12px 0 16px; border-radius: 0 6px 6px 0;
    background: linear-gradient(90deg, #0b111d 64%, #15202d 64%); font-size: 13px;
  }
  .list-view :global(.opportunity-list-entry:hover) { filter: brightness(1.14); }
  .list-view :global(.opportunity-list-main) {
    display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; padding: 0;
  }
  .list-view :global(.opportunity-list-contents), .list-view .mto-summary { display: contents; }
  .list-view :global(.opportunity-list-hide), .list-view .mto-separator { display: none; }
  .list-view :global(.opportunity-list-icon) { flex: none; width: 16px; height: 16px; }
  .list-view :global(.opportunity-list-icon.dg-top) { width: auto; }
  .list-view :global(.opportunity-list-portrait), .list-view :global(.opportunity-list-portrait img) {
    flex: none; width: 28px; height: 28px;
  }
  .list-view :global(.opportunity-list-portrait) { order: 2; }
  .list-view :global(.mj-list-system) { display: block; }
  .list-view :global(.opportunity-list-title),
  .list-view :global(.opportunity-list-location),
  .list-view :global(.opportunity-list-detail) {
    min-width: 0; max-width: none; padding: 0; margin: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: inherit;
  }
  .list-view :global(.opportunity-list-title) { order: 1; flex: 1; }
  .list-view :global(.opportunity-list-location) { order: 2; max-width: 24%; }
  .list-view :global(.opportunity-list-detail) { order: 3; flex: 0 1 35%; }
  .list-view :global(.opportunity-list-tail) {
    order: 4; flex: none; max-width: 32%; padding-block: 0; white-space: nowrap; background: transparent;
  }
  .list-view :global(.opportunity-list-tail:empty) { display: none; }
  .list-view :global(.opportunity-list-gauge) { width: 28px; height: 28px; flex: none; margin: 0; }
  .list-view :global(.opportunity-list-gauge > span) { width: 23px; height: 23px; font-size: 9px; }
  .list-view :global(.opportunity-list-track) { bottom: auto; top: 50%; transform: translateY(-50%); }
  .list-view :global(.opportunity-list-with-track) { padding-right: 38px; }
  .jb-mto.opportunity-list-entry { cursor: pointer; }
</style>

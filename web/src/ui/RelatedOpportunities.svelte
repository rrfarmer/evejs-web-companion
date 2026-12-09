<script lang="ts">
  import { getContext } from "svelte";
  import type { AppFlow, DailyGoal, EpicArcsRead } from "../app/flow.ts";
  import { loadClientMission } from "../app/api.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { isEpicArcInBrowse, type EpicArcView } from "../bridge/epicArcs.ts";
  import { agentMissionContentTags, isMissionInBrowse, relevanceScore } from "../bridge/jobBoardTags.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { JournalMission } from "../store/types.ts";
  import CorporationGoalCard from "./CorporationGoalCard.svelte";
  import type { RelatedCorporationGoals } from "./corporationGoalOpportunities.ts";
  import DailyGoalCard from "./DailyGoalCard.svelte";
  import DungeonCard from "./DungeonCard.svelte";
  import { DUNGEON_OPPORTUNITIES, dungeonJobTags, dungeonOpportunityKey, type RelatedDungeonJobs } from "./dungeonOpportunities.ts";
  import { contributionMethodTags, DAILY_GOAL_FEATURE, DAILY_GOAL_NOTICES, dailyGoalJobKey, dailyGoalTags, isDailyGoalInBrowse, type RelatedDailyGoal } from "./dailyGoalOpportunities.ts";
  import EpicArcCard from "./EpicArcCard.svelte";
  import { openDailyGoalJob } from "./jobBoardRequests.ts";
  import FreelanceJobCard from "./FreelanceJobCard.svelte";
  import type { RelatedFreelanceJobs } from "./freelanceOpportunities.ts";
  import MercenaryOperationCard from "./MercenaryOperationCard.svelte";
  import { mercenaryOpportunityKey, RELATED_MERCENARY_OPERATIONS, type RelatedMercenaryOperations } from "./mercenaryOpportunities.ts";
  import MissionJobCard from "./MissionJobCard.svelte";

  let { store, flow, sourceKey, sourceAgentID, sourceSystemID, profile, tagType, arcs, featureTag, daily, corporation, freelance,
    onClaimDaily, onOpenArc, onViewMission, onTalk, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; sourceKey: string; sourceAgentID: number | null;
    sourceSystemID?: number | null;
    profile: ReadonlyMap<string, number>; tagType: (id: string) => string | null;
    arcs: readonly EpicArcView[]; featureTag: EpicArcsRead["featureTag"];
    daily?: readonly RelatedDailyGoal[]; onClaimDaily?: (goalID: string) => Promise<void>;
    corporation?: RelatedCorporationGoals;
    freelance?: RelatedFreelanceJobs;
    onOpenArc: (arcID: number, separate: boolean) => void; onViewMission: (agentID: number, separate: boolean) => void;
    onTalk: (agentID: number) => Promise<void>; onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  const readDungeonJobs = getContext<(() => RelatedDungeonJobs) | undefined>(DUNGEON_OPPORTUNITIES);
  const dungeons = $derived(readDungeonJobs?.());
  const readOperations = getContext<(() => RelatedMercenaryOperations) | undefined>(RELATED_MERCENARY_OPERATIONS);
  const operations = $derived(readOperations?.());

  // svelte-ignore state_referenced_locally
  const { agents, names, words, health, station } = store;
  const title = "UI/Opportunities/RelatedOpportunities";
  const empty = "UI/Opportunities/NoOpportunitiesFound";
  const previous = "UI/Commands/Previous";
  const next = "UI/Commands/Next";
  const label = (key: string, fallback: string) => plainText($words.templates[key] ?? "") || fallback;
  const canReadMissions = $derived(($health.jobBoardMode ?? "full") === "full");
  const missions = $derived(canReadMissions && $agents.journal
    ? [...$agents.journal.active, ...$agents.journal.offered].filter(isMissionInBrowse)
    : []);
  const tags = new Map<number, Promise<readonly string[]>>();
  let missionCandidates = $state.raw<{ mission: JournalMission; tags: readonly string[] }[]>([]);
  let fallbackGoals = $state.raw<readonly DailyGoal[]>([]);
  let fallbackTags = $state.raw<ReadonlyMap<string, readonly string[]> | null>(null);
  const canMatchDaily = $derived([...profile.keys()].some(id => id === DAILY_GOAL_FEATURE || id.startsWith("career_path_") || id.startsWith("activity_")));
  $effect(() => {
    if (daily !== undefined || !canMatchDaily || !$station.online) return;
    let current = true, read = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const request = ++read;
      const goals = await flow.dailyGoals().catch(() => null);
      if (current && request === read && goals) fallbackGoals = goals;
    };
    void refresh();
    void contributionMethodTags(flow).then(tags => { if (current) fallbackTags = tags; });
    const notices = flow.gatewayNotices;
    let seen = notices.get()?.n;
    const stop = notices.subscribe(notice => {
      if (!notice || notice.n === seen) return;
      seen = notice.n;
      if (!DAILY_GOAL_NOTICES.has(notice.typeName)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 50);
    });
    return () => { current = false; clearTimeout(timer); stop(); };
  });
  const dailyCandidates = $derived(daily ?? fallbackGoals.filter(goal => isDailyGoalInBrowse(goal, $station.cloneGrade))
    .map(goal => ({ goal, tags: dailyGoalTags(goal, fallbackTags) })));
  $effect(() => {
    flow.requestWords([title, empty, previous, next]);
    if (canReadMissions && !$agents.journal) void flow.loadJournal().catch(() => {});
  });

  $effect(() => {
    let current = true;
    const source = missions;
    void Promise.all(source.map(async mission => {
      if (mission.missionID === null) return { mission, tags: agentMissionContentTags(null) };
      const id = mission.missionID;
      const read = tags.get(id) ?? loadClientMission(id)
        .then(agentMissionContentTags, () => agentMissionContentTags(null));
      tags.set(id, read);
      return { mission, tags: await read };
    })).then(rows => {
      if (current) missionCandidates = rows;
    });
    return () => { current = false; };
  });

  const systemOf = (agentID: number | null) => agentID === null ? null : $agents.agentSolarSystems[agentID] ?? null;
  const origin = $derived(sourceSystemID === undefined ? systemOf(sourceAgentID) : sourceSystemID);
  const candidates = $derived([
    ...arcs.filter(isEpicArcInBrowse).map(arc => ({
      kind: "arc" as const, key: `epic_arcs:${arc.epicArcID}`, agentID: arc.activeAgentID, systemID: systemOf(arc.activeAgentID), arc, tags: ["feature_epic_arcs"],
    })),
    ...missionCandidates.map(({ mission, tags }) => ({
      kind: "mission" as const, key: `agent_missions:${mission.agentID}`, agentID: mission.agentID, systemID: systemOf(mission.agentID), mission, tags,
    })),
    ...dailyCandidates.map(({ goal, tags }) => ({
      kind: "daily" as const, key: dailyGoalJobKey(goal.goalID), agentID: null, systemID: null, goal, tags,
    })),
    ...(corporation?.entries ?? []).map(({ goal, tags, systemID }) => ({
      kind: "corporation" as const, key: `corporation_goals:${goal.goalID}`, agentID: null, systemID, goal, tags,
    })),
    ...(freelance?.entries ?? []).map(({ job, tags, systemID }) => ({
      kind: "freelance" as const, key: `freelance_projects:${job.project.projectID}`, agentID: null, systemID, job, tags,
    })),
    ...(operations?.entries ?? []).map(({ operation, name, tags }) => ({
      kind: "operation" as const, key: mercenaryOpportunityKey(operation.id), agentID: null, systemID: operation.solarSystemID, operation, name, tags,
    })),
    ...(dungeons?.jobs ?? []).map(job => ({
      kind: "dungeon" as const, key: dungeonOpportunityKey(job), agentID: null, systemID: job.solarSystemID, job, tags: dungeonJobTags(job),
    })),
  ].filter(row => row.tags.some(tag => profile.has(tag))));
  $effect(() => {
    for (const { agentID } of [...candidates, { agentID: sourceAgentID }]) {
      if (agentID !== null) flow.requestAgentSolarSystem(agentID);
    }
    const systems = candidates.map(row => row.systemID).filter((id): id is number => id !== null);
    if (origin !== null) flow.requestAutopilotJumps(origin, systems);
  });

  const jumpsFromSource = (destination: number | null): number | null => {
    if (origin === null || destination === null) return null;
    if (origin === destination) return 0;
    return $names.autopilotJumps[`${origin}:${destination}`] ?? Infinity;
  };
  const rows = $derived(candidates.map(row => ({ ...row, score: relevanceScore(profile, row.tags, tagType, jumpsFromSource(row.systemID)) }))
    .filter(row => row.score > 0).sort((a, b) => b.score - a.score)
    .slice(0, 11).filter(row => row.key !== sourceKey));

  const cardWidth = 250, gap = 8;
  let track = $state<HTMLDivElement>();
  let width = $state(0), offset = $state(0);
  const overflow = $derived(rows.length * Math.min(cardWidth, width) + Math.max(0, rows.length - 1) * gap - width);
  function move(direction: number): void {
    track?.scrollBy({ left: direction * (Math.min(cardWidth, width) + gap), behavior: "smooth" });
  }
</script>

<section class="ep-related" aria-label={label(title, "Related Opportunities")}>
  <header>
    <h3>{label(title, "Related Opportunities")}</h3>
    {#if width && overflow > 1}
      <div class="ep-navigation">
        <button type="button" aria-label={label(previous, "Previous")} disabled={offset <= 1} onclick={() => move(-1)}>‹</button>
        <button type="button" aria-label={label(next, "Next")} disabled={offset >= overflow - 1} onclick={() => move(1)}>›</button>
      </div>
    {/if}
  </header>
  {#if rows.length}
    <div class="ep-related-track" style:--related-width={`${cardWidth}px`} style:gap={`${gap}px`}
      bind:this={track} bind:clientWidth={width} onscroll={event => offset = event.currentTarget.scrollLeft}>
      {#each rows as row (row.key)}
        <div class="ep-related-card" data-opportunity={row.key}>
          {#if row.kind === "arc"}
            {@const related = row.arc}
            <EpicArcCard {store} {flow} arc={related} {featureTag} {onViewMission} {onTalk} {onShowSystem} {onShowMapBrowser}
              onOpen={separate => onOpenArc(related.epicArcID, separate)} />
          {:else if row.kind === "mission" && row.agentID !== null}
            {@const agentID = row.agentID}
            <MissionJobCard {store} {flow} mission={row.mission} onOpen={separate => onViewMission(agentID, separate)} />
          {:else if row.kind === "daily"}
            {@const goal = row.goal}
            <DailyGoalCard {store} {flow} {goal} onOpen={separate => openDailyGoalJob(goal.goalID, separate)}
              onClaim={onClaimDaily ? () => onClaimDaily(goal.goalID) : undefined} />
          {:else if row.kind === "corporation" && corporation}
            {@const open = corporation.open}
            <CorporationGoalCard {store} {flow} goal={row.goal} methods={corporation.methods} onOpen={separate => open(row.goal.goalID, separate)} />
          {:else if row.kind === "freelance" && freelance}
            {@const open = freelance.open}
            <FreelanceJobCard {store} job={row.job} onOpen={separate => open(row.job, separate)} />
          {:else if row.kind === "operation" && operations}
            {@const open = operations.open}
            <MercenaryOperationCard {store} {flow} {onShowSystem} {onShowMapBrowser} operation={row.operation} name={row.name} onOpen={separate => open(row.operation.id, separate)} />
          {:else if row.kind === "dungeon" && dungeons}
            {@const open = dungeons.open}
            <DungeonCard {store} {flow} {onShowSystem} {onShowMapBrowser} job={row.job} onOpen={separate => open(row.job, separate)} />
          {/if}
        </div>
      {/each}
    </div>
  {:else}
    <p>{label(empty, "No Opportunities Found")}</p>
  {/if}
</section>

<style>
  .ep-related { margin-top: 12px; min-width: 0; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 28px; margin-bottom: 8px; }
  h3, p { margin: 0; }
  h3 { font-size: 15px; }
  p { opacity: .7; }
  .ep-navigation { display: flex; gap: 4px; }
  .ep-navigation button { width: 28px; }
  .ep-related-track { display: flex; overflow-x: auto; scrollbar-width: none; }
  .ep-related-card { flex: 0 0 min(var(--related-width), 100%); min-width: 0; }
</style>

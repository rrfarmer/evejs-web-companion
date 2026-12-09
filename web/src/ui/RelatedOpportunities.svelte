<script lang="ts">
  import type { AppFlow, DailyGoal, EpicArcsRead } from "../app/flow.ts";
  import { loadClientMission } from "../app/api.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { isEpicArcInBrowse, type EpicArcView } from "../bridge/epicArcs.ts";
  import { agentMissionContentTags, isMissionInBrowse, relevanceScore } from "../bridge/jobBoardTags.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { JournalMission } from "../store/types.ts";
  import DailyGoalCard from "./DailyGoalCard.svelte";
  import { contributionMethodTags, DAILY_GOAL_FEATURE, DAILY_GOAL_NOTICES, dailyGoalJobKey, dailyGoalTags, isDailyGoalInBrowse, type RelatedDailyGoal } from "./dailyGoalOpportunities.ts";
  import EpicArcCard from "./EpicArcCard.svelte";
  import { openDailyGoalJob } from "./jobBoardRequests.ts";
  import MissionJobCard from "./MissionJobCard.svelte";

  let { store, flow, sourceKey, sourceAgentID, profile, tagType, arcs, featureTag, daily, onClaimDaily, onOpenArc, onViewMission, onTalk, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; sourceKey: string; sourceAgentID: number | null;
    profile: ReadonlyMap<string, number>; tagType: (id: string) => string | null;
    arcs: readonly EpicArcView[]; featureTag: EpicArcsRead["featureTag"];
    daily?: readonly RelatedDailyGoal[]; onClaimDaily?: (goalID: string) => Promise<void>;
    onOpenArc: (arcID: number, separate: boolean) => void; onViewMission: (agentID: number, separate: boolean) => void;
    onTalk: (agentID: number) => Promise<void>; onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();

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
  const origin = $derived(systemOf(sourceAgentID));
  const candidates = $derived([
    ...arcs.filter(isEpicArcInBrowse).map(arc => ({ key: `epic_arcs:${arc.epicArcID}`, agentID: arc.activeAgentID, arc, mission: null, goal: null, tags: ["feature_epic_arcs"] })),
    ...missionCandidates.map(({ mission, tags }) => ({ key: `agent_missions:${mission.agentID}`, agentID: mission.agentID, arc: null, mission, goal: null, tags })),
    ...dailyCandidates.map(({ goal, tags }) => ({ key: dailyGoalJobKey(goal.goalID), agentID: null, arc: null, mission: null, goal, tags })),
  ].filter(row => row.tags.some(tag => profile.has(tag))));
  $effect(() => {
    for (const { agentID } of [...candidates, { agentID: sourceAgentID }]) {
      if (agentID !== null) flow.requestAgentSolarSystem(agentID);
    }
    const systems = candidates.map(row => systemOf(row.agentID)).filter((id): id is number => id !== null);
    if (origin !== null) flow.requestAutopilotJumps(origin, systems);
  });

  const jumpsFromSource = (agentID: number | null): number | null => {
    const destination = systemOf(agentID);
    if (origin === null || destination === null) return null;
    if (origin === destination) return 0;
    return $names.autopilotJumps[`${origin}:${destination}`] ?? Infinity;
  };
  const rows = $derived(candidates.map(row => ({ ...row, score: relevanceScore(profile, row.tags, tagType, jumpsFromSource(row.agentID)) }))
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
          {#if row.arc}
            {@const related = row.arc}
            <EpicArcCard {store} {flow} arc={related} {featureTag} {onViewMission} {onTalk} {onShowSystem} {onShowMapBrowser}
              onOpen={separate => onOpenArc(related.epicArcID, separate)} />
          {:else if row.mission && row.agentID !== null}
            {@const agentID = row.agentID}
            <MissionJobCard {store} {flow} mission={row.mission} onOpen={separate => onViewMission(agentID, separate)} />
          {:else if row.goal}
            {@const goal = row.goal}
            <DailyGoalCard {store} {flow} {goal} onOpen={separate => openDailyGoalJob(goal.goalID, separate)}
              onClaim={onClaimDaily ? () => onClaimDaily(goal.goalID) : undefined} />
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

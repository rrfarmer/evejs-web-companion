<script lang="ts">
  import type { AppFlow, EpicArcsRead } from "../app/flow.ts";
  import { loadClientMission } from "../app/api.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { isEpicArcInBrowse, type EpicArcView } from "../bridge/epicArcs.ts";
  import { agentMissionContentTags, isMissionInBrowse, jumpScore } from "../bridge/jobBoardTags.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import EpicArcCard from "./EpicArcCard.svelte";
  import MissionJobCard from "./MissionJobCard.svelte";

  let { store, flow, arc, arcs, featureTag, onOpenArc, onViewMission, onTalk, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; arc: EpicArcView; arcs: readonly EpicArcView[]; featureTag: EpicArcsRead["featureTag"];
    onOpenArc: (arcID: number, separate: boolean) => void; onViewMission: (agentID: number, separate: boolean) => void;
    onTalk: (agentID: number) => Promise<void>; onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const { agents, names, words, health } = store;
  const title = "UI/Opportunities/RelatedOpportunities";
  const empty = "UI/Opportunities/NoOpportunitiesFound";
  const previous = "UI/Commands/Previous";
  const next = "UI/Commands/Next";
  const label = (key: string, fallback: string) => plainText($words.templates[key] ?? "") || fallback;
  const canReadMissions = $derived(($health.jobBoardMode ?? "full") === "full");
  const missions = $derived(canReadMissions && $agents.journal
    ? [...$agents.journal.active, ...$agents.journal.offered].filter(isMissionInBrowse)
    : []);
  const tags = new Map<number, Promise<boolean>>();
  let relatedMissions = $state<typeof missions>([]);
  $effect(() => {
    flow.requestWords([title, empty, previous, next]);
    if (canReadMissions && !$agents.journal) void flow.loadJournal().catch(() => {});
  });

  $effect(() => {
    let current = true;
    const source = missions;
    void Promise.all(source.map(async mission => {
      if (mission.missionID === null) return false;
      const id = mission.missionID;
      const matches = tags.get(id) ?? loadClientMission(id)
        .then(record => agentMissionContentTags(record).includes("feature_epic_arcs"), () => false);
      tags.set(id, matches);
      return matches;
    })).then(matches => {
      if (current) relatedMissions = source.filter((_, index) => matches[index]);
    });
    return () => { current = false; };
  });

  const systemOf = (agentID: number | null) => agentID === null ? null : $agents.agentSolarSystems[agentID] ?? null;
  const origin = $derived(systemOf(arc.activeAgentID));
  const candidates = $derived([
    ...arcs.filter(isEpicArcInBrowse).map(related => ({ key: `epic_arcs:${related.epicArcID}`, agentID: related.activeAgentID, arc: related, mission: null })),
    ...relatedMissions.map(mission => ({ key: `agent_missions:${mission.agentID}`, agentID: mission.agentID, arc: null, mission })),
  ]);
  $effect(() => {
    for (const { agentID } of [ ...candidates, { agentID: arc.activeAgentID } ]) {
      if (agentID !== null) flow.requestAgentSolarSystem(agentID);
    }
    const systems = candidates.map(row => systemOf(row.agentID)).filter((id): id is number => id !== null);
    if (origin !== null) flow.requestAutopilotJumps(origin, systems);
  });

  // EpicArcJob has only the epic-arcs feature tag. All matching candidates have the same
  // tag score, so RelatedJobCardSection orders them by the arc's jump score.
  const rank = (agentID: number | null) => {
    const destination = systemOf(agentID);
    if (origin === null || destination === null || origin === destination) return jumpScore(0);
    const jumps = $names.autopilotJumps[`${origin}:${destination}`];
    return jumps === undefined ? 0 : jumpScore(jumps);
  };
  const rows = $derived(candidates.map(row => ({ ...row, score: rank(row.agentID) }))
    .sort((a, b) => b.score - a.score).slice(0, 11).filter(row => row.arc?.epicArcID !== arc.epicArcID));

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

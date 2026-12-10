<script lang="ts">
  import type { AppFlow, DungeonJob } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { formatTemplate, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
  import { dungeonJobID, dungeonTravelAction, dungeonTravelProgress, isCurrentDungeonSite } from "../bridge/dungeonJobs.ts";
  import type { ShipRestrictions } from "../bridge/dungeonTracking.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { resolvedName } from "../store/names.ts";
  import { openDungeonJob } from "./jobBoardRequests.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import DungeonContextMenu from "./DungeonContextMenu.svelte";
  import DungeonTrackButton from "./DungeonTrackButton.svelte";
  import { isObjectiveDungeonJob } from "./dungeonOpportunities.ts";
  import DungeonObjectives from "./DungeonObjectives.svelte";

  let { store, flow, job, expanded = true, visible = true, onToggle, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; job: DungeonJob; expanded?: boolean; visible?: boolean; onToggle?: () => void;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const space = store.space;
  // svelte-ignore state_referenced_locally
  const waypoints = flow.waypoints;
  // svelte-ignore state_referenced_locally
  const warpDistance = flow.warpDistance;
  // svelte-ignore state_referenced_locally
  const activeDungeon = flow.activeDungeon;
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  const local = $derived(here === job.solarSystemID);
  const docked = $derived($flight.status?.docked ?? !!$station.online?.stationID);
  const warping = $derived(($space.snapshot?.ship?.mode ?? $flight.status?.shipMode) === "WARP");
  const onCurrentSite = $derived(isCurrentDungeonSite(job, here, $activeDungeon));
  const inside = $derived(!warping && onCurrentSite);
  const objectiveWarp = $derived(warping && onCurrentSite && job.data?.objectiveEntryRules?.some(rule => rule.duringWarp === true));
  const destination = $derived($waypoints.at(-1) === job.solarSystemID);
  const nameID = $derived(("nameID" in job ? job.nameID : null) ?? job.data?.nameID);
  const targetID = $derived("targetID" in job ? job.targetID : null);
  const systemName = $derived(resolvedName($names.resolved, "system", job.solarSystemID, ""));
  const security = $derived($names.systemSecurity?.[job.solarSystemID] ?? null);
  const action = $derived(dungeonTravelAction({ local, inside, docked, destinationSet: destination, jumps: job.jumps,
    targetID, canWarpByInstance: job.kind === "escalation" }));
  const actionLabels = { destination: "UI/Inflight/SetDestination", jump: "UI/Inflight/Jump",
    undock: "UI/Neocom/UndockBtn", warp: "UI/Objectives/Titles/WarpToSite" };
  const travelTitle = $derived(job.kind === "escalation" ? "UI/Objectives/Titles/TravelToLocation" : "UI/Objectives/Titles/TravelToSite");
  const restrictionTitle = "UI/Objectives/Titles/ShipRestrictions";
  const jumpCount = "UI/Common/numberOfJumps";
  let busy = $state(false);
  let error = $state<string | null>(null);
  let restrictions = $state<ShipRestrictions | null>(null);
  let maximumJumps = $state(0);
  const progress = $derived(dungeonTravelProgress(job.jumps, destination, maximumJumps));
  const shipTypeID = $derived($flight.status?.shipTypeID ?? $space.snapshot?.ship?.typeID ?? null);
  const restricted = $derived(restrictions !== null && (shipTypeID === null || !restrictions.allowed.some((entry) => entry.typeID === shipTypeID)));
  const word = (label: string, args: TemplateArguments = {}) => plainText(formatTemplate($words.templates[label] ?? "", args, {
    nameOf: (kind, id) => resolvedName($names.resolved, kind, id, ""),
  }));
  const title = $derived((local && targetID ? `[${targetID}] ` : "") + (nameID ? word(`#${nameID}`) : word("UI/Common/Unknown")));
  const feature = $derived(job.data?.contentTags.find((tag) => tag.type === "feature") ?? null);
  $effect(() => {
    flow.requestWords(["UI/Generic/CurrentLocation", "UI/Opportunities/ViewOpportunity", "UI/Common/Unknown",
      "UI/Inflight/Warping", "UI/Generic/NoGateToGateRouteShort", travelTitle, restrictionTitle, jumpCount,
      ...Object.values(actionLabels), ...(nameID ? [`#${nameID}`] : [])]);
    flow.requestSystemSecurity([job.solarSystemID]);
  });
  $effect(() => {
    const dungeonID = job.dungeonID;
    restrictions = null;
    if (!expanded) return;
    let current = true;
    void flow.readDungeonShipRestrictions(dungeonID).then((data) => { if (current) restrictions = data; }, () => {});
    return () => { current = false; };
  });
  $effect(() => {
    const jumps = job.jumps;
    if (!destination) maximumJumps = 0;
    else if (jumps !== null && jumps > maximumJumps) maximumJumps = jumps;
  });
  async function travel(): Promise<void> {
    if (busy || action === null) return;
    busy = true;
    error = null;
    try {
      if (action === "destination") await flow.setDestination(job.solarSystemID);
      else if (action === "jump") await flow.jumpAlongWaypoints(job.solarSystemID);
      else if (action === "undock") await flow.undock();
      else if (job.kind === "escalation") await flow.warpToExpedition(job.instanceID, job.solarSystemID);
      else if (targetID) await flow.warpToProbeResult(targetID, $warpDistance || 0);
    } catch (cause) {
      error = panelErrorWords(cause);
    } finally { busy = false; }
  }
</script>

<article class="dungeon-opportunity" data-dungeon-job={dungeonJobID(job)} hidden={!visible}>
  {#if onToggle}
    <DungeonContextMenu {store} {flow} {job} {onShowSystem} {onShowMapBrowser} onOpen={separate => openDungeonJob(job, "active", separate)}>
      {#snippet children(menu)}
    <header role="group" oncontextmenu={menu.open}>
      <button type="button" class="view" title={word("UI/Opportunities/ViewOpportunity")} aria-label={word("UI/Opportunities/ViewOpportunity")}
        onclick={() => openDungeonJob(job)}>
        <img alt="" src={clientTexture(feature?.icon ?? "res:/UI/Texture/eveicon/system_icons/visibility_16px.png")} />
      </button>
      <button type="button" class="opportunity-title" aria-expanded={expanded} aria-haspopup="menu" onclick={onToggle} onkeydown={menu.key}>{title}</button>
    </header>
      {/snippet}
    </DungeonContextMenu>
  {/if}
  <div class="actions">
    <DungeonTrackButton {store} {flow} {job} />
    {#if !onToggle && action}
      <button type="button" disabled={busy || warping} onclick={() => void travel()}>{word(warping ? "UI/Inflight/Warping" : actionLabels[action])}</button>
    {/if}
  </div>
  {#if (inside || objectiveWarp) && onToggle && (isObjectiveDungeonJob(job) || job.kind === "escalation" && job.data?.objectiveChainID)}
    <div hidden={!expanded}><DungeonObjectives {store} {flow} {job} /></div>
  {:else if expanded && inside && onToggle}
    <p>{word("UI/Generic/CurrentLocation")}</p>
  {/if}
  {#if expanded}
    {#if !inside && !objectiveWarp && (onToggle || restricted)}
      <div class="objective">
        {#if onToggle}<strong>{word(travelTitle)}</strong>{/if}
        {#if restricted}
          <button class="restriction" type="button" onclick={() => flow.openShipRestrictions(job.dungeonID)}>{word(restrictionTitle)}</button>
        {/if}
        {#if onToggle && (!local || job.kind === "escalation" && docked)}
          <div class="location">
            <span>{#if security !== null}<b style:color={securityStatusColor(security)}>{shownSecurity(security).toFixed(1)}</b>{" "}{/if}{systemName}</span>
            {#if !local}<span>{job.jumps === null ? word("UI/Generic/NoGateToGateRouteShort") : word(jumpCount, { numJumps: job.jumps })}</span>{/if}
          </div>
          {#if !local && job.jumps !== null}<progress value={progress} max="1" aria-label={word(travelTitle)}></progress>{/if}
        {/if}
        {#if onToggle && action}
          <button type="button" disabled={busy || warping} onclick={() => void travel()}>{word(warping ? "UI/Inflight/Warping" : actionLabels[action])}</button>
        {/if}
      </div>
    {/if}
    {#if error}<p role="status">{error}</p>{/if}
  {/if}
</article>

<style>
  .dungeon-opportunity { margin: 6px 0; }
  header { display: flex; gap: 4px; }
  .view { flex: none; padding: 4px; }
  .view img { display: block; width: 16px; height: 16px; }
  .opportunity-title { flex: 1; font-size: 12px; font-weight: 600; text-align: left; padding: 4px 6px; }
  .actions { display: flex; gap: 5px; flex-wrap: wrap; }
  .objective { display: grid; gap: 4px; margin-top: 4px; padding: 8px; background: rgb(0 0 0 / 0.25); font-size: 12px; }
  .location { display: flex; justify-content: space-between; gap: 4px; }
  progress { width: 100%; height: 5px; accent-color: var(--theme-focus, #58a6dc); }
  .restriction { color: #f39082; justify-self: start; }
  p { margin: 3px 0 5px; opacity: 0.8; font-size: 12px; }
</style>

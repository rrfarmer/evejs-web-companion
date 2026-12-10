<script lang="ts">
  // jobboard features/dungeons/page.DungeonPage (a JobPage): Back; the header (career and content tags, the dungeon's name,
  // the subtitle, the solar system); UI/Common/Description (the dungeon's description); UI/Dungeons/
  // GameplayDescriptionHeader, the operational intel: the gameplay description, then the parameters - the difficulty
  // (UI/Agency/ContentDifficulty: UI/Agency/LevelX, its hint ContentDifficultyTooltip) and the roaming enemies
  // (UI/Agency/RoamingEnemies: the faction where it is one and not factionUnknown, its hint RoamingEnemiesTooltip), the
  // resources (UI/Agency/OreTypesInBelt: the ore or ice types, in the set's order; the types' icons not here);
  // then the archetype's section. Homefront and war jobs use the travel objective chain and tracking controls.
  import type { Snippet } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, DungeonJob } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import OpportunityLocationControl from "./OpportunityLocationControl.svelte";
  import OpportunityShareButton from "./OpportunityShareButton.svelte";
  import OpportunitySiteHeader from "./OpportunitySiteHeader.svelte";
  import { dungeonJobTags, dungeonLinkTitle, dungeonOpportunityKey } from "./dungeonOpportunities.ts";
  import DungeonContextMenu from "./DungeonContextMenu.svelte";
  import DungeonOpportunity from "./DungeonOpportunity.svelte";
  import ExpeditionTimeRemaining from "./ExpeditionTimeRemaining.svelte";
  import LabelText from "./LabelText.svelte";
  import { linkFollowerOf } from "./linkFollowers.ts";
  import { openAgencyGroup } from "./agencyRequests.ts";

  // contentGroupConst.contentGroupHomefrontSites and contentGroupSignatures.
  const AGENCY_GROUPS = { homefront: 78, signature: 39, combat: 38 } as const;
  let { store, flow, job, onBack, related, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; job: DungeonJob; onBack?: () => void; related?: Snippet;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  const station = $derived(store.station);
  const d = $derived(job.data);
  const nameID = $derived(("nameID" in job ? job.nameID : null) ?? d?.nameID);
  const transmission = $derived(job.kind === "escalation" ? job.transmissionID : null);
  const briefingID = $props.id();
  const briefingLimit = 100;
  const briefingTitle = $derived(word("UI/Common/Expeditions") || "Expeditions");
  const briefingKey = $derived(transmission === null ? null : `${job.instanceID}:${transmission}`);
  let briefingBody: HTMLDivElement | undefined = $state();
  let briefingExpanded = $state(false);
  let briefingOverflows = $state(false);
  $effect(() => {
    if (briefingKey !== null) briefingExpanded = false;
  });
  $effect(() => {
    const body = briefingBody;
    if (!body) return;
    const measure = () => { briefingOverflows = body.getBoundingClientRect().height > briefingLimit; };
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    measure();
    return () => observer.disconnect();
  });
  function revealBriefingLink(event: FocusEvent) {
    if (briefingExpanded || !briefingOverflows || !briefingBody || !(event.target instanceof HTMLElement)) return;
    if (event.target.getBoundingClientRect().bottom > briefingBody.getBoundingClientRect().top + briefingLimit) briefingExpanded = true;
  }
  const shareable = $derived(job.kind !== "signature" && job.kind !== "escalation");
  const A = "UI/Agency/";
  $effect(() => {
    flow.requestWords(["UI/Commands/Back", "UI/Opportunities/OpenAgency", "UI/Common/Description", "UI/Common/Expeditions", "UI/Dungeons/GameplayDescriptionHeader", A + "ContentDifficulty", A + "ContentDifficultyTooltip", A + "LevelX", A + "RoamingEnemies", A + "RoamingEnemiesTooltip", A + "OreTypesInBelt", A + "OreTypesInBeltTooltip",
      ...(transmission === null ? [] : ["UI/Common/Expand", "UI/Common/Collapse"]),
      ...[nameID, transmission, d?.descriptionID, d?.gameplayDescriptionID, d?.archetypeTitleID, d?.archetypeDescriptionID].filter((x): x is number => typeof x === "number").map((x) => `#${x}`)]);
  });
  const word = (label: string, values: Record<string, unknown> = {}) => plainText(formatTemplate($words.templates[label] ?? "", values as never, { nameOf: (k, id) => resolvedName($names.resolved, k, id, "") }));
  // appConst.factionUnknown.
  const enemy = $derived(d?.factionID && d.factionID !== 500021 ? d.factionID : null);
  const faction = $derived(d?.factionID ? resolvedName($names.resolved, "owner", d.factionID, "") : "");
  // DungeonJob.resources: the ore anomaly's ore types, the ice belt's ice types; none for a combat anomaly.
  const resources = $derived(job.kind === "ore" ? d?.oreTypes ?? [] : job.kind === "ice" ? d?.iceTypes ?? [] : []);
  const subtitle = $derived(job.kind !== "combat" && job.kind !== "escalation" ? "" : d?.difficulty ? (faction ? `${faction} - ${word(A + "LevelX", { level: d.difficulty })}` : word(A + "LevelX", { level: d.difficulty })) : faction);
  const agencyGroup = $derived(job.kind === "homefront" || job.kind === "signature" || job.kind === "combat" ? AGENCY_GROUPS[job.kind] : null);
  const shareTitle = $derived(dungeonLinkTitle(job, nameID ? word(`#${nameID}`) : "", $station.online?.solarSystemID));
  const agencyLabel = $derived(word("UI/Opportunities/OpenAgency") || "Open The Agency");
</script>

<div class="dp">
  {#if onBack || agencyGroup !== null || shareable}<div class="dp-top">
    {#if onBack}<button class="dp-ghost" onclick={onBack}>{word("UI/Commands/Back") || "Back"}</button>{/if}
    <div class="dp-actions">
      {#if shareable}<OpportunityShareButton {store} {flow} jobKey={dungeonOpportunityKey(job)} title={shareTitle} />{/if}
    {#if agencyGroup !== null}
      <button class="dp-ghost dp-agency" type="button" title={agencyLabel} aria-label={agencyLabel} onclick={() => { if (agencyGroup !== null) openAgencyGroup(agencyGroup); }}>
        <img alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/open_window_16px.png")} />
      </button>
    {/if}
    </div>
  </div>{/if}
  <DungeonContextMenu {store} {flow} {job} {onShowSystem} {onShowMapBrowser}>
    {#snippet children(menu)}
  <header class="dp-head" role="group" oncontextmenu={menu.open}>
    <OpportunitySiteHeader {store} {flow} tags={dungeonJobTags(job)}>
      {#if job.kind === "homefront" && job.targetID}<span class="dp-caption">{job.targetID}</span>{/if}
      {#if job.solarSystemID > 0}
        <OpportunityLocationControl {store} {flow} systemID={job.solarSystemID} class="dp-system" {onShowSystem} {onShowMapBrowser} />
      {/if}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (context menu on the title) -->
      <h2 tabindex="0" onkeydown={menu.key}>{nameID ? word(`#${nameID}`) : ""}</h2>
      <span class="dp-caption">{subtitle}</span>
    </OpportunitySiteHeader>
  </header>
    {/snippet}
  </DungeonContextMenu>
  <DungeonOpportunity {store} {flow} {job} />
  {#if job.kind === "escalation"}<ExpeditionTimeRemaining {store} {flow} expiryTime={job.expiryTime} />{/if}
  {#if transmission !== null}
    <section data-expedition-transmission={transmission}>
      <h3>{briefingTitle}</h3>
      <div class="dp-briefing-viewport" id={briefingID} style:max-height={briefingExpanded ? undefined : briefingLimit + "px"}>
        <div class="dp-briefing-body" bind:this={briefingBody} onfocusin={revealBriefingLink}>
          <LabelText markup={$words.templates[`#${transmission}`] ?? ""}
            followerOf={(url, text) => linkFollowerOf(url, flow, null, word, text)} />
        </div>
      </div>
      {#if briefingOverflows}
        <button class="dp-briefing-toggle" type="button" aria-controls={briefingID} aria-expanded={briefingExpanded}
          aria-label={(briefingExpanded ? word("UI/Common/Collapse") || "Collapse" : word("UI/Common/Expand") || "Expand") + " " + briefingTitle}
          onclick={() => { briefingExpanded = !briefingExpanded; }}>
          <img width="16" height="16" alt="" src={clientTexture(`res:/UI/Texture/eveicon/system_icons/chevron_${briefingExpanded ? "up" : "down"}_double_16px.png`)} />
        </button>
      {/if}
    </section>
  {/if}
  {#if d?.descriptionID}<section><h3>{word("UI/Common/Description")}</h3><p>{word(`#${d.descriptionID}`)}</p></section>{/if}
  {#if d?.gameplayDescriptionID || d?.difficulty || enemy || resources.length}
    <section><h3>{word("UI/Dungeons/GameplayDescriptionHeader")}</h3>
      {#if d?.gameplayDescriptionID}<p>{word(`#${d.gameplayDescriptionID}`)}</p>{/if}
      <div class="dp-params">
        {#if d?.difficulty}<div title={word(A + "ContentDifficultyTooltip")}><small>{word(A + "ContentDifficulty")}</small><b>{word(A + "LevelX", { level: d.difficulty })}</b></div>{/if}
        {#if enemy}<div title={word(A + "RoamingEnemiesTooltip")}><small>{word(A + "RoamingEnemies")}</small><b>{faction}</b></div>{/if}
      </div>
      {#if resources.length}<div class="dp-res" title={word(A + "OreTypesInBeltTooltip")}><small>{word(A + "OreTypesInBelt")}</small>
        <div>{#each resources as typeID (typeID)}<span>{resolvedName($names.resolved, "type", typeID, "")}</span>{/each}</div></div>{/if}
    </section>
  {/if}
  {#if d?.archetypeTitleID && d.archetypeDescriptionID}<section><h3>{word(`#${d.archetypeTitleID}`)}</h3><p>{word(`#${d.archetypeDescriptionID}`)}</p></section>{/if}
  {@render related?.()}
</div>

<style>
  .dp { display: flex; flex-direction: column; gap: 8px; }
  .dp-top { display: flex; align-items: center; justify-content: space-between; }
  .dp-actions { display: flex; gap: 4px; margin-left: auto; }
  .dp-agency { display: grid; place-items: center; padding: 2px; }
  .dp-agency img { width: 16px; height: 16px; }
  .dp-ghost { background: none; border: 1px solid rgba(255, 255, 255, 0.2); }
  .dp-head { padding: 16px; background: rgba(0, 0, 0, 0.5); display: flex; flex-direction: column; gap: 4px; }
  .dp-caption { opacity: 0.8; display: flex; align-items: center; gap: 4px; }
  .dp-head h2 { margin: 8px 0 0; font-size: 20px; }
  .dp h3 { margin: 12px 0 8px; font-size: 14px; }
  .dp-briefing-viewport { overflow: hidden; }
  .dp-briefing-toggle { display: flex; align-items: center; gap: 8px; width: 100%; height: 20px; margin-top: 4px; padding: 0; border: 0; background: none; color: inherit; opacity: .75; }
  .dp-briefing-toggle:hover, .dp-briefing-toggle:focus-visible { opacity: 1; }
  .dp-briefing-toggle::before, .dp-briefing-toggle::after { content: ""; flex: 1; border-top: 1px solid currentColor; opacity: .4; }
  .dp-params { display: flex; gap: 24px; margin-top: 12px; }
  .dp-params div { display: flex; flex-direction: column; }
  .dp-params small, .dp-res small { opacity: 0.65; }
  .dp-res { margin-top: 12px; display: flex; flex-direction: column; gap: 4px; }
  .dp-res div { display: flex; flex-wrap: wrap; gap: 4px 8px; }
  .dp-res span { padding: 2px 6px; background: rgba(255, 255, 255, 0.05); }
</style>

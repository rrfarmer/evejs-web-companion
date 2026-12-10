<script lang="ts">
  // jobboard features/dungeons/card.DungeonCard (a JobCard): at the top the feature's tag (the first feature-type tag of
  // GetDungeonContentTags: its eveicon and title) and, at the right, the state's icon (get_state_info: UI/Generic/
  // CurrentLocation in CRYO_BLUE while the pilot is in it; the left line in its colour, else THEME_FOCUS); the solar
  // system (SolarSystemChip: security, name, the jumps); the title (the dungeon's name, two lines); at the bottom the
  // subtitle - CombatAnomalyJob.subtitle: the faction's name and UI/Agency/LevelX of the difficulty, "-" between.
  // Its click opens the dungeon's page.
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, DungeonJob } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { OPPORTUNITY_LINK_LABEL } from "../bridge/opportunityLink.ts";
  import { dungeonLinkTitle, dungeonOpportunityKey } from "./dungeonOpportunities.ts";
  import { dragOpportunityLink } from "./opportunityLinkDrag.ts";
  import { resolvedName } from "../store/names.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import DungeonContextMenu from "./DungeonContextMenu.svelte";
  import DungeonTrackButton from "./DungeonTrackButton.svelte";
  import ExpeditionTimeRemaining from "./ExpeditionTimeRemaining.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";
  let { store, flow, job, onOpen, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; job: DungeonJob; onOpen: (separate: boolean) => void;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  const station = $derived(store.station);
  const feature = $derived(job.data?.contentTags.find((t) => t.type === "feature") ?? null);
  const nameID = $derived(("nameID" in job ? job.nameID : null) ?? job.data?.nameID ?? null);
  $effect(() => {
    flow.requestWords([OPPORTUNITY_LINK_LABEL, "UI/Agency/LevelX", "UI/Generic/CurrentLocation", ...[nameID, feature?.title ?? null].filter((x): x is number => x !== null).map((x) => `#${x}`)]);
    flow.requestSystemSecurity([job.solarSystemID]);
  });
  const word = (label: string, values: Record<string, unknown> = {}) => plainText(formatTemplate($words.templates[label] ?? "", values as never, { nameOf: (k, id) => resolvedName($names.resolved, k, id, "") }));
  // CombatAnomalyJob's subtitle; the ore anomalies' and ice belts' jobs have none (BaseJob.subtitle '').
  const subtitle = $derived.by(() => {
    if (job.kind !== "combat" && job.kind !== "escalation") return "";
    const faction = job.data?.factionID ? resolvedName($names.resolved, "owner", job.data.factionID, "") : "";
    const level = job.data?.difficulty ? word("UI/Agency/LevelX", { level: job.data.difficulty }) : "";
    return level ? (faction ? `${faction} - ${level}` : level) : faction;
  });
  const title = $derived(nameID ? word(`#${nameID}`) : "");
  const shareable = $derived(job.kind !== "signature" && job.kind !== "escalation" && !!title);
  const security = $derived($names.systemSecurity?.[job.solarSystemID] ?? null);
</script>

<DungeonContextMenu {store} {flow} {job} {onOpen} {onShowSystem} {onShowMapBrowser}>
{#snippet children(menu)}
<div class="dj-card-wrap">
<div class="dj-card opportunity-list-entry opportunity-list-with-track" role="button" tabindex="0" data-dungeon-card={dungeonOpportunityKey(job)} style:border-left-color={job.active ? "#57b8d6" : "var(--theme-focus, #58a6dc)"} onclick={event => onOpen(event.shiftKey)}
  aria-haspopup="menu" oncontextmenu={menu.open}
  draggable={shareable} ondragstart={event => {
    if (!shareable) { event.preventDefault(); return; }
    dragOpportunityLink(event, dungeonOpportunityKey(job), dungeonLinkTitle(job, title, $station.online?.solarSystemID), $words.templates[OPPORTUNITY_LINK_LABEL]);
  }}
  onkeydown={(event) => {
    if (event.key !== "Enter" && event.key !== " ") { menu.key(event); return; }
    event.preventDefault();
    onOpen(event.shiftKey);
  }}>
  <div class="dj-top opportunity-list-contents">
    {#if feature?.icon}<img class="opportunity-list-icon" alt="" src={clientTexture(feature.icon)} />{/if}
    <span class="dj-dim opportunity-list-hide">{feature?.title ? word(`#${feature.title}`) : ""}</span>
    {#if job.active}
      <img class="dj-state opportunity-list-tail" title={word("UI/Generic/CurrentLocation")} alt={word("UI/Generic/CurrentLocation")}
        src={clientTexture("res:/UI/Texture/eveicon/system_icons/location_16px.png")} />
    {/if}
    {#if job.kind === "escalation"}<ExpeditionTimeRemaining {store} {flow} expiryTime={job.expiryTime} compact />{/if}
  </div>
  <div class="dj-system opportunity-list-location">{#if security !== null}<b style:color={securityStatusColor(security)}>{shownSecurity(security).toFixed(1)}</b>{/if} {resolvedName($names.resolved, "system", job.solarSystemID, "")}{#if job.jumps !== null && job.jumps > 0}<span class="dj-dim"> · {job.jumps} {job.jumps === 1 ? "jump" : "jumps"}</span>{/if}</div>
  <div class="dj-title opportunity-list-title">{title}</div>
  <div class="dj-bottom opportunity-list-detail">{subtitle}</div>
</div>
  <div class="dj-track opportunity-list-track"><DungeonTrackButton {store} {flow} {job} compact /></div>
</div>
{/snippet}
</DungeonContextMenu>

<style>
  .dj-card-wrap { position: relative; }
  .dj-track { position: absolute; bottom: 8px; right: 8px; }
  .dj-card-wrap:not(:hover):not(:focus-within) .dj-track :global(button:not(.tracked)) { opacity: 0; }
  .dj-card { position: relative; overflow: hidden; cursor: pointer; height: 150px; display: flex; flex-direction: column; padding: 12px; box-sizing: border-box; border-left: 2px solid; background: rgba(0, 0, 0, 0.6); border-radius: 0 8px 8px 0; }
  .dj-top { display: flex; align-items: center; gap: 6px; height: 20px; }
  .dj-top img { width: 16px; height: 16px; }
  .dj-dim { opacity: 0.7; font-size: 12px; }
  .dj-state { margin-left: auto; color: #57b8d6; }
  .dj-system { margin-top: 8px; font-size: 12px; }
  .dj-title { flex: 1; font-weight: bold; padding-top: 8px; overflow: hidden; }
  .dj-bottom { padding-right: 24px; font-size: 12px; opacity: 0.8; }
</style>

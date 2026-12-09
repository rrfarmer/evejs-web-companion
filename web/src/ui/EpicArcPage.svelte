<script lang="ts">
  // jobboard features/epic_arcs/page.EpicArcPage (a JobPage): Back; the header (the feature's tag, the arc's name, the
  // faction as the subtitle); the tag line in italics (FLAVORLINES_BY_EPICARCID); while started, the progress gauge
  // with "completed/total" and UI/Agents/MissionsCompleted; the faction's logo and name; the chapters
  // (EpicArcChapters). The call to action (get_cta_buttons):
  // UI/Chat/StartConversationAgent with the active agent (agents.OpenDialogueWindow: the conversation, in the Agents window), and while started UI/Opportunities/ViewActiveEpicArcMission
  // (the active mission's page, opened by onViewMission). The top button opens the Agency's Epic Arcs group.
  import { onDestroy } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, EpicArcsRead } from "../app/flow.ts";
  import { ARC_STARTED, EPIC_ARC_LOOKS, type EpicArcView } from "../bridge/epicArcs.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { labelEscaped } from "../bridge/labelMarkup.ts";
  import { epicArcLink, OPPORTUNITY_DRAG_HINT, OPPORTUNITY_LINK_LABEL } from "../bridge/opportunityLink.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { resolvedName } from "../store/names.ts";
  import ContactActionDialog from "./ContactActionDialog.svelte";
  import { ownerContactMenuEntries, ownerContactMenuWords, type ScopedContactAction } from "./contactAction.ts";
  import EpicArcContextMenu from "./EpicArcContextMenu.svelte";
  import EpicArcChapters from "./EpicArcChapters.svelte";
  import RelatedOpportunities from "./RelatedOpportunities.svelte";
  import OpportunitySystemChip from "./OpportunitySystemChip.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { openAgencyGroup } from "./agencyRequests.ts";
  import { openJobBoardBrowse } from "./jobBoardRequests.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { showInfo } from "./showInfo.ts";

  const EPIC_ARCS_GROUP = 33; // contentGroupConst.contentGroupEpicArcs
  const relatedProfile = new Map([["feature_epic_arcs", 15]]);
  const FACTION_TYPE = 30;
  const SHOW_INFO = "UI/Commands/ShowInfo";
  const SHOW_TYPE_INFO = "UI/Common/ShowTypeInfo";
  const FACTION_LABEL = "UI/Common/Faction";
  const COPY = "/Carbon/UI/Controls/Common/Copy";
  let { store, flow, arc, arcs, featureTag, onBack, onOpenArc, onViewMission, onTalk, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; arc: EpicArcView; arcs: readonly EpicArcView[]; featureTag: EpicArcsRead["featureTag"];
    onOpenArc: (arcID: number, separate: boolean) => void;
    onBack?: () => void; onViewMission: (agentID: number, separate: boolean) => void; onTalk: (agentID: number) => Promise<void>;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const agents = store.agents;
  const look = $derived(EPIC_ARC_LOOKS[arc.epicArcID] ?? null);
  const systemID = $derived(arc.activeAgentID ? $agents.agentSolarSystems[arc.activeAgentID] ?? null : null);
  $effect(() => {
    flow.requestWords(["UI/Commands/Back", "UI/Agents/MissionsCompleted", "UI/Chat/StartConversationAgent", "UI/Opportunities/ViewActiveEpicArcMission", "UI/Opportunities/OpenAgency", OPPORTUNITY_DRAG_HINT, OPPORTUNITY_LINK_LABEL, SHOW_INFO, SHOW_TYPE_INFO, FACTION_LABEL, COPY, ...ownerContactMenuWords, ...(look ? [look.tagLine] : []),
      ...[arc.nameID, featureTag?.title ?? null].filter((x): x is number => x !== null).map((x) => `#${x}`)]);
  });
  $effect(() => {
    if (arc.factionID) flow.requestNames([{ kind: "owner", id: arc.factionID }, { kind: "localizedFaction", id: arc.factionID }]);
  });
  const word = (label: string, values: Record<string, unknown> = {}) => plainText(formatTemplate($words.templates[label] ?? "", values as never, { nameOf: (k, id) => resolvedName($names.resolved, k, id, "") }));
  const agencyLabel = $derived(word("UI/Opportunities/OpenAgency") || "Open Agency");
  const title = $derived(arc.nameID ? word(`#${arc.nameID}`) : "");
  const dragHint = $derived(word(OPPORTUNITY_DRAG_HINT) || "Drag to share this opportunity");
  function dragArc(event: DragEvent): void {
    const link = epicArcLink(arc.epicArcID, title, $words.templates[OPPORTUNITY_LINK_LABEL]);
    startLinkDrag(event, link.url, link.text);
  }
  const factionLinkMenu = new ContextMenu();
  let contact = $state<ScopedContactAction | null>(null);
  const factionName = $derived(arc.factionID ? resolvedName($names.resolved, "owner", arc.factionID, "") : "");
  const localizedFaction = $derived(arc.factionID ? $names.resolved[`localizedFaction:${arc.factionID}`] : null);
  const factionDisplay = $derived(localizedFaction ? `${localizedFaction}*` : factionName);
  const factionGroup = $derived(`${word(FACTION_LABEL) || "Faction"}${localizedFaction ? "*" : ""}`);
  const factionHint = $derived(word(SHOW_TYPE_INFO, { groupName: factionGroup }) || word(SHOW_INFO) || "Show Info");
  const factionUrl = (id: number): string => `showinfo:${FACTION_TYPE}//${id}`;
  onDestroy(() => factionLinkMenu.close());
  function openFactionInfo(id: number, event?: MouseEvent): void {
    showInfo({ kind: "faction", factionID: id }, { shift: event?.shiftKey });
  }
  function openFactionMenu(event: MouseEvent | KeyboardEvent, id: number): void {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const bounds = target.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const markup = `<a href="${factionUrl(id)}">${labelEscaped(factionDisplay)}</a>`;
    const info = { path: SHOW_INFO, label: word(SHOW_INFO) || "Show Info", info: true, run: (click?: MouseEvent) => openFactionInfo(id, click) };
    const copy = { path: COPY, label: word(COPY) || "Copy", run: () => { void navigator.clipboard.writeText(markup).catch(() => {}); } };
    const update = factionLinkMenu.open(pointer ? event.clientX : bounds.left, pointer ? event.clientY : bounds.bottom, [info, copy]);
    void ownerContactMenuEntries(store, flow, id, factionDisplay, action => contact = action).then(entries => {
      if (target.isConnected && arc.factionID === id) update([info, ...entries, copy]);
    });
  }
  const ratio = $derived(arc.missions ? arc.missionsCompleted / arc.missions : 0);
</script>

<div class="ep">
  <div class="ep-top">
    {#if onBack}<button class="ep-ghost" onclick={onBack}>{word("UI/Commands/Back") || "Back"}</button>{/if}
    <div class="ep-actions">
      {#if title}
        <button type="button" class="ep-ghost ep-share" title={dragHint} aria-label={dragHint} draggable="true" ondragstart={dragArc}>
          <img alt="" draggable="false" src={clientTexture("res:/UI/Texture/eveicon/system_icons/link_16px.png")} />
        </button>
      {/if}
      <button class="ep-ghost ep-agency" title={agencyLabel} aria-label={agencyLabel} onclick={() => openAgencyGroup(EPIC_ARCS_GROUP)}>
        <img alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/open_window_16px.png")} />
      </button>
    </div>
  </div>
  <EpicArcContextMenu {store} {flow} {arc} {onTalk} {onViewMission} {onShowSystem} {onShowMapBrowser}>
    {#snippet children(menu)}
      <header class="ep-head" role="group" oncontextmenu={menu.open}>
        {#if look}<img class="ep-bg" alt="" src={clientTexture(`res:/UI/Texture/classes/Opportunities/${look.background}.png`)} />{/if}
        <div class="ep-gradient"></div>
        {#if systemID !== null}
          <OpportunitySystemChip {store} {flow} {systemID} class="ep-system" onMenu={menu.system} />
        {/if}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (the heading opens its context menu) -->
        <h2 tabindex="0" onkeydown={menu.key}>{title}</h2>
        {#if arc.factionID}<span class="ep-caption" title={localizedFaction ? factionName : undefined}>{factionDisplay}</span>{/if}
        {#if featureTag?.title}
          <button type="button" class="ep-feature" data-content-tag="feature_epic_arcs" onclick={() => openJobBoardBrowse("feature_epic_arcs")}>
            {#if featureTag.icon}<img alt="" src={clientTexture(featureTag.icon)} />{/if}
            {word(`#${featureTag.title}`)}
          </button>
        {/if}
      </header>
    {/snippet}
  </EpicArcContextMenu>
  <div class="ep-cta">
    <!-- EpicArcJob.get_cta_buttons: while active the active mission first, then the conversation. -->
    {#if arc.state === ARC_STARTED && arc.activeAgentID}
      <button onclick={event => onViewMission(arc.activeAgentID!, event.shiftKey)}>
        <img alt="" src={clientTexture("res:/UI/Texture/eveicon/category_icons/agent_mission_16px.png")} />
        {word("UI/Opportunities/ViewActiveEpicArcMission")}
      </button>
    {/if}
    {#if arc.activeAgentID}
      <button onclick={() => void onTalk(arc.activeAgentID!)}>
        <img alt="" src={clientTexture("res:/UI/Texture/eveicon/control_icons/start_conversation_16px.png")} />
        {word("UI/Chat/StartConversationAgent")}
      </button>
    {/if}
  </div>
  {#if look}<p class="ep-tag">{word(look.tagLine)}</p>{/if}
  <div class="ep-row">
    {#if arc.state === ARC_STARTED}
      <div class="ep-progress"><span class="ep-gauge" style:--outer={`${ratio * 360}deg`}><span>{Math.floor(ratio * 100)}%</span></span>
        <div><b>{arc.missionsCompleted.toLocaleString("en-US")}/{arc.missions.toLocaleString("en-US")}</b><small>{word("UI/Agents/MissionsCompleted")}</small></div></div>
    {/if}
    {#if arc.factionID && factionDisplay}
      {@const id = arc.factionID}
      <div class="ep-faction">
        {#if look}<img alt="" src={clientTexture(`res:/UI/Texture/eveicon/faction_logos/${look.logo}_64px.png`)} />{/if}
        <button type="button" class="evelink showInfo ep-faction-link" title={factionHint} aria-haspopup="menu" draggable="true"
          onclick={event => openFactionInfo(id, event)} ondragstart={event => startLinkDrag(event, factionUrl(id), factionDisplay)}
          oncontextmenu={event => openFactionMenu(event, id)} onkeydown={event => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openFactionMenu(event, id);
          }}>{factionDisplay}</button>
      </div>
    {/if}
  </div>
  <EpicArcChapters {store} {flow} {arc} {onTalk} />
  {#key arc.epicArcID}
    <RelatedOpportunities {store} {flow} sourceKey={`epic_arcs:${arc.epicArcID}`} sourceAgentID={arc.activeAgentID}
      profile={relatedProfile} tagType={() => "feature"} {arcs} {featureTag} {onOpenArc} {onViewMission} {onTalk} {onShowSystem} {onShowMapBrowser} />
  {/key}
</div>
{#if contact}<ContactActionDialog {store} {flow} action={contact} contactType={contact.scope} done={() => contact = null} />{/if}

<style>
  .ep { display: flex; flex-direction: column; gap: 8px; }
  .ep-top { display: flex; justify-content: space-between; align-items: center; }
  .ep-actions { margin-left: auto; display: flex; gap: 4px; }
  .ep-agency, .ep-share { display: grid; place-items: center; padding: 2px; }
  .ep-share { cursor: grab; }
  .ep-head :global(.ep-system) { position: relative; }
  .ep-actions img, .ep-cta img { width: 16px; height: 16px; }
  .ep-ghost { background: none; border: 1px solid rgba(255, 255, 255, 0.2); }
  .ep-head { position: relative; overflow: hidden; padding: 16px; min-height: 120px; background: #000; display: flex; flex-direction: column; justify-content: flex-end; gap: 4px; }
  .ep-bg { position: absolute; right: 0; top: 0; height: 100%; width: auto; pointer-events: none; }
  .ep-gradient { position: absolute; inset: 0; width: 60%; background: linear-gradient(to right, rgba(0, 0, 0, 0.9), rgba(0, 0, 0, 0)); }
  .ep-caption { position: relative; opacity: 0.8; display: flex; align-items: center; gap: 4px; }
  .ep-feature { position: relative; align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; min-height: 28px; border-radius: 6px; }
  .ep-feature img { width: 16px; height: 16px; }
  .ep-head h2 { position: relative; margin: 0; font-size: 20px; }
  .ep-cta { display: flex; gap: 8px; }
  .ep-cta button { display: flex; align-items: center; gap: 6px; }
  .ep-tag { font-style: italic; margin: 12px 0; }
  .ep-row { display: flex; gap: 16px; align-items: center; }
  .ep-progress { flex: 1; display: flex; gap: 8px; align-items: center; }
  .ep-progress div { display: flex; flex-direction: column; }
  .ep-progress small { opacity: 0.65; }
  .ep-gauge { width: 64px; height: 64px; border-radius: 50%; background: conic-gradient(#4fd1c5 var(--outer), rgba(255, 255, 255, 0.1) 0); display: flex; align-items: center; justify-content: center; }
  .ep-gauge > span { width: 58px; height: 58px; border-radius: 50%; background: #111; display: flex; align-items: center; justify-content: center; }
  .ep-faction { flex: 1; display: flex; gap: 8px; align-items: center; }
  .ep-faction img { width: 64px; height: 64px; }
</style>

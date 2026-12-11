<script lang="ts">
  import { onDestroy } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { getDbuffCollections, loadDungeons, type DungeonData } from "../app/api.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { authoritativeFleetMemberCharacterIDs } from "../bridge/fleetCenter.ts";
  import { journalMessageMarkup, journalMessagePhrases, missionItemName, missionItemNameRefs, missionMarkup, type JournalMissionDetails, type JournalMissionMessage } from "../bridge/journalMission.ts";
  import { objectiveSystemIDs } from "../bridge/locationWrapper.ts";
  import { PANE_WORD_LABELS, objectivePane, paneMessageIDs, paneMessages, paneNameRefs } from "../bridge/missionObjectivePane.ts";
  import type { MissionMessage } from "../bridge/missionObjectives.ts";
  import { wordsLabels, wordsNameRefs, type ClientWording } from "../bridge/questions.ts";
  import { sessionPlace } from "../bridge/sessionPlace.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import type { QuestionWords } from "../store/types.ts";
  import LabelText from "./LabelText.svelte";
  import MissionShipRestrictionNotice from "./MissionShipRestrictionNotice.svelte";
  import MissionFittedRestrictionNotice from "./MissionFittedRestrictionNotice.svelte";
  import TypeIcon from "./TypeIcon.svelte";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { LINK_WORDS, missionLinkFollower, startLinkDrag, type LinkFollower } from "./linkFollowers.ts";
  import { mapLocationMenuWords } from "./mapLocationMenu.ts";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow, agentID, fleetOwnerID, openSerial, onClose, onRestore, onShowSystem, onShowMapBrowser, onFittedRestrictions }: {
    store: ClientStore; flow: AppFlow; agentID: number; fleetOwnerID?: number; openSerial: number;
    onClose: () => void; onRestore: () => void;
    onShowSystem: (id: number) => void;
    onShowMapBrowser: (id: number) => void;
    onFittedRestrictions: (listID: number, nameID: number | null) => void;
  } = $props();
  const agents = $derived(store.agents), names = $derived(store.names), words = $derived(store.words);
  const station = $derived(store.station), flight = $derived(store.flight);
  const notices = $derived(flow.journalMissionChanged);
  const logos = $derived(flow.ownerLogos), images = $derived(flow.imageServer);
  const place = $derived(sessionPlace($flight.status, $station.online));
  const docked = $derived(place.locationID !== null && place.locationID !== place.solarSystemID);
  const stationID = $derived(place.stationID);
  const bookmarkMenu = new ContextMenu();
  onDestroy(() => bookmarkMenu.close());
  const labels = {
    briefing: "UI/Agents/StandardMission/MissionBriefing",
    offerExpiry: "UI/Agents/Dialogue/ThisOfferExpiresAt",
    missionExpiry: "UI/Agents/Dialogue/ThisMissionExpiresAt",
  } as const;
  const closeActions = new Set(["reset", "declined", "completed", "quit", "failed", "offered", "offer_removed"]);
  const marks = { done: "✓", open: "○", failed: "✕" };
  let detail = $state.raw<JournalMissionDetails | null>(null);
  const iconID = $derived(detail?.iconID ?? null);
  let headerIcon = $state<string | null>(null);
  $effect(() => {
    const id = iconID;
    headerIcon = null;
    if (id === null) return;
    let current = true;
    // The icon-only read uses the same installed icon table as the buff bar.
    void getDbuffCollections([], [id], flow.requestOptions()).then(({ iconFiles }) => {
      if (current) headerIcon = iconFiles.get(id) ?? null;
    }).catch(() => {});
    return () => { current = false; };
  });
  let dungeonData = $state.raw<Readonly<Record<string, DungeonData | null>> | null>(null);
  const dungeonIDs = $derived([...new Set(detail?.objectives.dungeons.flatMap(({ dungeonID }) => dungeonID === null ? [] : [dungeonID]) ?? [])]);
  $effect(() => {
    const ids = dungeonIDs;
    let current = true;
    dungeonData = null;
    if (ids.length) void loadDungeons(ids, flow.requestOptions()).then(data => {
      if (current) dungeonData = data;
    }).catch(() => {});
    return () => { current = false; };
  });
  let failure = $state("");
  let revision = $state(0);
  let readRevision = 0;

  $effect(() => {
    if (fleetOwnerID !== undefined) return;
    const source = notices;
    let previous = source.get();
    return source.subscribe(change => {
      if (change === previous) return;
      previous = change;
      if (!change || change.agentID !== agentID) return;
      if (closeActions.has(change.action)) onClose();
      else revision++;
    });
  });
  $effect(() => {
    const owner = fleetOwnerID;
    if (owner === undefined) return;
    const fleet = store.fleet;
    let previous = fleet.get();
    return fleet.subscribe(snapshot => {
      if (previous === snapshot) return;
      previous = snapshot;
      const members = authoritativeFleetMemberCharacterIDs(snapshot);
      if (members !== null && !members.includes(owner)) onClose();
    });
  });
  $effect(() => {
    const id = agentID, read = flow;
    void openSerial;
    void stationID;
    // A mission notice reconstructs with maximize enabled. Opening and station changes manage visibility separately.
    const restore = revision !== readRevision;
    readRevision = revision;
    let current = true;
    failure = "";
    void read.loadJournalMission(id, fleetOwnerID).then(value => {
      if (!current) return;
      if (value === null) onClose();
      else {
        detail = value;
        if (restore) onRestore();
      }
    }).catch(error => {
      if (current) failure = error instanceof Error ? error.message : String(error);
    });
    return () => { current = false; };
  });

  const journalNameKind = (kind: NameKind, id: number): NameKind =>
    kind === "owner" && id >= 3_000_000 && id < 4_000_000 ? "agent" : kind;
  const nameOf = (kind: NameKind, id: number): string => resolvedName($names.resolved, journalNameKind(kind, id), id, "");
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? fallback);
  const linkWord = (label: string) => word(label, LINK_WORDS[label] ?? "");
  function ownerImage(typeID: number, itemID: number): string | null {
    if (typeID === 1377) return portraitUrl($images, itemID, 32) ?? clientTexture(portraitDefaultPath(32));
    const path = typeID === 30 ? $logos?.factions[itemID] : $logos?.corporations[itemID];
    return path ? clientTexture(path) : null;
  }
  function followerOf(url: string, text: string): LinkFollower | null {
    return missionLinkFollower(url, flow, linkWord, text, docked ? { store, menu: bookmarkMenu, onShowSystem, onShowMapBrowser } : undefined);
  }

  const client = $derived.by<ClientWording>(() => {
    const record = $agents.agentRecords[agentID];
    return {
      templates: $words.templates,
      playerID: fleetOwnerID ?? $station.online?.characterID ?? null,
      extra: {
        ...(fleetOwnerID === undefined ? $agents.missionKeywords[`${agentID}:${detail?.contentID}`] : undefined) as ClientWording["extra"],
        agentID, agentCorpID: record?.corporationID ?? undefined,
        agentStationID: record?.stationID ?? undefined, agentLocation: record?.stationID ?? undefined,
      },
    };
  });
  function byNumber(messageID: number): QuestionWords {
    return { label: null, parameters: null, text: null, messageID };
  }
  const importantItemName = (id: number) => missionItemName($names.resolved, id);
  function speak(value: JournalMissionMessage | null): string {
    if (typeof value === "string") return value;
    if (value === null) return "";
    const words = typeof value === "number" ? byNumber(value) : value;
    return journalMessageMarkup(words, nameOf, { ...client, importantItemName }) ?? "";
  }
  function messageWords(message: MissionMessage): QuestionWords {
    return { label: message.label, text: message.text, parameters: message.parameters, messageID: message.messageID ?? undefined };
  }
  function say(message: MissionMessage): string | null {
    if (message.text !== null) return message.text;
    const keywords = fleetOwnerID === undefined ? $agents.missionKeywords[`${agentID}:${message.contentID}`] : undefined;
    return journalMessageMarkup(messageWords(message), nameOf, { ...client, extra: { ...client.extra, ...keywords } });
  }
  const title = $derived(plainText(speak(detail?.name ?? null)));
  const briefing = $derived(speak(detail?.briefing ?? null));
  const expiry = $derived.by(() => {
    if (!detail?.expiration) return "";
    const path = detail.state === 0 || detail.state === 1 ? labels.offerExpiry : labels.missionExpiry;
    return plainText(formatTemplate($words.templates[path] ?? "", { expireTime: detail.expiration }, { nameOf }));
  });
  let missionRouteWarning = $state<string | null>(null);
  const blocks = $derived(detail ? objectivePane(detail.objectives, {
    templates: $words.templates, rich: true, nameOf, locationID: place.locationID,
    localizedStation: id => $names.resolved["localizedStation:" + id] ?? null,
    importantItemName,
    messageText: id => speak(id) || null, say,
    securityOf: id => $names.systemSecurity[id] ?? null,
    ownSecurityStatus: () => $station.ownSecurityStatus,
    agent: $agents.agentRecords[agentID] ?? null,
    routeWarning: missionRouteWarning,
  }) : []);
  // GetSecurityWarning: the route to the mission's locations, plotted as the autopilot would.
  $effect(() => {
    const locations = detail?.objectives.locations ?? [];
    void $station.ownSecurityStatus; void place.locationID;
    let current = true;
    if (!locations.length) { missionRouteWarning = null; return; }
    void flow.missionRouteWarning(locations).then((label) => { if (current) missionRouteWarning = label; }).catch(() => {});
    return () => { current = false; };
  });
  $effect(() => {
    flow.requestWords([...Object.values(labels), ...PANE_WORD_LABELS, ...Object.keys(LINK_WORDS), ...mapLocationMenuWords]);
    flow.requestAgentRecord(agentID);
    flow.loadOwnerLogos();
  });
  // The reduced-payouts banner turns on the agent's system's security class: ask for it once the record has it.
  $effect(() => {
    const systemID = $agents.agentRecords[agentID]?.solarSystemID ?? null;
    if (systemID) flow.requestSystemSecurity([systemID]);
  });
  $effect(() => {
    if (!detail) return;
    const messages = [detail.name, detail.briefing, ...paneMessageIDs(detail.objectives)];
    const objectiveMessages = paneMessages(detail.objectives);
    const phrases = [
      ...messages.flatMap(value => {
        if (typeof value === "number" && value > 0) return [byNumber(value)];
        return value !== null && typeof value === "object" ? journalMessagePhrases(value) : [];
      }),
      ...objectiveMessages.flatMap(message => journalMessagePhrases(messageWords(message))),
    ];
    flow.requestWords(wordsLabels(phrases));
    if (fleetOwnerID === undefined) {
      for (const { contentID } of objectiveMessages) if (contentID !== null) flow.requestMissionKeywords(agentID, contentID);
    }
    const references = wordsNameRefs(phrases, client);
    flow.requestNames(missionItemNameRefs([...paneNameRefs(detail.objectives), ...references]
      .map(ref => ({ ...ref, kind: journalNameKind(ref.kind, ref.id) }))));
    flow.requestSystemSecurity(objectiveSystemIDs(detail.objectives));
  });
</script>

<article class="mission-journal-details" data-journal-agent={agentID}>
  {#if failure}
    <p role="alert">{failure} <button type="button" onclick={() => revision++}>Retry</button></p>
  {:else if !detail}
    <p role="status">Loading mission details…</p>
  {:else}
    {#if headerIcon}
      <img class="mission-header-icon" src={clientTexture(headerIcon)} alt="" width="64" height="64" onerror={() => (headerIcon = null)} />
    {/if}
    <h2>{title}</h2>
    <hr />
    {#if detail.image}<img class="mission-art" src={clientTexture(detail.image)} alt="" />{/if}
    <h3>{word(labels.briefing, "Mission Briefing")}</h3>
    <div class="briefing"><LabelText markup={missionMarkup(briefing)} {followerOf} /></div>
    {#if expiry}<p class="expiration">{expiry}</p>{/if}
    {#each blocks as block}
      {@const dungeon = block.dungeonID == null ? null : dungeonData?.[block.dungeonID]}
      {#if block.title}<h3 class={block.state ?? ""}>{plainText(block.title)}</h3>{/if}
      {#if block.text}
        <div class="objective-text" class:warning={block.kind === "warning"} class:notice={block.kind === "notice"} data-mission-notice={block.kind === "notice" || undefined}>
          {#if block.icon}<img src={clientTexture(block.icon)} alt="" width="16" height="16" />{/if}
          <div class:ended={!!block.outcome}><LabelText markup={missionMarkup(block.text)} {followerOf} /></div>
          {#if block.outcome}<LabelText markup={missionMarkup(block.outcome)} {followerOf} />{/if}
        </div>
      {/if}
      {#if block.rows.length}
        <ul>
          {#each block.rows as row}
            {@const bonusCaption = block.kind === "items" ? row.label : null}
            <li class:reward-row={block.kind === "items"} class:reward-captioned={!!bonusCaption}>
              {#if bonusCaption}<span class="reward-caption">{plainText(bonusCaption)}</span>{/if}
              {#if row.mark}<span aria-label={row.mark}>{marks[row.mark]}</span>{/if}
              {#if row.icon}<img class="reward-icon" src={clientTexture(row.icon)} alt="" width="32" height="32" />{/if}
              {#if row.info}
                {@const url = row.info.blueprintURL ?? `showinfo:${row.info.typeID}${row.info.itemID ? `//${row.info.itemID}` : ""}`}
                {@const name = row.info.itemID ? nameOf("owner", row.info.itemID) : nameOf("type", row.info.typeID)}
                {@const follower = followerOf(url, name)}
                {@const image = row.info.itemID ? ownerImage(row.info.typeID, row.info.itemID) : null}
                {#if follower}
                  <button class="objective-info" type="button" title={follower.hint}
                    aria-label={name ? `${follower.hint} — ${name}` : follower.hint} draggable="true"
                    onclick={follower.follow} ondragstart={event => startLinkDrag(event, url, name)}>
                    {#if image}<img src={image} width="32" height="32" alt="" />
                    {:else if row.info.itemID}<span aria-hidden="true">ⓘ</span>
                    {:else if row.info.blueprintURL}<BlueprintIcon typeID={row.info.typeID} {name} size="md" style="copy" />
                    {:else}<TypeIcon typeID={row.info.typeID} {name} size="md" />{/if}
                  </button>
                {/if}
              {/if}
              <div>
                {#if row.label && !bonusCaption}<strong>{plainText(row.label)}</strong>{/if}
                <LabelText markup={missionMarkup(row.text)} {followerOf} />
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if block.shipRestrictions}
        <MissionShipRestrictionNotice {...block.shipRestrictions} templates={$words.templates} onOpen={flow.openShipRestrictions} />
      {/if}
      {#if dungeon?.fittedModuleRestrictionListID}
        <MissionFittedRestrictionNotice listID={dungeon.fittedModuleRestrictionListID} nameID={dungeon.nameID}
          templates={$words.templates} onOpen={onFittedRestrictions} />
      {/if}
    {/each}
  {/if}
</article>

<style>
  .objective-text.notice { display: flex; align-items: flex-start; gap: 6px; color: #f2f2f2; }
  .objective-text.notice img { flex: none; }
  article { padding: 0.85rem 1rem; }
  h2 { margin: 0; font-size: 1.1rem; }
  h3 { margin: 0.85rem 0 0.2rem; font-size: 0.95rem; }
  p, .briefing, .objective-text { margin: 0.25rem 0 0.65rem; }
  .mission-art { display: block; max-width: 100%; margin: 0.65rem auto; }
  .mission-header-icon { float: left; margin: 4px; }
  .expiration { opacity: 0.8; }
  .warning, .failed { color: #ee897d; }
  .complete { color: #83c478; }
  ul { margin: 0.35rem 0 0.75rem; padding: 0; list-style: none; }
  li { display: flex; gap: 0.35rem; align-items: center; margin: 0.25rem 0; }
  .reward-captioned { flex-wrap: wrap; }
  .reward-caption { flex-basis: 100%; }
  .reward-icon { flex: none; }
  .reward-row :global(.type-icon) { width: 32px; height: 32px; }
  .ended { text-decoration: line-through; }
  .objective-info { padding: 0; border: 0; background: none; color: inherit; }
</style>

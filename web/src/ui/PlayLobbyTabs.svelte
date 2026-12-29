<script lang="ts">
  // The Station Services window's tabs in the play mode (dockedUI/lobbyWnd.py: Guests, Agents, Offices), from the
  // app's own station reads: the station's guests (station.GetGuests, read as the pilot docks), its agents
  // (agentMgr.GetAgents, flow.loadAgents) and the corporations with an office here (flow.loadStationOffices), each
  // read as its tab is first opened. Names through the app's name cache. An agent opens the app's conversation.
  import { onDestroy, onMount } from "svelte";
  import { agentDialogue } from "./agentDialogue.ts";
  import { agentInAddressBook, agentMenu, agentMenuLabels } from "../play/agentMenu.ts";
  import type { Session } from "../app/sessions.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { LOBBY_POINTERS } from "../play/uiPointer.ts";
  import { resolvedName, type NameKind, type NameRef } from "../store/names.ts";
  import type { StationGuest } from "../store/types.ts";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { doubleClickOwner } from "./ownerDoubleClick.ts";
  import { showInfo } from "./showInfo.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import CorpLogo from "./CorpLogo.svelte";
  import CorporationApply from "./CorporationApply.svelte";
  import type { MembershipApplicationStart } from "../app/flow.ts";
  import { isNpcCorporation } from "../bridge/ownerInfo.ts";
  import { shownSecurity } from "../bridge/systemSecurity.ts";
  import StationOfficeActions from "./StationOfficeActions.svelte";
  import StationPanel from "./StationPanel.svelte";

  let { session, guestMenu, onOpenInventory, onReprocess }: {
    session: Session;
    guestMenu: (guests: readonly StationGuest[]) => Promise<readonly (ContextEntry | null)[]>;
    onOpenInventory: () => void;
    onReprocess?: (itemIDs: readonly number[]) => void;
  } = $props();
  const station = $derived(session.store.station);
  const agents = $derived(session.store.agents);
  const names = $derived(session.store.names);
  const words = $derived(session.store.words);
  const identity = $derived(session.store.session);
  const imageServer = $derived(session.flow.imageServer);

  type Tab = "guests" | "agents" | "offices" | "hangars";
  /**
   * LobbyWnd keeps the chosen tab (settings.user.ui stationsLobbyTabs, written by _on_tab_selected) and opens on it,
   * Agents where none is kept; each tab has its hint (GuestsTab_description, AgentsTab_descrtiption,
   * OfficesTab_description, and Hangars in bold over Hangars_description).
   */
  const LOBBY_TAB_KEY = "companion.user.stationsLobbyTabs";
  const LOBBY_TABS: readonly Tab[] = ["guests", "agents", "offices", "hangars"];
  const keptTab = (): Tab => {
    try { const kept = localStorage.getItem(LOBBY_TAB_KEY); if (kept && (LOBBY_TABS as readonly string[]).includes(kept)) return kept as Tab; }
    catch { /* no storage: the client's default */ }
    return "agents";
  };
  const TAB_HINTS = { guests: "Tooltips/StationServices/GuestsTab_description", agents: "Tooltips/StationServices/AgentsTab_descrtiption",
    offices: "Tooltips/StationServices/OfficesTab_description", hangars: "Tooltips/StationServices/Hangars_description" } as const;
  const HANGARS_HINT_TITLE = "Tooltips/StationServices/Hangars";
  let tab = $state<Tab>(keptTab());
  onMount(() => { const first = tab; asked.delete(first); choose(first); });
  const rosterMenu = new ContextMenu();
  let rosterMenuRequest = 0;
  const startConversation = agentDialogue();
  let selectedAgent = $state<number | null>(null);
  const asked = new Set<Tab>();
  function choose(next: Tab) {
    tab = next;
    try { localStorage.setItem(LOBBY_TAB_KEY, next); } catch { /* kept for this window only */ }
    ++rosterMenuRequest;
    rosterMenu.close();
    guestSettingsOpen = false;
    if (asked.has(next)) return;
    asked.add(next);
    if (next === "agents") void session.flow.loadAgents().catch(() => {});
  }

  const name = (kind: NameKind, id: number | null) => resolvedName($names.resolved, kind, id, "…");
  const guests = $derived($station?.guests ?? []);
  const guestSearchLabel = "UI/Common/Search";
  const clearSearchLabel = "UI/Calendar/Hints/Clear";
  const guestSettingsLabel = "UI/Chat/UserlistSettingButtonHint";
  const compactGuestsLabel = "UI/Chat/ShowCompactMemberList";
  const guestSettingsKey = $derived(
    $identity.accountID === null ? null : `companion.play.guestCondensedUserList.${$identity.accountID}`,
  );
  const guestPortraitFallback = clientTexture(portraitDefaultPath(32));
  let guestSettingsOpen = $state(false);
  let guestSettingsRoot = $state<HTMLDivElement>();
  let guestSettingsButton = $state<HTMLButtonElement>();
  let compactGuests = $state(false);
  $effect(() => {
    const key = guestSettingsKey;
    try { compactGuests = key !== null && localStorage.getItem(key) === "1"; }
    catch { compactGuests = false; }
  });

  function setCompactGuests(compact: boolean) {
    compactGuests = compact;
    const key = guestSettingsKey;
    try { if (key !== null) localStorage.setItem(key, compact ? "1" : "0"); }
    catch { /* The setting lasts for the current lobby. */ }
  }

  function dismissGuestSettings(event: KeyboardEvent) {
    if (!guestSettingsOpen || event.key !== "Escape") return;
    event.stopPropagation();
    guestSettingsOpen = false;
    guestSettingsButton?.focus();
  }
  let guestSearch = $state("");
  let guestFilter = $state("");
  let selectedGuests = $state.raw<ReadonlySet<number>>(new Set());
  let guestAnchor = $state<number | null>(null);
  let guestSearchInput = $state<HTMLInputElement>();
  let filterTimer: ReturnType<typeof setTimeout> | undefined;
  const guestRows = $derived(guests
    .map(guest => ({ ...guest, pilot: resolvedName($names.resolved, "character", guest.characterID, "") }))
    .filter(guest => guest.pilot.toLowerCase().includes(guestFilter))
    .sort((a, b) => a.pilot.localeCompare(b.pilot, undefined, { sensitivity: "base" })));

  $effect(() => {
    const current = new Set(guestRows.map(row => row.characterID));
    if ([...selectedGuests].some(id => !current.has(id))) {
      selectedGuests = new Set([...selectedGuests].filter(id => current.has(id)));
    }
    if (guestAnchor !== null && !current.has(guestAnchor)) guestAnchor = null;
  });

  function applyGuestFilter() {
    clearTimeout(filterTimer);
    filterTimer = undefined;
    guestFilter = guestSearch.toLowerCase();
    ++rosterMenuRequest;
    selectedGuests = new Set();
    guestAnchor = null;
  }

  function scheduleGuestFilter(event: Event & { currentTarget: HTMLInputElement }) {
    guestSearch = event.currentTarget.value;
    if (filterTimer === undefined) filterTimer = setTimeout(applyGuestFilter, 400);
  }

  function clearGuestFilter() {
    guestSearch = "";
    applyGuestFilter();
    guestSearchInput?.focus();
  }

  function selectGuest(event: MouseEvent, id: number) {
    const additive = event.ctrlKey || event.metaKey;
    const anchor = guestRows.findIndex(row => row.characterID === guestAnchor);
    const index = guestRows.findIndex(row => row.characterID === id);
    if (event.shiftKey && anchor >= 0 && index >= 0) {
      const range = guestRows.slice(Math.min(index, anchor), Math.max(index, anchor) + 1).map(row => row.characterID);
      selectedGuests = new Set(additive ? [...selectedGuests, ...range] : range);
      return;
    }
    const next = additive ? new Set(selectedGuests) : new Set<number>();
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedGuests = next;
    guestAnchor = id;
  }

  async function openGuestMenu(event: MouseEvent | KeyboardEvent, guest: StationGuest) {
    event.preventDefault();
    event.stopPropagation();
    const request = ++rosterMenuRequest;
    const origin = event.currentTarget as HTMLElement;
    const row = origin.getBoundingClientRect();
    const pointed = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const x = pointed ? event.clientX : row.left;
    const y = pointed ? event.clientY : row.bottom;
    rosterMenu.close();
    if (!selectedGuests.has(guest.characterID)) {
      selectedGuests = new Set([guest.characterID]);
      guestAnchor = guest.characterID;
    }
    const chosen = guestRows.filter(row => selectedGuests.has(row.characterID));
    const entries = await guestMenu(chosen);
    if (request !== rosterMenuRequest || !origin.isConnected || tab !== "guests" || !entries.length ||
        !chosen.every(row => guestRows.some(current => current.characterID === row.characterID))) return;
    rosterMenu.open(x, y, entries);
  }

  function guestKey(event: KeyboardEvent, guest: StationGuest) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openGuestMenu(event, guest);
    if (event.key === "Enter") {
      event.preventDefault();
      void doubleClickOwner(session.flow, guest.characterID).catch(() => {});
    }
  }

  onDestroy(() => {
    ++rosterMenuRequest;
    clearTimeout(filterTimer);
    rosterMenu.close();
  });
  const lobbyFlight = $derived(session.store.flight);
  // the session's station (session.stationid): the flight read's where it has one (it follows a move - a GM /tr into a structure
  // left $station.online, and the read's stationID, at the station before - a structure's ID means no station), else the pilot as it came online
  const stationID = $derived($lobbyFlight.status ? ($lobbyFlight.status.docked && !$lobbyFlight.status.structureID ? $lobbyFlight.status.stationID ?? null : null) : ($station?.online?.stationID ?? null));
  const officeContext = $derived.by(() => {
    const online = $station?.online;
    const dock = online?.stationID ?? online?.structureID;
    return dock == null ? null : `${dock}:${online?.corporationID}:${online?.corpRole}`;
  });
  $effect(() => {
    if (tab === "offices" && officeContext !== null) {
      void session.flow.loadStationOffices().catch(() => {});
    }
  });
  const agentRows = $derived(($agents?.agents ?? []).filter((a) => stationID !== null && a.stationID === stationID));
  const officeIDs = $derived($station?.offices?.corporationIDs ?? []);
  const officeRows = $derived(officeIDs.map(id => ({ id, name: name("corporation", id) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id));
  const availableOfficesLabel = "UI/Station/Lobby/NumAvailableOffices";
  const officeInfoLabel = "UI/Station/Lobby/CorpShowInfoButton";
  /**
   * OfficeEntry (dockedUI/officeEntry.py): the corporation's 64 px logo (CorpColorBannerWithLogo) in an 84 wide column,
   * its name (TextHeader, 40 high), the Show Info icon at the right (CorpShowInfoButton) and, for a player corporation
   * not the pilot's own, ApplyToJoin - ViewApplication where an application to it is active (corp.GetActiveApplication)
   * - base_corporation.ApplyForMembership; OfficesPanel sorts them by name under the NumAvailableOffices header.
   */
  const OFFICE_APPLY = "UI/Corporations/CorporationWindow/Alliances/Rankings/ApplyToJoin";
  const OFFICE_VIEW_APPLICATION = "UI/Corporations/CorpApplications/ViewApplication";
  // svelte-ignore state_referenced_locally
  const corpLogos = session.flow.corpLogos;
  // svelte-ignore state_referenced_locally
  const corpLogoLibrary = session.flow.corpLogoLibrary;
  // svelte-ignore state_referenced_locally
  const ownerLogos = session.flow.ownerLogos;
  // svelte-ignore state_referenced_locally
  const applicationsChanged = session.flow.corporationApplicationsChanged;
  function officeLogo(id: number) {
    const l = $corpLogos[String(id)] ?? null;
    if (l && l.shapes.some((s) => s !== null)) return { kind: "corp" as const, l };
    const t = $ownerLogos?.corporations[String(id)];
    return { kind: "img" as const, url: t ? clientTexture(t) : null };
  }
  let activeApplications = $state.raw<ReadonlySet<number>>(new Set());
  $effect(() => {
    if (tab !== "offices" || !officeIDs.length) return;
    void $applicationsChanged;
    session.flow.requestCorpLogos(officeIDs);
    session.flow.requestWords([OFFICE_APPLY, OFFICE_VIEW_APPLICATION]);
    void session.flow.corporationApplications()
      .then((apps) => { activeApplications = new Set(apps.filter((a) => [6, 0, 8].includes(a.status)).map((a) => a.corporationID)); })
      .catch(() => {});
  });
  const canApplyTo = (id: number) => !isNpcCorporation(id) && id !== $station?.online?.corporationID;
  let applying = $state<{ corporationID: number; form: Extract<MembershipApplicationStart, { kind: "form" }> } | null>(null);
  let asking = false;
  async function applyTo(corporationID: number) {
    if (asking) return;
    asking = true;
    try {
      const start = await session.flow.applyForMembership(corporationID);
      if (start.kind === "form") applying = { corporationID, form: start };
      else if (start.kind === "active") { session.flow.corporationApplicationsExpanded(start.applicationID); session.flow.requestCorporationApplications(); }
    } catch { /* the refusal is its own dialog */ } finally { asking = false; }
  }

  // the names on show, asked for as they come
  $effect(() => {
    const refs: NameRef[] = [
      ...guests.flatMap((g) => [{ kind: "character" as const, id: g.characterID }, ...(g.corporationID ? [{ kind: "corporation" as const, id: g.corporationID }] : [])]),
      ...agentRows.map((a) => ({ kind: "agent" as const, id: a.agentID })),
      ...officeIDs.map((id) => ({ kind: "corporation" as const, id })),
    ];
    if (refs.length) session.flow.requestNames(refs);
    // the agents' mission types are the client's own words, by label
    const labels = ["UI/Station/Lobby/Hangars", ...Object.values(TAB_HINTS), HANGARS_HINT_TITLE, availableOfficesLabel, officeInfoLabel, guestSearchLabel, clearSearchLabel, guestSettingsLabel, compactGuestsLabel,
      ...new Set(agentRows.map((a) => a.missionTypeLabel).filter((l): l is string => !!l))];
    if (labels.length) session.flow.requestWords(labels);
  });
  const word = (label: string | null) => (label ? (typeof $words?.templates?.[label] === "string" ? $words.templates[label] : "") : "");

  /**
   * AgentsPanel (dockedUI/agents.py): AgentsOfInterest, AvailableToYou and NotAvailableToYou headers over their agents,
   * each section by name (SortListOfTuples on the owner's name), 40 high rows; read again on OnAgentMissionChanged and
   * OnStandingSet (here as the tab is chosen and the journal or standings change).
   */
  let agentSections = $state.raw<{ interest: readonly number[]; available: readonly number[]; unavailable: readonly number[] } | null>(null);
  const agentJournal = $derived($agents?.journal);
  const AGENT_SECTION_WORDS = ["UI/Station/Lobby/AgentsOfInterest", "UI/Station/Lobby/AvailableToYou", "UI/Station/Lobby/NotAvailableToYou"];
  $effect(() => {
    void stationID;
    selectedAgent = null;
    agentSections = null;
  });
  $effect(() => {
    const id = stationID;
    if (tab !== "agents" || id === null) return;
    void agentJournal;
    const flow = session.flow;
    flow.requestWords([...AGENT_SECTION_WORDS, ...agentMenuLabels]);
    let current = true;
    void flow.lobbyAgentSections(id).then(read => {
      if (current && stationID === id) agentSections = read;
    }).catch(() => {});
    return () => { current = false; };
  });
  const agentPortraitFallback = clientTexture(portraitDefaultPath(64));
  // whether the list scrolls (its rows narrowed 16 then, as the client's clipper with its Scrollbar beside)
  let lobbyListEl = $state<HTMLDivElement | null>(null);
  let lobbyListScrolls = $state(false);
  $effect(() => {
    const el = lobbyListEl;
    if (!el) return;
    const check = () => { lobbyListScrolls = el.scrollHeight > el.clientHeight + 0.5; };
    const resized = new ResizeObserver(check);
    resized.observe(el);
    const changed = new MutationObserver(check);
    changed.observe(el, { childList: true, subtree: true });
    check();
    return () => { resized.disconnect(); changed.disconnect(); };
  });
  // AgentEntry.UpdateMissionStateText: the journal's active mission with the agent (journal.GetActiveMissionForAgent), its
  // GetMissionStateTextColored - agentConst.MISSIONSTATELABELS (allocated and offered: StateOffered, accepted: StateAccepted,
  // failed: StateFailed) in COLOR_OFFERED #e19722 or COLOR_ACCEPTED #6f9e39 (GetMissionStateText's expired branches compare the
  // expiry itself with nought: never taken).
  const MISSION_STATE_WORDS = ["UI/Journal/JournalWindow/Agents/StateOffered", "UI/Journal/JournalWindow/Agents/StateAccepted", "UI/Journal/JournalWindow/Agents/StateFailed"];
  $effect(() => {
    if (tab !== "agents") return;
    session.flow.requestWords(MISSION_STATE_WORDS);
  });
  function missionStateOf(agentID: number): { readonly text: string; readonly color: string } | null {
    const journal = $agents?.journal;
    const mission = [...(journal?.active ?? []), ...(journal?.offered ?? [])].find((m) => m.agentID === agentID) ?? null;
    const state = mission?.missionState ?? null;
    if (state === 0 || state === 1) return { text: plainText(word(MISSION_STATE_WORDS[0]!)) || "Offered", color: "#e19722" };
    if (state === 2) return { text: plainText(word(MISSION_STATE_WORDS[1]!)) || "Accepted", color: "#6f9e39" };
    if (state === 3) return { text: plainText(word(MISSION_STATE_WORDS[2]!)) || "Failed", color: "#6f9e39" };
    return null;
  }
  /** eveformat solar_system_with_security_and_jumps: UI/Agency/LocationAndNumJumps (UI/Common/NumJumps) where the jumps are known, else UI/Agency/Location. */
  function agentLocationText(solarSystemID: number | null): string {
    if (!solarSystemID) return "";
    const here = $lobbyFlight.status?.solarSystemID ?? null;
    const sec = session.flow.systemSecurity(solarSystemID);
    const secStatus = sec === null ? "" : shownSecurity(sec).toFixed(1);
    const jumps = here ? $names.autopilotJumps[`${here}:${solarSystemID}`] : undefined;
    const fmt = (label: string, values: Record<string, unknown>) => { const t = $words?.templates?.[label]; return typeof t === "string" && t ? plainText(formatTemplate(t, values as never, { nameOf: (k, id) => resolvedName($names.resolved, k, id, "") })) : ""; };
    return typeof jumps === "number"
      ? fmt("UI/Agency/LocationAndNumJumps", { location: solarSystemID, secStatus, jumps: fmt("UI/Common/NumJumps", { numJumps: jumps }) })
      : fmt("UI/Agency/Location", { location: solarSystemID, secStatus });
  }
  // agentDialogueUtil.GetAgentNameAndLevel: UI/Agents/AgentEntryNameAndLevel (ownerID, level) - the name, then the level in
  // <color=0xFF808080> (read natively, 14656) - kept as runs, each with its colour
  const COLOR_TAG = new RegExp("<color=0x([0-9a-fA-F]{2})([0-9a-fA-F]{6})>(.*?)</color>", "g");
  const agentNameAndLevel = (agentID: number, level: number | null): { text: string; color: string | null }[] => {
    const t = $words?.templates?.["UI/Agents/AgentEntryNameAndLevel"];
    if (typeof t !== "string" || !t || level === null) return [{ text: name("agent", agentID), color: null }];
    const formatted = formatTemplate(t, { ownerID: agentID, level } as never, { nameOf: () => name("agent", agentID) });
    const runs: { text: string; color: string | null }[] = [];
    let at = 0;
    for (const m of formatted.matchAll(COLOR_TAG)) {
      if (m.index! > at) runs.push({ text: plainText(formatted.slice(at, m.index)), color: null });
      runs.push({ text: plainText(m[3]!), color: `#${m[2]}${m[1]}` });
      at = m.index! + m[0].length;
    }
    if (at < formatted.length) runs.push({ text: plainText(formatted.slice(at)), color: null });
    return runs;
  };
  $effect(() => {
    if (tab !== "agents" || !agentSections) return;
    const ids = [...agentSections.interest, ...agentSections.available, ...agentSections.unavailable];
    const divs = ids.map((id) => $agents?.agentRecords?.[id]?.divisionNameID ?? null).filter((n): n is number => !!n);
    session.flow.requestWords(["UI/Agents/AgentEntryNameAndLevel", "UI/Agency/LocationAndNumJumps", "UI/Agency/Location", "UI/Common/NumJumps", "UI/Chat/StartConversationAgent", ...new Set(divs.map((n) => `#${n}`))]);
    const systems = ids.map((id) => $agents?.agentRecords?.[id]?.solarSystemID ?? null).filter((n): n is number => !!n);
    session.flow.requestSystemSecurity(systems);
    session.flow.requestNames(systems.map((id) => ({ kind: "system" as NameKind, id })));
    const here = $lobbyFlight.status?.solarSystemID ?? null;
    if (here) session.flow.requestAutopilotJumps(here, systems);
    for (const id of agentSections.interest) if (!$agents?.agentRecords?.[id]) session.flow.requestAgentRecord(id);
  });
  const byName = (ids: readonly number[]) => [...ids].sort((a, b) => name("agent", a).localeCompare(name("agent", b)));
  const rowOf = (agentID: number) => ($agents?.agents ?? []).find((a) => a.agentID === agentID) ?? null;
  function selectAgent(agentID: number) {
    ++rosterMenuRequest;
    rosterMenu.close();
    selectedAgent = agentID;
  }
  function talk(agentID: number) {
    selectAgent(agentID);
    void startConversation(session.flow, agentID).catch(() => {});
  }
  async function openAgentMenu(event: MouseEvent | KeyboardEvent, agentID: number) {
    event.preventDefault();
    event.stopPropagation();
    selectAgent(agentID);
    const origin = event.currentTarget as HTMLElement;
    const rect = origin.getBoundingClientRect();
    const pointed = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const x = pointed ? event.clientX : rect.left, y = pointed ? event.clientY : rect.bottom;
    const currentStation = stationID;
    const flow = session.flow, request = rosterMenuRequest;
    const inBook = await agentInAddressBook(flow, agentID);
    if (request !== rosterMenuRequest || tab !== "agents" || !origin.isConnected || flow !== session.flow || stationID !== currentStation) return;
    const place = $agents?.agentRecords?.[agentID]?.stationID ?? rowOf(agentID)?.stationID ?? null;
    rosterMenu.open(x, y, agentMenu({
      agentID, flow, stationID: place, currentStation, inBook,
      waypoint: place !== null && flow.waypoints.get().includes(place),
      word: (label, fallback) => plainText(word(label)) || fallback,
      show: () => showInfo({ kind: "character", characterID: agentID }), talk: () => talk(agentID),
    }));
  }
  function agentKey(event: KeyboardEvent, agentID: number) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) void openAgentMenu(event, agentID);
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (event.key === "Enter") talk(agentID);
        else selectAgent(agentID);
      }
    }
  }
</script>

<svelte:window onpointerdown={(event) => {
  if (guestSettingsOpen && !guestSettingsRoot?.contains(event.target as Node)) guestSettingsOpen = false;
}} />

<div class="lobby-tabs" role="tablist">
  <button role="tab" data-ui-pointer={LOBBY_POINTERS.guests} class:on={tab === "guests"} aria-selected={tab === "guests"} title={plainText(word(TAB_HINTS.guests)) || undefined} onclick={() => choose("guests")}>Guests [{guests.length}]</button>
  <span class="lobby-tab-gap" aria-hidden="true"></span>
  <button role="tab" data-ui-pointer={LOBBY_POINTERS.agents} class:on={tab === "agents"} aria-selected={tab === "agents"} title={plainText(word(TAB_HINTS.agents)) || undefined} onclick={() => choose("agents")}>Agents</button>
  <span class="lobby-tab-gap" aria-hidden="true"></span>
  <button role="tab" data-ui-pointer={LOBBY_POINTERS.offices} class:on={tab === "offices"} aria-selected={tab === "offices"} title={plainText(word(TAB_HINTS.offices)) || undefined} onclick={() => choose("offices")}>Offices</button>
  <span class="lobby-tab-gap" aria-hidden="true"></span>
  <button role="tab" data-ui-pointer={LOBBY_POINTERS.hangars} class:on={tab === "hangars"} aria-selected={tab === "hangars"} title={[plainText(word(HANGARS_HINT_TITLE)), plainText(word(TAB_HINTS.hangars))].filter(Boolean).join("\n") || undefined} onclick={() => choose("hangars")}>{word("UI/Station/Lobby/Hangars") || "Hangars"}</button>
</div>
{#if tab === "hangars"}
  <StationPanel store={session.store} flow={session.flow} lobbyHangars {onOpenInventory} {onReprocess} />
{:else}
{#if tab === "guests"}
  <div class="lobby-guest-tools">
    <div class="lobby-guest-filter">
      <input type="search" maxlength="37" aria-label={word(guestSearchLabel) || "Search"}
        placeholder={word(guestSearchLabel) || "Search"} value={guestSearch} oninput={scheduleGuestFilter}
        onblur={applyGuestFilter} bind:this={guestSearchInput}
        onkeydown={(event) => { if (event.key === "Enter") applyGuestFilter(); }} />
      {#if guestSearch}
        <button type="button" class="clear-guest-filter" title={word(clearSearchLabel) || "Clear"}
          aria-label={word(clearSearchLabel) || "Clear"} onclick={clearGuestFilter}>×</button>
      {/if}
    </div>
    <div class="lobby-guest-settings" bind:this={guestSettingsRoot}>
      <button type="button" class="guest-settings-toggle" bind:this={guestSettingsButton}
        title={word(guestSettingsLabel) || "Member list settings"} aria-label={word(guestSettingsLabel) || "Member list settings"}
        aria-expanded={guestSettingsOpen} onclick={() => (guestSettingsOpen = !guestSettingsOpen)}
        onkeydown={dismissGuestSettings}>
        <img src={clientTexture("res:/UI/Texture/eveicon/system_icons/people_16px.png")} alt="" />
      </button>
      {#if guestSettingsOpen}
        <label class="guest-settings-option">
          <input type="checkbox" checked={compactGuests} onchange={(event) => setCompactGuests(event.currentTarget.checked)}
            onkeydown={dismissGuestSettings} />
          {word(compactGuestsLabel) || "Show Compact Member List"}
        </label>
      {/if}
    </div>
  </div>
{/if}
<div class="lobby-list" class:scrolls={lobbyListScrolls} bind:this={lobbyListEl}>
  {#if tab === "guests"}
    {#each guestRows as g (g.characterID)}
      {@const portrait = compactGuests ? null : portraitUrl($imageServer, g.characterID, 32)}
      <button type="button" class="lobby-row guest-row" class:compact={compactGuests} aria-haspopup="menu"
        aria-pressed={selectedGuests.has(g.characterID)} data-guest-id={g.characterID}
        oncontextmenu={(event) => openGuestMenu(event, g)} onkeydown={(event) => guestKey(event, g)}
        onclick={(event) => selectGuest(event, g.characterID)}
        ondblclick={() => void doubleClickOwner(session.flow, g.characterID).catch(() => {})}>
        {#if !compactGuests}
          <OwnerPicture name={g.pilot} urls={portrait ? [portrait, guestPortraitFallback] : [guestPortraitFallback]} />
        {/if}
        <span class="who">{g.pilot || "…"}</span>
      </button>
    {:else}<div class="dim">{guestFilter ? "No matching guests." : "No guests."}</div>{/each}
  {:else if tab === "agents"}
    {#snippet agentEntry(agentID: number)}
      {@const a = rowOf(agentID)}
      {@const rec = $agents?.agentRecords?.[agentID] ?? null}
      {@const pic = portraitUrl($imageServer, agentID, 64)}
      <div class="agent-entry">
        <button type="button" class="lobby-row agent" data-agent-row={agentID} aria-pressed={selectedAgent === agentID}
          aria-haspopup="menu" oncontextmenu={event => openAgentMenu(event, agentID)} onkeydown={event => agentKey(event, agentID)}
          onclick={event => event.detail === 0 ? talk(agentID) : selectAgent(agentID)} ondblclick={() => talk(agentID)}>
          <span class="agent-pic"><OwnerPicture name={name("agent", agentID)} urls={pic ? [pic, agentPortraitFallback] : [agentPortraitFallback]} /></span>
          <span class="agent-text">
            <span class="agent-name">{#each agentNameAndLevel(agentID, a?.level ?? rec?.level ?? null) as run, r (r)}<span style:color={run.color}>{run.text}</span>{/each}</span>
            <!-- GetAgentInfo: an agent at another station - GetAgentLocationText (solar_system_with_security_and_jumps), above the division -->
            {#if rec?.stationID && rec.stationID !== stationID && agentLocationText(rec.solarSystemID ?? null)}<span class="agent-line">{agentLocationText(rec.solarSystemID ?? null)}</span>{/if}
            <span class="agent-line">{rec?.divisionNameID ? plainText(word(`#${rec.divisionNameID}`)) : plainText(word(a?.missionTypeLabel ?? null))}</span>
            <!-- AgentEntry reserves the mission label's width when laying out the agent name. -->
            {#if missionStateOf(agentID)}{@const ms = missionStateOf(agentID)!}<span class="agent-mission" data-agent-mission style:color={ms.color}>{ms.text}</span>{/if}
          </span>
        </button>
        <button class="agent-chat" type="button" class:unavailable={agentSections?.unavailable.includes(agentID)}
          aria-label={(plainText(word("UI/Chat/StartConversationAgent")) || "Start Conversation") + " · " + name("agent", agentID)}
          title={plainText(word("UI/Chat/StartConversationAgent")) || "Start Conversation"}
          onclick={event => { if (event.detail < 2) talk(agentID); }}
          style:--icon={`url(${clientTexture("res:/UI/Texture/eveicon/system_icons/chat_bubble_16px.png")})`}></button>
      </div>
    {/snippet}
    {#if agentSections}
      {#each [["UI/Station/Lobby/AgentsOfInterest", "Agents of Interest", agentSections.interest], ["UI/Station/Lobby/AvailableToYou", "Available to You", agentSections.available], ["UI/Station/Lobby/NotAvailableToYou", "Not Available to You", agentSections.unavailable]] as const as [label, own, ids] (label)}
        {#if ids.length}
          <div class="lobby-section" data-agent-section={own}>{word(label) || own}</div>
          {#each byName(ids) as agentID (agentID)}{@render agentEntry(agentID)}{/each}
        {/if}
      {/each}
    {:else}
      {#each agentRows as a (a.agentID)}{@render agentEntry(a.agentID)}
      {:else}<div class="dim">{$agents?.loaded ? "No agents here." : "Reading the agents…"}</div>{/each}
    {/if}
  {:else}
    {#if $station?.offices && !$station.offices.available}
      <div class="dim">This connection does not carry the offices.</div>
    {:else}
      {#if $station?.offices?.freeOffices != null}
        {@const numOffices = $station.offices.freeOffices}
        {@const officeHeader = plainText(formatTemplate(word(availableOfficesLabel), { numOffices }, { nameOf: name })) || `${numOffices} offices free`}
        {@const officeCount = String(numOffices)}
        {@const countAt = officeHeader.lastIndexOf(officeCount)}
        <!-- UI/Station/Lobby/OfficesAvailable: the count in <b> (natively Offices Available: <b>23</b>) -->
        <div class="lobby-section" data-office-header>{#if countAt >= 0}{officeHeader.slice(0, countAt)}<b>{officeCount}</b>{officeHeader.slice(countAt + officeCount.length)}{:else}{officeHeader}{/if}</div>
      {/if}
      {#each officeRows as office (office.id)}
        {@const logo = officeLogo(office.id)}
        {@const applied = activeApplications.has(office.id)}
        <div class="office-row" data-office-row={office.id}>
          <span class="office-logo">{#if logo.kind === "corp" && $corpLogoLibrary}<CorpLogo library={$corpLogoLibrary} logo={logo.l} name={office.name} />
            {:else if logo.kind === "img"}<OwnerPicture name={office.name} urls={logo.url ? [logo.url] : []} size={64} />{/if}</span>
          <span class="office-main"><span class="office-name who">{office.name}</span>
            {#if canApplyTo(office.id)}
              <button type="button" class="office-apply" data-office-apply={office.id} onclick={() => void applyTo(office.id)}>
                {plainText(word(applied ? OFFICE_VIEW_APPLICATION : OFFICE_APPLY)) || (applied ? "View Application" : "Apply to Join")}</button>
            {/if}</span>
          <button type="button" class="office-info" title={plainText(word(officeInfoLabel)) || "Show Info"}
            aria-label={`Show Info for ${office.name}`} onclick={() => showInfo({ kind: "corporation", corporationID: office.id })}><img alt="" src={clientTexture("res:/ui/Texture/Icons/38_16_208.png")} width="16" height="16" /></button>
        </div>
      {:else}<div class="dim">{$station?.offices ? "No corporation has an office here." : "Reading the offices…"}</div>{/each}
    {/if}
  {/if}
</div>
{#if tab === "offices"}<StationOfficeActions store={session.store} flow={session.flow} />{/if}
{#if applying}<CorporationApply store={session.store} flow={session.flow} corporationID={applying.corporationID} form={applying.form}
  onClose={() => (applying = null)} />{/if}
{/if}

<style>
  /* lobbyWnd._AddPanelToggleBtnCont: a TabGroup (padTop 16, 32 high) - each Tab its label's width (EveLabelMedium 14, TextColor.SECONDARY,
     HIGHLIGHT selected or under the mouse), tabSpacing 24 compressed to minTabSpacing 12 where they do not fit (natively 16 at 244), a
     DividerLine (white 0.1) along the foot and the SelectionIndicatorLine (THEME_ACCENT, 1 high) under the selected tab - native-lobby-layout-14598 */
  .lobby-tabs { display: flex; align-items: stretch; height: 32px; margin-top: 16px; flex: none; box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.1); }
  .lobby-tab-gap { flex: 0 1 24px; min-width: 12px; }
  .lobby-tabs button { flex: none; min-height: 0; height: 32px; padding: 0; background: transparent; border: none; white-space: nowrap;
    color: rgba(255, 255, 255, 0.5); font: 14px/18px var(--font); cursor: pointer; transition: color 0.3s; }
  .lobby-tabs button:hover { color: rgba(255, 255, 255, 0.9); transition: color 0.1s; }
  .lobby-tabs button.on { color: rgba(255, 255, 255, 0.9); box-shadow: inset 0 -1px 0 var(--theme-accent, rgb(88, 167, 191)); }
  .lobby-guest-tools { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; }
  .lobby-guest-filter { position: relative; width: 100px; }
  /* quickFilter.QuickFilterEdit: eveicon.search (16) 8 in, the hint (UI/Common/Search) 32 in, EveLabelMedium 14 - natively the icon at 26, 426
     and the hint at 50, 425 in a 100 x 24 field at 18, 422 (native-lobby-guests-14601) */
  .lobby-guest-filter input { box-sizing: border-box; width: 100%; height: 24px; padding: 2px 22px 2px 32px; border: 1px solid #444a48;
    background: #131819 url(/client-res/ui/texture/eveicon/system_icons/search_16px.png) 8px center / 16px no-repeat;
    color: #d7dad6; font: 14px/18px var(--font); }
  .lobby-guest-filter input::-webkit-search-cancel-button { appearance: none; }
  .clear-guest-filter { position: absolute; inset: 0 0 0 auto; width: 22px; padding: 0;
    border: 0; background: transparent; color: #b8bfba; cursor: pointer; }
  .lobby-guest-settings { position: relative; }
  .guest-settings-toggle { display: grid; place-items: center; width: 24px; height: 24px; padding: 0;
    border: 0; background: transparent; cursor: pointer; }
  .guest-settings-toggle:hover, .guest-settings-toggle[aria-expanded="true"] { background: rgba(255, 255, 255, 0.09); }
  .guest-settings-toggle img { width: 16px; height: 16px; }
  /* GuestsPanel: the member list settings a 16 MenuButtonIcon at the bar's right (natively 246, 426) */
  .lobby-guest-settings .guest-settings-toggle { width: 16px; height: 16px; }
  .guest-settings-option { position: absolute; z-index: 2; top: 100%; right: 0; display: flex; align-items: center;
    gap: 6px; padding: 6px 8px; border: 1px solid #444a48; background: #131819; color: #d7dad6;
    font: 12px/1.35 var(--font); white-space: nowrap; cursor: pointer; }
  .guest-settings-option input { margin: 0; }
  /* lobbyWnd: each panel (GuestsPanel, AgentsPanel, the offices and hangars) TOALL in panelsCont with padding 0 / 8 / 0 / 0 - natively
     the AgentsPanel's Scroll at 18, 422 under the tabs' foot at 414 (native-lobby-layout-14598) */
  .lobby-list { max-height: 240px; overflow-y: auto; margin-top: 8px; padding: 0; font: 12px/1.35 var(--font); }
  /* the lobby's scrolls as natively (docked-lobby-agents-scroll.py, 14669, the Agents list at 60003754): not scrolling the scroll
     and its clipper 18..262, the rows 244 wide, no bar; scrolling the clipper 18..246 - the rows 228 wide -, 8 clear, the 8 wide
     Scrollbar at 254 */
  .lobby-list { scrollbar-gutter: auto; }
  .lobby-list.scrolls { padding-right: 8px; }
  .lobby-row { display: flex; justify-content: space-between; gap: 8px; width: 100%; padding: 3px 4px; border: 0; background: transparent;
    color: #d7dad6; text-align: left; font: inherit; min-height: 0; }
  .lobby-row.agent { cursor: pointer; min-height: 40px; }
  /* listentry Header: 32 high, its label (EveLabelMedium 14) 8 in and centred - natively Offices Available at 26, 429 in an 18, 422 header
     244 x 32 (native-lobby-offices-14602) */
  .lobby-section { display: flex; align-items: center; box-sizing: border-box; height: 32px; padding: 0 8px; font: 14px/18px var(--font); color: rgba(255, 255, 255, 0.75); background: rgba(255, 255, 255, 0.05); white-space: pre; }
  /* OfficeEntry: 90 high, its mainCont 84 high 6 down - the logo (CorpIcon 64) centred in an 84 square, the name (TextHeader) in a 133 x 40
     box 6 after it and 4 down, Show Info (InfoIcon 16) 5 in from the right and 5 down; natively entry 18, 454, the logo 28, 470, the name
     108, 473, Show Info 241, 465 */
  .office-row { position: relative; isolation: isolate; display: flex; align-items: flex-start; box-sizing: border-box; padding-top: 6px; min-height: 90px; }
  /* CorpColorBannerWithLogo behind the mainCont (corner size small): banner_bg_small.png (16 px corners) in the primary's lightest, the
     thick stripe (banner_stripe_thick_small.png, 78 square, the card's right) in the primary - with no corp colours set, white 0.2 and
     white 1.0 (natively the frame 244 x 84 at 18, 460, the stripe at 184, 466 - native-lobby-offices-14603) */
  .office-row::before { content: ""; position: absolute; inset: 6px 0 0 0; height: 84px; z-index: -1; opacity: 0.2; pointer-events: none;
    border: 16px solid transparent; box-sizing: border-box; border-image: url(/client-res/ui/texture/classes/corp/colors/banner_bg_small.png) 16 fill / 16px; }
  .office-row::after { content: ""; position: absolute; right: 0; top: 12px; width: 78px; height: 78px; z-index: -1; pointer-events: none;
    background: url(/client-res/ui/texture/classes/corp/colors/banner_stripe_thick_small.png) center / 78px 78px no-repeat; }
  .office-name { color: rgba(255, 255, 255, 0.75); }
  .office-logo { flex: none; width: 84px; height: 84px; display: flex; align-items: center; justify-content: center; }
  .office-main { flex: 1; min-width: 0; display: grid; align-content: start; padding: 4px 0 4px 6px; }
  .office-name { display: block; line-height: 40px; height: 40px; font-size: 18px; }
  /* OfficeEntry.MakeButtonsFromNode: a ButtonGroup (density NORMAL) of one carbonui Button, NORMAL variant, 80 wide at least, in
     a container padded 6 left and -12 top - button.py ButtonUnderlay: the frame (frame_cut_bottom_left_right, 9) in THEME_FOCUSDARK
     0.6 and no background; hovered the frame THEME_FOCUS, the glow 0.6 and the background (background_cut_bottom_left_right)
     THEME_FOCUSDARK 0.6; the label EveLabelMedium 14 in white 0.75 */
  .office-apply { position: relative; isolation: isolate; justify-self: start; box-sizing: border-box; min-width: 80px; height: 32px; min-height: 0; margin: -12px 0 0 6px;
    padding: 0 16px; background: none; border: 0; border-radius: 0; color: rgba(255, 255, 255, 0.75); font: 14px/18px var(--font); cursor: pointer; }
  .office-apply::before, .office-apply::after { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; transition: opacity 0.2s, background-color 0.2s, filter 0.2s; }
  .office-apply::before { background: var(--theme-focus-dark, #305665); opacity: 0;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/button/background_cut_bottom_left_right.png) 9 fill / 9px; }
  .office-apply::after { background: var(--theme-focus-dark, #305665); opacity: 0.6;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/button/frame_cut_bottom_left_right.png) 9 fill / 9px; }
  .office-apply:hover:enabled { background: none; }
  .office-apply:hover:enabled::before { opacity: 0.6; }
  .office-apply:hover:enabled::after { background: var(--theme-accent, rgb(88, 167, 191)); opacity: 1;
    filter: drop-shadow(0 0 3px color-mix(in srgb, var(--theme-accent, rgb(88, 167, 191)) 60%, transparent)); }
  .office-row .office-info { flex: none; width: 16px; height: 16px; min-height: 0; margin: 5px 5px 0 0; padding: 0; }
  .office-logo :global(.corp-logo) { width: 64px; height: 64px; }
  .office-row .office-info img { display: block; width: 16px; height: 16px; }
  .agent-entry:hover .agent { background: rgba(255, 255, 255, 0.07); }
  .agent-entry .agent { justify-content: flex-start; gap: 0; height: 51px; min-height: 51px; padding: 0; box-sizing: border-box; text-align: left; }
  .agent-entry { position: relative; }
  .agent-entry .agent[aria-pressed="true"] { background: rgba(124, 194, 220, 0.23); }
  .agent-entry .agent-chat { padding: 0; border: none; cursor: pointer; background: transparent; position: absolute; right: 0; bottom: 0; height: 24px; width: 24px; }
  .agent-entry .agent-chat::before { content: ""; position: absolute; right: 0; bottom: 0; width: 24px; height: 24px; background-color: rgba(255, 255, 255, 0.75);
    -webkit-mask: var(--icon) center / 16px 16px no-repeat; mask: var(--icon) center / 16px 16px no-repeat; }
  .agent-entry:hover .agent-chat::before { background-color: rgba(255, 255, 255, 0.9); }
  .agent-entry .agent-chat.unavailable::before { background-color: #ff454b; }
  .agent-entry .agent-pic { flex: none; width: 50px; height: 51px; margin-left: 1px; overflow: hidden; }
  .agent-entry .agent-pic :global(img) { width: 50px; height: 51px; object-fit: cover; }
  .agent-entry .agent-text { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-auto-rows: 14px;
    column-gap: 1px; padding: 4px 25px 0; overflow: hidden; }
  .agent-entry .agent-name { grid-column: 1; grid-row: 1; }
  .agent-entry .agent-mission { grid-column: 2; grid-row: 1; height: 18px; font-size: 14px; line-height: 18px; white-space: nowrap; }
  .agent-entry .agent-line { grid-column: 1 / -1; }
  /* (each line 14 high at its own top - 0, 14, 28 - the text container clipping what passes the row: clipChildren) */
  .agent-entry .agent-name, .agent-entry .agent-line { font-size: 14px; line-height: 18px; height: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: rgba(255, 255, 255, 0.75); }
  /* userentry.User: the portrait (CENTERLEFT, 32, left 2) and the name (EveLabelLarge, CENTERLEFT) - no corporation line; natively the
     row 244 x 40, the portrait at 20, 458 and the name at 58, 464, 21 high (native-lobby-guests-14601) */
  .guest-row { box-sizing: border-box; align-items: center; justify-content: flex-start; height: 40px; cursor: pointer; padding: 0 4px 0 2px; gap: 6px; }
  .guest-row:not(.compact) .who { font: 16px/21px var(--font); }
  /* userentry.User hovered: its ListEntryUnderlay (selectionHighlight) in THEME_FOCUSDARK at 0.2, 1 short of the row's bottom */
  .lobby-list button.guest-row:hover:not(:disabled) { background: linear-gradient(color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent), color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent)) top / 100% calc(100% - 1px) no-repeat; }
  .guest-row[aria-pressed="true"] { background: rgba(124, 194, 220, 0.23); }
  .guest-row.compact { height: 18px; padding: 0 4px 0 16px; }
  .who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dim { color: #8d918c; white-space: nowrap; }
  .office-info { color: inherit; line-height: 1; background: transparent; border: 0; cursor: pointer; padding: 1px 4px; }
</style>

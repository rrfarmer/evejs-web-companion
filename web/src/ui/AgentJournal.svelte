<script lang="ts">
  import { getContext, onDestroy, onMount, untrack } from "svelte";
  import IncursionReport from "./IncursionReport.svelte";
  import { journalRequests, serveJournalRequest } from "./journalRequests.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { fleetMissionUrl } from "../bridge/fleetMissionLink.ts";
  import { SHORT_INTERVAL_WORD_LABELS } from "../bridge/timeInterval.ts";
  import { filetimeOf, journalRowAsks, journalRowText, journalRowWords, sortJournalRows } from "../bridge/journalWords.ts";
  import { questionText, wordsLabels } from "../bridge/questions.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { noticeBoard } from "./notices.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import type { JournalMission } from "../store/types.ts";

  let { store, flow, openAgents }: { store: ClientStore; flow: AppFlow; openAgents: () => void } = $props();
  const agents = $derived(store.agents), names = $derived(store.names), words = $derived(store.words);
  const station = $derived(store.station), session = $derived(store.session);
  const fleet = $derived(store.fleet);
  const characterID = $derived($station.online?.characterID ?? null);
  const canShareMission = $derived(!!$fleet.authoritativeFleetID && characterID !== null);
  const base = "UI/Journal/JournalWindow/Agents/";
  const columns = [[base + "HeaderStatus", "Status"], ["UI/Agents/Agent", "Agent"], [base + "HeaderMission", "Mission"],
    [base + "HeaderType", "Type"], [base + "HeaderExpiration", "Expires"]] as const;
  const englishColumn = [base + "EnglishName", "English Name"] as const;
  const labels = {
    englishToggle: base + "ShowEnglishMissionNames",
    tab: "UI/PeopleAndPlaces/AgentMissions",
    empty: base + "NoMissionsOfferedOrAccepted",
    agent: "UI/Agents/AgentEntryNameAndLevel",
    details: "UI/Agents/Commands/ReadDetails",
    talk: "UI/Agents/Commands/StartConversationWith",
    remove: "UI/Agents/Commands/RemoveOffer",
    copied: "UI/Common/EntriesCopied",
    remoteAccept: "UI/Agents/Dialogue/StandardMission/AcceptRemotelyHint",
    remoteComplete: "UI/Agents/Dialogue/StandardMission/CompleteRemotelyHint",
    missionLink: "UI/Agents/MissionJournal",
  };
  const remoteIcon = clientTexture("res:/ui/texture/icons/38_16_38.png");
  const emptyRemoteIcon = clientTexture("res:/ui/texture/icons/38_16_39.png");
  const menu = new ContextMenu();
  // journal.ShowIncursionTab (the incursion info panel's title link): the window opened with no tab selected
  // (skipAutoSelect) and the incursions' global report in its scroll; the Agent Missions tab brings the missions back
  let incursionReport = $state(false);
  // the request's serial: each title click is ShowIncursionTab again (its kept flag read anew)
  let incursionRequest = $state(0);
  $effect(() => untrack(() => journalRequests.subscribe((request) => {
    if (!request) return;
    incursionReport = true;
    incursionRequest = request.n;
    serveJournalRequest(request.n);
  })));
  const openJournalMission = getContext<((flow: AppFlow, agentID: number) => void) | undefined>("openJournalMission");
  const openJournalConversation = getContext<((flow: AppFlow, agentID: number) => void) | undefined>("openJournalConversation");
  let failure = $state("");
  const missions = $derived([...($agents.journal?.active ?? []), ...($agents.journal?.offered ?? [])]);
  const hasRemoteMissions = $derived(missions.some(mission => mission.remoteOfferable || mission.remoteCompletable));
  const nameOf = (kind: NameKind, id: number) => resolvedName($names.resolved, kind === "owner" ? "agent" : kind, id, "");
  const word = (path: string, fallback: string) => $words.templates[path] ?? fallback;
  function remoteHint(mission: JournalMission): string {
    const lines: string[] = [];
    if (mission.remoteOfferable) lines.push(plainText(word(labels.remoteAccept, "This mission can be accepted remotely.")));
    if (mission.remoteCompletable) lines.push(plainText(word(labels.remoteComplete, "This mission can be completed remotely.")));
    return lines.join("\n");
  }

  function dragMission(event: DragEvent, mission: JournalMission): void {
    if (!canShareMission || characterID === null || mission.agentID === null) {
      event.preventDefault();
      return;
    }
    startLinkDrag(event, fleetMissionUrl(mission.agentID, characterID), plainText(word(labels.missionLink, "Mission Journal")));
  }
  const agentName = (agentID: number) => nameOf("agent", agentID) || "Agent";
  const localizedAgent = (agentID: number) => $names.resolved["localizedAgent:" + agentID] ?? null;
  const preference = $derived(flow.journalEnglishTitlesPreference($session.accountID));
  const englishTitles = $derived(preference.value);
  const canShowEnglish = $derived($words.available === true && $words.language !== null && $words.language !== "en-us");
  const showEnglish = $derived(canShowEnglish && $englishTitles);
  const visibleColumns = $derived(showEnglish ? [...columns.slice(0, 3), englishColumn, ...columns.slice(3)] : columns);
  const sort = $derived(flow.scrollSortPreference("agentjournalscroll0"));
  const sortPreference = $derived(sort.value);
  const columnTitles = $derived(visibleColumns.map(([path, fallback]) => plainText(word(path, fallback))));
  const sortColumn = $derived(Math.max(0, columnTitles.indexOf($sortPreference.by ?? "")));
  const journalRows = $derived.by(() => {
    const at = filetimeOf(Date.now());
    const client = { templates: $words.templates, playerID: $station.online?.characterID ?? null };
    return missions.map(mission => {
      const row = journalRowWords(mission, at);
      const text = journalRowText(row, asking => questionText(asking, nameOf, client), key => typeof client.templates[key] === "string");
      const agent = agentText(mission.agentID);
      const cells = [text.state, agent, text.name];
      if (showEnglish) cells.push(row.name?.text ?? client.templates[englishKey(mission)] ?? "");
      cells.push(text.type, text.expiration);
      return { mission, row, cells: cells.map(plainText) };
    });
  });
  const rendered = $derived(sortJournalRows(journalRows, sortColumn, $sortPreference.reversed, row => row.cells));
  const missionKey = (mission: JournalMission) => mission.agentID === null ? mission :
    `${mission.agentID}:${mission.missionID ?? mission.missionTitleID ?? mission.missionTitle ?? ""}`;
  let selection = $state.raw<ReturnType<typeof missionKey> | null>(null);
  const selected = $derived(missions.find(mission => missionKey(mission) === selection) ?? null);
  $effect(() => { if (selection !== null && !selected) selection = null; });

  function selectMission(mission: JournalMission, event: MouseEvent | KeyboardEvent): void {
    selection = (event.ctrlKey || event.metaKey) && selected === mission ? null : missionKey(mission);
  }

  function journalClipboard(): { count: number; text: string } {
    const rows = selected ? rendered.filter(row => row.mission === selected) : rendered;
    return { count: rows.length, text: rows.map(row => row.cells.join("\t")).join("\n") };
  }

  function copyNotice(count: number): void {
    noticeBoard.post({ kind: "info", title: plainText(formatTemplate(
      word(labels.copied, `Copied ${count} ${count === 1 ? "entry" : "entries"} to clipboard`), { numEntries: count }, { nameOf },
    )) });
  }

  function copyMissions(event: ClipboardEvent): void {
    if (!event.clipboardData) return;
    const { count, text } = journalClipboard();
    if (!count) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", text);
    copyNotice(count);
  }

  function journalShortcut(event: KeyboardEvent): void {
    if (event.altKey || !rendered.length) return;
    const additive = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (additive && (key === "c" || key === "a")) {
      event.preventDefault();
      event.stopPropagation();
      if (key === "c") {
        const { count, text } = journalClipboard();
        void navigator.clipboard.writeText(text).then(() => copyNotice(count))
          .catch(error => { failure = String(error); });
      }
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const current = rendered.findIndex(row => row.mission === selected);
    const up = event.key === "ArrowUp";
    const next = current < 0 ? (up ? rendered.length - 1 : 0) : current + (up ? -1 : 1);
    event.stopPropagation();
    const row = rendered[next];
    if (!row) return;
    event.preventDefault();
    selectMission(row.mission, event);
    const target = (event.currentTarget as HTMLTableElement).tBodies[0]?.rows[next];
    (target?.querySelector("button") ?? target)?.focus();
  }

  const englishKey = (mission: JournalMission): string => "#en:" + mission.missionTitleID;

  function agentText(id: number | null): string {
    if (id === null) return "";
    const level = $agents.agentRecords[id]?.level;
    const localName = localizedAgent(id);
    const name = localName ? localName + "*" : agentName(id);
    return level == null ? name : plainText(formatTemplate(word(labels.agent, `${name} (Level ${level})`),
      { ownerID: id, level }, { nameOf: () => name }));
  }

  function run(action: () => Promise<void>): void {
    failure = "";
    void action().catch(error => { failure = error instanceof Error ? error.message : String(error); });
  }

  function details(id: number): void {
    if (openJournalMission) {
      openJournalMission(flow, id);
      return;
    }
    openAgents();
    run(() => flow.openMissionDetails(id));
  }

  function rowMenu(event: MouseEvent | KeyboardEvent, row: JournalMission): void {
    if (event instanceof KeyboardEvent && event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    if (row.agentID === null) return;
    event.preventDefault();
    const id = row.agentID;
    const entries: ContextEntry[] = [
      { label: plainText(word(labels.details, "Read Details")), run: () => details(id) },
      { label: plainText(formatTemplate(word(labels.talk, `Start Conversation with ${agentName(id)}`), { agentID: id }, { nameOf })),
        run: () => {
          if (openJournalConversation) openJournalConversation(flow, id);
          else { openAgents(); run(() => flow.openConversation(id)); }
        } },
    ];
    if (row.missionState === 1) entries.push({ label: plainText(word(labels.remove, "Remove Offer")), run: () => run(() => flow.removeOffer(id)) });
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open(event instanceof MouseEvent ? event.clientX : rect.left, event instanceof MouseEvent ? event.clientY : rect.bottom, entries);
  }

  $effect(() => {
    const at = filetimeOf(Date.now());
    const asks = missions.flatMap(mission => journalRowAsks(journalRowWords(mission, at)));
    flow.requestWords(wordsLabels(asks));
    if (showEnglish) {
      flow.requestWords(missions.filter(mission => mission.missionTitleID !== null && mission.missionTitleID > 0 && !mission.missionTitle)
        .map(englishKey));
    }
    flow.requestNames(missions.flatMap(mission => mission.agentID === null ? [] : [
      { kind: "agent" as const, id: mission.agentID }, { kind: "localizedAgent" as const, id: mission.agentID },
    ]));
    for (const mission of missions) if (mission.agentID !== null) flow.requestAgentRecord(mission.agentID);
  });
  onMount(() => {
    flow.requestWords([...columns.map(([path]) => path), englishColumn[0], ...Object.values(labels), ...SHORT_INTERVAL_WORD_LABELS]);
    run(() => flow.loadJournal());
  });
  onDestroy(() => menu.close());
</script>

<section class="agent-journal" aria-label={plainText(word(labels.tab, "Agent Missions"))}>
  <button type="button" class="journal-tab" class:unselected={incursionReport} data-journal-tab="agent_missions" onclick={() => (incursionReport = false)}>{plainText(word(labels.tab, "Agent Missions"))}</button>
  {#if incursionReport}
    <IncursionReport {store} {flow} request={incursionRequest} />
  {:else}
  {#if failure}
    <p role="alert">{failure} <button type="button" onclick={() => run(() => flow.loadJournal())}>Retry</button></p>
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (The native scroll takes keyboard focus) -->
  <table tabindex="0" onkeydown={journalShortcut} oncopy={copyMissions}>
    {#if missions.length}
      <thead><tr>
        {#each columnTitles as title, index (index)}
          <th scope="col" aria-sort={sortColumn === index ? ($sortPreference.reversed ? "descending" : "ascending") : undefined}>
            <button type="button" onclick={() => sort.set(title, sortColumn === index && !$sortPreference.reversed)}>
              {title}{#if sortColumn === index}<span aria-hidden="true">{$sortPreference.reversed ? "▾" : "▴"}</span>{/if}
            </button>
          </th>
        {/each}
      </tr></thead>
    {/if}
    <tbody>
      {#if $agents.journal === null && !failure}
        <tr><td colspan={visibleColumns.length}><span role="status">Loading missions…</span></td></tr>
      {:else if $agents.journal && !missions.length}
        <tr><td colspan={visibleColumns.length} class="empty">{plainText(word(labels.empty, "No missions currently offered or accepted"))}</td></tr>
      {/if}
      {#each rendered as { mission, row, cells } (mission.agentID ?? mission)}
        <tr tabindex="-1" data-agent-journal-row={mission.agentID} class:selected={selected === mission}
          draggable={canShareMission && mission.agentID !== null} ondragstart={event => dragMission(event, mission)}
          onclick={event => {
            const target = event.currentTarget;
            (target.querySelector("button") ?? target).focus({ preventScroll: true });
            selectMission(mission, event);
          }}
          ondblclick={() => { if (mission.agentID !== null) details(mission.agentID); }}
          oncontextmenu={event => rowMenu(event, mission)}>
          <td class:remote-slot={hasRemoteMissions} class:expired={row.expired || mission.missionState === 3}
            class:offered={!row.expired && (mission.missionState === 0 || mission.missionState === 1)}
            class:accepted={!row.expired && mission.missionState === 2}>
            {#if hasRemoteMissions}
              {@const hint = remoteHint(mission)}
              <img class="remote-icon" src={hint ? remoteIcon : emptyRemoteIcon} alt={hint} title={hint || undefined} width="16" height="16" draggable="false" />
            {/if}
            <span class="mission-status-label">{cells[0]}</span>
          </td>
          <td title={mission.agentID !== null && localizedAgent(mission.agentID) ? nameOf("agent", mission.agentID) : undefined}>{cells[1]}</td>
          <td>
            {#if mission.agentID !== null}
              {@const id = mission.agentID}
              <button class="mission-name" type="button" onkeydown={event => {
                if (event.key === "Enter") details(id);
                else rowMenu(event, mission);
              }}>{cells[2]}</button>
            {:else}{cells[2]}{/if}
          </td>
          {#each cells.slice(3) as cell}<td>{cell}</td>{/each}
        </tr>
      {/each}
    </tbody>
  </table>
  {#if canShowEnglish}
    <label class="english-titles">
      <input type="checkbox" checked={$englishTitles} onchange={event => preference.set(event.currentTarget.checked)} />
      {plainText(word(labels.englishToggle, "Show English mission names"))}
    </label>
  {/if}
  {/if}
</section>

<style>
  .agent-journal { padding: 0.5rem; }
  .journal-tab { all: unset; cursor: pointer; display: block; padding: 0.45rem 0.65rem; border-bottom: 2px solid var(--accent, #5c97bb); width: fit-content; }
  .journal-tab.unselected { border-bottom-color: transparent; opacity: 0.6; }
  table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
  th, td { text-align: left; padding: 0.3rem 0.4rem; border-bottom: 1px solid rgb(255 255 255 / 12%); }
  th { font-weight: 500; white-space: nowrap; }
  th button { display: flex; align-items: center; gap: 0.25rem; width: 100%; border: 0; padding: 0; background: none; color: inherit; font: inherit; text-align: left; }
  th[aria-sort] { background: rgb(255 255 255 / 8%); }
  tbody { user-select: none; }
  tr.selected { background: var(--color-panel-2); }
  .remote-slot { position: relative; padding-inline-start: calc(0.4rem + 16px); }
  .remote-icon { position: absolute; inset-inline-start: 1px; top: 1px; }
  .english-titles { display: flex; align-items: center; gap: 0.4rem; margin: 0.5rem 0.4rem; }
  .empty { padding: 1rem; text-align: center; }
  .expired { color: #ee897d; }
  .offered { color: #e1d175; }
  .accepted { color: #8ec588; }
  .mission-name { background: none; border: 0; color: inherit; text-align: left; padding: 0; }
</style>

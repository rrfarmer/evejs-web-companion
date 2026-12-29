<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { allianceTickers, corpTickers } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { unixMsToFiletime } from "../bridge/activity.ts";
  import { BLUE_TIME, INTERVAL_WORD_LABELS, SHORT_INTERVAL_WORD_LABELS, intervalWriters } from "../bridge/timeInterval.ts";
  import { combatReportHash, combatReportUrl, type CombatLogReport } from "../bridge/combatLog.ts";
  import { COMBAT_REPORT_WORDS, combatReportDate, combatReportNameRefs, combatReportText } from "../bridge/combatReportPresentation.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { sortScrollRows } from "../bridge/scrollSort.ts";
  import { selectScrollRow } from "../bridge/scrollSelection.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { CHARACTER_SHEET_POINTERS } from "../play/uiPointer.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import { clientTexture } from "../play/window.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { typePictureUrl } from "./typeIcons.ts";
  import { showInfo } from "./showInfo.ts";
  import LabelText from "./LabelText.svelte";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { capturePointer, releasePointer } from "./pointerCapture.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const words = $derived(store.words), names = $derived(store.names), station = $derived(store.station);
  const labels = {
    kills: "UI/Corporations/Wars/Killmails/ShowKills", losses: "UI/Corporations/Wars/Killmails/ShowLosses",
    characterLink: "UI/Corporations/Wars/Killmails/KillLinkCharacter", structureLink: "UI/Corporations/Wars/Killmails/KillLinkStructure",
    info: "UI/Commands/ShowInfo",
    copy: "UI/Control/Entries/CopyKillInformation", condensedCopy: "UI/CharacterSheet/CharacterSheetWindow/KillsTabs/CopyKillInfo",
    external: "UI/Control/Entries/CopyExternalKillLink", filter: "UI/Common/Search", clearFilter: "UI/Calendar/Hints/Clear", close: "UI/Common/Buttons/Close",
  };
  const tabPath = "UI/CharacterSheet/CharacterSheetWindow/KillsTabs/";
  const fields = ["Date", "Type", "Name", "Corporation", "Alliance", "Faction"];
  const entryPath = "UI/Control/Entries/KillMail";
  const agePath = "/Carbon/UI/Common/FormatTime/FmtTimeAgo";
  const missing = {
    UnknownShip: "Unknown Ship", UnknownName: "Unknown Name", UnknownCorporation: "Unknown Corporation",
    UnknownAlliance: "Unknown Alliance", UnknownFaction: "Unknown Faction",
  };
  const word = (label: string, fallback: string) => plainText($words.templates[label] || fallback);
  const sortSetting = $derived(flow.scrollSortPreference("charsheet_kills"));
  const sortPreference = $derived(sortSetting.value);
  const widthsSetting = $derived(flow.scrollWidthsPreference("charsheet_kills"));
  const widthPreference = $derived(widthsSetting.value);
  const columnTitles = $derived(fields.map(field => word("UI/Common/" + field, field)));
  const sortColumn = $derived(Math.max(0, columnTitles.indexOf($sortPreference.by ?? "")));
  const menu = new ContextMenu();
  type Mode = "kills" | "losses";
  // svelte-ignore state_referenced_locally
  const settingKey = `companion.user.${store.session.get().accountID ?? "local"}.combatLog`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(settingKey) ?? "{}") ?? {}; } catch { return {}; } })();
  let mode = $state<Mode>(saved.mode === "losses" ? "losses" : "kills");
  let condensed = $state(saved.condensed === true);
  let filter = $state("");
  let appliedFilter = $state("");
  let requestedFilter = "";
  let filterInput: HTMLInputElement;
  let rows = $state.raw<readonly CombatLogReport[] | null>(null);
  let page = $state(0);
  let cursor: number | null = null;
  let pageCeilings: number[] = [];
  let failedPage = $state<{ offset: number | null; index: number } | null>(null);
  let list: HTMLDivElement | undefined = $state();
  let table: HTMLTableElement | undefined = $state();
  let autoWidths = $state<number[]>([]);
  let selectedReports = $state.raw<ReadonlySet<number>>(new Set());
  let selectionAnchor: number | null = null;
  const minColumnWidth = 24;
  const columnWidths = $derived(columnTitles.map((title, index) =>
    $widthPreference[title] ?? autoWidths[index] ?? 80));
  let resizing = $state<{ index: number; pointer: number; start: number; edge: number;
    left: number; width: number; guide: number } | null>(null);
  let filterTimer: ReturnType<typeof setTimeout> | undefined;
  let loading = $state(false);
  let error = $state("");
  let sequence = 0;
  let loadedAt = $state(0n);
  let map = $state.raw<Awaited<ReturnType<AppFlow["loadStarMap"]>> | null>(null);
  let hashes = $state.raw<ReadonlyMap<number, string>>(new Map());
  let shipMeta = $state.raw(new Map<number, number | null>());
  let corporationShortNames = $state.raw<Readonly<Record<string, string | null>>>({});
  let allianceShortNames = $state.raw<Readonly<Record<string, string | null>>>({});
  const pageSize = 25;
  const filterIcon = clientTexture("res:/UI/Texture/eveicon/system_icons/search_16px.png");
  const clearFilterIcon = clientTexture("res:/UI/Texture/Icons/73_16_210.png");
  const pilot = $derived($station.online?.characterID ?? null);
  const name = (kind: NameRef["kind"], id: number | null) => id ? resolvedName($names.resolved, kind, id, "") : "";
  const owner = (id: number | null) => name("owner", id);
  const type = (id: number | null) => name("type", id);
  const unknown = $derived(word("UI/Common/Unknown", "Unknown"));
  const missingWord = (key: keyof typeof missing) => word(tabPath + key, missing[key]);
  const systems = $derived(new Map(map?.systems.map(row => [row[0], row])));
  const regions = $derived(new Map(map?.regions?.map(row => [row[0], row[4]])));
  const lossOf = (row: CombatLogReport) => row.victimCharacterID === pilot ||
    (row.victimCorporationID !== null && row.victimCorporationID === $station.online?.corporationID);
  const label = (path: string, fallback: string, args: Parameters<typeof formatTemplate>[1]) =>
    formatTemplate($words.templates[path] || fallback, args, {
      nameOf: (kind, id) => name(kind, id) || (kind === "character" ? owner(id) : undefined) ||
        (kind === "region" ? regions.get(id) : undefined) || "",
      ...intervalWriters($words.templates),
    });
  function headline(row: CombatLogReport, loss: boolean): string {
    const elapsed = row.killTime !== null && row.killTime < loadedAt ? loadedAt - row.killTime : 0n;
    if (loss) return label(entryPath + "ShipAndTime", "<b>{[item]shipTypeID.name}</b> ({[timeinterval]killTime.writtenForm, from=day, to=second} ago)",
      { shipTypeID: row.victimShipTypeID, killTime: elapsed.toString() });
    if (row.victimCharacterID !== null) return label(entryPath + "CharacterAndTime",
      "<b>{[character]characterID.name}</b> ({[timeinterval]killTime.writtenForm, from=day, to=second} ago)",
      { characterID: row.victimCharacterID, killTime: elapsed.toString() });
    if (row.victimCorporationID === null) return word(entryPath + "Unknown", unknown);
    return elapsed < BLUE_TIME.SEC ? word(agePath + "RightNow", "Right now")
      : label(agePath + "Days", "{[timeinterval]time.writtenForm, from=day, to=second} ago", { time: elapsed.toString() });
  }
  function shipLine(row: CombatLogReport, loss: boolean): string {
    if (loss) return row.finalShipTypeID && row.finalWeaponTypeID
      ? label(entryPath + "ShipAndWeapon", "{[item]shipTypeID.name} / {[item]weaponTypeID.name}",
        { shipTypeID: row.finalShipTypeID, weaponTypeID: row.finalWeaponTypeID })
      : type(row.finalShipTypeID ?? row.finalWeaponTypeID);
    const mapRow = row.solarSystemID === null ? undefined : systems.get(row.solarSystemID);
    const regionID = mapRow?.[5] ?? null;
    const security = row.solarSystemID === null ? null : $names.systemSecurity[row.solarSystemID] ?? mapRow?.[8] ?? null;
    if (row.solarSystemID === null || regionID === null || security === null) return type(row.victimShipTypeID);
    const suffix = "{[location]solarSystemID.name}, {[location]regionID.name}, {[numeric]security, decimalPlaces=1}";
    return label(entryPath + (row.victimShipTypeID ? "ShipAndSolarSystem" : "SolarSystem"),
      (row.victimShipTypeID ? "{[item]shipTypeID.name}, " : "") + suffix,
      { shipTypeID: row.victimShipTypeID, solarSystemID: row.solarSystemID, regionID, security });
  }
  function affiliations(row: CombatLogReport, loss: boolean): string {
    const corporation = loss ? row.finalCorporationID : row.victimCorporationID;
    const alliance = loss ? row.finalAllianceID : row.victimAllianceID;
    const corpName = owner(corporation), allianceName = owner(alliance);
    const corpTicker = corporation === null ? "" : corporationShortNames[corporation] ?? "";
    const allianceTicker = alliance === null ? "" : allianceShortNames[alliance] ?? "";
    if (corpName && allianceName) return label(entryPath + "CorpAndAlliance",
      "{corpName}[{corpTicker}] / {allianceName}[{allianceTicker}]", { corpName, corpTicker, allianceName, allianceTicker });
    if (!corpName && !allianceName) return "";
    return label(entryPath + "CorpOrAlliance", "{name} [{ticker}]",
      { name: corpName || allianceName, ticker: corpName ? corpTicker : allianceTicker });
  }
  const shown = $derived.by(() => {
    const q = appliedFilter.toLowerCase();
    return (rows ?? []).filter(row => [type(row.victimShipTypeID), owner(row.victimCharacterID),
      owner(row.victimCorporationID), owner(row.victimAllianceID)].some(value => value.toLowerCase().includes(q)));
  });

  const condensedRows = $derived.by(() => {
    if (!condensed) return [];
    const entries = shown.map(row => ({ row, cells: [
      combatReportDate(row), type(row.victimShipTypeID) || missingWord("UnknownShip"),
      owner(row.victimCharacterID) || missingWord("UnknownName"),
      owner(row.victimCorporationID) || missingWord("UnknownCorporation"),
      owner(row.victimAllianceID) || missingWord("UnknownAlliance"),
      owner(row.victimFactionID) || missingWord("UnknownFaction"),
    ] }));
    return sortScrollRows(entries, entry => entry.cells.join("<t>"), sortColumn, $sortPreference.reversed);
  });
  const condensedIDs = $derived(condensedRows.map(({ row }) => row.killID));

  function selectReport(event: MouseEvent, index: number) {
    if (event.detail > 1) return;
    (event.currentTarget as HTMLTableRowElement).querySelector("button")?.focus({ preventScroll: true });
    const next = selectScrollRow(condensedIDs, selectedReports, selectionAnchor, index,
      event.shiftKey, event.ctrlKey || event.metaKey);
    selectedReports = next.rows;
    selectionAnchor = next.anchor;
  }

  function condensedCopyText() {
    return condensedRows.filter(({ row }) => !selectedReports.size || selectedReports.has(row.killID))
      .map(({ cells }) => cells.join("\t")).join("\n");
  }

  function copyCondensed(event: ClipboardEvent) {
    const text = condensedCopyText();
    if (!event.clipboardData || !text) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  }

  function condensedShortcut(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if ((!event.ctrlKey && !event.metaKey) || event.altKey || (key !== "a" && key !== "c")) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "a") selectedReports = new Set(condensedIDs);
    else copy(condensedCopyText());
  }

  function activateByKeyboard(event: MouseEvent, report: CombatLogReport) {
    if (event.detail !== 0) return;
    event.stopPropagation();
    flow.openCombatReport(report, event.shiftKey);
  }

  function measureColumns(): number[] {
    if (!table) return autoWidths;
    const range = document.createRange();
    const widthOf = (element: Element) => {
      range.selectNodeContents(element);
      return Math.ceil(range.getBoundingClientRect().width) + 16;
    };
    const measured = [...table.querySelectorAll("thead .column-title")].map(label => Math.max(32, widthOf(label)));
    for (const row of table.tBodies[0]?.rows ?? []) {
      [...row.cells].forEach((cell, index) => {
        const label = cell.querySelector(".column-text");
        if (label) measured[index] = Math.max(measured[index] ?? 32, widthOf(label));
      });
    }
    autoWidths = measured;
    return measured;
  }
  $effect(() => {
    if (table && condensedRows.length && columnTitles.length) untrack(measureColumns);
  });
  function fitColumn(index: number) {
    const width = measureColumns()[index];
    if (width !== undefined) widthsSetting.set(columnTitles[index]!, width);
  }

  function startResize(event: PointerEvent, index: number) {
    if (event.button !== 0 || !list || !table) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLButtonElement;
    const cell = handle.closest("th")!.getBoundingClientRect();
    capturePointer(handle, event.pointerId);
    resizing = { index, pointer: event.pointerId, start: event.clientX, edge: cell.right, left: cell.left,
      width: cell.width, guide: cell.right - table.getBoundingClientRect().left };
  }
  function moveResize(event: PointerEvent) {
    if (!resizing || resizing.pointer !== event.pointerId || !list || !table) return;
    const { edge, start, left, index } = resizing;
    // The first native header has no overlap. Its four-pixel half handle adds to the minimum.
    const minimum = minColumnWidth + (index === 0 ? 4 : 0);
    const right = Math.max(left + minimum, list.getBoundingClientRect().right - minColumnWidth);
    const target = Math.max(left + minimum, Math.min(right, edge + event.clientX - start + 2));
    resizing.width = target - left;
    resizing.guide = target - table.getBoundingClientRect().left;
  }
  function endResize(event: PointerEvent, cancelled = false) {
    if (!resizing || resizing.pointer !== event.pointerId) return;
    if (!cancelled && event.clientX !== resizing.start) {
      moveResize(event);
      widthsSetting.set(columnTitles[resizing.index]!, Math.round(resizing.width));
    }
    resizing = null;
    releasePointer(event.currentTarget as HTMLButtonElement, event.pointerId);
  }

  function changeSort(index: number) {
    sortSetting.set(columnTitles[index]!, index === sortColumn && !$sortPreference.reversed);
  }

  function save() {
    try { localStorage.setItem(settingKey, JSON.stringify({ mode, condensed })); } catch { /* this visit only */ }
  }
  function reloadFilter() {
    clearTimeout(filterTimer);
    filterTimer = undefined;
    if (filter !== requestedFilter) void load(cursor, page);
  }
  function changeFilter() {
    filterTimer ??= setTimeout(reloadFilter, 400);
  }
  function clearFilter() {
    filter = "";
    filterInput.focus();
    changeFilter();
  }
  function resetPages() {
    pageCeilings = [];
    cursor = null;
    page = 0;
    rows = null;
    void load();
  }
  async function load(offset: number | null = null, index = 0) {
    clearTimeout(filterTimer);
    filterTimer = undefined;
    const query = filter;
    requestedFilter = query;
    const scrollRange = list ? list.scrollHeight - list.clientHeight : 0;
    const scrollProportion = list && scrollRange > 0 ? list.scrollTop / scrollRange : 0;
    const current = ++sequence;
    loading = true;
    failedPage = null;
    error = "";
    try {
      const answer = await flow.personalCombatLog(mode, offset);
      if (current !== sequence) return;
      flow.requestNames(combatReportNameRefs(answer));
      flow.requestSystemSecurity(answer.flatMap(row => row.solarSystemID ? [row.solarSystemID] : []));
      loadedAt = unixMsToFiletime(Date.now());
      if (answer.length && pageCeilings[index] === undefined) {
        pageCeilings[index] = Math.max(...answer.map(row => row.killID)) + 1;
      }
      cursor = offset;
      page = index;
      appliedFilter = query;
      rows = answer;
      selectedReports = new Set();
      selectionAnchor = null;
      void tick().then(() => {
        if (sequence === current && list) list.scrollTop = scrollProportion * (list.scrollHeight - list.clientHeight);
      });
      if (!condensed) {
        if (answer.some(row => row.solarSystemID !== null)) {
          void flow.loadStarMap().then(read => { if (sequence === current) map = read; }).catch(() => {});
        }
        const hullIDs = new Set<number>();
        const corporationIDs = new Set<number>();
        const allianceIDs = new Set<number>();
        for (const row of answer) {
          if (row.victimShipTypeID !== null && !shipMeta.has(row.victimShipTypeID)) hullIDs.add(row.victimShipTypeID);
          const loss = lossOf(row);
          const corporationID = loss ? row.finalCorporationID : row.victimCorporationID;
          const allianceID = loss ? row.finalAllianceID : row.victimAllianceID;
          if (corporationID !== null) corporationIDs.add(corporationID);
          if (allianceID !== null) allianceIDs.add(allianceID);
        }
        if (hullIDs.size) void flow.typeFacts([...hullIDs]).then(facts => {
          if (sequence === current && facts) {
            const known = new Map(shipMeta);
            for (const [typeID, fact] of facts) known.set(typeID, fact?.metaGroupID ?? null);
            shipMeta = known;
          }
        }).catch(() => {});
        const options = flow.requestOptions();
        if (corporationIDs.size) void corpTickers([...corporationIDs], false, options).then(({ tickers }) => {
          if (sequence === current) corporationShortNames = { ...corporationShortNames, ...tickers };
        }).catch(() => {});
        if (allianceIDs.size) void allianceTickers([...allianceIDs], false, options).then(({ tickers }) => {
          if (sequence === current) allianceShortNames = { ...allianceShortNames, ...tickers };
        }).catch(() => {});
      }
      void Promise.all(answer.map(async row => [row.killID, await combatReportHash(row)] as const))
        .then(result => { if (sequence === current) hashes = new Map(result); }).catch(() => {});
    } catch (cause) {
      if (sequence === current) {
        error = panelErrorWords(cause);
        failedPage = { offset, index };
      }
    }
    finally { if (sequence === current) loading = false; }
  }
  onMount(() => {
    flow.requestWords([...Object.values(labels), ...fields.map(field => "UI/Common/" + field), "UI/Common/Unknown",
      ...COMBAT_REPORT_WORDS, ...INTERVAL_WORD_LABELS, ...SHORT_INTERVAL_WORD_LABELS,
      ...["ShipAndTime", "CharacterAndTime", "ShipAndWeapon", "ShipAndSolarSystem", "SolarSystem", "Unknown", "CorpAndAlliance", "CorpOrAlliance"].map(key => entryPath + key),
      ...["Days", "RightNow"].map(key => agePath + key), ...Object.keys(missing).map(key => tabPath + key),
      ...["CondensedCombatLog", "NoKillsFound", "NoLossesFound", "ViewMore", "ViewPrevious"].map(key => tabPath + key)]);
    void load();
    void document.fonts.ready.then(() => { if (table) measureColumns(); });
    return () => { sequence++; clearTimeout(filterTimer); menu.close(); };
  });

  function showOpponent(row: CombatLogReport) {
    const loss = row.victimCharacterID === pilot;
    const characterID = loss ? row.finalCharacterID : row.victimCharacterID;
    const corporationID = loss ? row.finalCorporationID : row.victimCorporationID;
    if (characterID) showInfo({ kind: "character", characterID });
    else if (corporationID) showInfo({ kind: "corporation", corporationID });
    else if (!loss && row.victimAllianceID) showInfo({ kind: "alliance", allianceID: row.victimAllianceID });
  }
  const copy = (text: string) => void navigator.clipboard.writeText(text).catch(cause => { error = panelErrorWords(cause); });
  async function copyReport(row: CombatLogReport) {
    try {
      copy(await combatReportText(row, $names, $words.templates, flow.typeFacts));
    } catch (cause) { error = panelErrorWords(cause); }
  }
  async function copyExternal(row: CombatLogReport) {
    try {
      copy(await flow.externalCombatReportLink(row, hashes.get(row.killID)));
    } catch (cause) { error = panelErrorWords(cause); }
  }
  function menuFor(event: MouseEvent, row: CombatLogReport) {
    event.preventDefault();
    const entries: ContextEntry[] = [];
    if (!condensed) entries.push({ label: word(labels.info, "Show Info"), run: () => showOpponent(row) }, null);
    entries.push({ label: word(condensed ? labels.condensedCopy : labels.copy, "Copy Kill Information"), run: () => void copyReport(row) },
      { label: word(labels.external, "Copy External Kill Link"), run: () => void copyExternal(row) });
    menu.open(event.clientX, event.clientY, entries);
  }
  function drag(event: DragEvent, row: CombatLogReport) {
    const hash = hashes.get(row.killID);
    if (!hash) return;
    const typeName = type(row.victimShipTypeID) || missingWord("UnknownShip");
    const charName = owner(row.victimCharacterID) || missingWord("UnknownName");
    const text = row.victimCharacterID === null
      ? label(labels.structureLink, "Kill: {typeName}", { typeName })
      : label(labels.characterLink, "Kill: {charName} ({typeName})", { charName, typeName });
    startLinkDrag(event, combatReportUrl(row.killID, hash), text);
  }
</script>

<section class="combat-log">
  <div class="combat-options">
    <label><select aria-label={word(labels.kills, "Show Kills") + " / " + word(labels.losses, "Show Losses")}
      data-ui-pointer={CHARACTER_SHEET_POINTERS.combatFilter} value={mode} onchange={event => {
        mode = event.currentTarget.value === "losses" ? "losses" : "kills";
        save(); resetPages();
      }}>
      <option value="kills">{word(labels.kills, "Show Kills")}</option>
      <option value="losses">{word(labels.losses, "Show Losses")}</option>
    </select></label>
    <div class="combat-filter">
      <img class="filter-icon" src={filterIcon} width="16" height="16" alt="" />
      <input type="search" aria-label={word(labels.filter, "Search")} placeholder={word(labels.filter, "Search")}
        maxlength={37} bind:this={filterInput} bind:value={filter} oninput={changeFilter} onblur={reloadFilter}
        onkeydown={event => { if (event.key === "Enter" && !event.isComposing) reloadFilter(); }} />
      {#if filter}
        <button type="button" class="clear-filter" title={word(labels.clearFilter, "Clear")}
          aria-label={word(labels.clearFilter, "Clear")} onmousedown={event => event.preventDefault()} onclick={clearFilter}>
          <img src={clearFilterIcon} width="16" height="16" alt="" />
        </button>
      {/if}
    </div>
    <label class="condensed"><input type="checkbox" bind:checked={condensed} onchange={() => {
      save(); resetPages();
    }} /> {word(tabPath + "CondensedCombatLog", "Condensed Combat Log")}</label>
  </div>
  <div class="combat-list" bind:this={list}>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if failedPage}
    {@const retry = failedPage}
    <button type="button" class="retry-page" onclick={() => void load(retry.offset, retry.index)}>Retry</button>
  {/if}
  {#if loading && rows === null}<p role="status">Loading combat log…</p>
  {:else if !shown.length && !error}<p>{mode === "kills" ? word(tabPath + "NoKillsFound", "No kills found") : word(tabPath + "NoLossesFound", "No losses found")}</p>
  {:else if condensed}
    <div class="condensed-table">
    <table bind:this={table} style:width={columnWidths.reduce((total, width) => total + width, 0) + "px"}>
      <colgroup>{#each columnWidths as width}<col style:width={width + "px"} />{/each}</colgroup>
      <thead><tr>{#each columnTitles as title, index}
        <th scope="col" aria-sort={sortColumn === index ? $sortPreference.reversed ? "descending" : "ascending" : undefined}>
          <button type="button" class="column-sort"
            onclick={event => { if (event.detail < 2) changeSort(index); }} ondblclick={() => fitColumn(index)}>
            <span class="column-title">{title}</span>{#if sortColumn === index}
              <span class="sort-arrow" aria-hidden="true">{$sortPreference.reversed ? "▼" : "▲"}</span>
            {/if}
          </button>
          <button type="button" class="column-resize" aria-label={"Resize " + title}
            onpointerdown={event => startResize(event, index)} onpointermove={moveResize} onpointerup={endResize}
            onpointercancel={event => endResize(event, true)} onlostpointercapture={event => endResize(event, true)}
            onclick={event => { if (event.detail === 0) fitColumn(index); }} ondblclick={() => fitColumn(index)}></button>
        </th>
      {/each}</tr></thead>
      <tbody>{#each condensedRows as { row, cells }, index (row.killID)}
        <tr data-combat-report={row.killID} draggable={hashes.has(row.killID)}
          class:selected={selectedReports.has(row.killID)} onclick={event => selectReport(event, index)}
          ondragstart={event => drag(event, row)} oncontextmenu={event => menuFor(event, row)} ondblclick={event => flow.openCombatReport(row, event.shiftKey)}>
          {#each cells as cell, index}
            <td>{#if index === 2}<button type="button" class="column-text" oncopy={copyCondensed} onkeydown={condensedShortcut}
              onclick={event => activateByKeyboard(event, row)}>{cell}</button>
            {:else}<span class="column-text">{cell}</span>{/if}</td>
          {/each}
        </tr>
      {/each}</tbody>
    </table>
    {#if resizing}<div class="column-guide" style:left={resizing.guide + "px"}></div>{/if}
    </div>
  {:else}
    {#each shown as row (row.killID)}
      {@const loss = lossOf(row)}
      {@const hullID = row.victimShipTypeID}
      {@const badge = hullID === null ? null : techLevelIcon(shipMeta.get(hullID))}
      <div class="kill-entry" data-combat-report={row.killID} role="group" draggable={hashes.has(row.killID)}
        ondragstart={event => drag(event, row)} oncontextmenu={event => menuFor(event, row)} ondblclick={event => flow.openCombatReport(row, event.shiftKey)}>
        <span class="kill-icon">
          {#if hullID !== null}
            <TypeIcon typeID={hullID} name={type(hullID)} size="md" imageUrl={typePictureUrl(hullID)} />
            {#if badge}<img class="ship-badge" src={clientTexture(badge.path)} alt="" title={badge.hint} />{/if}
          {/if}
        </span>
        <span class="lines">
          <button type="button" onclick={event => activateByKeyboard(event, row)}><LabelText markup={headline(row, loss)} /></button>
          <span><LabelText markup={affiliations(row, loss)} /></span>
          <span><LabelText markup={shipLine(row, loss)} /></span>
        </span>
      </div>
    {/each}
  {/if}
  </div>
  {#if page > 0 || (rows?.length ?? 0) >= pageSize}
    <div class="pages">
      {#if page > 0}
        <button type="button" class="previous" disabled={loading}
          aria-label={word(tabPath + "ViewPrevious", "Previous")} title={word(tabPath + "ViewPrevious", "Previous")}
          onclick={() => void load(pageCeilings[page - 1] ?? null, page - 1)}>
          <img src="/client-res/ui/texture/icons/23_64_1.png" alt="" />
        </button>
      {/if}
      {#if rows && rows.length >= pageSize}
        <button type="button" class="next" disabled={loading}
          aria-label={word(tabPath + "ViewMore", "View More")} title={word(tabPath + "ViewMore", "View More")}
          onclick={() => { if (rows?.length) void load(Math.min(...rows.map(row => row.killID)), page + 1); }}>
          <img src="/client-res/ui/texture/icons/23_64_2.png" alt="" />
        </button>
      {/if}
    </div>
  {/if}
</section>

<style>
  .combat-log { display: flex; flex: 1; flex-direction: column; min-height: 0; }
  .combat-list { flex: 1; min-height: 0; overflow: auto; }
  .combat-options { display: grid; grid-template-columns: 1fr auto; gap: 6px; margin-bottom: 8px; }
  .combat-filter { position: relative; width: 150px; }
  .combat-filter input { box-sizing: border-box; width: 100%; padding-inline: 24px; }
  .combat-filter input::-webkit-search-cancel-button { display: none; }
  .filter-icon, .clear-filter { position: absolute; top: 50%; transform: translateY(-50%); }
  .filter-icon { left: 4px; pointer-events: none; }
  .clear-filter { display: grid; place-items: center; right: 2px; width: 22px; height: 22px;
    min-height: 0; padding: 0; border: 0; background: transparent; cursor: pointer; }
  .condensed { grid-column: 1 / -1; }
  .kill-entry { display: flex; gap: 4px; min-height: 46px; padding: 2px 0; }
  .kill-icon { flex: 0 0 42px; height: 42px; position: relative; }
  .kill-icon::after { content: ""; position: absolute; inset: 0; border: 1px solid rgba(102, 102, 102, 0.5); pointer-events: none; }
  .kill-icon > :global(.type-icon) { width: 100%; height: 100%; }
  .ship-badge { position: absolute; top: 1px; left: 1px; width: 16px; height: 16px; }
  .lines { display: grid; grid-template-rows: repeat(3, 14px); min-width: 0; line-height: 14px; }
  .lines > * { min-height: 0; overflow: hidden; white-space: nowrap; }
  .lines button, td button { background: none; border: 0; padding: 0; color: inherit; text-align: left; }
  .lines button:hover, td button:hover { text-decoration: underline; }
  .condensed-table { position: relative; min-height: 100%; }
  .condensed-table tbody { user-select: none; }
  .condensed-table tr.selected { background: var(--color-panel-2); }
  table { table-layout: fixed; border-collapse: collapse; }
  th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--color-line); white-space: nowrap; }
  th { position: relative; }
  td { overflow: hidden; text-overflow: ellipsis; }
  th button { border: 0; background: none; color: inherit; font: inherit; padding: 0; text-align: left; }
  .column-sort { display: flex; align-items: center; width: 100%; }
  .column-title, td button { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .sort-arrow { flex: none; margin-left: 4px; font-size: 9px; }
  .column-resize { position: absolute; right: -4px; top: 0; width: 8px; height: 100%; min-height: 0; z-index: 1; cursor: col-resize; touch-action: none; }
  .column-resize:hover, .column-resize:focus-visible { background: var(--color-line); }
  .column-guide { position: absolute; inset-block: 0; z-index: 2; width: 2px; background: var(--color-muted); pointer-events: none; }
  .pages { flex: none; display: flex; align-items: center; padding: 0 4px 4px; }
  .pages .next { margin-left: auto; }
  .pages button { display: grid; place-items: center; width: 32px; height: 32px; min-height: 0; padding: 0; }
  .pages img { width: 24px; height: 24px; }
</style>

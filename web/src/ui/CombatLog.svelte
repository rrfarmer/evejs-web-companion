<script lang="ts">
  import { onMount, tick } from "svelte";
  import { allianceTickers, corpTickers } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { unixMsToFiletime } from "../bridge/activity.ts";
  import { BLUE_TIME, INTERVAL_WORD_LABELS, SHORT_INTERVAL_WORD_LABELS, intervalWriters } from "../bridge/timeInterval.ts";
  import { combatReportHash, combatReportUrl, externalCombatReportUrl, type CombatLogReport } from "../bridge/combatLog.ts";
  import { COMBAT_REPORT_WORDS, combatReportDate, combatReportNameRefs, combatReportText } from "../bridge/combatReportPresentation.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { sortScrollRows } from "../bridge/scrollSort.ts";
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

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const words = $derived(store.words), names = $derived(store.names), station = $derived(store.station);
  const labels = {
    kills: "UI/Corporations/Wars/Killmails/ShowKills", losses: "UI/Corporations/Wars/Killmails/ShowLosses",
    characterLink: "UI/Corporations/Wars/Killmails/KillLinkCharacter", structureLink: "UI/Corporations/Wars/Killmails/KillLinkStructure",
    info: "UI/Commands/ShowInfo",
    copy: "UI/Control/Entries/CopyKillInformation", condensedCopy: "UI/CharacterSheet/CharacterSheetWindow/KillsTabs/CopyKillInfo",
    external: "UI/Control/Entries/CopyExternalKillLink", filter: "UI/Common/Search", close: "UI/Common/Buttons/Close",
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
  const columnTitles = $derived(fields.map(field => word("UI/Common/" + field, field)));
  const sortColumn = $derived(Math.max(0, columnTitles.indexOf($sortPreference.by ?? "")));
  const menu = new ContextMenu();
  type Mode = "kills" | "losses";
  // svelte-ignore state_referenced_locally
  const settingKey = `evejs.user.${store.session.get().accountID ?? "local"}.combatLog`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(settingKey) ?? "{}") ?? {}; } catch { return {}; } })();
  let mode = $state<Mode>(saved.mode === "losses" ? "losses" : "kills");
  let condensed = $state(saved.condensed === true);
  let filter = $state("");
  let rows = $state.raw<readonly CombatLogReport[] | null>(null);
  let page = $state(0);
  let cursor: number | null = null;
  let pageCeilings: number[] = [];
  let list: HTMLDivElement | undefined = $state();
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
    const q = filter.toLowerCase();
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

  function changeSort(index: number) {
    sortSetting.set(columnTitles[index]!, index === sortColumn && !$sortPreference.reversed);
  }

  function save() {
    try { localStorage.setItem(settingKey, JSON.stringify({ mode, condensed })); } catch { /* this visit only */ }
  }
  function reloadFilter() {
    if (filterTimer === undefined) return;
    void load(cursor, page);
  }
  function changeFilter() {
    filterTimer ??= setTimeout(reloadFilter, 400);
  }
  function resetPages() {
    pageCeilings = [];
    rows = null;
    void load();
  }
  async function load(offset: number | null = null, index = 0) {
    clearTimeout(filterTimer);
    filterTimer = undefined;
    cursor = offset;
    page = index;
    const scrollRange = list ? list.scrollHeight - list.clientHeight : 0;
    const scrollProportion = list && scrollRange > 0 ? list.scrollTop / scrollRange : 0;
    const current = ++sequence;
    loading = true;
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
      rows = answer;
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
    } catch (cause) { if (sequence === current) { error = panelErrorWords(cause); rows = []; } }
    finally { if (sequence === current) loading = false; }
  }
  onMount(() => {
    flow.requestWords([...Object.values(labels), ...fields.map(field => "UI/Common/" + field), "UI/Common/Unknown",
      ...COMBAT_REPORT_WORDS, ...INTERVAL_WORD_LABELS, ...SHORT_INTERVAL_WORD_LABELS,
      ...["ShipAndTime", "CharacterAndTime", "ShipAndWeapon", "ShipAndSolarSystem", "SolarSystem", "Unknown", "CorpAndAlliance", "CorpOrAlliance"].map(key => entryPath + key),
      ...["Days", "RightNow"].map(key => agePath + key), ...Object.keys(missing).map(key => tabPath + key),
      ...["CondensedCombatLog", "NoKillsFound", "NoLossesFound", "ViewMore", "ViewPrevious"].map(key => tabPath + key)]);
    void load();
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
  async function copyExternal(row: CombatLogReport) {
    try {
      const hash = hashes.get(row.killID) ?? await combatReportHash(row);
      copy(externalCombatReportUrl(row.killID, hash));
    } catch (cause) { error = panelErrorWords(cause); }
  }
  function menuFor(event: MouseEvent, row: CombatLogReport) {
    event.preventDefault();
    const entries: ContextEntry[] = [];
    if (!condensed) entries.push({ label: word(labels.info, "Show Info"), run: () => showOpponent(row) }, null);
    entries.push({ label: word(condensed ? labels.condensedCopy : labels.copy, "Copy Kill Information"), run: () => copy(combatReportText(row, $names, $words.templates)) },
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
    <input type="search" aria-label={word(labels.filter, "Search")} placeholder={word(labels.filter, "Search")}
      maxlength={37} bind:value={filter} oninput={changeFilter} onblur={reloadFilter}
      onkeydown={event => { if (event.key === "Enter") reloadFilter(); }} />
    <label class="condensed"><input type="checkbox" bind:checked={condensed} onchange={() => {
      save(); resetPages();
    }} /> {word(tabPath + "CondensedCombatLog", "Condensed Combat Log")}</label>
  </div>
  <div class="combat-list" bind:this={list}>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if loading && rows === null}<p role="status">Loading combat log…</p>
  {:else if !shown.length && !error}<p>{mode === "kills" ? word(tabPath + "NoKillsFound", "No kills found") : word(tabPath + "NoLossesFound", "No losses found")}</p>
  {:else if condensed}
    <table>
      <thead><tr>{#each columnTitles as title, index}
        <th scope="col" aria-sort={sortColumn === index ? $sortPreference.reversed ? "descending" : "ascending" : undefined}>
          <button type="button" onclick={() => changeSort(index)}>{title}{#if sortColumn === index}
            <span aria-hidden="true">{$sortPreference.reversed ? "▼" : "▲"}</span>
          {/if}</button>
        </th>
      {/each}</tr></thead>
      <tbody>{#each condensedRows as { row, cells } (row.killID)}
        <tr data-combat-report={row.killID} draggable={hashes.has(row.killID)}
          ondragstart={event => drag(event, row)} oncontextmenu={event => menuFor(event, row)} ondblclick={event => flow.openCombatReport(row, event.shiftKey)}>
          {#each cells as cell, index}
            <td>{#if index === 2}<button type="button" onclick={event => flow.openCombatReport(row, event.shiftKey)}>{cell}</button>
            {:else}{cell}{/if}</td>
          {/each}
        </tr>
      {/each}</tbody>
    </table>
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
          <button type="button" onclick={event => flow.openCombatReport(row, event.shiftKey)}><LabelText markup={headline(row, loss)} /></button>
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
  .combat-options input[type="search"] { width: 150px; }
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
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 4px; border-bottom: 1px solid var(--color-line); }
  th button { border: 0; background: none; color: inherit; font: inherit; padding: 0; text-align: left; }
  th button span { padding-inline-start: 4px; font-size: 9px; }
  .pages { flex: none; display: flex; align-items: center; padding: 0 4px 4px; }
  .pages .next { margin-left: auto; }
  .pages button { display: grid; place-items: center; width: 32px; height: 32px; min-height: 0; padding: 0; }
  .pages img { width: 24px; height: 24px; }
</style>

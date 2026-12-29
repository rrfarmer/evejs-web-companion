<script lang="ts">
  // The Journal's incursion global report (journal.py ShowIncursionTab, IncursionTab.GlobalReport, 767 to 802; the
  // incursion info panel's title link opens it, with no tab selected): the filter row (incursionGlobalReportFilter: a
  // Sort By combo, 200 wide, its choice kept (settings.char.ui journalIncursionReportSort, Constellation by default),
  // and the refresh button (Icons/105_32_22.png, its hint RefreshGlobalReport), then a scroll of
  // incursionJournal.GlobalIncursionReportEntry, one per map.GetIncursionGlobalReport incursion: the constellation's
  // header (ReportRowHeader, 20 px), its state upper-cased (Withdrawing, Mobilizing, Established), HUDInfluenceTitle and
  // the SystemInfluenceBar (200 x 10) at its decayed influence, the staging line (ReportRowBody: the system's security in
  // its colour, the system, ReportRowNumJumps or ReportRowSystemUnreachable), the final encounter's mothership at the
  // right, and the delayed reward's loyalty points (NumberLoyaltyPointsAcronym, 18 px; its hint LoyaltyPointsWin).
  // SortIncursionGlobalReport: REPORT_SORT_PARAMETERS (constellation name, LP descending, jumps, influence descending,
  // the staging system's name, security descending). The row's aggressor logo (eveIcon.GetLogoIcon, 64 px, padded 8; its
  // hint FactionStagingRuler) and its buttons at BUTTON_OFFSET 295 (icon 44): the corporation map (OpenMap on the
  // constellation with STARMODE_FRIENDS_CORP), the star map (STARMODE_INCURSION) and the autopilot (starmap.SetWaypoint of
  // the staging system, clearOtherWaypoints) along the bottom, the loyalty points 50 further on along the top. Not here:
  // the LP log button and view (IncursionTab.LPLog).
  import { getContext, onMount, untrack } from "svelte";
  import type { StarMapColorMode } from "../bridge/starMapFilters.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, AgencyIncursion } from "../app/flow.ts";
  import { formatTemplate, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { decayedInfluence } from "../bridge/incursion.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import WalletIncursionLog from "./WalletIncursionLog.svelte";

  let { store, flow, request = 0 }: { store: ClientStore; flow: AppFlow; request?: number } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const ownerLogos = flow.ownerLogos;
  onMount(() => flow.loadOwnerLogos());
  const openStarMapOn = getContext<((locationID: number, mode: StarMapColorMode) => void) | undefined>("openStarMapOn");
  const J = "UI/Incursion/Journal/";
  const SORTS = [
    { label: "UI/Common/Constellation", own: "Constellation", by: 0 },
    { label: J + "StagingSystem", own: "Staging System", by: 4 },
    { label: "UI/Common/Jumps", own: "Jumps", by: 2 },
    { label: "UI/Common/Security", own: "Security", by: 5 },
    { label: "UI/LPStore/LP", own: "LP", by: 1 },
    { label: "UI/Incursion/Common/HUDInfluenceTitle", own: "Influence", by: 3 },
  ] as const;
  const STATE_WORDS = [J + "Withdrawing", J + "Mobilizing", J + "Established"];
  $effect(() => {
    flow.requestWords([...SORTS.map((s) => s.label), "UI/Common/SortBy", J + "RefreshGlobalReport", J + "ReportRowHeader", J + "ReportRowBody",
      J + "ReportRowNumJumps", J + "ReportRowSystemUnreachable", J + "NumberLoyaltyPointsAcronym", J + "LoyaltyPointsWin", ...STATE_WORDS,
      J + "FactionStagingRuler", J + "ShowActiveCorpMembersInMap", J + "ShowOnStarMap", J + "StagingAsAutopilotDestination", J + "ViewLoyaltyPointLog",
      "UI/Incursion/HUD/IncursionFinalEncounterReportHint", "UI/Incursion/HUD/NoIncursionFinalEncounterHint"]);
  });
  const nameOf = (kind: Parameters<typeof resolvedName>[1], id: number) => resolvedName($names.resolved, kind, id, "");
  const word = (label: string, own: string, args: TemplateArguments = {}) => {
    const t = $words.templates[label];
    return typeof t === "string" && t ? plainText(formatTemplate(t, args, { nameOf })) : own;
  };

  // settings.char.ui journalIncursionReportSort
  const sortKey = $derived(`companion.char.${$station.online?.characterID ?? 0}.journalIncursionReportSort`);
  let sortBy = $state(0);
  $effect(() => {
    let saved = NaN;
    try { saved = Number(localStorage.getItem(sortKey)); } catch { /* default */ }
    sortBy = SORTS.some((s) => s.by === saved) ? saved : 0;
  });
  function chooseSort(value: string): void {
    sortBy = Number(value);
    try { localStorage.setItem(sortKey, String(sortBy)); } catch { /* keep it for the window */ }
  }

  // The lpButton (lpstore.png along the top at BUTTON_OFFSET; ViewLoyaltyPointLog): ShowIncursionTab(flag=LPLog,
  // taleID, constellationID) - the Journal's LP log in the report's place, loaded at once for that incursion
  let lpLog = $state<{ readonly tale: number; readonly name: string } | "plain" | null>(null);
  // ShowIncursionTab keeps its flag (settings.char.ui journalIncursionTab: GlobalReport 0 by default, LPLog 2), and the
  // title link passes none, so it opens the view last shown: the LP log without a tale shows its Load hint
  // (incursionLPLogData None) where the window has read none
  const tabKey = $derived(`companion.char.${$station.online?.characterID ?? 0}.journalIncursionTab`);
  function keepTab(flag: 0 | 2): void {
    try { localStorage.setItem(tabKey, String(flag)); } catch { /* keep it for the window */ }
  }
  $effect(() => {
    if (!request) return;
    // only the request is tracked (tabKey reads the station store, which every station write would wake)
    untrack(() => {
      let saved = 0;
      try { saved = Number(localStorage.getItem(tabKey)) || 0; } catch { /* the report */ }
      lpLog = saved === 2 ? "plain" : null;
    });
  });
  type Row = { readonly incursion: AgencyIncursion; readonly lp: number };
  let rows = $state<readonly Row[] | null>(null);
  let failed = $state(false);
  let now = $state(Date.now());
  async function load(): Promise<void> {
    failed = false;
    const all = await flow.agencyIncursions({ distance: 1000, security: -1 }).catch(() => null);
    if (all === null) { failed = true; return; }
    // rewardMgr.GetDelayedRewardsByGroupIDs by the report's reward groups (the incursion page's LP pool)
    const lps = await Promise.all(all.map((i) => i.constellationID === null ? Promise.resolve(null)
      : flow.agencyIncursion(i.constellationID).then((page) => page?.lpPool ?? null).catch(() => null)));
    now = Date.now();
    rows = all.map((incursion, n) => ({ incursion, lp: lps[n] ?? 0 }));
  }
  onMount(() => { void load(); });

  const sorted = $derived.by(() => {
    if (!rows) return [];
    const key = (r: Row): number | string => {
      const i = r.incursion;
      if (sortBy === 0) return i.constellationID ? nameOf("constellation", i.constellationID) : "";
      if (sortBy === 1) return r.lp;
      if (sortBy === 2) return i.jumps ?? Number.POSITIVE_INFINITY;
      if (sortBy === 3) return decayedInfluence(i.report.influence, now);
      if (sortBy === 4) return nameOf("system", i.report.stagingSolarSystemID);
      return i.security ?? 0;
    };
    const reverse = sortBy === 1 || sortBy === 3 || sortBy === 5;
    const out = [...rows].sort((a, b) => { const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
    return reverse ? out.reverse() : out;
  });
</script>

{#if lpLog}
  <WalletIncursionLog {flow} {store} active={true} preset={lpLog === "plain" ? null : lpLog} />
{:else}
<section class="ir">
  <div class="ir-filter">
    <label><small>{word("UI/Common/SortBy", "Sort By")}</small>
      <select data-incursion-report-sort value={String(sortBy)} onchange={(e) => chooseSort((e.currentTarget as HTMLSelectElement).value)}>
        {#each SORTS as s (s.by)}<option value={String(s.by)}>{word(s.label, s.own)}</option>{/each}
      </select></label>
    <button type="button" class="ir-refresh" data-incursion-report-refresh title={word(J + "RefreshGlobalReport", "Refresh")} onclick={() => { keepTab(0); void load(); }}>
      <img alt="" src={clientTexture("res:/UI/Texture/Icons/105_32_22.png")} /></button>
  </div>
  {#if failed}<p role="alert">The incursions could not be read.</p>
  {:else if rows === null}<p role="status">Loading…</p>{/if}
  {#each sorted as { incursion: i, lp } (i.report.taleID || i.report.stagingSolarSystemID)}
    {@const sys = i.report.stagingSolarSystemID}
    {@const influence = decayedInfluence(i.report.influence, now)}
    {@const secColor = i.security === null ? "" : securityStatusColor(i.security)}
    {@const faction = i.report.aggressorFactionID}
    {@const logo = faction ? $ownerLogos?.factions[faction] : undefined}
    <div class="ir-row" data-incursion-report-row={i.constellationID}>
      <div class="ir-faction">{#if faction && logo}<img alt="" data-incursion-report-logo={faction} src={clientTexture(logo)}
        title={word(J + "FactionStagingRuler", "", { faction: nameOf("owner", faction) })} />{/if}</div>
      <div class="ir-middle">
        <div class="ir-head">{word(J + "ReportRowHeader", i.constellationID ? nameOf("constellation", i.constellationID) : "", { constellation: i.constellationID ?? 0 })}</div>
        <div class="ir-small ir-state">{word(STATE_WORDS[i.report.state] ?? STATE_WORDS[2]!, "")}</div>
        <div class="ir-small">{word("UI/Incursion/Common/HUDInfluenceTitle", "Influence")}</div>
        <div class="ir-bar" title={`${Math.round((1 - influence) * 100)}%`}><span class="ir-blue" style:width={`${influence * 100}%`}></span><span class="ir-knob"></span><span class="ir-red"></span></div>
        <div class="ir-small" data-incursion-report-staging>{word(J + "ReportRowBody", "", {
          color: secColor ? `<color=${secColor}>` : "", security: i.security === null ? 0 : shownSecurity(i.security), securityColor: secColor, system: sys,
          distanceAway: i.jumps === null ? word(J + "ReportRowSystemUnreachable", "unreachable") : word(J + "ReportRowNumJumps", `${i.jumps} jumps away`, { jumps: i.jumps }),
        })}</div>
        <img class="ir-final" alt="" style:opacity={i.report.hasFinalEncounter ? 0.75 : 0.25}
          title={word("UI/Incursion/HUD/" + (i.report.hasFinalEncounter ? "IncursionFinalEncounterReportHint" : "NoIncursionFinalEncounterHint"), "")}
          src={clientTexture("res:/UI/Texture/classes/Incursions/iconMothership.png")} />
      </div>
      <button type="button" class="ir-btn top" style:left="295px" data-incursion-report-button="lplog" title={word(J + "ViewLoyaltyPointLog", "")}
        onclick={() => { keepTab(2); lpLog = { tale: i.report.taleID, name: i.constellationID ? nameOf("constellation", i.constellationID) : "" }; }}><img alt="" src={clientTexture("res:/ui/Texture/WindowIcons/lpstore.png")} /></button>
      <button type="button" class="ir-btn" style:left="295px" data-incursion-report-button="corpmap" title={word(J + "ShowActiveCorpMembersInMap", "")}
        onclick={() => { if (i.constellationID) openStarMapOn?.(i.constellationID, "corpmembers"); }}><img alt="" src={clientTexture("res:/ui/Texture/WindowIcons/corpmap.png")} /></button>
      <button type="button" class="ir-btn" style:left="345px" data-incursion-report-button="map" title={word(J + "ShowOnStarMap", "")}
        onclick={() => { if (i.constellationID) openStarMapOn?.(i.constellationID, "incursion"); }}><img alt="" src={clientTexture("res:/ui/Texture/WindowIcons/map.png")} /></button>
      <button type="button" class="ir-btn" style:left="395px" data-incursion-report-button="autopilot" title={word(J + "StagingAsAutopilotDestination", "")}
        onclick={() => flow.setDestination(sys)}><img alt="" src={clientTexture("res:/ui/Texture/WindowIcons/ships.png")} /></button>
      <div class="ir-lp" data-incursion-report-lp title={word(J + "LoyaltyPointsWin", "")}>{word(J + "NumberLoyaltyPointsAcronym", `${lp.toLocaleString("en-US")} LP`, { points: lp.toLocaleString("en-US") })}</div>
    </div>
  {/each}
</section>
{/if}

<style>
  .ir-filter { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; padding: 0 4px 6px; }
  .ir-filter label { display: flex; flex-direction: column; width: 200px; }
  .ir-filter small { font-size: 10px; opacity: 0.6; }
  .ir-refresh { all: unset; cursor: pointer; width: 24px; height: 24px; }
  .ir-refresh img { width: 24px; height: 24px; }
  .ir-row { position: relative; display: flex; min-height: 114px; border-bottom: 1px solid rgb(255 255 255 / 0.1); }
  .ir-faction { width: 64px; height: 64px; padding: 8px; flex: none; }
  .ir-faction img { width: 64px; height: 64px; display: block; }
  .ir-btn { all: unset; cursor: pointer; position: absolute; bottom: 8px; width: 44px; height: 44px; }
  .ir-btn img { width: 44px; height: 44px; display: block; }
  .ir-btn.top { bottom: auto; top: 8px; }
  .ir-middle { position: relative; width: 200px; padding-top: 8px; overflow: hidden; }
  .ir-head { font-size: 20px; color: rgb(255 255 255 / 0.9); }
  .ir-small { font-size: 13px; color: rgb(255 255 255 / 0.7); }
  .ir-state { text-transform: uppercase; }
  .ir-bar { display: flex; width: 200px; height: 10px; margin: 4px 0; }
  .ir-blue { background: rgb(0 255 255 / 0.25); }
  .ir-knob { width: 1px; background: rgb(128 128 128); }
  .ir-red { flex: 1; background: rgb(255 0 0 / 0.25); }
  .ir-final { position: absolute; right: 3px; top: 11px; width: 32px; height: 32px; }
  .ir-lp { position: absolute; left: 345px; top: 8px; width: 105px; height: 44px; padding: 4px; box-sizing: border-box; display: flex; align-items: center; justify-content: flex-end; font-size: 18px; }
</style>

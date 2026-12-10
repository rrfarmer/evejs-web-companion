<script lang="ts">
  // agencyNew/ui/contentPages/contentPageCombatAnomalies.ContentPageCombatAnomalies (a SingleColumnContentPage): the
  // left column its filters (BaseFiltersCont: the location and the security status, Reset All) over the Information
  // section (UI/Agency/CombatSiteTypes); the scroll section (CONTENTCARD_WIDTH + 31) "Showing X results" and the systems'
  // cards (AnomalySystemContentCard: the system and its security, the jumps, NumberOfAnomaliesInSystem); and the info
  // container (CombatAnomalyInfoContainer, 400, "Sites in system"): the system's line, its sites' list (150 high: each
  // site's name, UnknownCombatAnomaly for one only counted), the first chosen; the chosen site's Difficulty
  // (UI/Agency/ContentDifficulty: LevelX, or Unknown) and Roaming Enemies (its faction, or Unknown), and the system's
  // primary button (Set Destination / Destination Set elsewhere, Undock in a station of the system).
  // The ore anomalies and ice belts (ContentPageOreAnomalies / ContentPageIceBelts, ContentPageResourceHarvesting): the
  // card's bottom NumberOfBeltsInSystem and the system's resource types' 20 px icons (eight, then a plus); the info
  // container ResourceHarvestingInfoContainer (Belts in system, 100 high, UnknownOreAnomaly / UnknownIceBelt), the chosen
  // belt's types (Ore types in belt: a two-column grid, each its icon and name; Unknown for none) and the enemies; the
  // Information section ProbeScanning, or IceAvailability and IceReprocessing.
  // The cosmic signatures (ContentPageSignatures, SignatureInfoContainer): NumberOfSignaturesInSystem, Signatures in
  // system (each the signature's targetID, its icon in GetResultColor of its signal strength; UnknownCosmicSignature for
  // one only counted) and the SignaturesNote warning in WARNING_ORANGE; Information ProbeScanning and SignatureTypes.
  // The escalations (ContentPageEscalations, no filters; EscalationInfoContainer 450 wide): NumberOfEscalationsInSystem,
  // the EscalationDescription warning (the system's name) over Escalations in system (100 high), Expires in (the time
  // left, short), Difficulty and the hostiles.
  // The Homefront operations (ContentPageHomefrontSites, HomefrontSitesFiltersCont - no security filter): the card's
  // NumberOfSitesInSystem; HomefrontSiteInfoContainer: the sites, the chosen one's gameplay description (under
  // UI/Dungeons/GameplayDescriptionHeader) and its lore (UI/Common/Description); the Information the archetype's title.
  // Not here (later parts): the region distance, the system's other actions in it (warp to a scanned site), the enemy's
  // logo and the region's pirate faction for a belt (GetPirateFactionsOfRegion), the tooltips,
  // the extra types' tooltip, the signature pages.
  import { onDestroy } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText, type TemplateArguments } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { shownSecurity } from "../bridge/systemSecurity.ts";
  import { isCorporationOwner } from "../bridge/mail.ts";
  import { unixMsToFiletime } from "../bridge/activity.ts";
  import { SHORT_INTERVAL_WORD_LABELS, shortIntervalWriter, shortWrittenInterval } from "../bridge/timeInterval.ts";
  import { DISTANCE, ANY, SECURITY_FILTER } from "../bridge/agencyAgents.ts";
  import { DEFAULT_SITE_FILTERS, type AgencySite, type AgencySiteFilters, type AgencySiteSystem, type SiteTrackerKind } from "../bridge/agencySites.ts";
  import { resultColor } from "../bridge/probeResults.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import DungeonTrackButton from "./DungeonTrackButton.svelte";
  import { trackedJobsChanged } from "./jobTracking.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { clientTexture } from "../play/window.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { showInfo, type InfoSubject } from "./showInfo.ts";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";

  let { store, flow, kind = "combat", filters = $bindable(DEFAULT_SITE_FILTERS), onShowSystem, onShowMapBrowser }: {
    store: ClientStore;
    flow: AppFlow;
    kind?: SiteTrackerKind | "signature" | "escalation" | "belts";
    filters?: AgencySiteFilters;
    onShowSystem?: (systemID: number) => void;
    onShowMapBrowser?: (systemID: number) => void;
  } = $props();
  const escalations = $derived(kind === "escalation");
  const locationMenu = new ContextMenu();
  const systemInfoIcon = clientTexture("res:/UI/Texture/Icons/38_16_208.png");
  const ownerLogos = $derived(flow.ownerLogos);
  $effect(() => { if (escalations) flow.loadOwnerLogos(); });
  let bookmark = $state.raw<BookmarkPlace | null>(null);
  onDestroy(() => locationMenu.close());
  const homefront = $derived(kind === "homefront");
  const belts = $derived(kind === "ore" || kind === "ice" || kind === "belts");
  // ContentPageAsteroidBelts: the belts are the system's own celestials, each named by LocationAsteroidBeltFormatter.
  const asteroidBelts = $derived(kind === "belts");
  // AsteroidBeltFiltersCont._GetOreTypeOptions: Any, then ORE_TYPES_BY_VALUE's types sorted by name.
  const ORE_TYPES_BY_VALUE = [1230, 1228, 1224, 18, 1227, 20, 1226, 1231, 21, 1229, 1232, 1225, 19, 1223, 22, 11396];
  $effect(() => { if (asteroidBelts) flow.requestNames(ORE_TYPES_BY_VALUE.map((id) => ({ kind: "type" as const, id }))); });
  const oreOptions = $derived([...ORE_TYPES_BY_VALUE].sort((a, b) => resolvedName($names.resolved, "type", a, "").localeCompare(resolvedName($names.resolved, "type", b, ""))));
  const roman = (n: number): string => { let out = "", left = n; for (const [v, r] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) while (left >= v) { out += r; left -= v; } return out; };
  const signatures = $derived(kind === "signature");
  const UNKNOWN = { combat: "UI/Agency/UnknownCombatAnomaly", ore: "UI/Agency/UnknownOreAnomaly", ice: "UI/Agency/UnknownIceBelt", signature: "UI/Agency/UnknownCosmicSignature", escalation: "UI/Common/Unknown", homefront: "UI/Common/Unknown", belts: "UI/Common/Unknown" } as const;
  const INFO = { combat: ["UI/Agency/CombatSiteTypes"], ore: ["UI/Agency/ProbeScanning"], ice: ["UI/Agency/IceAvailability", "UI/Agency/IceReprocessing"],
    signature: ["UI/Agency/ProbeScanning", "UI/Agency/SignatureTypes"], escalation: [], homefront: [], belts: ["UI/Agency/OreAvailability", "UI/Common/ItemTypes/Minerals"] } as const;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const waypoints = flow.waypoints;
  // svelte-ignore state_referenced_locally
  const warpDistance = flow.warpDistance;
  // svelte-ignore state_referenced_locally
  const anomaliesChanged = flow.agencyAnomaliesChanged;
  const expeditionsChanged = $derived(flow.expeditionsChanged);

  const word = (label: string, args: TemplateArguments = {}) => plainText(formatTemplate($words.templates[label] ?? "", args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }));
  let systems = $state<readonly AgencySiteSystem[] | null | undefined>(undefined);
  let chosen = $state<number | null>(null), site = $state(0);
  let escalationID = $state<number | null>(null);
  let now = $state(unixMsToFiletime(Date.now()));

  const isExpired = (entry: AgencySite | null | undefined, at: bigint) =>
    !!entry?.expiryTime && BigInt(entry.expiryTime) < at;

  const visibleSystems = $derived.by(() => {
    if (!escalations || !systems) return systems;
    return systems.flatMap(system => {
      const sites = system.sites.filter(entry => !isExpired(entry, now));
      return !sites.length ? [] : [sites.length === system.sites.length ? system : { ...system, sites }];
    });
  });

  $effect(() => {
    if (!escalations || !systems?.some(system => system.sites.some(entry => entry?.expiryTime))) return;
    const update = () => { now = unixMsToFiletime(Date.now()); };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  });
  $effect(() => {
    const f = filters, k = kind;
    if (k === "homefront") {
      void hereSystem;
      void docked;
      void $anomaliesChanged;
    } else if (k === "escalation") {
      void $expeditionsChanged;
      void $station.online?.characterID;
    } else systems = undefined;
    let current = true;
    void (k === "signature" ? flow.agencySignatures(f) : k === "escalation" ? flow.agencyEscalations() : k === "belts" ? flow.agencyAsteroidBelts(f) : flow.agencyTrackerSites(k, f)).then((list) => {
      const preserve = k === "homefront" || k === "escalation";
      if (!current || (list === null && preserve && systems)) return;
      const selected = preserve ? list?.find((row) => row.solarSystemID === chosenSystem?.solarSystemID) : null;
      const index = selected?.sites.findIndex((row) => row?.instanceID === chosenSite?.instanceID) ?? -1;
      systems = list;
      chosen = selected?.solarSystemID ?? list?.[0]?.solarSystemID ?? null;
      site = Math.max(index, 0);
      if (k === "escalation") escalationID = null;
    }, () => { if (current && systems === undefined) systems = null; });
    return () => { current = false; };
  });
  const chosenSystem = $derived(visibleSystems?.find(system => system.solarSystemID === chosen) ??
    (escalations ? visibleSystems?.[0] : null) ?? null);
  function openLocationMenu(event: MouseEvent | KeyboardEvent, systemID: number) {
    if (!escalations || !(event.currentTarget instanceof HTMLButtonElement)) return;
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    const bounds = button.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    const name = () => resolvedName(store.names.get().resolved, "system", systemID, String(systemID));
    const [info, ...entries] = mapLocationMenu(store, flow, systemID, name,
      place => { bookmark = place; }, onShowSystem, onShowMapBrowser);
    locationMenu.open(pointer ? event.clientX : bounds.left, pointer ? event.clientY : bounds.bottom,
      [...entries, null, info ?? null], button);
  }

  function locationMenuKey(event: KeyboardEvent, systemID: number) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openLocationMenu(event, systemID);
  }

  const chosenSite = $derived(escalations
    ? chosenSystem?.sites.find(entry => entry?.instanceID === escalationID) ?? chosenSystem?.sites[0]
    : chosenSystem?.sites[site]);
  const hostile = $derived.by(() => {
    const id = chosenSite?.factionID;
    if (!escalations || !id || id === 500021) return null;
    const corporation = isCorporationOwner(id);
    const subject: InfoSubject = corporation ? { kind: "corporation", corporationID: id } : { kind: "faction", factionID: id };
    const type = corporation ? 2 : 30;
    const name = resolvedName($names.resolved, "owner", id, "");
    const path = corporation ? $ownerLogos?.corporations[id] : $ownerLogos?.factionsSmall[id] ?? $ownerLogos?.factions[id];
    return { subject, name, path: path ? clientTexture(path) : null, url: `showinfo:${type}//${id}` };
  });

  let homefrontJobs = $state<ReadonlySet<number>>(new Set());
  $effect(() => {
    if (!homefront) return;
    void hereSystem;
    void docked;
    void $waypoints;
    void $anomaliesChanged;
    void $trackedJobsChanged;
    let current = true;
    void flow.homefrontDungeonJobs().then((jobs) => {
      if (current) homefrontJobs = new Set(jobs.map((job) => job.instanceID));
    }, () => {});
    return () => { current = false; };
  });
  // GetArchetype(dunArchetypeHomefrontSites).titleID: any Homefront site's dungeon's archetype title.
  const archetypeTitle = $derived((systems ?? []).flatMap((s) => Object.values(s.siteTexts ?? {}).map((t) => t.archetypeTitleID)).find((x) => !!x) ?? null);
  $effect(() => {
    flow.requestWords(["UI/Agency/ShowingXResults", "UI/Inflight/Scanner/FilteredResults", "UI/Agency/Location", "UI/Common/NumJumps", "UI/Generic/CurrentSystem",
      "UI/Generic/NoGateToGateRoute", "UI/Agency/NumberOfAnomaliesInSystem", "UI/Agency/SitesInSystem", "UI/Agency/UnknownCombatAnomaly", "UI/Agency/ContentDifficulty",
      "UI/Agency/LevelX", "UI/Common/Unknown", "UI/Agency/RoamingEnemies", "UI/Common/NothingFound", "UI/Common/Location", "UI/Generic/CurrentSystem", "UI/Common/WithinJumps",
      "UI/Agency/ContentOfAnyDistance", "Tooltips/CharacterSheet/SecurityStatus", "UI/Agency/AnySecurity", "UI/Common/HighSec", "UI/Common/LowSec", "UI/Common/NullSec",
      "UI/Calendar/CalendarWindow/Filters", "UI/Commands/ResetAll", "UI/Agency/resetAllPageFilters", "UI/Common/Information", "UI/Agency/CombatSiteTypes",
      "UI/Neocom/UndockBtn", "UI/Inflight/SetDestination", "UI/Inflight/DestinationSet", "UI/Inflight/WarpToBookmark", "UI/Commands/WarpTo", "UI/Inflight/Warping", "UI/Agency/NumberOfBeltsInSystem", "UI/Agency/BeltsInSystem",
      "UI/Agency/OreTypesInBelt", "UI/Agency/NumberOfSignaturesInSystem", "UI/Agency/SignaturesInSystem", "UI/Agency/SignaturesNote", "UI/Agency/NumberOfEscalationsInSystem", "UI/Agency/EscalationsInSystem",
      "UI/Locations/LocationAsteroidBeltFormatter", "UI/Ledger/OreTypeFilter", "UI/Generic/Any", "UI/Agency/EscalationDescription", "UI/Market/Marketbase/ExpiresIn", "UI/Agency/NumberOfSitesInSystem", "UI/Dungeons/GameplayDescriptionHeader", "UI/Common/Description",
      UNKNOWN[kind], ...INFO[kind], ...(escalations ? ["UI/Agency/ExpiresIn", "UI/Inflight/Scanner/Expired", ...SHORT_INTERVAL_WORD_LABELS, ...mapLocationMenuWords] : []), ...(systems ?? []).flatMap((s) => Object.values(s.siteTexts ?? {}).flatMap((t) => [t.descriptionID, t.gameplayDescriptionID, t.archetypeTitleID])).filter((x): x is number => !!x).map((x) => `#${x}`),
      ...(chosenSystem?.sites ?? []).map((s) => s?.dungeonNameID).filter((x): x is number => !!x).map((x) => `#${x}`)]);
  });

  const hereStation = $derived($station.online?.stationID ?? null);
  const hereSystem = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  const docked = $derived($flight.status?.docked ?? hereStation !== null);
  const warping = $derived($flight.status?.shipMode === "WARP");
  const secText = (s: AgencySiteSystem) => (s.security === null ? "" : shownSecurity(s.security).toFixed(1));
  /** GetSystemAndSecurityText. */
  const systemText = (s: AgencySiteSystem) => word("UI/Agency/Location", { location: s.solarSystemID, secStatus: secText(s) });
  /** GetNumJumpsText. */
  const jumpsText = (s: AgencySiteSystem) => (s.solarSystemID === hereSystem ? word("UI/Generic/CurrentSystem")
    : s.jumps !== null ? word("UI/Common/NumJumps", { numJumps: s.jumps }) : word("UI/Generic/NoGateToGateRoute"));
  type Action = "undock" | "setDestination" | "destinationSet" | "warp" | null;
  const LABEL: Record<Exclude<Action, null>, string> = { undock: "UI/Neocom/UndockBtn", setDestination: "UI/Inflight/SetDestination",
    destinationSet: "UI/Inflight/DestinationSet", warp: "UI/Inflight/WarpToBookmark" };
  const escalationActionIcon: Record<Exclude<Action, null>, { path: string; size: number }> = {
    undock: { path: "res:/UI/Texture/Shared/actions/undock.png", size: 24 },
    setDestination: { path: "res:/UI/Texture/eveicon/system_icons/set_destination_16px.png", size: 16 },
    destinationSet: { path: "res:/UI/Texture/eveicon/system_icons/checkmark_16px.png", size: 16 },
    warp: { path: "res:/UI/Texture/eveicon/control_icons/warp_to_16px.png", size: 16 },
  };
  const expeditionActionHint = $derived.by(() => {
    if (!escalations || !chosenSite?.expiryTime) return "";
    const remaining = BigInt(chosenSite.expiryTime) - now;
    if (remaining <= 0n) return word("UI/Inflight/Scanner/Expired");
    return plainText(formatTemplate($words.templates["UI/Agency/ExpiresIn"] ?? "", {
      remaining: { type: "long", value: remaining.toString() },
    }, { nameOf: () => "", writeShortInterval: shortIntervalWriter($words.templates) }));
  });
  function actionOf(s: AgencySiteSystem): Action {
    if (s.solarSystemID === hereSystem) {
      if (docked) return "undock";
      return chosenSite && (escalations || homefront && chosenSite.targetID) ? "warp" : null;
    }
    const last = $waypoints[$waypoints.length - 1];
    return last === s.solarSystemID ? "destinationSet" : "setDestination";
  }
  let busy = $state(false);
  let error = $state<string | null>(null);
  $effect(() => { void chosenSite?.instanceID; error = null; });
  async function act(s: AgencySiteSystem): Promise<void> {
    const action = actionOf(s);
    if (busy || action === null || action === "destinationSet" ||
        (escalations && isExpired(chosenSite, unixMsToFiletime(Date.now())))) return;
    busy = true;
    error = null;
    try {
      if (action === "undock") await flow.undock();
      else if (action === "warp" && escalations && chosenSite) await flow.warpToExpedition(chosenSite.instanceID, s.solarSystemID);
      else if (action === "warp" && chosenSite?.targetID) await flow.warpToProbeResult(chosenSite.targetID, $warpDistance || 0);
      else if (action === "setDestination") await flow.setDestination(s.solarSystemID);
    } catch (cause) {
      error = panelErrorWords(cause);
    } finally { busy = false; }
  }
  function shortLeft(expiry: string): string {
    return shortWrittenInterval(BigInt(expiry) - now, $words.templates) ?? "";
  }
  const set = (patch: Partial<AgencySiteFilters>) => { filters = { ...filters, ...patch }; };
  const DISTANCES = [DISTANCE.currentSystem, DISTANCE.two, DISTANCE.five, DISTANCE.ten, DISTANCE.any];
  const distanceLabel = (v: number) => (v === DISTANCE.currentSystem ? word("UI/Generic/CurrentSystem") : v === DISTANCE.any ? word("UI/Agency/ContentOfAnyDistance") : word("UI/Common/WithinJumps", { numJumps: v }));
  const SECURITIES = [ANY, SECURITY_FILTER.high, SECURITY_FILTER.low, SECURITY_FILTER.nul];
  const securityLabel = (v: number) => word(v === ANY ? "UI/Agency/AnySecurity" : v === SECURITY_FILTER.high ? "UI/Common/HighSec" : v === SECURITY_FILTER.low ? "UI/Common/LowSec" : "UI/Common/NullSec");
</script>

{#if bookmark}
  <BookmarkWindow {store} {flow} place={bookmark} onDone={() => { bookmark = null; }} />
{/if}

<div class="asi">
  {#if !escalations}
  <aside class="asi-left">
    <section class="asi-section">
      <h3>{word("UI/Calendar/CalendarWindow/Filters")}</h3>
      <label><span>{word("UI/Common/Location")}</span>
        <select value={filters.distance} onchange={(e) => set({ distance: Number(e.currentTarget.value) })}>{#each DISTANCES as v (v)}<option value={v}>{distanceLabel(v)}</option>{/each}</select></label>
      {#if asteroidBelts}<label><span>{word("UI/Ledger/OreTypeFilter")}</span>
        <select value={filters.oreType ?? ANY} onchange={(e) => set({ oreType: Number(e.currentTarget.value) })}><option value={ANY}>{word("UI/Generic/Any")}</option>
          {#each oreOptions as t (t)}<option value={t}>{resolvedName($names.resolved, "type", t, "")}</option>{/each}</select></label>{/if}
      {#if !homefront}<label><span>{word("Tooltips/CharacterSheet/SecurityStatus")}</span>
        <select value={filters.security} onchange={(e) => set({ security: Number(e.currentTarget.value) })}>{#each SECURITIES as v (v)}<option value={v}>{securityLabel(v)}</option>{/each}</select></label>{/if}
      <div class="asi-reset"><button type="button" title={word("UI/Agency/resetAllPageFilters")} onclick={() => (filters = DEFAULT_SITE_FILTERS)}>{word("UI/Commands/ResetAll")}</button></div>
    </section>
    <section class="asi-section"><h3>{word("UI/Common/Information")}</h3>{#each INFO[kind] as label (label)}<p class="asi-info">ⓘ {word(label)}</p>{/each}
      {#if homefront && archetypeTitle}<p class="asi-info">ⓘ {word(`#${archetypeTitle}`)}</p>{/if}</section>
  </aside>
  {/if}
  <section class="asi-section asi-scroll">
    <h3>{visibleSystems?.length ? word("UI/Agency/ShowingXResults", { numResults: visibleSystems.length }) : visibleSystems === undefined ? "…" : word("UI/Inflight/Scanner/FilteredResults")}</h3>
    <div class="asi-cards">
      {#each visibleSystems ?? [] as s (s.solarSystemID)}
        <button type="button" class="asi-card" class:on={chosenSystem?.solarSystemID === s.solarSystemID}
          aria-haspopup={escalations ? "menu" : undefined}
          oncontextmenu={event => openLocationMenu(event, s.solarSystemID)}
          onkeydown={event => locationMenuKey(event, s.solarSystemID)}
          onclick={() => {
            if (escalations && chosenSystem?.solarSystemID === s.solarSystemID) return;
            chosen = s.solarSystemID;
            site = 0;
            escalationID = null;
          }}>
          <b>{systemText(s)}</b><span>{jumpsText(s)}</span>
          {#if belts && s.resourceTypeIDs?.length}
            <span class="asi-types">{#each s.resourceTypeIDs.slice(0, 8) as t (t)}<img alt="" title={resolvedName($names.resolved, "type", t, "")} src={typeIconUrl(t)} />{/each}{#if s.resourceTypeIDs.length > 8}<i title={s.resourceTypeIDs.slice(8).map((t) => resolvedName($names.resolved, "type", t, "")).join(", ")}>+</i>{/if}</span>
          {/if}
          <small>{word(homefront ? "UI/Agency/NumberOfSitesInSystem" : escalations ? "UI/Agency/NumberOfEscalationsInSystem" : signatures ? "UI/Agency/NumberOfSignaturesInSystem" : belts ? "UI/Agency/NumberOfBeltsInSystem" : "UI/Agency/NumberOfAnomaliesInSystem", { amount: s.sites.length })}</small>
        </button>
      {/each}
    </div>
  </section>
  <section class="asi-section asi-details" class:wide={escalations}>
    <h3>{word(escalations ? "UI/Agency/EscalationsInSystem" : signatures ? "UI/Agency/SignaturesInSystem" : belts ? "UI/Agency/BeltsInSystem" : "UI/Agency/SitesInSystem")}</h3>
    {#if chosenSystem}{@const s = chosenSystem}{@const action = actionOf(s)}
      {#if escalations}<p class="asi-warning top">⚠ {word("UI/Agency/EscalationDescription", { systemName: resolvedName($names.resolved, "system", s.solarSystemID, "") })}</p>{/if}
      <div class="asi-system">
        <span>{systemText(s)}</span>
        {#if escalations}
          <button type="button" class="asi-system-info" title={word("UI/Commands/ShowInfo")} aria-label={word("UI/Commands/ShowInfo")}
            onclick={() => showInfo({ kind: "mapLocation", typeID: 5, itemID: s.solarSystemID })}
            aria-haspopup="menu" oncontextmenu={event => openLocationMenu(event, s.solarSystemID)}
            onkeydown={event => locationMenuKey(event, s.solarSystemID)}>
            <img src={systemInfoIcon} width="16" height="16" alt="" />
          </button>
        {/if}
      </div>
      <div class="asi-list" class:short={belts || escalations}>
        {#each s.sites as entry, i (i)}
          <button type="button" class="asi-entry" class:on={escalations ? chosenSite === entry : site === i}
            aria-haspopup={escalations ? "menu" : undefined}
            oncontextmenu={event => openLocationMenu(event, s.solarSystemID)}
            onkeydown={event => locationMenuKey(event, s.solarSystemID)}
            onclick={() => { site = i; if (escalations) escalationID = entry?.instanceID ?? null; }}>{#if signatures && entry}<i class="asi-dot" style:background={resultColor(entry.signalStrength ?? 0)}></i>{entry.targetID ?? ""}{:else if asteroidBelts && entry}{word("UI/Locations/LocationAsteroidBeltFormatter", { solarSystemID: s.solarSystemID, romanCelestialIndex: roman(entry.celestialIndex ?? 0), typeID: 15, orbitIndex: entry.orbitIndex ?? 0 })}{:else}{entry ? (entry.dungeonNameID ? word(`#${entry.dungeonNameID}`) : "") : word(UNKNOWN[kind])}{/if}</button>
        {:else}<p class="asi-none">{word("UI/Common/NothingFound")}</p>{/each}
      </div>
      {#if signatures}
        <p class="asi-warning">⚠ {word("UI/Agency/SignaturesNote")}</p>
      {:else if chosenSite !== undefined && belts}
        {@const types = chosenSite ? s.siteResourceTypeIDs?.[chosenSite.instanceID] ?? [] : []}
        <h4>{word("UI/Agency/OreTypesInBelt")}</h4>
        <div class="asi-grid">{#each types as t (t)}<span><img alt="" src={typeIconUrl(t)} />{resolvedName($names.resolved, "type", t, "")}</span>{:else}<span>{word("UI/Common/Unknown")}</span>{/each}</div>
        <h4>{word("UI/Agency/RoamingEnemies")}</h4>
        <p>{chosenSite?.factionID ? resolvedName($names.resolved, "owner", chosenSite.factionID, "") : word("UI/Common/Unknown")}</p>
      {:else if homefront && chosenSite}
        {@const t = s.siteTexts?.[chosenSite.instanceID]}
        {#if t?.gameplayDescriptionID}<h4 title={word(`#${t.gameplayDescriptionID}`)}>ⓘ {word("UI/Dungeons/GameplayDescriptionHeader")}</h4>{/if}
        {#if t?.descriptionID}<h4>{word("UI/Common/Description")}</h4><p>{word(`#${t.descriptionID}`)}</p>{/if}
      {:else if chosenSite !== undefined}
        {#if escalations && chosenSite?.expiryTime}
          <h4>{word("UI/Market/Marketbase/ExpiresIn")}</h4>
          <p>{shortLeft(chosenSite.expiryTime)}</p>
        {/if}
        <h4>{word("UI/Agency/ContentDifficulty")}</h4>
        <p>{chosenSite && chosenSite.difficulty !== null ? word("UI/Agency/LevelX", { level: chosenSite.difficulty }) : word("UI/Common/Unknown")}</p>
        <h4>{word("UI/Agency/RoamingEnemies")}</h4>
        {#if escalations}
          {#if hostile}
            {@const owner = hostile}
            <div class="asi-hostile">
              <button type="button" class="asi-hostile-icon" title={owner.name} aria-label={owner.name}
                onclick={() => showInfo(owner.subject)} draggable="true"
                ondragstart={event => startLinkDrag(event, owner.url, owner.name)}>
                <OwnerPicture name={owner.name} urls={owner.path ? [owner.path] : []} size={32} />
              </button>
              <button type="button" class="asi-hostile-link evelink" onclick={() => showInfo(owner.subject)}>{owner.name}</button>
            </div>
          {:else}
            <p>{word("UI/Common/Unknown")}</p>
          {/if}
        {:else}
          <p>{chosenSite?.factionID ? resolvedName($names.resolved, "owner", chosenSite.factionID, "") : word("UI/Common/Unknown")}</p>
        {/if}
      {/if}
      {#if action || (homefront && chosenSite && homefrontJobs.has(chosenSite.instanceID))}
        <div class="asi-buttons">
          {#if homefront && chosenSite && homefrontJobs.has(chosenSite.instanceID)}
            <DungeonTrackButton {store} {flow} job={{ kind: "homefront", instanceID: chosenSite.instanceID }} />
          {/if}
          {#if action}
            {@const warpingToSite = action === "warp" && warping}
            {@const icon = escalations && !warpingToSite ? escalationActionIcon[action] : null}
            <button type="button" class:asi-expedition-action={escalations}
              title={escalations && (action === "destinationSet" || warpingToSite) ? expeditionActionHint : undefined}
              disabled={busy || action === "destinationSet" || warpingToSite} onclick={() => void act(s)}>
              {#if icon}<img src={clientTexture(icon.path)} width={icon.size} height={icon.size} alt="" />{/if}
              {word(action === "warp" ? warping ? "UI/Inflight/Warping" : escalations ? "UI/Commands/WarpTo" : LABEL.warp : LABEL[action])}
            </button>
          {/if}
        </div>
      {/if}
      {#if error}<p role="status">{error}</p>{/if}
    {/if}
  </section>
</div>

<style>
  .asi { display: flex; gap: 10px; justify-content: center; height: 100%; min-height: 0; }
  .asi-left { width: 300px; flex: none; display: flex; flex-direction: column; gap: 16px; }
  .asi-section { background: rgb(0 0 0 / 0.3); border: 1px solid rgb(255 255 255 / 0.08); padding: 8px 10px; }
  .asi-section h3 { margin: 0 0 8px; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.8; }
  .asi-section label { display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px; font-size: 12px; }
  .asi-section label span { opacity: 0.7; }
  .asi-reset { display: flex; justify-content: flex-end; }
  .asi-info { margin: 0; font-size: 12px; opacity: 0.8; }
  .asi-scroll { width: 331px; flex: none; display: flex; flex-direction: column; min-height: 0; }
  .asi-cards { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 12px; padding-right: 4px; }
  .asi-card { all: unset; box-sizing: border-box; cursor: pointer; width: 300px; height: 86px; flex: none; display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; font-size: 12px;
    background: rgb(255 255 255 / 0.04); border: 1px solid rgb(255 255 255 / 0.1); }
  .asi-card b { font-size: 14px; }
  .asi-card small { margin-top: auto; opacity: 0.7; }
  .asi-card:hover { background: rgb(255 255 255 / 0.08); }
  .asi-card.on { border-color: rgb(255 255 255 / 0.6); background: rgb(255 255 255 / 0.1); }
  .asi-details { width: 400px; flex: none; overflow: auto; }
  .asi-system { display: flex; align-items: center; gap: 4px; height: 22px; margin-bottom: 10px; font-size: 14px; }
  .asi-system-info, .asi-hostile-icon { display: grid; place-items: center; padding: 0; min-height: 0;
    border: 0; background: transparent; cursor: pointer; }
  .asi-system-info { width: 16px; height: 16px; }
  .asi-hostile { display: flex; align-items: center; gap: 8px; }
  .asi-hostile-icon { width: 32px; height: 32px; }
  .asi-hostile-icon > :global(.owner-picture) { background: transparent; }
  .asi-hostile-link { font: inherit; padding: 0; border: 0; background: none; cursor: pointer; }
  .asi-list { height: 150px; overflow: auto; background: rgb(0 0 0 / 0.3); }
  .asi-entry { all: unset; box-sizing: border-box; cursor: pointer; display: block; width: 100%; padding: 4px 8px; font-size: 12px; }
  .asi-entry:hover { background: rgb(255 255 255 / 0.06); }
  .asi-entry.on { background: rgb(255 255 255 / 0.14); }
  .asi-list.short { height: 100px; }
  .asi-details.wide { width: 450px; }
  .asi-warning.top { margin: 0 0 10px !important; }
  .asi-dot { display: inline-block; width: 8px; height: 8px; margin-right: 6px; transform: rotate(45deg); }
  .asi-warning { margin-top: 10px !important; padding: 6px 8px; color: #f39058; border: 1px solid rgb(243 144 88 / 0.5); font-size: 12px !important; }
  .asi-types { display: flex; gap: 0; height: 20px; margin: -2px 0 0 2px; }
  .asi-types img { width: 20px; height: 20px; }
  .asi-types i { width: 20px; text-align: center; font-style: normal; opacity: 0.7; }
  .asi-grid { display: grid; grid-template-columns: repeat(2, max-content); gap: 10px 60px; padding: 5px 0; font-size: 12px; }
  .asi-grid span { display: flex; align-items: center; gap: 6px; }
  .asi-grid img { width: 32px; height: 32px; }
  .asi-none { text-align: center; opacity: 0.6; font-size: 12px; }
  .asi-details h4 { margin: 12px 0 2px; font-size: 12px; font-weight: 400; opacity: 0.7; }
  .asi-details p { margin: 0; font-size: 13px; }
  .asi-buttons { display: flex; justify-content: flex-end; gap: 6px; padding-top: 10px; }
  .asi-expedition-action { display: inline-flex; flex: 1; min-height: 32px; align-items: center; justify-content: center; gap: 6px; }
  .asi-expedition-action img { flex: none; }
</style>

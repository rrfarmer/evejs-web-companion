<script lang="ts">
  // infoPanels/infoPanelLocationInfo.InfoPanelLocationInfo (PANEL_LOCATION_INFO; always available; label
  // UI/Neocom/SystemInfo). Its top row: in the left gutter (LEFTPAD 56) the ExpandButton and the header button -
  // ListSurroundingsBtn, LocationInfo.png (16), hint ListItemsInSystem -; the header (UpdateMainLocationInfo): the
  // system's name (a location link, hint CurrentLocationType), its security status (eveformat
  // solar_system_security_status, hint UI/Map/StarMap/SecurityStatus) with its range's icon
  // (security.client.const get_range_icon_by_security_status: SAFE 1.0 concord_logo, HIGH 0.45-0.94999 high_sec, LOW
  // 0.0001-0.44999 low_sec, NULL -1.0-0.0 null_sec, a wormhole's wormholes, Pochven's triglavian_logo), then the
  // constellation's and the region's traces (GetSolarSystem...TraceDisplayString: " < " and the location link; none in
  // a wormhole region). In normal mode the body (indented by LEFTPAD): UpdateNearestOrStationLocationInfo - docked, the
  // station or structure (a showinfo link, alt CurrentStation); in space, the nearest of the ballpark's asteroid
  // belts, moons, planets and stargates by surface distance (GetNearestBall, checked every 1313 ms; alt Nearest) -,
  // then UpdateSOVLocationInfo: a faction's system its faction (a showinfo link), a wormhole Unclaimable.
  // The header button opens ListSurroundingsBtn's groupByType menu for the system (systemSurroundings.ts, the map's dynamic
  // items: a station's orbit index kept, plus the system's structures). Not here: the claimable systems' sovereignty (sov holders, the
  // defence multiplier), factional warfare's victory points, the dynamic bounty output, the emanation lock, the
  // interference and security tooltips, TiDi, the abyssal and void names.
  import { onDestroy, onMount } from "svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { celestialRouteEntries, isDeprecatedStationType } from "../nav/waypoints.ts";
  import { celestialRowName, surroundingsTailEntries, systemSurroundingsEntries, systemSurroundingsWords, systemThings, type SurroundingThing } from "./systemSurroundings.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { StarMapData } from "../app/api.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { resolvedName } from "../store/names.ts";
  import { clientTexture } from "../play/window.ts";
  import { showInfo } from "./showInfo.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { locationInfoSetting, locationInfoSettingsChanged } from "./locationInfoSettings.ts";
  import { hideLabelShortcutTooltip, showSecurityStatusTooltip, tooltipDue } from "../play/labelShortcutTooltip.ts";
  let { store, flow, compact, onToggle }: { store: ClientStore; flow: AppFlow; compact: boolean; onToggle: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const space = store.space;
  const LABELS = ["UI/Neocom/SystemInfo", "UI/Neocom/ListItemsInSystem", "UI/Map/StarMap/SecurityStatus", "UI/Neocom/Nearest", "UI/Generic/CurrentStation", "UI/Neocom/Unclaimable"];
  const word = (label: string, own: string) => plainText($words.templates[label] ?? "") || own;
  let map = $state<StarMapData | null>(null);
  onMount(() => {
    flow.requestWords([...LABELS, ...systemSurroundingsWords, ...ROUTE_WORDS.map(([path]) => path)]);
    void flow.loadStarMap().then((m) => { map = m; }, () => {});
  });
  const surroundingsMenu = new ContextMenu();
  onDestroy(() => surroundingsMenu.close());
  const ROUTE_WORDS = [["UI/Inflight/SetDestination", "Set Destination"], ["UI/Inflight/AddWaypoint", "Add Waypoint"], ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
    ["UI/Inflight/BookmarkLocation", "Save Location..."], ["UI/Menusvc/SetHomeStation", "Set Home Station"]] as const;
  let bookmark = $state<BookmarkPlace | null>(null);
  let homeStationID = $state<number | null>(null);
  /**
   * A thing's submenu (menusvc.py _CelestialMenu, read natively docked at Jita): Show Info and, for a station or a
   * structure, its route entries, then after a line a station's Save Location... and, docked and not in a Triglavian
   * system (celestialCheckers.OfferSetHomeStation), Set Home Station - in the Map Browser's celestial menu's order.
   */
  function thingMenu(thing: SurroundingThing, here: number | null): (ContextEntry | null)[] {
    const entries: (ContextEntry | null)[] = [{ path: "UI/Commands/ShowInfo", label: word("UI/Commands/ShowInfo", "Show Info"), info: true,
      run: () => showInfo({ kind: "spaceObject", itemID: thing.id, typeID: thing.typeID }) }];
    if ((thing.station && !isDeprecatedStationType(thing.typeID)) || thing.structure) {
      const route = celestialRouteEntries(thing.id, true, here, flow.waypoints.get());
      const [dest, add, remove, save, home] = ROUTE_WORDS;
      if (route.setDestination) entries.push({ path: dest[0], label: word(dest[0], dest[1]), run: () => flow.setDestination(thing.id) });
      if (route.addWaypoint) entries.push({ path: add[0], label: word(add[0], add[1]), run: () => flow.addWaypoint(thing.id) });
      if (route.removeWaypoint) entries.push({ path: remove[0], label: word(remove[0], remove[1]), run: () => flow.clearWaypoints(thing.id) });
      const docked = $flight.status?.docked ?? ($station.online?.stationID != null || $station.online?.structureID != null);
      const late: ContextEntry[] = [];
      if (thing.station) late.push({ path: save[0], label: word(save[0], save[1]), run: () => {
        homeStationID = null;
        flow.requestNames([{ kind: "type", id: thing.typeID }]);
        bookmark = { itemID: thing.id, name: () => thing.name, typeName: () => resolvedName($names.resolved, "type", thing.typeID, "Station"), askIfKnown: true };
      } });
      if (docked && !isPochven) late.push({ path: home[0], label: word(home[0], home[1]), run: () => { bookmark = null; homeStationID = thing.id; } });
      if (late.length) entries.push(null, ...late);
    }
    return entries;
  }
  /** ListSurroundingsBtn (groupByType, useDynamicMapItems): the system's celestials with their orbit indexes and its structures. */
  async function openSurroundings(event: MouseEvent): Promise<void> {
    const target = event.currentTarget as HTMLElement;
    const here = systemID;
    if (here === null) return;
    const [objects, structures] = await Promise.all([flow.mapSystemObjects(here), flow.systemStructures(here).catch(() => [])]);
    const rows = objects.objects.filter((row) => row.itemID !== here);
    await flow.resolveNamesNow([...rows.map((row) => row.itemID >= 60_000_000 && row.itemID < 64_000_000 ? { kind: "station" as const, id: row.itemID } : { kind: "type" as const, id: row.typeID }),
      ...structures.map((s) => ({ kind: "group" as const, id: s.groupID ?? 0 }))]).catch(() => {});
    const systemName = system?.[7] ?? String(here);
    const things = systemThings(rows, structures, (row, isStation) => celestialRowName(row, here, String(systemName), isStation, $words.templates, $names.resolved,
      (id) => { const s = map?.systems.find((x) => x[0] === id)?.[7]; return s === undefined ? undefined : String(s); }));
    const bounds = target.getBoundingClientRect();
    surroundingsMenu.open(bounds.left, bounds.bottom, [...systemSurroundingsEntries({ things, word, homeStationID: null, keepStationOrbit: true,
      showSystemInfo: () => showInfo({ kind: "mapLocation", typeID: 5, itemID: here }),
      sub: (thing) => thingMenu(thing, here),
      groupName: (group) => resolvedName($names.resolved, "group", group, String(group)) }), ...surroundingsTailEntries(store, flow, word)]);
  }
  const systemID = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  const system = $derived(map && systemID ? map.systems.find((s) => s[0] === systemID) ?? null : null);
  const constellation = $derived(map && system ? map.constellations?.find((c) => c[0] === system[6]) ?? null : null);
  const region = $derived(map && system ? map.regions?.find((r) => r[0] === system[5]) ?? null : null);
  const security = $derived(system && typeof system[8] === "number" ? system[8] : null);
  const isWormhole = $derived(systemID !== null && systemID >= 31_000_000 && systemID < 32_000_000);
  const isPochven = $derived(system !== null && system[5] === 10000070);
  // get_range_icon_by_security_status
  const rangeIcon = $derived.by(() => {
    if (isPochven) return "eveicon/faction_logos/triglavian_logo_16px.png";
    if (isWormhole) return "eveicon/category_icons/wormholes_16px.png";
    if (security === null) return null;
    if (security >= 1.0 && security <= 1.0) return "eveicon/faction_logos/concord_logo_16px.png";
    if (security >= 0.45 && security <= 0.94999) return "eveicon/category_icons/high_sec_16px.png";
    if (security >= 0.0001 && security <= 0.44999) return "eveicon/category_icons/low_sec_16px.png";
    if (security >= -1.0 && security <= 0.0) return "eveicon/category_icons/null_sec_16px.png";
    return null;
  });
  // security.client.const get_range_id_by_security_status / RANGE_TAGLINE / RANGE_DESCRIPTION (3698585's words, read from
  // the live client through gridcheck), shown in _security_status_tooltip_panel after the generic delay (250 ms)
  const SECURITY_TEXTS: Record<string, readonly [string, string]> = {
    safe: ["-Safe from others. Responsible for yourself.", "Elevated Security protocols apply in this system in addition to normal {1.0} security status restrictions.\n\nCONCORD prohibits disabling of ship safety, prohibiting all violence between capsuleers. \n\nBe aware that protocols do not apply to illegal hostile operators, and reckless engagement may still result in the destruction of your ship."],
    high: ["-Punished, not prevented", "Controlled space with strong CONCORD enforcement. Illegal aggression triggers a rapid CONCORD response that destroys the offender, but attacks can still occur before punishment arrives. War declarations, suspect mechanics, and suicide strikes are part of life here."],
    low: ["-Limited law enforcement, real risk.", "Empire space with reduced law enforcement. CONCORD does not respond to aggression, though sentry guns guard gates and stations. Pilots can attack more freely, and piracy, faction warfare, and small-scale conflict are common."],
    null: ["-Claim it, defend it.", "No CONCORD presence and no automatic law enforcement. Player alliances claim sovereignty, build infrastructure, and defend territory through force. Bubbles, unrestricted combat, and large-scale wars define daily life."],
    wormhole: ["-Hidden threats, hidden treasures.", "Uncharted systems with no local channel, no CONCORD, and no Capsuleer sovereignty. Rich resources but unknown threats."],
    pochven: ["- Prove fitness through adaptation. ", "A sealed Triglavian region with no CONCORD presence and restricted access. Local communications are altered, standings influence survival, and environmental effects shape combat. A volatile space of shifting control, ambush warfare, and high-risk opportunity."],
  };
  const securityRange = $derived.by((): string | null => {
    if (isPochven) return "pochven";
    if (isWormhole) return "wormhole";
    if (security === null) return null;
    if (security >= 1.0 && security <= 1.0) return "safe";
    if (security >= 0.45 && security <= 0.94999) return "high";
    if (security >= 0.0001 && security <= 0.44999) return "low";
    if (security >= -1.0 && security <= 0.0) return "null";
    return null;
  });
  function secTipOn(ev: MouseEvent): void {
    const el = ev.currentTarget as HTMLElement;
    // tooltipHandler: the generic delay, the renew time while a panel shows or just closed
    tooltipDue(el, () => {
      const texts = securityRange ? SECURITY_TEXTS[securityRange] : null;
      if (!el.isConnected || security === null) return;
      const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
      const description = texts ? esc(texts[1]).replace("{1.0}", `<span style="color:${securityStatusColor(security)}">1.0</span>`).split("\n").join("<br>") : "";
      // UI/SecurityStatus/ShowOnMap with its map link (UI/SecurityStatus/LinkText) - drawn as a link, not yet a working one
      showSecurityStatusTooltip(el, texts ? texts[0] : "", description, `Show <span style="font-weight:700;color:#d98d00">security rules</span> on map.`);
    });
  }
  function secTipOff(): void {
    hideLabelShortcutTooltip();
  }
  const factionID = $derived(system && system[4] ? system[4] : null);
  // SYSTEM_INFO_SHOW_NEAREST_SETTING / SYSTEM_INFO_SHOW_SOVEREIGNTY (ListSurroundingsBtn's checkboxes): the station or
  // nearest line and the sovereignty container shown only while on (UpdateNearestOrStationLocationInfo,
  // UpdateSOVLocationInfo), redrawn as either changes
  const showNearest = $derived.by(() => { void $locationInfoSettingsChanged; return locationInfoSetting($station.online?.characterID, "SystemInfoShowNearest"); });
  const showSovereignty = $derived.by(() => { void $locationInfoSettingsChanged; return locationInfoSetting($station.online?.characterID, "SystemInfoShowSovereignty"); });
  $effect(() => { if (factionID) flow.requestNames([{ kind: "faction", id: factionID }]); });
  // UpdateNearestOrStationLocationInfo
  const docked = $derived($flight.status?.docked === true);
  const dockedAt = $derived(docked ? ($flight.status?.stationID ?? $flight.status?.structureID ?? null) : null);
  const NEARBY = new Set([9, 8, 7, 10]); // groupAsteroidBelt, groupMoon, groupPlanet, groupStargate
  let nearest = $state<{ itemID: number; typeID: number | null; name: string } | null>(null);
  function checkNearest(): void {
    const snap = space.get().snapshot;
    const entities = snap?.entities ?? [];
    const self = entities.find((e) => e.isSelf) ?? null;
    if (!snap || !self) { nearest = null; return; }
    let best: { d: number; e: (typeof entities)[number] } | null = null;
    for (const e of entities) {
      if (e.groupID === null || !NEARBY.has(e.groupID)) continue;
      const d = Math.hypot(e.position.x - self.position.x, e.position.y - self.position.y, e.position.z - self.position.z) - (e.radius ?? 0) - (self.radius ?? 0);
      if (!best || d < best.d) best = { d, e };
    }
    if (!best) { nearest = null; return; }
    if (nearest?.itemID === best.e.itemID) return;
    if (!best.e.name) flow.requestNames([{ kind: "evelocation", id: best.e.itemID }]);
    nearest = { itemID: best.e.itemID, typeID: best.e.typeID, name: best.e.name ?? "" };
  }
  onMount(() => { checkNearest(); const t = setInterval(checkNearest, 1313); return () => clearInterval(t); });

  // UpdateMainHeader: the traces on the first row where they fit - max_width = GetHeaderTextMaxWidth (PANELWIDTH 312 -
  // LEFTPAD 56) - the TiDi indicator's 24 - 4; base = the name's width + the status's width twice (the client counts it
  // twice and the icon not at all); the constellation (+4) on the top row while it is under what is left, the region
  // (+4) there too when it is not more than what then remains; otherwise each on the second 23 high row, top 5
  let sysEl = $state<HTMLElement | undefined>();
  let secEl = $state<HTMLElement | undefined>();
  let constEl = $state<HTMLElement | undefined>();
  let regionEl = $state<HTMLElement | undefined>();
  let rows = $state({ constTop: true, regionTop: true });
  $effect(() => {
    void systemID; void security; void constellation; void region;
    const measure = () => {
      if (!sysEl) return;
      const w = (e: HTMLElement | undefined) => (e ? e.getBoundingClientRect().width : 0);
      let remainder = 312 - 56 - 24 - 4 - (w(sysEl) + 2 * w(secEl));
      const c = constEl ? w(constEl) + 4 : 0;
      const r = regionEl ? w(regionEl) + 4 : 0;
      let next = { constTop: false, regionTop: false };
      if (c < remainder) { remainder -= c; next = { constTop: true, regionTop: !(r > remainder) }; }
      if (next.constTop !== rows.constTop || next.regionTop !== rows.regionTop) rows = next;
    };
    requestAnimationFrame(measure);
    const t = setTimeout(measure, 800);
    return () => clearTimeout(t);
  });

  // DrawUnclaimableSystemInfo: SovHolderIcon (the faction's small logo, eveIconConst.IN_SMALL_ICONS ui_75_32_n, 32 in a
  // 40 cell at 4) and the faction's name (EveLabelMedium) at its width + 4, centred in the 42 high sovInfoContainer
  const SMALL_ICONS: Record<number, number> = { 500001: 1, 500002: 2, 500004: 3, 500003: 4, 500005: 5, 500006: 6, 500007: 7, 500008: 8, 500009: 9,
    500010: 10, 500011: 11, 500012: 20, 500014: 13, 500015: 14, 500016: 15, 500017: 16, 500018: 17, 500019: 18, 500020: 19 };
</script>

<section class="ip-panel">
  <div class="ip-top">
    <div class="ip-gutter">
      <button type="button" class="ip-expand" class:expanded={!compact} aria-label={compact ? "Expand" : "Collapse"} onclick={onToggle}>
        <img alt="" src={clientTexture("res:/UI/Texture/classes/Neocom/arrowDown.png")} /></button>
      <button type="button" class="ip-icon" title={word("UI/Neocom/ListItemsInSystem", "List items in system")} onclick={(e) => void openSurroundings(e)}><img alt="" src={clientTexture("res:/UI/Texture/Classes/InfoPanels/LocationInfo.png")} /></button>
    </div>
    <div class="loc-header">
      {#if systemID && isWormhole && !system}
        <span class="loc-system">{resolvedName($names.resolved, "system", systemID, String(systemID))}</span>
      {:else if systemID}
        <button type="button" class="evelink loc-system" bind:this={sysEl} onclick={() => showInfo({ kind: "mapLocation", typeID: 5, itemID: systemID })}>{system?.[7] ?? resolvedName($names.resolved, "system", systemID, "")}</button>
        <!-- sec_status_cont: the number and the range icon, its LoadTooltipPanel the security panel -->
        <span class="loc-sec-cont" role="note" onmouseenter={secTipOn} onmouseleave={secTipOff}>
          {#if security !== null}<span class="loc-sec" bind:this={secEl} style:color={securityStatusColor(security)}>{shownSecurity(security).toFixed(1)}</span>{/if}
          {#if rangeIcon}<img class="loc-range" alt="" src={clientTexture(`res:/UI/Texture/${rangeIcon}`)} />{/if}
        </span>
        {#if !rows.constTop}<span class="loc-break"></span>{/if}
        {#if constellation && !isWormhole}<span class="loc-trace" bind:this={constEl}>&lt; <button type="button" class="evelink" onclick={() => showInfo({ kind: "mapLocation", typeID: 4, itemID: constellation[0] })}>{constellation[4]}</button></span>{/if}
        {#if rows.constTop && !rows.regionTop}<span class="loc-break"></span>{/if}
        {#if region && !isWormhole}<span class="loc-trace" bind:this={regionEl}>&lt; <button type="button" class="evelink" onclick={() => showInfo({ kind: "mapLocation", typeID: 3, itemID: region[0] })}>{region[4]}</button></span>{/if}
      {/if}
    </div>
  </div>
  {#if !compact}
    <div class="ip-main loc-body">
      {#if !showNearest}
      {:else if docked && dockedAt}
        <button type="button" class="evelink" title={word("UI/Generic/CurrentStation", "Current Station")} onclick={() => showInfo({ kind: "spaceObject", itemID: dockedAt, typeID: null })}>{$station.station?.stationName ?? resolvedName($names.resolved, "evelocation", dockedAt, "")}</button>
      {:else if nearest}
        <button type="button" class="evelink" title={word("UI/Neocom/Nearest", "Nearest")} onclick={() => showInfo({ kind: "spaceObject", itemID: nearest!.itemID, typeID: nearest!.typeID })}>{nearest.name || resolvedName($names.resolved, "evelocation", nearest.itemID, "")}</button>
      {/if}
      {#if !showSovereignty}
      {:else if factionID}
        <div class="loc-sov">{#if SMALL_ICONS[factionID]}<span class="loc-sov-icon"><img alt="" src={clientTexture(`res:/ui/texture/icons/75_32_${SMALL_ICONS[factionID]}.png`)} /></span>{/if}<button type="button" class="evelink" onclick={() => showInfo({ kind: "faction", factionID: factionID! })}>{resolvedName($names.resolved, "faction", factionID, "")}</button></div>
      {:else if isWormhole}
        <div class="loc-sov">{word("UI/Neocom/Unclaimable", "Unclaimable")}</div>
      {/if}
    </div>
  {/if}
</section>

{#if bookmark}
  <BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />
{/if}
{#if homeStationID !== null}
  {#key homeStationID}
    <HomeStationPanel {store} {flow} targetStationID={homeStationID} onClose={() => homeStationID = null} />
  {/key}
{/if}

<style>
  /* the links first: their all: unset must not undo the label sizes below */
  .evelink { all: unset; cursor: pointer; }
  .evelink:hover { text-decoration: underline; }
  /* panels stack with no gap; mainCont padBottom (MAINPADBOTTOM 10) - 118 high in Perimeter on the live client (g283) */
  .ip-panel { pointer-events: auto; margin-bottom: 0; font-family: "EVE Sans Neue", "Segoe UI", sans-serif; }
  .ip-top { display: flex; align-items: flex-start; min-height: 28px; }
  .ip-gutter { display: flex; width: 56px; flex: none; }
  .ip-expand, .ip-icon { all: unset; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; opacity: 0.8; }
  .ip-expand { cursor: pointer; }
  .ip-expand:hover { opacity: 1; }
  .ip-expand img { width: 7px; height: 7px; transform: rotate(-90deg); }
  .ip-expand.expanded img { transform: none; }
  .ip-icon img { width: 16px; height: 16px; }
  .loc-header { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 4px; padding-top: 0; min-width: 0; }
  /* InfoPanelLocationInfo.headerCls EveCaptionSmall: STYLE_HEADER (EveSansNeue-Condensed), EVE_XLARGE_FONTSIZE (19 as
     the live client draws it, g283), TextColor.HIGHLIGHT (0.9); the traces in it at <fontsize=12> */
  .loc-system { font: 19px/23px "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; color: rgb(255 255 255 / 0.9); }
  .loc-sec { font: 19px/23px "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; padding-left: 2px; }
  /* headerLabelSecStatus then headerLabelSecStatusIcon beside it (g283: the system name to 131, the status at 137, its
     icon at 163) */
  .loc-sec-cont { display: inline-flex; align-items: center; gap: 4px; flex: none; }
  .loc-range { width: 16px; height: 16px; align-self: center; }
  .loc-trace { padding-left: 2px; height: 23px; font: 12px/23px "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; color: rgb(255 255 255 / 0.9); }
  .ip-main { padding-left: 56px; }
  /* nearestLocationInfo and the sov holder: EveLabelMedium (14, lines 18, TextColor.NORMAL 0.75) */
  .loc-body { padding-bottom: 10px; display: flex; flex-direction: column; gap: 2px; font-size: 14px; line-height: 18px; color: rgb(255 255 255 / 0.75); }
  .loc-sov { padding-top: 2px; height: 42px; display: flex; align-items: center; }
  .loc-sov-icon { width: 40px; margin-right: 4px; flex: none; display: flex; }
  .loc-sov-icon img { width: 32px; height: 32px; margin-left: 4px; }
  .loc-break { flex-basis: 100%; height: 0; }
</style>

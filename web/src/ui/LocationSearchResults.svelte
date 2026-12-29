<script lang="ts" module>
  const SEARCH_RESULT_WORDS = {
    header: "UI/Common/SearchResults",
    numResults: "UI/Search/UniversalSearch/WindowHeaderNumResults",
    overMax: "UI/Search/UniversalSearch/WindowHeaderOverMax",
    noResults: "UI/Search/UniversalSearch/NoResultsReturned",
    entryJumps: "UI/Fleet/FleetRegistry/NumberOfJumps",
    setDestination: "UI/Inflight/SetDestination",
    removeWaypoint: "UI/Inflight/RemoveWaypoint",
    addWaypoint: "UI/Inflight/AddWaypoint",
    sectionHeader: "UI/Search/UniversalSearch/SectionHeader",
  } as const;
  /** The kinds in the order the client lists them (searchUtil.py RESULT_ORDER, 30 to 42), with its label for each. */
  const RESULT_ORDER: readonly { readonly resultType: number; readonly label: string; readonly own: string }[] = [
    { resultType: 1, label: "UI/Search/UniversalSearch/Agents", own: "Agents" },
    { resultType: 2, label: "UI/Search/UniversalSearch/Characters", own: "Characters" },
    { resultType: 5, label: "UI/Search/UniversalSearch/Factions", own: "Factions" },
    { resultType: 3, label: "UI/Search/UniversalSearch/Corporations", own: "Corporations" },
    { resultType: 4, label: "UI/Search/UniversalSearch/Alliances", own: "Alliances" },
    { resultType: 8, label: "UI/Search/UniversalSearch/Regions", own: "Regions" },
    { resultType: 7, label: "UI/Search/UniversalSearch/SolarSystems", own: "Solar systems" },
    { resultType: 9, label: "UI/Common/LocationTypes/Stations", own: "Stations" },
    { resultType: 12, label: "UI/Common/LocationTypes/Structures", own: "Structures" },
    { resultType: 13, label: "UI/Common/LocationTypes/Structures", own: "Structures" },
    { resultType: 6, label: "UI/Search/UniversalSearch/Constellations", own: "Constellations" },
  ];
  /** Every word the results show, asked for by the Search info panel as it is built so the window opens in the client's words. */
  export const SEARCH_RESULT_WORD_LABELS: readonly string[] = [...Object.values(SEARCH_RESULT_WORDS), ...RESULT_ORDER.map((k) => k.label), "UI/Search/UniversalSearch/Types"];
</script>

<script lang="ts">
  // A location search's results as the client's search window lists them (searchUtil.GetResultsInNewWindow, 65 to 84):
  // the header (SearchResults), the count (WindowHeaderNumResults / WindowHeaderOverMax at search_const.max_result_count
  // 500, NoResultsReturned), then by kind in RESULT_ORDER (30 to 42) under its label. A system's and a station's entry
  // its system's rating and its jumps from here (SolarSystem._GetText, 35 to 45); a system, station or structure the
  // route entries (CelestialChecker OfferSetDestination - not the system the pilot is in nor the route's last
  // waypoint - and OfferAddWaypoint / RemoveWaypoint); an avoidable place Avoid / Do Not Avoid. Shared by the
  // workspace's route panel (Travel.svelte) and the play view's search results window (LocationSearchWindow.svelte).
  // `grouped` (the search window, ListWindow.ShowList lstDataIsGrouped): each kind a ListGroup, collapsed, labelled
  // SectionHeader '<kind> (<count>)' (GetScrollListGroup, 140 to 152); item types grouped by their category, sorted by
  // categoryID, each labelled its category's name (_AppendScrollGroupsInvItems). Read natively, docked-search-panel.py (14530).
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, LocationFound } from "../app/flow.ts";
  import type { StarMapData } from "../app/api.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import { avoidanceItems, isAvoidablePlace } from "../nav/autopilotSettings.ts";
  import { AVOID_WORDS, avoidEntryWords } from "./avoidLocation.ts";
  import { onDestroy } from "svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { celestialRouteEntries } from "../nav/waypoints.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";
  import { showInfo } from "./showInfo.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  let { store, flow, found, searchedFor, grouped = false, onShowSystem, onShowMapBrowser }: { store: ClientStore; flow: AppFlow; found: ReadonlyMap<number, readonly LocationFound[]>; searchedFor: string; grouped?: boolean;
    /** The star map at a system and the Map Browser (a system's Show Location on Map / Show in Map Browser). */
    onShowSystem?: (systemID: number) => void; onShowMapBrowser?: (systemID: number) => void } = $props();
  /** Item types (ResultType.item_type): grouped by their category, as the window shows them. */
  let typeCategories = $state<ReadonlyMap<number, number | null>>(new Map());
  $effect(() => {
    const ids = (found.get(10) ?? []).map((place) => place.id);
    if (!ids.length) return;
    flow.requestNames(ids.map((id) => ({ kind: "typeCategory" as const, id })));
    void flow.typeFacts(ids).then((facts) => { typeCategories = new Map(ids.map((id) => [id, facts?.get(id)?.categoryID ?? null])); }, () => {});
  });
  const typeGroups = $derived.by(() => {
    // (held back until every type's category is known: the client lists them by category at once - not one 'Types' group first)
    if ((found.get(10) ?? []).some((place) => !typeCategories.has(place.id))) return [];
    const byCategory = new Map<number, LocationFound[]>();
    for (const place of found.get(10) ?? []) { const c = typeCategories.get(place.id) ?? -1; byCategory.set(c, [...(byCategory.get(c) ?? []), place]); }
    return [...byCategory].sort((a, b) => a[0] - b[0]).map(([categoryID, places]) => ({ key: `inv_10_${categoryID}`,
      label: resolvedName($names.resolved, "typeCategory", places[0]!.id, word("UI/Search/UniversalSearch/Types", "Types")), places }));
  });
  /** The groups in the window's order: each kind under its label, then the item types by category. */
  const shownGroups = $derived([...RESULT_ORDER.map((kind) => ({ key: String(kind.resultType), resultType: kind.resultType, label: word(kind.label, kind.own), places: found.get(kind.resultType) ?? [] })),
    ...typeGroups.map((g) => ({ ...g, resultType: 10 }))].filter((g) => g.places.length > 0));
  // A group's open state, kept per character as the client keeps a ListGroup's (carbonui registry Get/SetListGroupOpenState:
  // settings.char.ui listgroups['search_cat'][<searchGroupID>].open, closed by default): here per pilot in the browser.
  let openKept = $state(0);
  const groupKey = (key: string): string => `companion.char.${$station.online?.characterID ?? "local"}.listgroups.search_cat.${key}`;
  function groupOpen(key: string): boolean {
    void openKept;
    try { return localStorage.getItem(groupKey(key)) === "1"; } catch { return false; }
  }
  function keepGroupOpen(key: string, open: boolean): void {
    if (groupOpen(key) === open) return;
    try { localStorage.setItem(groupKey(key), open ? "1" : "0"); } catch { /* kept for this page */ }
    openKept++;
  }
  const sectionLabel = (label: string, count: number): string => countWord(SEARCH_RESULT_WORDS.sectionHeader, { resultType: label, numberReturned: count }, `${label} (${count})`);
  /** search_const.max_result_count: at that many, the client says there are more. */
  const MAX_RESULT_COUNT = 500;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const waypoints = flow.waypoints;
  // svelte-ignore state_referenced_locally
  const routeSettingsKept = flow.routeSettings;
  $effect(() => { flow.requestWords([...Object.values(SEARCH_RESULT_WORDS), ...RESULT_ORDER.map((k) => k.label), ...Object.values(AVOID_WORDS)]); });
  const nameOf = (kind: NameRef["kind"], id: number): string => resolvedName($names.resolved, kind, id, "—");
  const word = (label: string, own: string): string => { const t = $words.templates[label]; return typeof t === "string" ? plainText(t) : own; };
  function countWord(label: string, args: Record<string, string | number>, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: () => "" })) : own;
  }
  const total = $derived([...found.values()].reduce((sum, places) => sum + places.length, 0));
  /** Where the pilot is: the system the entries' jumps are counted from (session.solarsystemid2). */
  const from = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  $effect(() => {
    const systems = [...new Set([...found.values()].flat().map((place) => place.solarSystemID).filter((id): id is number => id !== null))];
    if (systems.length === 0) return;
    flow.requestSystemSecurity(systems);
    if (from !== null) flow.requestAutopilotJumps(from, systems);
  });
  function entryRating(place: LocationFound): { readonly text: string; readonly color: string } | null {
    if (place.solarSystemID === null) return null;
    const security = $names.systemSecurity[place.solarSystemID];
    return typeof security === "number" ? { text: shownSecurity(security).toFixed(1), color: securityStatusColor(security) } : null;
  }
  function entryJumps(place: LocationFound): string {
    if (place.solarSystemID === null || from === null) return "—";
    const jumps = $names.autopilotJumps[`${from}:${place.solarSystemID}`];
    return typeof jumps === "number" ? countWord(SEARCH_RESULT_WORDS.entryJumps, { numJumps: jumps }, `${jumps} jumps`) : "—";
  }
  function destinationOffered(place: LocationFound): boolean {
    if (place.resultType === 7 && place.id === from) return false;
    return $waypoints.at(-1) !== place.id;
  }
  const canBeWaypoint = (place: LocationFound): boolean => place.resultType === 7 || place.resultType === 9 || place.resultType === 13;
  // In the window (grouped) each row is the client's entry - SolarSystem for a system or station ('<rating> <name> (<jumps>)'),
  // Item for an item type (its icon and name), a name for the others - with its actions in its menu (right-click), Show
  // Info on a double-click; read natively (docked-search-entries.py, 14534): a system's menu Show Info, Set Destination,
  // Add Waypoint, Save Location, Show Location on Map, Show in Map Browser, Avoid; an item type's Show Info.
  const entryMenu = new ContextMenu();
  onDestroy(() => entryMenu.close());
  let bookmark = $state<BookmarkPlace | null>(null);
  let homeStationID = $state<number | null>(null);
  let starMap = $state<StarMapData | null>(null);
  $effect(() => { if (grouped && !starMap) void flow.loadStarMap().then((m) => { starMap = m; }, () => {}); });
  $effect(() => { if (grouped) flow.requestWords([...mapLocationMenuWords, "UI/Commands/ShowInfo", "UI/Menusvc/SetHomeStation"]); });
  function entryInfo(place: LocationFound): void {
    if (place.resultType === 10) showInfo({ kind: "type", typeID: place.id });
    else if (place.resultType === 7 || place.resultType === 6 || place.resultType === 8) showInfo({ kind: "mapLocation", typeID: place.resultType === 7 ? 5 : place.resultType === 6 ? 4 : 3, itemID: place.id });
    else if (place.resultType === 1 || place.resultType === 2) showInfo({ kind: "character", characterID: place.id });
    else if (place.resultType === 3) showInfo({ kind: "corporation", corporationID: place.id });
    else if (place.resultType === 4) showInfo({ kind: "alliance", allianceID: place.id });
    else if (place.resultType === 5) showInfo({ kind: "faction", factionID: place.id });
    else showInfo({ kind: "spaceObject", itemID: place.id, typeID: null });
  }
  function entryMenuEntries(place: LocationFound): (ContextEntry | null)[] {
    const info: ContextEntry = { path: "UI/Commands/ShowInfo", label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => entryInfo(place) };
    if (place.resultType === 7 || place.resultType === 6 || place.resultType === 8) {
      return mapLocationMenu(store, flow, place.id, () => place.name, (p) => { bookmark = p; }, onShowSystem, onShowMapBrowser, place.resultType === 7 ? 5 : place.resultType === 6 ? 4 : 3);
    }
    const entries: (ContextEntry | null)[] = [info];
    if (canBeWaypoint(place)) {
      const route = celestialRouteEntries(place.id, true, from, $waypoints);
      if (route.setDestination) entries.push({ path: SEARCH_RESULT_WORDS.setDestination, label: word(SEARCH_RESULT_WORDS.setDestination, "Set Destination"), run: () => flow.setDestination(place.id) });
      if (route.addWaypoint) entries.push({ path: SEARCH_RESULT_WORDS.addWaypoint, label: word(SEARCH_RESULT_WORDS.addWaypoint, "Add Waypoint"), run: () => flow.addWaypoint(place.id) });
      if (route.removeWaypoint) entries.push({ path: SEARCH_RESULT_WORDS.removeWaypoint, label: word(SEARCH_RESULT_WORDS.removeWaypoint, "Remove Waypoint"), run: () => flow.clearWaypoints(place.id) });
    }
    // a station's (natively, docked-search-entries.py 14535): after a line Save Location... and, docked and not in a
    // Triglavian system (celestialCheckers.OfferSetHomeStation), Set Home Station - in the order the page's celestial menus draw them
    if (place.resultType === 9) {
      const late: ContextEntry[] = [{ path: "UI/Inflight/BookmarkLocation", label: word("UI/Inflight/BookmarkLocation", "Save Location..."), run: () => {
        homeStationID = null;
        bookmark = { itemID: place.id, askIfKnown: true, name: () => place.name, typeName: () => word("UI/Common/LocationTypes/Station", "Station") };
      } }];
      const docked = $flight.status?.docked ?? ($station.online?.stationID != null || $station.online?.structureID != null);
      // idCheckers.IsTriglavianSystem: a system of Pochven (region 10000070) on the star map
      const triglavian = place.solarSystemID !== null && starMap?.systems.find((row) => row[0] === place.solarSystemID)?.[5] === 10_000_070;
      if (docked && !triglavian) late.push({ path: "UI/Menusvc/SetHomeStation", label: word("UI/Menusvc/SetHomeStation", "Set Home Station"), run: () => { bookmark = null; homeStationID = place.id; } });
      entries.push(null, ...late);
    }
    return entries;
  }
  function openEntryMenu(event: MouseEvent, place: LocationFound): void {
    if (!grouped) return;
    event.preventDefault();
    entryMenu.open(event.clientX, event.clientY, entryMenuEntries(place));
  }
</script>

<h3>{word(SEARCH_RESULT_WORDS.header, "Search results")}</h3>
{#if total === 0}
  <p class="empty">{countWord(SEARCH_RESULT_WORDS.noResults, { searchStr: searchedFor }, `Nothing was found for “${searchedFor}”.`)}</p>
{:else}
  <p class="note">{total >= MAX_RESULT_COUNT
    ? countWord(SEARCH_RESULT_WORDS.overMax, { maxNumber: MAX_RESULT_COUNT, searchStr: searchedFor }, `More than ${MAX_RESULT_COUNT} found for “${searchedFor}”.`)
    : countWord(SEARCH_RESULT_WORDS.numResults, { numResults: total, searchStr: searchedFor }, `${total} found for “${searchedFor}”.`)}</p>
  {#each shownGroups as group (group.key)}
    {@const places = group.places}
    {@const kind = { resultType: group.resultType }}
    {#if places.length > 0}
      <details class="search-group" open={!grouped || groupOpen(group.key)} ontoggle={(e) => { if (grouped) keepGroupOpen(group.key, e.currentTarget.open); }}>
      <summary>{grouped ? sectionLabel(group.label, places.length) : group.label}</summary>
      <ul class="search-found">
        {#each places as place (place.id)}
          {@const rating = kind.resultType === 7 || kind.resultType === 9 ? entryRating(place) : null}
          <li data-search-entry={place.id} oncontextmenu={(e) => openEntryMenu(e, place)} ondblclick={() => { if (grouped) entryInfo(place); }}>
            {#if kind.resultType === 7 || kind.resultType === 9}
              {#if rating !== null}<span style:color={rating.color}>{rating.text}</span>{/if}
              {place.name} ({entryJumps(place)})
            {:else if grouped && kind.resultType === 10}
              <img class="search-type-icon" alt="" src={typeIconUrl(place.id)} />{place.name}
            {:else}
              {place.name}
            {/if}
            {#if !grouped && canBeWaypoint(place)}
              {#if destinationOffered(place)}
                <button type="button" class="minor" onclick={() => flow.setDestination(place.id)}>{word(SEARCH_RESULT_WORDS.setDestination, "Head there")}</button>
              {/if}
              {#if $waypoints.includes(place.id)}
                <button type="button" class="minor" onclick={() => flow.clearWaypoints(place.id)}>{word(SEARCH_RESULT_WORDS.removeWaypoint, "Take off the route")}</button>
              {:else}
                <button type="button" class="minor" onclick={() => flow.addWaypoint(place.id)}>{word(SEARCH_RESULT_WORDS.addWaypoint, "Put on the route")}</button>
              {/if}
            {/if}
            {#if !grouped && isAvoidablePlace(place.id)}
              {@const avoided = avoidanceItems($routeSettingsKept).includes(place.id)}
              <button type="button" class="minor" onclick={() => (avoided ? flow.stopAvoidingLocation(place.id) : flow.avoidLocation(place.id))}>{avoidEntryWords(avoided, place.id, $words.templates, nameOf)}</button>
            {/if}
          </li>
        {/each}
      </ul>
      </details>
    {/if}
  {/each}
{/if}
{#if bookmark}
  <BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />
{/if}
{#if homeStationID !== null}
  {#key homeStationID}
    <HomeStationPanel {store} {flow} targetStationID={homeStationID} onClose={() => homeStationID = null} />
  {/key}
{/if}

<style>
  .search-type-icon { width: 24px; height: 24px; vertical-align: middle; margin-right: 4px; }
</style>

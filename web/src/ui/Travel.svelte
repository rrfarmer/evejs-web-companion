<script lang="ts">
  // Travel panel (goal R5b): the browser autopilot decide-loop's controls +
  // live readout. Start a route to a destination (station or system ID), then
  // Pause / Resume / Abort. The loop runs in the browser (app/flow.ts owns the
  // controller); this component is a pure reader of the store's travel slice.
  // No map / rendered scene — just current/next system, target, travel state,
  // remaining jumps, elapsed time, and an actionable failure reason.
  //
  // Closing the tab is closing the client: this JS dies and the loop stops
  // issuing (no "stop" is sent) — the ship completes its last server-side
  // command and sits. We deliberately register NO unload handler that would
  // send anything.
  import { onDestroy, onMount } from "svelte";
  import { BridgeCallError } from "../bridge/callMethod.ts";
  import { isSessionLost } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import { deriveDocked } from "./tabs.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import type { LocationFound, WaypointsRoute } from "../app/flow.ts";
  import { waypointNameKind } from "../nav/waypoints.ts";
  import { clickDisableAutopilotAtEachWaypoint, disableAutopilotAtEachWaypoint } from "../app/autopilotStopAtEachWaypoint.ts";
  import {
    AVOIDANCE_TICKS, OFFERED_ROUTE_TYPES, PENALTY_RANGE, ROUTE_SETTING_WORD_LABELS, avoidanceItems, avoidanceTickOn, avoidingSystems, includingJumpGates,
    isAvoidablePlace, penaltyOf, penaltyWords, routeSettingWords, routeTypeOf,
  } from "../nav/autopilotSettings.ts";
  import { AVOID_WORDS, avoidEntryWords } from "./avoidLocation.ts";

  let { store, flow, showRouteWindow }: { store: ClientStore; flow: AppFlow; showRouteWindow?: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const waypoints = flow.waypoints;
  // svelte-ignore state_referenced_locally
  const routeSettingsKept = flow.routeSettings;
  // svelte-ignore state_referenced_locally
  const autopilotOn = flow.autopilotOn;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  /** The route panel's words (infoPanelRoute.py 53 to 123; menusvc.py _MapMenu). */
  const ROUTE_WORDS = {
    route: "UI/InfoWindow/TabNames/Route",
    currentDestination: "UI/Neocom/Autopilot/CurrentDestination",
    noDestination: "UI/Inflight/NoDestination",
    clearAll: "UI/Neocom/ClearAllAutopilotWaypoints",
    autopilotActive: "UI/Map/MapPallet/AutopilotActive",
    removeWaypoint: "UI/Inflight/RemoveWaypoint",
    setDestination: "UI/Inflight/SetDestination",
    disableAtEachWaypoint: "UI/Map/MapPallet/cbDisableAtEachWaypoint",
    jumps: "UI/Market/MarketQuote/NumberOfJumps",
    markerJumps: "UI/Common/numberOfJumps",
    addWaypoint: "UI/Inflight/AddWaypoint",
    optimize: "UI/Map/MapPallet/OptimizeRoute",
    manageRoute: "UI/Map/MapPallet/ManageRoute",
  } as const;
  /** The route panel's search's words (infoPanelRoute.py 128 to 129; searchUtil.py 43 to 54, 68 to 79). */
  const SEARCH_WORDS = {
    hint: "UI/Map/MapPallet/lblSearchForLocation",
    button: "UI/Map/MapPallet/btnSearchForLocation",
    header: "UI/Common/SearchResults",
    numResults: "UI/Search/UniversalSearch/WindowHeaderNumResults",
    overMax: "UI/Search/UniversalSearch/WindowHeaderOverMax",
    noResults: "UI/Search/UniversalSearch/NoResultsReturned",
    entryJumps: "UI/Fleet/FleetRegistry/NumberOfJumps",
  } as const;
  /** The kinds in the order the client lists them (searchUtil.py RESULT_ORDER, 30 to 42), with its label for each. */
  const RESULT_ORDER: readonly { readonly resultType: number; readonly label: string; readonly own: string }[] = [
    { resultType: 8, label: "UI/Search/UniversalSearch/Regions", own: "Regions" },
    { resultType: 7, label: "UI/Search/UniversalSearch/SolarSystems", own: "Solar systems" },
    { resultType: 9, label: "UI/Common/LocationTypes/Stations", own: "Stations" },
    { resultType: 13, label: "UI/Common/LocationTypes/Structures", own: "Structures" },
    { resultType: 6, label: "UI/Search/UniversalSearch/Constellations", own: "Constellations" },
  ];
  /** search_const.max_result_count: at that many, the client says there are more. */
  const MAX_RESULT_COUNT = 500;

  // svelte-ignore state_referenced_locally
  const travel = store.travel;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;

  // The route as the client's route panel shows it (infoPanelRoute.py UpdateRoute, 251 to 366): read again when the
  // waypoints change, the pilot is in another system, or the autopilot's settings change (OnAutopilotUpdated:
  // starMapSvc.py 2645) (flow.routeOfWaypoints, nav/routeMarkers.ts).
  let routeShown = $state.raw<WaypointsRoute | null>(null);
  const routeSystem = $derived($flight.status?.solarSystemID ?? null);
  $effect(() => {
    const kept = $waypoints;
    void routeSystem;
    void $routeSettingsKept;
    if (kept.length === 0) {
      routeShown = null;
      return;
    }
    let live = true;
    void flow.routeOfWaypoints().then((route) => {
      if (live) routeShown = route;
    }, () => {
      if (live) routeShown = null;
    });
    return () => {
      live = false;
    };
  });
  $effect(() => {
    const refs: NameRef[] = [];
    for (const marker of routeShown?.markers ?? []) {
      refs.push({ kind: "system", id: marker.solarSystemID }, { kind: "systemConstellation", id: marker.solarSystemID }, { kind: "systemRegion", id: marker.solarSystemID });
    }
    if (refs.length > 0) flow.requestNames(refs);
  });
  /** A label of the client's filled with a count, as plain text; the page's own words where it is not to hand. */
  function countWord(label: string, args: Record<string, string | number>, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: () => "" })) : own;
  }
  /**
   * A marker's tooltip (AutopilotDestinationIcon.LoadTooltipPanel): the system and its rating, then its constellation
   * and region (infoPanelSvc.GetSolarSystemTrace); the station's name where it is one; and the jumps to it.
   */
  function markerTip(marker: WaypointsRoute["markers"][number]): string {
    const system = resolvedName($names.resolved, "system", marker.solarSystemID, "—");
    const rating = marker.security === null ? "" : ` ${shownSecurity(marker.security).toFixed(1)}`;
    const trace = `${system}${rating} < ${resolvedName($names.resolved, "systemConstellation", marker.solarSystemID, "—")} < ${resolvedName($names.resolved, "systemRegion", marker.solarSystemID, "—")}`;
    const lines = [trace];
    if (marker.kind === "station") lines.push(placeName(marker.destinationID));
    if (marker.numJumps > 0) lines.push(countWord(ROUTE_WORDS.markerJumps, { numJumps: marker.numJumps }, `${marker.numJumps} jumps`));
    return lines.join("\n");
  }

  // The autopilot's settings, which the client's route panel has in its menu: the kind of route, the
  // security penalty, and whether the systems on the list are avoided (nav/autopilotSettings.ts). They are
  // the pilot's own, so they are read again when the pilot at the helm changes; and followed as they change,
  // here or in the route window.
  const routeSettings = $derived($routeSettingsKept);
  // svelte-ignore state_referenced_locally
  let penaltyShown = $state(penaltyOf(flow.autopilotSettings()));
  const pilotID = $derived($station.online?.characterID ?? null);
  // Each effect must not read what it sets: read back, each setting would start it again, and the panel stops
  // ("effect_update_depth_exceeded", seen live on 2026-10-09).
  $effect(() => {
    void pilotID;
    flow.autopilotSettings();
  });
  $effect(() => {
    penaltyShown = penaltyOf($routeSettingsKept);
  });
  $effect(() => {
    flow.requestWords([...ROUTE_SETTING_WORD_LABELS, ...Object.values(ROUTE_WORDS), ...Object.values(SEARCH_WORDS), ...RESULT_ORDER.map((kind) => kind.label), ...Object.values(AVOID_WORDS)]);
    // (The kinds an avoidable place is said to be, by its map item's group.)
    flow.requestNames([5, 4, 3].map((id) => ({ kind: "typeGroup", id }) as NameRef));
  });
  /** A name from the cache for a client text's tag. */
  const nameOf = (kind: NameRef["kind"], id: number): string => resolvedName($names.resolved, kind, id, "—");
  /** A route word from the install, the page's own where there is none to read. */
  const routeWord = (label: string, own: string): string => settingText(label) ?? own;
  /** The route panel's Autopilot active is offered to a pilot in space (infoPanelRoute.py 93: not docked). */
  const docked = $derived(deriveDocked($flight.status, $station.online));
  /** A waypoint's name: a structure's, a station's or a system's (nav/waypoints.ts takes no other). */
  const placeName = (id: number): string =>
    resolvedName($names.resolved, waypointNameKind(id), id, "—");
  $effect(() => {
    const refs: NameRef[] = $waypoints.map((id) => ({ kind: waypointNameKind(id), id }) as NameRef);
    if (refs.length > 0) flow.requestNames(refs);
  });
  const settingText = (label: string): string | null => {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(template) : null;
  };

  // R7a — set a destination anywhere by NAME (primary), with the raw-ID input
  // kept as a fallback. The search box hits the static /api/map/find route; a
  // chosen result is set as the destination, as the client's Set Destination
  // sets it (nav/waypoints.ts); the autopilot flies it once it is switched on.
  let searchQuery = $state("");
  let searchFound = $state.raw<ReadonlyMap<number, readonly LocationFound[]> | null>(null);
  let searchedFor = $state("");
  const searchTotal = $derived(searchFound === null ? 0 : [...searchFound.values()].reduce((sum, places) => sum + places.length, 0));
  /** Where the pilot is: the system the entries' jumps are counted from (session.solarsystemid2). */
  const searchFrom = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  // A system's and a station's entry gives its rating and its jumps from here (SolarSystem._GetText, 35 to 45).
  $effect(() => {
    const systems = [...new Set([...(searchFound?.values() ?? [])].flat().map((place) => place.solarSystemID).filter((id): id is number => id !== null))];
    if (systems.length === 0) return;
    flow.requestSystemSecurity(systems);
    if (searchFrom !== null) flow.requestAutopilotJumps(searchFrom, systems);
  });

  let destinationInput = $state("");
  let busy = $state(false);
  let error = $state("");
  let now = $state(Date.now());

  // R7c — the travel readout already resolves most names (from the route graph /
  // startRoute), but a bare ID can still leak through as a fallback. Request the
  // current/next/destination IDs (and any search-result system that lacks a name)
  // so those fallbacks attempt a name first.
  $effect(() => {
    const refs: NameRef[] = [];
    const t = $travel;
    for (const systemID of [t.currentSystemID, t.nextSystemID, t.destinationSystemID]) {
      if (systemID) {
        refs.push({ kind: "system", id: systemID });
      }
    }
    if (t.destinationStationID) {
      refs.push({ kind: "station", id: t.destinationStationID });
    }
    if (refs.length > 0) {
      flow.requestNames(refs);
    }
  });

  let timer: ReturnType<typeof setInterval> | null = null;
  $effect(() => {
    const running = $travel.status === "running";
    if (running && timer === null) {
      timer = setInterval(() => {
        now = Date.now();
      }, 1000);
    } else if (!running && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  });
  onDestroy(() => {
    if (timer) {
      clearInterval(timer);
    }
  });

  // R30 slice B — claim the space feed while the Travel tab is open.
  //
  // This is the tab the operator's complaint was actually about: you fly out,
  // come here to set a destination, and go back. Before the claim, that round
  // trip STOPPED the snapshot — distances, gauges and locks all froze while the
  // ship kept moving, then jumped when you returned. The autopilot's own reads
  // papered over it only while a route was actually running.
  onMount(() => {
    flow.startSpacePolling();
    return () => flow.stopSpacePolling();
  });

  const elapsed = $derived.by(() => {
    const started = $travel.startedAt;
    if (started === null) {
      return "—";
    }
    const totalSeconds = Math.max(0, Math.floor((now - started) / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  });

  function parseID(value: string): number {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : 0;
  }

  // Search the static map by name; results go into local state (a transient
  // search, not a store slice). A too-short query clears the list.
  async function search(): Promise<void> {
    const query = searchQuery;
    await run(async () => {
      const found = await flow.searchLocations(query);
      if (found !== null) {
        searchFound = found;
        searchedFor = query.replace(/\*/g, "").trim();
      }
    });
  }

  /** A system's or a station's entry (SolarSystem._GetText, 35 to 45): its system's rating, and its jumps from here. */
  function entryRating(place: LocationFound): { readonly text: string; readonly color: string } | null {
    if (place.solarSystemID === null) return null;
    const security = $names.systemSecurity[place.solarSystemID];
    return typeof security === "number" ? { text: shownSecurity(security).toFixed(1), color: securityStatusColor(security) } : null;
  }
  function entryJumps(place: LocationFound): string {
    if (place.solarSystemID === null || searchFrom === null) return "—";
    const jumps = $names.autopilotJumps[`${searchFrom}:${place.solarSystemID}`];
    return typeof jumps === "number" ? countWord(SEARCH_WORDS.entryJumps, { numJumps: jumps }, `${jumps} jumps`) : "—";
  }
  /**
   * CelestialChecker's route entries for a place found (celestialCheckers.py OfferSetDestination, 1354 to 1362;
   * OfferAddWaypoint, 440 to 445): a system, a station or a structure can be a waypoint; Set Destination unless it is
   * the system the pilot is in or the route's last waypoint already.
   */
  function destinationOffered(place: LocationFound): boolean {
    if (place.resultType === 7 && place.id === searchFrom) return false;
    return $waypoints.at(-1) !== place.id;
  }
  const canBeWaypoint = (place: LocationFound): boolean => place.resultType === 7 || place.resultType === 9 || place.resultType === 13;

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      if (isSessionLost(cause)) {
        error = "The live session ended (idle timeout or another client took over).";
      } else {
        error = panelErrorWords(cause);
      }
    } finally {
      busy = false;
    }
  }

  function systemText(id: number | null, name: string | null): string {
    if (id === null) {
      return "—";
    }
    // The graph name if the loop supplied one, else the name cache (R7c); the
    // raw system ID is never rendered.
    return name ?? resolvedName($names.resolved, "system", id, "—");
  }

  const destinationText = $derived.by(() => {
    const t = $travel;
    if (t.destinationName) {
      return t.destinationName;
    }
    // R7c/R7d — no destinationName recorded: resolve to a name, never a bare ID.
    if (t.destinationStationID) {
      return resolvedName($names.resolved, "station", t.destinationStationID, "—");
    }
    return t.destinationSystemID
      ? resolvedName($names.resolved, "system", t.destinationSystemID, "—")
      : "—";
  });
</script>

<section class="panel">
  <header class="panel-head">
    <h2 class="panel-title">Travel (autopilot)</h2>
  </header>
  <!-- ⚠ THE FIRST SENTENCE IS GONE, THE SECOND IS NOT. "Set a destination and
       the autopilot flies you there" is this window telling you what a window
       called Travel is for — read once, looked past forever after. What stays
       is the half a player cannot see and would not guess. -->
  <p class="note">
    Closing this tab stops the autopilot — the ship finishes its last move and
    waits.
  </p>
</section>

<!-- The route (infoPanelRoute.py): the destination and the waypoints on the way, each taken off by Remove Waypoint,
     Clear All Waypoints, and Autopilot active, offered in space: the autopilot flies to the first waypoint and is
     switched off there, or flies on where Disable Autopilot at Each Waypoint is unticked (nav/waypoints.ts,
     app/autopilotStopAtEachWaypoint.ts). -->
<section class="route-panel">
  <h2>{routeWord(ROUTE_WORDS.route, "Route")}{#if routeShown !== null}{" "}<small>{countWord(ROUTE_WORDS.jumps, { num: routeShown.jumps }, `${routeShown.jumps} jumps`)}</small>{/if}</h2>
  <!-- The destination on the left and the autopilot's tick on the right, on one line, as the route panel's header has
       them. -->
  <div class="route-head">
    {#if $waypoints.length === 0}
      <p class="empty">{routeWord(ROUTE_WORDS.noDestination, "Nowhere set")}</p>
    {:else}
      <p>{routeWord(ROUTE_WORDS.currentDestination, "Heading for")}: <strong>{placeName($waypoints[$waypoints.length - 1] ?? 0)}</strong></p>
    {/if}
    <label class="tick">
      <input
        type="checkbox"
        checked={$autopilotOn}
        disabled={docked}
        onchange={(event) => {
          if (event.currentTarget.checked) void flow.activateAutopilot();
          else flow.deactivateAutopilot();
        }}
      />
      {routeWord(ROUTE_WORDS.autopilotActive, "Autopilot on")}
    </label>
  </div>
  {#if $waypoints.length > 0}
    {#if routeShown !== null && routeShown.markers.length > 0}
      <!-- A marker for each place on the way (UpdateRoute 284 to 344): its system's security's colour, a waypoint's
           and a station's each their own shape. -->
      <div class="route-markers">
        {#each routeShown.markers as marker, i (i)}
          <span class="route-marker {marker.kind}" title={markerTip(marker)}
            style:background-color={marker.security === null ? "grey" : securityStatusColor(marker.security)}></span>
        {/each}
      </div>
    {/if}
    <ol class="route travel-rows">
      {#each $waypoints as id (id)}
        <li>
          <span class="row-name">{placeName(id)}</span>
          <button type="button" class="minor" onclick={() => flow.clearWaypoints(id)}>{routeWord(ROUTE_WORDS.removeWaypoint, "Take off")}</button>
        </li>
      {/each}
    </ol>
  {/if}
  {#if $waypoints.length > 0 || showRouteWindow}
    <p class="button-row">
      {#if $waypoints.length > 0}
        <button type="button" class="minor" onclick={() => flow.clearWaypoints()}>{routeWord(ROUTE_WORDS.clearAll, "Clear the route")}</button>
      {/if}
      {#if $waypoints.length > 1}
        <button type="button" class="minor" disabled={busy} onclick={() => void run(() => flow.optimizeRoute())}>{routeWord(ROUTE_WORDS.optimize, "Best order")}</button>
      {/if}
      {#if showRouteWindow}
        <!-- Manage Route (infoPanelRoute.py 123): the route window, offered whatever the route. -->
        <button type="button" class="minor" onclick={() => showRouteWindow?.()}>{routeWord(ROUTE_WORDS.manageRoute, "Waypoints and avoidance")}</button>
      {/if}
    </p>
  {/if}
</section>

<!-- The run's own controls while a route runs; the search, the route settings and the destination by number whatever
     it does, as the client's route panel has its search box and settings (infoPanelRoute.py GetSettingsMenu, 90 to
     123; AddSearchBox, 126 to 132). -->
{#if $travel.status === "running" || $travel.status === "paused"}
  <section>
    <h2>Route to {destinationText}</h2>
    <p class="controls">
      {#if $travel.status === "running"}
        <button type="button" disabled={busy} onclick={() => run(async () => flow.pauseRoute())}>Pause</button>
      {:else if $travel.status === "paused"}
        <button type="button" disabled={busy} onclick={() => run(async () => flow.resumeRoute())}>Resume</button>
      {/if}
      <button type="button" disabled={busy} onclick={() => run(async () => flow.abortRoute())}>Abort</button>
    </p>
  </section>
{/if}

  <section>
    <h2>Set destination</h2>
    <p class="note">
      A system, constellation, region, station or structure, by name. The route
      is planned from where you are when the autopilot starts.
    </p>
    <p class="search-row">
      <input
        type="search"
        aria-label="Search"
        bind:value={searchQuery}
        placeholder={routeWord(SEARCH_WORDS.hint, "e.g. Jita")}
        onkeydown={(event) => {
          if (event.key === "Enter") {
            void search();
          }
        }}
      />
      <button type="button" disabled={busy || searchQuery.trim().length < 1} onclick={() => void search()}>
        {routeWord(SEARCH_WORDS.button, "Search")}
      </button>
    </p>
    {#if searchFound !== null}
      <!-- The results as the client's search window lists them (searchUtil.GetResultsInNewWindow, 65 to 84): by kind,
           in its order, under its labels. -->
      <h3>{routeWord(SEARCH_WORDS.header, "Search results")}</h3>
      {#if searchTotal === 0}
        <p class="empty">{countWord(SEARCH_WORDS.noResults, { searchStr: searchedFor }, `Nothing was found for “${searchedFor}”.`)}</p>
      {:else}
        <p class="note">{searchTotal >= MAX_RESULT_COUNT
          ? countWord(SEARCH_WORDS.overMax, { maxNumber: MAX_RESULT_COUNT, searchStr: searchedFor }, `More than ${MAX_RESULT_COUNT} found for “${searchedFor}”.`)
          : countWord(SEARCH_WORDS.numResults, { numResults: searchTotal, searchStr: searchedFor }, `${searchTotal} found for “${searchedFor}”.`)}</p>
        {#each RESULT_ORDER as kind (kind.resultType)}
          {@const places = searchFound.get(kind.resultType) ?? []}
          {#if places.length > 0}
            <h4>{routeWord(kind.label, kind.own)}</h4>
            <ul class="search-found travel-rows">
              {#each places as place (place.id)}
                {@const rating = kind.resultType === 7 || kind.resultType === 9 ? entryRating(place) : null}
                <li>
                  <span class="row-name">
                    {#if kind.resultType === 7 || kind.resultType === 9}
                      {#if rating !== null}<span style:color={rating.color}>{rating.text}</span>{/if}
                      {place.name} <span class="row-jumps">{entryJumps(place)}</span>
                    {:else}
                      {place.name}
                    {/if}
                  </span>
                  <span class="row-actions">
                    {#if canBeWaypoint(place)}
                      {#if destinationOffered(place)}
                        <button type="button" class="minor" onclick={() => { error = ""; flow.setDestination(place.id); }}>{routeWord(ROUTE_WORDS.setDestination, "Head there")}</button>
                      {/if}
                      {#if $waypoints.includes(place.id)}
                        <button type="button" class="minor" onclick={() => flow.clearWaypoints(place.id)}>{routeWord(ROUTE_WORDS.removeWaypoint, "Take off the route")}</button>
                      {:else}
                        <button type="button" class="minor" onclick={() => flow.addWaypoint(place.id)}>{routeWord(ROUTE_WORDS.addWaypoint, "Put on the route")}</button>
                      {/if}
                    {/if}
                    {#if isAvoidablePlace(place.id)}
                      {@const avoided = avoidanceItems(routeSettings).includes(place.id)}
                      <button type="button" class="minor" onclick={() => (avoided ? flow.stopAvoidingLocation(place.id) : flow.avoidLocation(place.id))}>{avoidEntryWords(avoided, place.id, $words.templates, nameOf)}</button>
                    {/if}
                  </span>
                </li>
              {/each}
            </ul>
          {/if}
        {/each}
      {/if}
    {/if}
    {#if $travel.failureReason}
      <p class="error">{$travel.failureReason}</p>
    {/if}
    {#if error}
      <p class="error">{error}</p>
    {/if}
  </section>

  <section class="route-settings">
    <h2>Route settings</h2>
    <!-- The three kinds of route, drawn as one switch of three. -->
    <div class="route-types">
      {#each OFFERED_ROUTE_TYPES as routeType (routeType)}
        <label class="route-type">
          <input
            type="radio"
            name="pfRouteType"
            value={routeType}
            checked={routeTypeOf(routeSettings) === routeType}
            onchange={() => { flow.setAutopilotRouteType(routeType); }}
          />
          {routeSettingWords(routeType as "shortest" | "safe" | "unsafe", settingText)}
        </label>
      {/each}
    </div>
    <p>
      <label class="route-penalty">
        <input
          type="range"
          min={PENALTY_RANGE.least}
          max={PENALTY_RANGE.most}
          step="1"
          value={penaltyShown}
          oninput={(event) => { penaltyShown = Number(event.currentTarget.value); }}
          onchange={(event) => { penaltyShown = penaltyOf(flow.setAutopilotPenalty(Number(event.currentTarget.value))); }}
        />
        {penaltyWords(routeSettingWords("penalty", settingText), penaltyShown)}
      </label>
    </p>
    <div class="ticks">
      <!-- Whether the route may go through the Ansiblex jump gates the pilot may use (nav/jumpGates.ts); clicked, the jump
           gates are read again and the route optimized. -->
      <label class="tick route-jump-gates">
        <input
          type="checkbox"
          checked={includingJumpGates(routeSettings)}
          onchange={(event) => {
            event.currentTarget.checked = includingJumpGates(flow.clickIncludeJumpGates());
          }}
        />
        {routeSettingWords("includeJumpGates", settingText)}
      </label>
      <!-- The ticks that add the server's lists, in the route panel's order (pod kills, the Triglavians' and EDENCOM's
           systems), each before the list's own tick. -->
      {#each AVOIDANCE_TICKS as tick (tick)}
        <label class="tick route-avoid-list">
          <input
            type="checkbox"
            checked={avoidanceTickOn(routeSettings, tick)}
            onchange={(event) => {
              event.currentTarget.checked = avoidanceTickOn(flow.clickAutopilotAvoidanceTick(tick), tick);
            }}
          />
          {routeSettingWords(tick, settingText)}
        </label>
      {/each}
      <label class="tick route-avoid">
        <input
          type="checkbox"
          checked={avoidingSystems(routeSettings)}
          onchange={(event) => {
            const kept = flow.clickAutopilotAvoidSystems();
            // The client's first click on a tick never touched leaves it on: the box is put back to what is kept.
            event.currentTarget.checked = avoidingSystems(kept);
          }}
        />
        {routeSettingWords("avoidSystems", settingText)}
      </label>
      <label class="tick route-stop-each">
        <input
          type="checkbox"
          checked={$disableAutopilotAtEachWaypoint}
          onchange={(event) => {
            clickDisableAutopilotAtEachWaypoint();
            event.currentTarget.checked = disableAutopilotAtEachWaypoint.get();
          }}
        />
        {routeWord(ROUTE_WORDS.disableAtEachWaypoint, "Turn the autopilot off at each waypoint")}
      </label>
    </div>
  </section>

  <!-- A station's or a system's number, for when its name is not to hand: folded away, as it is seldom wanted. -->
  <section>
    <details class="collapsible">
      <summary><span class="collapse-title">Destination by ID</span><span class="collapse-hint">a station's or a solar system's number</span></summary>
      <p class="search-row">
        <input
          type="number"
          min="1"
          aria-label="Destination"
          bind:value={destinationInput}
          placeholder="station or system ID"
        />
        <button
          type="button"
          disabled={busy || parseID(destinationInput) === 0}
          onclick={() => { error = ""; flow.setDestination(parseID(destinationInput)); }}
        >
          {routeWord(ROUTE_WORDS.setDestination, "Head there")}
        </button>
      </p>
    </details>
  </section>

{#if $travel.status !== "idle"}
  <section>
    <h2>Status</h2>
    <table class="guests">
      <tbody>
        <tr><th>State</th><td>{$travel.status}{$travel.phase ? ` · ${$travel.phase}` : ""}</td></tr>
        <tr><th>Action</th><td>{$travel.action ?? "—"}</td></tr>
        <tr><th>Current system</th><td>{systemText($travel.currentSystemID, $travel.currentSystemName)}</td></tr>
        <tr><th>Next system</th><td>{systemText($travel.nextSystemID, $travel.nextSystemName)}</td></tr>
        <tr><th>Destination</th><td>{destinationText}</td></tr>
        <tr><th>Remaining jumps</th><td class="num">{$travel.remainingJumps} / {$travel.totalJumps}</td></tr>
        <tr><th>Elapsed</th><td>{elapsed}</td></tr>
        <tr>
          <th>Failure</th>
          <td>{#if $travel.failureReason}<span class="error">{$travel.failureReason}</span>{:else}—{/if}</td>
        </tr>
      </tbody>
    </table>
    {#if error}
      <p class="error">{error}</p>
    {/if}
  </section>

  {#if $travel.route.length > 0}
    <section>
      <h2>Planned route ({$travel.totalJumps} jumps)</h2>
      <ol class="route">
        {#each $travel.route as hop (hop.fromSystemID + "-" + hop.toSystemID)}
          <li>
            {hop.fromSystemName ?? resolvedName($names.resolved, "system", hop.fromSystemID, "—")}
            → {hop.toSystemName ?? resolvedName($names.resolved, "system", hop.toSystemID, "—")}
          </li>
        {/each}
      </ol>
    </section>
  {/if}
{/if}

<style>
  /* The route's markers (infoPanelRoute.py: ROUTE_MARKERSIZE 8, ROUTE_MARKERGAP 2), each drawn in its system's
     colour; a waypoint's and a station's marker each a shape of its own, where the client has a picture of each. */
  .route-markers { display: flex; flex-wrap: wrap; gap: 2px; margin: 0.25rem 0; }
  .route-marker { display: inline-block; width: 8px; height: 8px; }
  .route-marker.waypoint { transform: rotate(45deg) scale(0.85); }
  .route-marker.station { border-radius: 50%; }

  /* The panel's own rows: the shared `.controls > label` stacks a label over a full-width field, which is right for a
     text box and wrong for a tick, whose box it stretched across the window away from its words. */
  section + section { margin-top: 1rem; }
  details.collapsible > summary { list-style: none; }
  details.collapsible > summary::-webkit-details-marker { display: none; }
  details.collapsible > summary::before {
    content: "";
    align-self: center;
    width: 0.4rem;
    height: 0.4rem;
    border-right: 2px solid var(--color-muted);
    border-bottom: 2px solid var(--color-muted);
    transform: rotate(-45deg);
    transition: transform 0.15s;
  }
  details.collapsible[open] > summary::before { transform: rotate(45deg); }
  .route-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 1rem; }
  .route-head > p { flex: 1 1 16rem; margin: 0; }
  .route-head > .empty { padding: 0.5rem 0.75rem; text-align: left; }
  .tick {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--color-text);
    cursor: pointer;
  }
  .tick input { flex: none; margin: 0; }
  .tick:has(input:disabled) { color: var(--color-muted); cursor: default; }
  .button-row { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0.5rem 0 0; }
  .search-row { display: flex; gap: 0.4rem; margin: 0.4rem 0; }
  .search-row > input { flex: 1 1 auto; min-width: 0; }
  .search-row > button { flex: none; }

  /* A waypoint or a place found: its name on the left, what can be done with it on the right. */
  .travel-rows li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.4rem; padding: 0.15rem 0; }
  .travel-rows .row-name { flex: 1 1 14rem; min-width: 0; }
  .travel-rows .row-jumps { color: var(--color-muted); white-space: nowrap; }
  /* A place's buttons wrap together, to the right, never one by one under its name. */
  .travel-rows .row-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.4rem; margin-left: auto; }
  .travel-rows li::marker { color: var(--color-muted); }
  ul.search-found { list-style: none; margin: 0.2rem 0 0.6rem; padding: 0; }
  ul.search-found li { border-bottom: 1px solid var(--color-row-line); }

  /* The kind of route: one switch of three, its radio buttons hidden behind their words. */
  .route-types { display: flex; flex-wrap: wrap; margin: 0.3rem 0 0.6rem; }
  .route-type {
    position: relative;
    flex: 1 1 10rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--color-line-strong);
    color: var(--color-muted);
    text-align: center;
    cursor: pointer;
  }
  .route-type + .route-type { margin-left: -1px; }
  .route-type input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
  .route-type:hover { color: var(--color-text); }
  .route-type:has(input:checked) {
    z-index: 1;
    border-color: var(--color-accent);
    background: rgb(127 180 217 / 0.14);
    color: var(--color-text-bright);
  }
  .route-type:has(input:focus-visible) { outline: 2px solid var(--color-accent-bright); outline-offset: 1px; }
  .route-penalty { display: flex; align-items: center; gap: 0.75rem; color: var(--color-text); }
  .route-penalty input { flex: 0 1 14rem; }
  .ticks { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 0.45rem 1.25rem; }
  .ticks .tick { align-items: flex-start; }
  .ticks .tick input { margin-top: 0.15rem; }
</style>

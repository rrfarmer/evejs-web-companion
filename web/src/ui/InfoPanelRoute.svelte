<script lang="ts">
  // infoPanels/infoPanelRoute.InfoPanelRoute (PANEL_ROUTE, after the location's; label UI/InfoWindow/TabNames/Route,
  // Route.png). The header in normal mode "Route <fontsize=12>NumberOfJumps {num}" (UpdateHeaderText; no destination,
  // no sub-header); in compact mode the first system of the route as CurrentDestination's trace, else NoDestination.
  // The body in normal mode (UpdateRoute), the route being the star map's autopilot route (the waypoints' paths, a
  // station after its system), else the waypoints:
  //   - none: NoDestination;
  //   - NextWaypointPanel: the first entry's GetSolarSystemTrace ("<name> <security> < constellation < region",
  //     hint NextSystemInRoute) on (0, 0, 0, 0.3), its pointer down;
  //   - the markers (AutopilotDestinationIcon, 8 square, 2 apart, wrapping at the panel's width): the route's entries
  //     less a system just before a station and a system right after its own station; each in its system's colour
  //     (GetModifiedSystemColor), stationMarker / waypointMarker / normalMarker; a click its Show Info;
  //   - DestinationWaypointPanel (more than one entry): the last entry's trace (hint CurrentDestination), its pointer up
  //     under the last marker.
  // _GetNumJumps: the route's distinct systems (a station as its system), less one where the first is the pilot's.
  // The header button: AutopilotSettings' menu (RouteSettingsMenu.svelte).
  import { onDestroy, onMount } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { HudRouteMarker } from "../app/hudRoute.ts";
  import { securityModifier, securityModifierWords } from "../app/liveSecurity.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { holdToOpen, RadialMenu } from "../play/radialMenu.ts";
  import { markerRadialOptions, markerRadialWords } from "./routeMarkerRadial.ts";
  import { hideLabelShortcutTooltip, hideTooltipWithin, showRouteTooltip, tooltipDue } from "../play/labelShortcutTooltip.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { locationObjectMenu, mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import type { StarMapData } from "../app/api.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { resolvedName } from "../store/names.ts";
  import { clientTexture } from "../play/window.ts";
  import { showInfo } from "./showInfo.ts";
  import RouteSettingsMenu, { ROUTE_MENU_WORD_LABELS } from "./RouteSettingsMenu.svelte";
  let { store, flow, compact, onToggle, openRouteWindow, onShowSystem, onShowMapBrowser }: {
    store: ClientStore; flow: AppFlow; compact: boolean; onToggle: () => void;
    openRouteWindow?: () => void; onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const route = flow.hudRoute;
  // svelte-ignore state_referenced_locally
  const modified = flow.modifiedSecurity;
  const R = "UI/Neocom/Autopilot/", Q = "UI/Market/MarketQuote/";
  const LABELS = ["UI/InfoWindow/TabNames/Route", "UI/Inflight/NoDestination", R + "CurrentDestination", R + "NextSystemInRoute",
    "UI/Common/numberOfJumps", Q + "NumberOfJumps", Q + "UnknownNumberOfJumps", Q + "MinimumPossibleNumberOfJumps"];
  const word = (label: string, values: Record<string, number> = {}) =>
    plainText(formatTemplate($words.templates[label] ?? "", values, { nameOf: (k, id) => resolvedName($names.resolved, k, id, "") }));
  let map = $state.raw<StarMapData | null>(null), menu = $state(false);
  let bookmark = $state.raw<BookmarkPlace | null>(null), homeStationID = $state<number | null>(null);
  let row: HTMLDivElement | undefined = $state();
  const context = new ContextMenu();
  onMount(() => {
    flow.requestWords([...LABELS, ...securityModifierWords, ...ROUTE_MENU_WORD_LABELS, ...mapLocationMenuWords, ...markerRadialWords]);
    void flow.loadStarMap().then(m => { map = m; }, () => {});
  });
  onDestroy(() => { context.close(); closeRadials(); radial?.root.remove(); });
  $effect(() => {
    const owner = row;
    void $route;
    if (!owner) return;
    const off = holdToOpen(owner, (_x, _y, e) => {
      const button = (e.target as Element).closest<HTMLButtonElement>(".rt-marker");
      return button && owner.contains(button) ? button : null;
    }, openRadial, false);
    return () => { off(); context.close(); closeRadials(); hideTooltipWithin(owner); };
  });
  const markers = $derived($route?.markers ?? []);
  const distance = $derived.by(() => {
    const num = $route?.jumps ?? 0;
    switch ($route?.count) {
      case "unknown": return word(Q + "UnknownNumberOfJumps") || "Unknown jumps";
      case "minimum": return word(Q + "MinimumPossibleNumberOfJumps", { num }) || `At least ${num} jumps`;
      case "exact": return word(Q + "NumberOfJumps", { num }) || `${num} ${num === 1 ? "jump" : "jumps"}`;
      default: return "";
    }
  });
  const systems = $derived(new Map(map?.systems.map(s => [s[0], s] as const)));
  function trace(id: number) {
    const s = systems.get(id);
    const c = s ? map?.constellations?.find(x => x[0] === s[6]) ?? null : null;
    const r = s ? map?.regions?.find(x => x[0] === s[5]) ?? null : null;
    const name = s?.[7] ?? resolvedName($names.resolved, "system", id, String(id));
    const security = s?.[8] ?? null;
    return { systemID: id, name, security, modifier: securityModifier(security, $modified.get(id), word), constellation: c, region: r };
  }
  const placeName = (m: HudRouteMarker) => m.name || (m.kind === "station"
    ? resolvedName($names.resolved, "station", m.destinationID, String(m.destinationID)) : trace(m.solarSystemID).name);
  const jumpText = (numJumps: number) => numJumps
    ? word("UI/Common/numberOfJumps", { numJumps }) || `${numJumps} ${numJumps === 1 ? "jump" : "jumps"}` : null;
  function hint(button: HTMLButtonElement, marker: HudRouteMarker) {
    tooltipDue(button, () => {
      if (held(button) || !button.getClientRects().length || !markers.includes(marker)) return;
      const t = trace(marker.solarSystemID);
      showRouteTooltip(button, {
        system: t.name,
        security: t.security === null ? "" : shownSecurity(t.security).toFixed(1),
        color: t.security === null ? "" : securityStatusColor(shownSecurity(t.security)), modifier: t.modifier,
        parents: [t.constellation?.[4], t.region?.[4]].filter((v): v is string => !!v),
        destination: marker.kind === "station" ? placeName(marker) : null,
        jumps: jumpText(marker.numJumps),
      });
    });
  }
  function info(m: HudRouteMarker) {
    hideLabelShortcutTooltip();
    if (m.kind === "station") showInfo({ kind: "spaceObject", itemID: m.destinationID, typeID: m.typeID });
    else showInfo({ kind: "mapLocation", typeID: 5, itemID: m.destinationID });
  }
  function save(place: BookmarkPlace) { homeStationID = null; bookmark = place; }
  const isStation = (m: HudRouteMarker) => m.destinationID >= 60_000_000 && m.destinationID < 64_000_000;
  function markerEntries(m: HudRouteMarker) {
    const id = m.destinationID;
    const here = store.flight.get().status?.solarSystemID ?? store.station.get().online?.solarSystemID;
    const station = isStation(m);
    return m.kind !== "station"
      ? mapLocationMenu(store, flow, id, () => placeName(m), save, onShowSystem, onShowMapBrowser)
      : m.typeID === null ? [] : locationObjectMenu(store, flow,
        { id, typeID: m.typeID, name: placeName(m), station, structure: !station },
        !!here && systems.get(here)?.[5] === 10000070, save, target => { bookmark = null; homeStationID = target; });
  }
  function openMenu(event: MouseEvent | KeyboardEvent, m: HudRouteMarker) {
    event.preventDefault();
    event.stopPropagation();
    hideLabelShortcutTooltip();
    const button = event.currentTarget as HTMLButtonElement;
    if (held(button)) return;
    const rect = button.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY);
    const entries = markerEntries(m);
    if (entries.length) context.open(pointer ? event.clientX : rect.left, pointer ? event.clientY : rect.bottom, entries, button);
  }
  let radial: RadialMenu | undefined;
  let closeLocal: (() => void) | undefined;
  function closeRadials() {
    radial?.close();
    closeLocal?.();
    closeLocal = undefined;
  }
  function held(button: HTMLButtonElement) {
    return button.classList.contains("radial-marked-entry");
  }
  function openRadial(button: HTMLButtonElement, x: number, y: number, key: number, broadcast = false) {
    const m = markers[Number(button.dataset.routeIndex)];
    if (!m?.typeID || !button.isConnected) return;
    hideLabelShortcutTooltip();
    context.close();
    closeRadials();
    // A station on grid has live docking, warp and camera actions.
    if (m.kind === "station" && store.flight.get().status?.inSpace) {
      const request = new CustomEvent("companion:open-space-radial", {
        cancelable: true,
        detail: { itemID: m.destinationID, x, y, button: key, entry: button, broadcast,
          onOpen: (close: () => void) => { closeLocal = close; } },
      });
      if (!dispatchEvent(request)) return;
    }
    if (broadcast) return;
    const kind = m.kind !== "station" ? "system" : isStation(m) ? "station" : "structure";
    const options = markerRadialOptions(kind, () => markers.includes(m) ? markerEntries(m) : [], word);
    if (!radial) {
      radial = new RadialMenu();
      radial.root.style.zIndex = "100000";
      document.body.appendChild(radial.root);
    }
    button.classList.add("radial-marked-entry");
    radial.open(x, y, placeName(m), options, key, () => button.classList.remove("radial-marked-entry"));
  }
  function drag(event: DragEvent, m: HudRouteMarker) {
    hideLabelShortcutTooltip();
    if (!m.typeID || held(event.currentTarget as HTMLButtonElement)) { event.preventDefault(); return; }
    const text = placeName(m);
    startLinkDrag(event, `showinfo:${m.typeID}//${m.destinationID}`, text);
    event.dataTransfer?.setData("text/plain", text);
  }
</script>

{#snippet traceLine(id: number, hint: string)}
  {@const t = trace(id)}
  <div class="rt-trace">
    {#if t.systemID}<button type="button" class="evelink rt-system" title={hint} onclick={() => showInfo({ kind: "mapLocation", typeID: 5, itemID: t.systemID! })}>{t.name}</button>{/if}
    {#if t.security !== null}<span style:color={securityStatusColor(shownSecurity(t.security))}>{shownSecurity(t.security).toFixed(1)}{#if t.modifier}<span class="security-modifier" style:color={t.modifier.color} role="img" aria-label={t.modifier.hint} title={t.modifier.hint}>{t.modifier.glyph}</span>{/if}</span>{/if}
    {#if t.constellation}<span class="rt-small">&lt; <button type="button" class="evelink" onclick={() => showInfo({ kind: "mapLocation", typeID: 4, itemID: t.constellation![0] })}>{t.constellation[4]}</button></span>{/if}
    {#if t.region}<span class="rt-small">&lt; <button type="button" class="evelink" onclick={() => showInfo({ kind: "mapLocation", typeID: 3, itemID: t.region![0] })}>{t.region[4]}</button></span>{/if}
  </div>
{/snippet}

<section class="ip-panel">
  <div class="ip-top">
    <div class="ip-gutter">
      <button type="button" class="ip-expand" class:expanded={!compact} aria-label={compact ? "Expand" : "Collapse"} onclick={onToggle}>
        <img alt="" src={clientTexture("res:/UI/Texture/classes/Neocom/arrowDown.png")} /></button>
      <button type="button" class="ip-icon" onclick={() => { menu = !menu; }}><img alt="" src={clientTexture("res:/UI/Texture/Classes/InfoPanels/Route.png")} /></button>
      {#if menu}
        <div class="rt-menu-wrap" role="presentation" onmouseleave={() => { menu = false; }}><RouteSettingsMenu {store} {flow} {openRouteWindow} onClose={() => { menu = false; }} /></div>
      {/if}
    </div>
    {#if !compact}
      <div class="rt-header"><span class="rt-title">{word("UI/InfoWindow/TabNames/Route") || "Route"}</span>
        {#if distance}<span class="rt-small">{distance}</span>{/if}</div>
    {:else if markers.length}
      <div class="rt-header rt-compact">{@render traceLine(markers[0]!.solarSystemID, word(R + "CurrentDestination"))}</div>
    {:else}
      <div class="rt-header rt-compact">{word("UI/Inflight/NoDestination") || "No Destination"}</div>
    {/if}
  </div>
  {#if !compact}
    <div class="ip-main">
      {#if !markers.length}
        <div class="rt-none">{word("UI/Inflight/NoDestination") || "No Destination"}</div>
      {:else}
        <div class="rt-box">{@render traceLine(markers[0]!.solarSystemID, word(R + "NextSystemInRoute"))}</div>
        <img class="rt-pointer" alt="" src={clientTexture("res:/UI/Texture/classes/LocationInfo/pointerDown.png")} />
        <div class="rt-markers" bind:this={row}>
          {#each markers as m, i (`${i}:${m.destinationID}`)}
            {@const sec = $modified.get(m.solarSystemID) ?? systems.get(m.solarSystemID)?.[8] ?? null}
            <button type="button" class="rt-marker" data-route-index={i} aria-label={[placeName(m), jumpText(m.numJumps)].filter(Boolean).join(", ")}
              style:--marker={sec === null ? "#5a6168" : securityStatusColor(shownSecurity(sec))}
              style:--marker-image={`url(${clientTexture(`res:/UI/Texture/classes/LocationInfo/${m.kind}Marker.png`)})`}
              aria-haspopup="menu" draggable={m.typeID !== null} ondragstart={e => drag(e, m)}
              onmouseenter={e => hint(e.currentTarget, m)} onmouseleave={hideLabelShortcutTooltip}
              onfocus={e => { if (e.currentTarget.matches(":focus-visible")) hint(e.currentTarget, m); }} onblur={hideLabelShortcutTooltip}
              onclick={e => { if (!e.detail || !held(e.currentTarget)) info(m); }} oncontextmenu={e => openMenu(e, m)}
              onkeydown={e => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) openMenu(e, m); }}></button>
          {/each}
        </div>
        {#if markers.length > 1}
          <img class="rt-pointer up" alt="" style:margin-left={`${((markers.length - 1) % 25) * 10}px`} src={clientTexture("res:/UI/Texture/classes/LocationInfo/pointerUp.png")} />
          <div class="rt-box">{@render traceLine(markers.at(-1)!.solarSystemID, word(R + "CurrentDestination"))}</div>
        {/if}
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
  /* InfoPanelBase: no gap between panels, the main content padded MAINPADBOTTOM 10 (Route 56 high on the live client) */
  .ip-panel { pointer-events: auto; margin-bottom: 0; }
  .ip-panel > .ip-main { padding-bottom: 10px; }
  .ip-top { display: flex; align-items: center; min-height: 28px; }
  .ip-gutter { position: relative; display: flex; width: 56px; flex: none; }
  .ip-expand, .ip-icon { all: unset; cursor: pointer; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; opacity: 0.8; }
  .ip-expand:hover, .ip-icon:hover { opacity: 1; }
  .ip-expand img { width: 7px; height: 7px; transform: rotate(-90deg); }
  .ip-expand.expanded img { transform: none; }
  .ip-icon img { width: 16px; height: 16px; }
  .rt-menu-wrap { display: contents; }
  .rt-header { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  /* the caption EveCaptionSmall (Condensed 19, 0.9) as the live client draws it (g283) */
  .rt-title { font: var(--eve-caption, 19px)/23px "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; color: rgb(255 255 255 / 0.9); }
  /* the compact header (headerCompact, EveCaptionSmall: _GetCurrentDestinationLabel(routeData[0]) - the trace of the route's
     first system, its link alt CurrentDestination, the system and its security in the caption, the constellation and
     region traces in fontsize 12, not centred; read natively, docked-infopanel-compact.py, 14529) */
  .rt-compact { flex-wrap: wrap; font: var(--eve-caption, 19px)/23px "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; color: rgb(255 255 255 / 0.9); }
  .rt-compact .rt-trace { justify-content: flex-start; font: inherit; }
  .rt-small { font-size: var(--eve-small, 12px); opacity: 0.85; }
  .ip-main { padding-left: 56px; }
  .rt-none { font: var(--eve-body, 14px)/18px "EVE Sans Neue", sans-serif; color: rgb(255 255 255 / 0.75); }
  .rt-box { background: rgb(0 0 0 / 0.3); padding: 8px; text-align: center; }
  .rt-trace { display: flex; flex-wrap: wrap; justify-content: center; align-items: baseline; gap: 4px; font-size: var(--eve-small, 12px); }
  /* not bold: the trace has a closing </b> and no opening one (native, 14526 / 14529) */
  .rt-system { font-weight: normal; }
  .rt-pointer { display: block; width: 10px; height: 10px; opacity: 0.3; }
  .rt-pointer.up { margin-top: 2px; }
  .rt-markers { display: flex; flex-wrap: wrap; gap: 2px; padding: 2px 0; }
  .rt-marker { all: unset; cursor: pointer; position: relative; width: 8px; height: 8px; transition: filter 0.11s; }
  .rt-marker::after { content: ""; position: absolute; inset: 0; background: var(--marker); mask: var(--marker-image) center / contain no-repeat; }
  .rt-marker:global(.radial-marked-entry)::before { content: ""; position: absolute; inset: -1px -2px -2px -1px; background: rgb(128 128 128 / 0.8); }
  /* all: unset also resets the browser's default for draggable buttons. */
  .rt-marker[draggable="true"] { -webkit-user-drag: element; }
  .rt-marker:global(.radial-marked-entry) { -webkit-user-drag: none; }
  .rt-marker:is(:hover, :focus-visible) { filter: brightness(1.5); }
  .evelink { all: unset; cursor: pointer; }
  .evelink:hover { text-decoration: underline; }
</style>

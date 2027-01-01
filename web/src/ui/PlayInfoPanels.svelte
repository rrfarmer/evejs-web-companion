<script lang="ts">
  // The client's info panels (infoPanels/infoPanelContainer.InfoPanelContainer, PANELWIDTH 312, at the top of the
  // left side beside the Neocom), the panels in PANELTYPES' order each where IsAvailable. Here the location's (InfoPanelLocation.svelte, always available), the route's (InfoPanelRoute.svelte, always
  // available), the incursion's (InfoPanelIncursions.svelte, in an incursion), the factional warfare's (InfoPanelFactionalWarfare.svelte, in a
  // warzone system) and the job board's
  // (infoPanelJobBoard.InfoPanelJobBoard, PANEL_JOB_BOARD): available while the board tracks a job
  // (service.get_tracked_jobs - the accepted agent missions and the tracked freelance jobs). InfoPanelBase's top row
  // (28 high): in the left gutter (LEFTPAD 56) the ExpandButton (ToggleMode: MODE_NORMAL <-> MODE_COMPACT, the arrow
  // down when expanded) and the header button - the opportunities_board icon (18), opening the board's Active page
  // (open_active_page) -; the caption (EveCaptionSmall UI/Opportunities/WindowTitle); under it, indented by LEFTPAD,
  // the entries in a scroll area of at most 450 (SCROLL_CONTAINER_HEIGHT_MAX), hidden in compact mode. The mode is
  // a setting of the panel's (infoPanelSettingsController), kept here per character in the browser.
  // Not here: the other panels (location, route, ...), their reordering by drag, the compact header's own content.
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { clientTexture } from "../play/window.ts";
  import MissionTracker from "./MissionTracker.svelte";
  import InfoPanelLocation from "./InfoPanelLocation.svelte";
  import InfoPanelRoute from "./InfoPanelRoute.svelte";
  import InfoPanelFactionalWarfare from "./InfoPanelFactionalWarfare.svelte";
  import InfoPanelIncursions from "./InfoPanelIncursions.svelte";
  import InfoPanelInsurgency from "./InfoPanelInsurgency.svelte";
  import InfoPanelAchievement from "./InfoPanelAchievement.svelte";
  import SessionTimeIndicator from "./SessionTimeIndicator.svelte";
  import { openJobBoard } from "./jobBoardRequests.ts";
  import { searchLocationsInWindow } from "./locationSearchRequests.ts";
  import { ALL_SEARCH_KINDS } from "../app/flow.ts";
  import { SEARCH_RESULT_WORD_LABELS } from "./LocationSearchResults.svelte";
  import { tooltipDue, showLabelShortcutTooltip, hideLabelShortcutTooltip } from "../play/labelShortcutTooltip.ts";
  import { fitInfoPanels } from "../play/actionPanelDefaults.ts";
  import type { OpenSecurityMap } from "../play/securityRules.ts";
  let { bounds, store, flow, showAgents, openRouteWindow, onShowSystem, onShowMapBrowser, onSecurityMap }: {
    bounds?: { left: number; top: number; width: number; height: number } | null;
    store: ClientStore; flow: AppFlow; showAgents?: () => void; openRouteWindow?: () => void;
    onShowSystem?: (id: number) => void; onShowMapBrowser?: (id: number) => void;
    onSecurityMap: OpenSecurityMap;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const me = $derived($station.online?.characterID ?? null);
  // the search window's words, asked for now so its first opening shows the client's (unit 14533)
  $effect(() => { flow.requestWords(SEARCH_RESULT_WORD_LABELS); });
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // The container's settingsID is the view (infoPanelSvc.OnViewStateChanged -> ReconstructAllPanels(settingsID=newView);
  // viewStateConst.ViewState): docked in a station 'hangar', in an Upwell structure 'structure', in space 'inflight'. Each
  // keeps its own order and modes (InfoPanelModes_<settingsID>); none of the three has a default other than normal
  // (PANEL_DEFAULT_MODE_BY_SETTINGSID lists only the ship tree, planet, new system map, skill plan, paint tool and SKINR).
  const view = $derived.by(() => {
    const online = $station.online, docked = $flight.status?.docked ?? (online?.stationID != null || online?.structureID != null);
    if (!docked) return "inflight";
    return online?.structureID != null ? "structure" : "hangar";
  });
  /** A per-view key; the page's keys before 14524 had no view and are read as the station hangar's. */
  const viewKey = (name: string): string | null => (me ? `companion.play.${me}.${view}.${name}` : null);
  function readKept(name: string): string | null {
    const k = viewKey(name);
    if (!k) return null;
    try { return localStorage.getItem(k) ?? (view === "hangar" ? localStorage.getItem(`companion.play.${me}.${name}`) : null); } catch { return null; }
  }
  // Each remaining panel's mode by its panelTypeID. 24.02 removed the career panel (23).
  const modeKey = (panel: number) => viewKey(`infoPanelMode.${panel}`);
  let modes = $state<Record<number, boolean>>({}), count = $state(0);
  let temporary = $state<number[]>([]);
  let expanded = $state<number | null>(null);
  const compactMode = (id: number) => !!modes[id] || temporary.includes(id);
  $effect(() => {
    const read: Record<number, boolean> = {};
    for (const panel of [1, 2, 4, 5, 24, 25, 30]) read[panel] = readKept(`infoPanelMode.${panel}`) === "compact";
    modes = read;
  });
  function toggleMode(panel: number): void {
    const compact = !compactMode(panel);
    expanded = compact ? null : panel;
    modes = { ...modes, [panel]: compact };
    const k = modeKey(panel);
    if (k) try { localStorage.setItem(k, compact ? "compact" : "normal"); } catch { /* the window keeps it */ }
  }
  const compact = $derived(compactMode(24));

  // InfoPanelContainer's iconCont (the live client, gridcheck g284): a ButtonIconInfoPanel per panel class - Search New
  // Eden (14), System info (1), Route (2) - 16 wide with padRight 4 from LEFTPAD 56, the 18 icon at 0.75; a click sets
  // its panel MODE_HIDDEN or back (OnPanelContainerIconPressed), the button SetSelected while its panel is hidden; the
  // panels under it from 21. Kept per pilot as the page keeps the modes.
  const FIXED_ICONS = [
    { id: 14, hint: "Search New Eden", icon: "res:/UI/Texture/Classes/InfoPanels/search.png" },
    { id: 1, hint: "System info", icon: "res:/UI/Texture/Classes/InfoPanels/LocationInfo.png" },
    { id: 2, hint: "Route", icon: "res:/UI/Texture/Classes/InfoPanels/Route.png" },
  ];
  // ConstructTopIcons: a button for each available panel class in PANELS_BY_SETTINGSID's order (Hangar / Structure: Search,
  // Location, Route, Incursions, Missions, Factional Warfare, ..., Job Board, Insurgency, ..., Achievement), its hint the
  // panel's label (GetClassHint), its icon the panel's (GetTexturePath). Natively at Jita 4-4 after ReconstructAllPanels
  // (docked-infopanel-header-buttons.py, 14522) the reference pilot had the three fixed ones only.
  let available = $state<Record<number, boolean>>({});
  const setAvailable = (panel: number, on: boolean): void => { if (available[panel] !== on) available = { ...available, [panel]: on }; };
  const OPTIONAL_ICONS = [
    { id: 4, label: "UI/Incursion/HUD/IncursionProfileTitle", own: "Incursions", icon: "res:/UI/Texture/Classes/InfoPanels/taleDefaultIcon.png" },
    { id: 5, label: "UI/Map/StarMap/FactionalWarfare", own: "Factional Warfare", icon: "res:/UI/Texture/Classes/InfoPanels/FactionalWarfare.png" },
    { id: 24, label: "UI/Opportunities/WindowTitle", own: "Opportunities", icon: "res:/UI/Texture/eveicon/system_icons/opportunities_board_16px.png" },
    { id: 25, label: "UI/PirateInsurgencies/dashboardCaption", own: "Insurgencies", icon: "res:/UI/Texture/eveicon/system_icons/pirate_insurgencies_16px.png" },
    { id: 30, label: "UI/Achievements/Window/Title", own: "Achievements", icon: "res:/UI/Texture/WindowIcons/achievements.png" },
  ] as const;
  // The panels' order (infoPanelSettingsController: settings.char.ui InfoPanelModes_<view>, [panelTypeID, mode] entries
  // whose order sorts the container's classes - SortPanelClasses; a panel without one is appended as it is built,
  // get_panel_mode): kept per pilot as the list of panel IDs. A bar button dragged onto the bar moves its panel
  // (OnButtonDragEnd / MovePanelInFrontOf, read natively by docked-infopanel-order.py, 14523).
  const orderKey = $derived(viewKey("infoPanelOrder"));
  let saved = $state<number[]>([]);
  $effect(() => {
    let read: number[] = [];
    try { const raw = JSON.parse(readKept("infoPanelOrder") ?? "[]"); if (Array.isArray(raw)) read = raw.filter((x) => typeof x === "number"); } catch { /* none kept */ }
    saved = read;
  });
  function saveOrder(list: number[]): void {
    saved = list;
    if (orderKey) try { localStorage.setItem(orderKey, JSON.stringify(list)); } catch { /* kept this session */ }
  }
  const ICONS = $derived([...FIXED_ICONS, ...OPTIONAL_ICONS.filter((b) => available[b.id] || (b.id === 24 && count > 0))
    .map((b) => ({ id: b.id, hint: plainText($words.templates[b.label] ?? "") || b.own, icon: b.icon }))]
    .map((b, i) => ({ b, i, at: saved.indexOf(b.id) })).sort((x, y) => (x.at - y.at) || (x.i - y.i)).map((x) => x.b));
  // the shown panels' entries appended in their order where the list has none (get_panel_mode on construction)
  $effect(() => {
    const missing = ICONS.map((b) => b.id).filter((id) => !saved.includes(id));
    if (missing.length) saveOrder([...saved, ...missing]);
  });
  const panelOrder = (id: number): number => { const at = ICONS.findIndex((b) => b.id === id); return at < 0 ? 99 : at; };
  // the drag (ButtonIconInfoPanel.GetDragData -> OnButtonDragStart; over the bar the drop line at GetDropIconIdx, hidden
  // at the dragged button's own two slots; let go over the bar: OnButtonDragEnd)
  let dragging = $state<number | null>(null), dropAt = $state<number | null>(null);
  const ICON_STEP = 20; // ButtonIconInfoPanel: 16 wide, padRight 4; the bar (iconCont) sizes to its icons
  function dropIconIdx(event: DragEvent): number {
    const bar = event.currentTarget as HTMLElement;
    const n = ICONS.length, width = n * ICON_STEP;
    const x = event.clientX - bar.getBoundingClientRect().left;
    const pos = Math.max(0, Math.min(x / width, 1));
    return Math.floor((n * 2 * pos) / 2 + 0.5);
  }
  function onBarDragOver(event: DragEvent): void {
    if (dragging === null) return;
    event.preventDefault();
    const idx = dropIconIdx(event), dragIdx = ICONS.findIndex((b) => b.id === dragging);
    dropAt = idx === dragIdx || idx === dragIdx + 1 ? null : idx;
  }
  function onBarDrop(event: DragEvent): void {
    if (dragging === null) return;
    event.preventDefault();
    movePanel(dragging, dropIconIdx(event));
    dragging = null; dropAt = null;
  }
  /** OnButtonDragEnd then MovePanelInFrontOf: indexes into the saved list, as the client computes them. */
  function movePanel(id: number, drop: number): void {
    const shown = ICONS.map((b) => b.id);
    let idx = drop;
    if (shown.indexOf(id) < idx) idx -= 1;
    const oldID = idx < shown.length ? shown[idx]! : null;
    const list = [...saved];
    const at = oldID !== null ? list.indexOf(oldID) : shown.length;
    const oldAt = list.indexOf(id);
    if (oldAt < 0 || at < 0 || oldAt === at) return;
    list.splice(oldAt, 1);
    list.splice(at, 0, id);
    saveOrder(list);
  }
  const hiddenKey = (panel: number) => viewKey(`infoPanelHidden.${panel}`);
  let hidden = $state<Record<number, boolean>>({});
  $effect(() => {
    const read: Record<number, boolean> = {};
    for (const id of [14, 1, 2, 4, 5, 24, 25, 30]) read[id] = readKept(`infoPanelHidden.${id}`) === "1";
    hidden = read;
  });
  function toggleHidden(panel: number): void {
    hideLabelShortcutTooltip();
    const on = !hidden[panel];
    hidden = { ...hidden, [panel]: on };
    const k = hiddenKey(panel);
    if (k) try { localStorage.setItem(k, on ? "1" : "0"); } catch { /* kept this session */ }
  }
  function iconTip(e: MouseEvent, hint: string): void {
    const el = e.currentTarget as HTMLElement;
    tooltipDue(el, () => showLabelShortcutTooltip(el, "", "", [hint], "top", true));
  }

  let container = $state<HTMLDivElement>();
  let scroll = $state(false);
  const panelWidth = $derived(bounds?.width);
  const panelHeight = $derived(bounds?.height);

  // CheckAllPanelsFit runs again as the desktop or a panel changes. Keep the
  // last open height so a temporary collapse does not immediately undo itself.
  $effect(() => {
    const el = container;
    const limit = panelHeight;
    void panelWidth; void modes; void hidden; void ICONS;
    const active = expanded;
    temporary = [];
    scroll = false;
    if (!el || !limit) return;
    const measured = new Map<number, number>();
    let frame = 0;
    const fit = () => {
      frame = 0;
      const rows = [];
      let available = limit;
      const parts = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
      parts.sort((a, b) => Number(a.style.order) - Number(b.style.order));
      for (const part of parts) {
        const style = getComputedStyle(part);
        if (!part.offsetHeight || style.position === "absolute") continue;
        const height = part.offsetHeight + parseFloat(style.marginBottom);
        const id = Number(part.dataset.panel);
        if (!id || modes[id]) {
          available -= height;
          continue;
        }
        if (!temporary.includes(id)) measured.set(id, height);
        rows.push({ id, height: measured.get(id) ?? height,
          header: part.querySelector<HTMLElement>(".ip-top")?.offsetHeight ?? 28 });
      }
      const result = fitInfoPanels(rows, available, active);
      if (result.compact.join() !== temporary.join()) temporary = result.compact;
      scroll = result.scroll;
    };
    const observer = new ResizeObserver(() => { if (!frame) frame = requestAnimationFrame(fit); });
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  });

  // InfoPanelSearch (MODE fixed, 38 high): the header button (search.png 18 in a 28 button at 28) and a SingleLineEditText
  // filling the header (256 x 24, padded 2, hint UI/Search/SearchForAnything, its text 8 in, a clear button); Return or
  // the button: GetResultsInNewWindow(text) - the page's search results window
  let searchText = $state("");
  function runSearch(): void {
    const text = searchText.trim();
    if (text) searchLocationsInWindow(text, ALL_SEARCH_KINDS, "panel");
  }
  const caption = $derived(plainText($words.templates["UI/Opportunities/WindowTitle"] ?? "") || "Opportunities");
</script>

<div class="ip-container" bind:this={container} class:scroll={scroll}
  style:left={bounds ? bounds.left + "px" : undefined} style:top={bounds ? bounds.top + "px" : undefined}
  style:width={bounds ? bounds.width + "px" : undefined} style:max-height={scroll && bounds ? bounds.height + "px" : undefined}>
  {#if $flight.status?.sessionChange}
    <SessionTimeIndicator sample={$flight.status.sessionChange} />
  {/if}
  <div class="ip-iconbar" role="toolbar" tabindex="-1" ondragover={onBarDragOver} ondrop={onBarDrop} ondragleave={() => { dropAt = null; }}>
    {#if dropAt !== null}<span class="ip-dropline" style:left={`${dropAt * ICON_STEP - 2}px`}></span>{/if}
    {#each ICONS as b (b.id)}
      <button type="button" class="ip-barbtn" class:selected={hidden[b.id]} aria-label={b.hint} onclick={() => toggleHidden(b.id)}
        draggable="true" ondragstart={(e) => { dragging = b.id; e.dataTransfer?.setData("text/plain", String(b.id)); hideLabelShortcutTooltip(); }} ondragend={() => { dragging = null; dropAt = null; }}
        onmouseenter={(e) => iconTip(e, b.hint)} onmouseleave={() => hideLabelShortcutTooltip()}><img alt="" src={clientTexture(b.icon)} /></button>
    {/each}
  </div>
  {#if !hidden[14]}
    <section class="ip-panel ip-search" style:order={panelOrder(14)}>
      <div class="ip-top">
        <div class="ip-gutter">
          <span class="ip-expand-slot"></span>
          <button type="button" class="ip-icon" aria-label="Search" onclick={runSearch}><img alt="" src={clientTexture("res:/UI/Texture/Classes/InfoPanels/search.png")} /></button>
        </div>
        <input class="ip-search-edit" type="text" placeholder="Search for anything" bind:value={searchText}
          onkeydown={(e) => { if (e.key === "Enter") runSearch(); }} />
      </div>
    </section>
  {/if}
  <div class:hidden={hidden[1]} class="ip-wrap" data-panel="1" style:order={panelOrder(1)}><InfoPanelLocation {onSecurityMap} {store} {flow} compact={compactMode(1)} onToggle={() => toggleMode(1)} /></div>
  <div class:hidden={hidden[2]} class="ip-wrap" data-panel="2" style:order={panelOrder(2)}><InfoPanelRoute {store} {flow} compact={compactMode(2)} onToggle={() => toggleMode(2)} {openRouteWindow} {onShowSystem} {onShowMapBrowser} /></div>
  <div class:hidden={hidden[4]} class="ip-wrap" data-panel="4" style:order={panelOrder(4)}><InfoPanelIncursions {store} {flow} compact={compactMode(4)} onToggle={() => toggleMode(4)} onAvailable={(on) => setAvailable(4, on)} /></div>
  <div class:hidden={hidden[5]} class="ip-wrap" data-panel="5" style:order={panelOrder(5)}><InfoPanelFactionalWarfare {store} {flow} compact={compactMode(5)} onToggle={() => toggleMode(5)} onAvailable={(on) => setAvailable(5, on)} /></div>
  <!-- the panel is built while hidden, so its reads run and its count says whether it is available -->
  <section data-panel="24" class="ip-panel" class:hidden={count === 0 || hidden[24]} style:order={panelOrder(24)}>
    <div class="ip-top">
      <div class="ip-gutter">
        <button type="button" class="ip-expand" class:expanded={!compact} aria-label={compact ? "Expand" : "Collapse"} onclick={() => toggleMode(24)}>
          <img alt="" src={clientTexture("res:/UI/Texture/classes/Neocom/arrowDown.png")} /></button>
        <button type="button" class="ip-icon" title={caption} onclick={() => openJobBoard(null, null, "active")}>
          <img alt="" src={clientTexture("res:/UI/Texture/eveicon/system_icons/opportunities_board_16px.png")} /></button>
      </div>
      <span class="ip-caption">{caption}</span>
    </div>
    <div class="ip-main" class:hidden={compact}>
      <MissionTracker {store} {flow} {showAgents} {onShowSystem} {onShowMapBrowser} embedded onCount={(n) => { count = n; }} />
    </div>
  </section>
  <div class:hidden={hidden[25]} class="ip-wrap" data-panel="25" style:order={panelOrder(25)}><InfoPanelInsurgency {store} {flow} compact={compactMode(25)} onToggle={() => toggleMode(25)} onAvailable={(on) => setAvailable(25, on)} /></div>
  <div class:hidden={hidden[30]} class="ip-wrap" data-panel="30" style:order={panelOrder(30)}><InfoPanelAchievement {store} {flow} compact={compactMode(30)} onToggle={() => toggleMode(30)} onAvailable={(on) => setAvailable(30, on)} /></div>
</div>

<style>
  /* the side panels (the live client, gridcheck g264 / g283): the Neocom 48 wide, then TOTOP the crimewatch TimerContainer
     (top 12, 32 high, padBottom 6 - there with no timer too) and under it the InfoPanelContainer at (48, 50) */
  .ip-container { position: absolute; left: 48px; top: 50px; width: 312px; z-index: 15; pointer-events: none; display: flex; flex-direction: column; text-shadow: 0 1px 2px #000, 0 0 4px #0009; }
  .ip-container.scroll { overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; }
  .ip-container > * { flex-shrink: 0; }
  .ip-container > .ip-iconbar { order: -1; }
  /* InfoPanelContainer.dropIndicatorLine: a line in topCont (gray 1.0 at 0.6, padded 2 top and bottom) at idx * width / n - 2 */
  .ip-dropline { position: absolute; top: 2px; bottom: 2px; width: 1px; background: rgba(255, 255, 255, 0.6); pointer-events: none; }
  /* the app's section frame (padding 13, a 1 px border) is not the client's: InfoPanelBase draws none */
  .ip-container :global(section.ip-panel) { padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
  .ip-panel { pointer-events: auto; }
  .ip-wrap.hidden { display: none; }
  .ip-iconbar { position: relative; display: flex; height: 16px; margin: 0 0 5px 56px; pointer-events: auto; }
  .ip-barbtn { all: unset; position: relative; width: 16px; height: 16px; margin-right: 4px; cursor: pointer; }
  .ip-barbtn img { position: absolute; left: -1px; top: -1px; width: 18px; height: 18px; max-width: none; opacity: 0.75; }
  .ip-barbtn:hover img { opacity: 1; }
  .ip-barbtn.selected img { opacity: 0.3; }
  .ip-search { height: 38px; margin: 0; }
  .ip-expand-slot { width: 28px; flex: none; }
  .ip-search .ip-icon img { width: 18px; height: 18px; }
  .ip-search-edit { box-sizing: border-box; width: 256px; min-width: 0; text-shadow: inherit; height: 24px; min-height: 0; line-height: 22px; margin: 2px 0; padding: 0 8px; border: 1px solid rgba(255, 255, 255, 0.15);
    background: rgba(0, 0, 0, 0.25); color: rgba(255, 255, 255, 0.75); font: 14px "EVE Sans Neue", "Segoe UI", sans-serif; outline: none; }
  .ip-search-edit::placeholder { color: rgba(255, 255, 255, 0.5); }
  .ip-search-edit:focus { border-color: rgba(255, 255, 255, 0.3); }
  .ip-panel.hidden, .ip-main.hidden { display: none; }
  .ip-top { display: flex; align-items: center; height: 28px; }
  .ip-gutter { display: flex; width: 56px; flex: none; }
  .ip-expand, .ip-icon { all: unset; cursor: pointer; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; opacity: 0.8; }
  .ip-expand:hover, .ip-icon:hover { opacity: 1; }
  .ip-expand img { width: 7px; height: 7px; transform: rotate(-90deg); }
  .ip-expand.expanded img { transform: none; }
  .ip-icon img { width: 18px; height: 18px; }
  .ip-caption { font-size: 14px; letter-spacing: 0.04em; color: rgb(255 255 255 / 0.85); }
  .ip-main { padding-left: 56px; max-height: 450px; overflow-y: auto; }
</style>

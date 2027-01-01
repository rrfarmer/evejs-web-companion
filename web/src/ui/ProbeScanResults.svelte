<script lang="ts">
  import { getContext } from "svelte";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { SpaceView } from "../play/spaceView.ts";
  import { probePopupOrigin, probeResultMenu } from "./probeResultMenu.ts";
  import { fleetWarpCommands } from "./fleetWarpCommands.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import type { SvelteSet } from "svelte/reactivity";
  import { probeSignalStyle, revealSignal } from "../play/probeSignal.ts";
  import ProbeResultTooltip from "./ProbeResultTooltip.svelte";
  import { PROBE_INFO_LABELS, PROBE_TOOL_TYPES } from "../play/probeResultInfo.ts";
  import {
    MIN_RESULT_WIDTH, PROBE_COLUMNS, fitProbeColumns, loadProbeLayout, nextProbeSort,
    resizeProbeColumn, saveProbeLayout, sortedProbeRows, type ProbeLayout, type Resizable,
  } from "../play/probeResultColumns.ts";
  import { selectedSites, selectSite, setSelectedSites } from "../app/probeSiteSelection.ts";
  // Results stay with the current system's scan history. The flight palette
  // adds signal colors, change bars and a warp command for eligible points.
  //
  // A row's menu has the client's two orders of its own (scanResults.result_menu, 188 and 189): Ignore Result and
  // Ignore Other Results, the row the menu is on (the client's selected rows, or that one). The ignored are left out
  // of the list and counted in the ignored box, shown where there is one (scannerToolsUIComponents.IgnoredBox, 121 to
  // 129), which lists each by "id (name)" to be shown again, and Clear All Ignored Results where there are two or
  // more (probeScannerPalette.LoadIgnoredTooltipPanel, 492 to 537). None of it is asked of the server.
  import { onMount } from "svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import ProbeFilterEditor from "./ProbeFilterEditor.svelte";
  import { ASKED_KEEPING_YES, DO_NOT_ASK_AGAIN_LABEL, suppressableKey } from "../bridge/dialogSuppression.ts";
  import {
    MAX_CUSTOM_RESULT_FILTERS,
    MIN_WARP_DISTANCE,
    type CustomResultFilter,
    PROBE_RESULT_LABELS,
    PROBE_RESULT_WORD_LABELS,
    SCAN_GROUP,
    STANDARD_RESULT_FILTERS,
    isAccurate,
    resultRows,
    splitResults,
    type Vec3,
  } from "../bridge/probeResults.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { WARP_RANGES } from "./flyingDistances.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import { fmtDist } from "../space/overview.ts";
  import { nameKey, type NameKind } from "../store/names.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { noticeBoard } from "./notices.ts";
  import { scrollListHomeEnd } from "./scrollColumnFit.ts";

  let { store, flow, highlights }: { store: ClientStore; flow: AppFlow; highlights?: SvelteSet<string> } = $props();
  // svelte-ignore state_referenced_locally
  const warpDistance = flow.warpDistance;
  // svelte-ignore state_referenced_locally
  const scanner = store.scanner;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const space = store.space;

  const held = $derived($scanner.probeResults);
  /** On the play page the rows as scannerListEntries.ScanResultNew draws them (the icon, the bar, the warp button). */
  const retail = getContext("retailChrome") === true;
  const siteMenu = new ContextMenu();

  // The distances are from the ship, as the space read has it (michelle.GetMyPosition). This window shows live space
  // data, so it claims the space feed as every such window does (HudBar, SpaceOverview): on a screen with no HUD (the
  // phone's layout) nothing else asked, and no distance was shown (seen 2026-10-15).
  onMount(() => {
    void flow.loadSpaceSnapshot().catch(() => {});
    flow.startSpacePolling();
    return () => { closeHint(); siteMenu.close(); flow.stopSpacePolling(); };
  });

  $effect(() => {
    flow.requestWords([
      ...PROBE_RESULT_WORD_LABELS, "UI/Common/EntriesCopied",
      ...(retail ? PROBE_INFO_LABELS : []),
      ...STANDARD_RESULT_FILTERS.map((each) => each.label),
      ...["DeleteFilter", "TooManyFilters"].flatMap((dialog) => [`dialog:${dialog}/title`, `dialog:${dialog}/body`, suppressableKey(dialog)]),
      DO_NOT_ASK_AGAIN_LABEL,
    ]);
  });
  // What the rows are named with: a type's name, a group's name, an exploration site's dungeon name.
  $effect(() => {
    const results = held?.results ?? [];
    const refs: Array<{ kind: NameKind; id: number }> = [];
    if (retail && results.length) for (const id of PROBE_TOOL_TYPES) refs.push({ kind: "type", id });
    const messages: string[] = [];
    for (const result of results) {
      const site = result.scanGroupID === SCAN_GROUP.signatures || result.scanGroupID === SCAN_GROUP.anomalies;
      if (site && result.dungeonNameID !== null) messages.push(`#${result.dungeonNameID}`);
      if (!site && result.typeID !== null) refs.push({ kind: "type", id: result.typeID });
      if (!site && result.groupID !== null) refs.push({ kind: "group", id: result.groupID });
    }
    if (refs.length > 0) flow.requestNames(refs);
    if (messages.length > 0) flow.requestWords(messages);
  });

  const word = (label: string, args: Record<string, string | number> = {}): string | null => {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: () => "" })).trim() : null;
  };
  const nameOf = (kind: NameKind, id: number): string | null => {
    const name = $names.resolved[nameKey(kind, id)];
    return typeof name === "string" && name.trim() !== "" ? name : null;
  };
  // michelle.GetMyPosition: the ship's own ball, as the page's space read has it.
  const myPosition = $derived.by((): Vec3 | null => {
    const position = $space.snapshot?.ship?.position ?? null;
    return position === null ? null : [position.x, position.y, position.z];
  });
  const wording = {
    words: word,
    typeName: (typeID: number) => nameOf("type", typeID),
    groupName: (groupID: number) => nameOf("group", groupID),
    messageText: (messageID: number) => word(`#${messageID}`),
  };
  const ignoredIDs = $derived(new Set((held?.ignored ?? []).map((result) => result.id)));
  // scanHandler.GetResults: the ignored left out, and counted.
  // scanHandler.GetResults: the ignored and the filtered left out, and counted (bridge/probeResults.ts splitResults).
  const split = $derived(held === null ? null : splitResults(held.results, ignoredIDs, held.filter));
  // ScrollColumnHeader is per character. Widths are measured inside the padded
  // palette, including changes when the vertical scroll bar appears.
  const station = $derived(store.station);
  const pilot = $derived(retail ? $station.online?.characterID ?? null : null);
  let layout = $derived(loadProbeLayout(pilot));
  let resultBounds = $state<DOMRectReadOnly>();
  const available = $derived(resultBounds?.width || 406);
  const sizes = $derived(fitProbeColumns(layout, available));
  const baseRows = $derived(split === null ? [] : resultRows(split.shown, myPosition, wording));
  const rows = $derived(retail && baseRows.length ? sortedProbeRows(baseRows, layout.sort) : baseRows);
  const ignoredCount = $derived(split?.ignored ?? 0);
  // The filtered box (ShowFilteredAndIgnored, 816 to 818): the filtered and the anomalies left out, together.
  const filteredCount = $derived(split === null ? 0 : split.filtered + split.anomaliesFiltered);
  let filterOpen = $state(false);

  // The pilot's own filters: the editor (undefined while closed, null for a new filter), the delete asked, and the
  // panel's refusal (TooManyFilters).
  let editorFor = $state<CustomResultFilter | null | undefined>(undefined);
  let deleting = $state<CustomResultFilter | null>(null);
  let dontAskAgain = $state(false);
  let filterNotice = $state<string | null>(null);
  function dialogWord(dialog: string, part: "title" | "body", own: string, args: Record<string, string | number> = {}): string {
    return word(`dialog:${dialog}/${part}`, args) ?? plainText(formatTemplate(own, args, { nameOf: () => "" }));
  }
  // AddFilter (45 to 52): no more than twenty-five of the pilot's own (TooManyFilters).
  function createFilter(): void {
    filterNotice = null;
    if (held !== null && held.filter.custom.length >= MAX_CUSTOM_RESULT_FILTERS) {
      filterNotice = dialogWord("TooManyFilters", "body", "You have as many filters as you can keep.");
      return;
    }
    if (retail) filterOpen = false;
    editorFor = null;
  }
  // DeleteFilter (553 to 560): asked with suppress=ID_YES, Yes kept where the box was ticked.
  function askDelete(custom: CustomResultFilter): void {
    filterNotice = null;
    if (ASKED_KEEPING_YES.has("DeleteFilter") && flow.dialogYesKept("DeleteFilter")) {
      flow.deleteProbeResultFilter(custom.id);
      return;
    }
    dontAskAgain = false;
    deleting = custom;
  }
  function answerDelete(yes: boolean): void {
    const asked = deleting;
    deleting = null;
    if (asked === null || !yes) return;
    if (dontAskAgain) flow.keepDialogYes("DeleteFilter");
    flow.deleteProbeResultFilter(asked.id);
  }
  // scanSvc.GetIgnoredResultsDesc: each ignored one held, by ID, with its name.
  const ignoredRows = $derived(held === null ? [] : resultRows(held.ignored, myPosition, wording));

  let menuFor = $state<string | null>(null);
  // Scroll.OnUp / OnDown (BrowseNodes): with nothing selected the last / first result; else the one past the selection
  // (its last going down, its first going up), Shift growing the range from where it began, past either end nothing;
  // ActivateIdx selects it (the scroll's selection, SetSelectedSites) and brings it into view
  let browseAnchor: string | null = null;
  // The docked and floating palettes address the same space view. A removed
  // row can disappear under the pointer without delivering mouseleave.
  const flightView = getContext<(() => SpaceView | null) | undefined>("flightSpaceView");
  let explanation = $state.raw<{ anchor: HTMLTableRowElement; id: string } | null>(null);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  function holdHint(): void { clearTimeout(hintTimer); }
  function closeHint(): void { holdHint(); explanation = null; }
  function leaveHint(): void { holdHint(); hintTimer = setTimeout(closeHint, 190); }
  const hintResult = $derived(explanation && split?.shown.find(r => r.id === explanation?.id));
  const hintRow = $derived(explanation && rows.find(r => r.id === explanation?.id));
  function previewSite(node: HTMLTableRowElement, id: string) {
    if (!retail) return;
    let owner: SpaceView | null = null;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => clearTimeout(pending);
    const hide = () => {
      cancel();
      if (explanation?.anchor === node) closeHint();
    };
    const show = () => {
      cancel();
      pending = setTimeout(() => {
        if (!node.isConnected || node.querySelector("button:hover")) return;
        holdHint();
        explanation = { anchor: node, id };
      }, 550);
    };
    const focus = () => { if (node.matches(":focus-visible")) show(); };
    const enter = () => {
      void playUiEvent("ui_button_soft2_play");
      owner = flightView?.() ?? null;
      owner?.highlightProbeResult(id);
      show();
    };
    const leave = () => {
      owner?.highlightProbeResult(null);
      owner = null;
      cancel();
      if (explanation?.anchor === node) leaveHint();
    };
    const warp = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("button")) hide();
      else if ((e.relatedTarget as Element | null)?.closest?.("button")) show();
    };
    const events = new AbortController();
    const options = { signal: events.signal };
    node.addEventListener("mouseenter", enter, options);
    node.addEventListener("mouseleave", () => { highlights?.delete(id); leave(); }, options);
    node.addEventListener("mouseover", warp, options);
    node.addEventListener("pointerdown", hide, options);
    node.addEventListener("focus", focus, options);
    node.addEventListener("blur", () => { cancel(); if (explanation?.anchor === node) leaveHint(); }, options);
    return { destroy() { events.abort(); leave(); hide(); } };
  }
  function clickSite(event: MouseEvent, id: string): void {
    if ((event.target as HTMLElement).closest("button")) return;
    selectSite(id, event.shiftKey || event.ctrlKey);
    browseAnchor = id;
    (event.currentTarget as HTMLElement).focus({ preventScroll: true });
    flightView?.()?.scanTowardsProbeResult(id);
  }
  function focusSite(event: MouseEvent, id: string): void {
    if ((event.target as HTMLElement).closest("button")) return;
    event.stopPropagation();
    flightView?.()?.focusProbeResult(id);
  }
  function browse(up: boolean, shift: boolean, from: HTMLElement): void {
    const order = rows.map((row) => row.id);
    if (!order.length) return;
    const sel = order.map((id, i) => ($selectedSites.has(id) ? i : -1)).filter((i) => i >= 0);
    let idx: number;
    const anchorAt = browseAnchor === null ? -1 : order.indexOf(browseAnchor);
    if (!sel.length) idx = up ? order.length - 1 : 0;
    else if (shift && anchorAt >= 0) idx = (sel[0]! < anchorAt ? sel[0]! : sel[sel.length - 1]!) + (up ? -1 : 1);
    else idx = (sel.length > 1 ? sel[up ? 0 : sel.length - 1]! : sel[0]!) + (up ? -1 : 1);
    if (idx < 0 || idx >= order.length) return;
    if (shift && sel.length && anchorAt >= 0) setSelectedSites(order.slice(Math.min(anchorAt, idx), Math.max(anchorAt, idx) + 1));
    else { setSelectedSites([order[idx]!]); browseAnchor = order[idx]!; }
    const tr = from.closest("tbody")?.querySelectorAll<HTMLElement>("tr.ps-row")[idx];
    tr?.focus({ preventScroll: true });
    tr?.scrollIntoView({ block: "nearest" });
  }
  // Scroll.Copy (Ctrl+C on the list): the selected results' ScanResultNew.GetCopyData - id, scan group, group, type,
  // the certainty as UI/Common/Percentage, the distance (FmtDist) - every result where none is selected, one a line,
  // tab-separated; then UI/Common/EntriesCopied
  async function copyResults(): Promise<void> {
    const chosen = rows.filter((row) => $selectedSites.has(row.id));
    const list = chosen.length ? chosen : rows;
    if (!list.length) return;
    const text = list.map((row) => [row.id, row.scanGroupName, row.group, row.typeName, row.copyPercent, row.distance === null ? "" : fmtDist(row.distance)].join("\t")).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      noticeBoard.post({ kind: "info", title: word("UI/Common/EntriesCopied", { numEntries: list.length }) ?? `Copied ${list.length} entries to clipboard` });
    } catch { /* the clipboard refused */ }
  }
  let ignoredOpen = $state(false);

  /** Keep the filters and ignored rows attached to their button in both
   * layouts, outside the results scroll area's clipping rectangle. */
  function probePopup(node: HTMLElement, kind: "filter" | "ignored" | "editor") {
    if (!retail) return;
    const anchor = node.parentElement?.querySelector("button");
    if (!(anchor instanceof HTMLButtonElement)) return;
    const editor = kind === "editor";
    function close() {
      if (editor) editorFor = undefined;
      else if (kind === "ignored") ignoredOpen = false;
      else { filterOpen = false; deleting = null; }
    }
    const place = () => {
      const box = anchor.getBoundingClientRect();
      if (!box.width || !box.height) { close(); return; }
      const { x, y } = probePopupOrigin(box, node, innerWidth, innerHeight, editor);
      node.style.left = x + "px";
      node.style.top = y + "px";
    };
    const away = (e: PointerEvent) => {
      if (e.target instanceof Node && !anchor.contains(e.target) && !node.contains(e.target)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      anchor.focus({ preventScroll: true });
    };
    node.popover = "manual";
    node.showPopover({ source: anchor });
    place();
    if (editor) node.querySelector("input")?.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(node);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("pointerdown", away, true);
    return {
      destroy() {
        observer.disconnect();
        window.removeEventListener("resize", place);
        window.removeEventListener("scroll", place, true);
        window.removeEventListener("keydown", escape, true);
        window.removeEventListener("pointerdown", away, true);
        if (node.matches(":popover-open")) node.hidePopover();
      },
    };
  }

  // An accurate result's warp (scanSvc.GetScannedDownMenu): offered where it is farther off than a warp's least
  // distance (michelle.IsPositionWithinWarpDistance); Warp To at the pilot's own warp distance (the Settings' "Warp to
  // within"), and Warp to Within at one of the seven (movementFunctions.GetWarpToRanges, 334 to 343).
  const accurateIDs = $derived(new Set((held?.results ?? []).filter(isAccurate).map((result) => result.id)));
  const defaultWarp = $derived($warpDistance || 0);
  let warpListFor = $state<string | null>(null);
  // Bookmark Location (GetScannedDownMenu): the bookmark window for the result, its default name "id name"
  // (bookmarkData.name, '%s %s' % (targetID, scanResultName)).
  let bookmarking = $state<{ readonly resultID: string; readonly name: string } | null>(null);
  let actionError = $state<string | null>(null);
  // Align To, in any accurate result's menu (GetAlignToMenu, whatever the distance).
  async function alignTo(resultID: string): Promise<void> {
    menuFor = null;
    actionError = null;
    try {
      await flow.alignToProbeResult(resultID);
    } catch (cause) {
      actionError = panelErrorWords(cause);
    }
  }
  async function warpTo(resultID: string, range: number): Promise<void> {
    menuFor = null;
    warpListFor = null;
    actionError = null;
    try {
      await flow.warpToProbeResult(resultID, range);
    } catch (cause) {
      actionError = panelErrorWords(cause);
    }
  }
  // The scanner's scroll area clips inline popups. Use the same floating menu as the overview.
  function openSiteMenu(event: MouseEvent | KeyboardEvent, row: (typeof rows)[number]): void {
    event.preventDefault();
    event.stopPropagation();
    if (!$selectedSites.has(row.id)) selectSite(row.id, false);
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event instanceof MouseEvent && event.clientX ? event.clientX : bounds.left + 16;
    const y = event instanceof MouseEvent && event.clientY ? event.clientY : bounds.bottom;
    const system = held?.solarSystemID;
    const live = () => held?.solarSystemID === system && rows.some(item => item.id === row.id);
    siteMenu.open(x, y, probeResultMenu(row, rows, $selectedSites, accurateIDs.has(row.id), defaultWarp, {
      word, distance: fmtDist,
      warp: (id, metres) => { if (live() && accurateIDs.has(id)) void warpTo(id, metres); },
      fleet: id => fleetWarpCommands(store, flow, { kind: "scan", id }, () => live() && accurateIDs.has(id)),
      align: id => { if (live() && accurateIDs.has(id)) void alignTo(id); },
      bookmark: (id, name) => { if (live() && accurateIDs.has(id)) bookmarking = { resultID: id, name }; },
      ignore: ids => { if (live()) flow.ignoreProbeResults(ids); },
      ignoreOthers: ids => { if (live()) flow.ignoreOtherProbeResults(ids); },
    }));
  }

  function keepLayout(next: ProbeLayout): void {
    layout = next;
    saveProbeLayout(pilot, layout);
  }
  let drag: { pointer: number; col: Resizable; origin: number; width: number; before: ProbeLayout; pilot: number | null } | null = null;
  function startScale(col: Resizable, e: PointerEvent): void {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { pointer: e.pointerId, col, origin: e.clientX, width: sizes[col.key], before: layout, pilot };
  }
  function scale(e: PointerEvent): void {
    if (drag?.pointer !== e.pointerId || drag.pilot !== pilot) return;
    const change = Math.round(e.clientX - drag.origin);
    layout = change === 0 ? drag.before : resizeProbeColumn(drag.before, drag.col, drag.width + change, available);
  }
  function finishScale(e: PointerEvent, cancelled = false): void {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.pilot === pilot) {
      if (cancelled) layout = drag.before;
      else {
        scale(e);
        if (layout !== drag.before) keepLayout(layout);
      }
    }
    drag = null;
  }
  function activateKey(e: KeyboardEvent): void {
    // Leave native button activation to the browser before Space can focus chat.
    if ((e.key === " " || e.key === "Enter") && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) e.stopPropagation();
  }
  function sizeKey(col: Resizable, e: KeyboardEvent): void {
    activateKey(e);
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); e.stopPropagation();
    keepLayout(resizeProbeColumn(layout, col, sizes[col.key] + (e.key === "ArrowLeft" ? -4 : 4), available));
  }
</script>

{#if held !== null}
  <section class="probe-results" class:ps-retail={retail} bind:contentRect={resultBounds}>
    {#if retail}<span class="ps-caption">{word(PROBE_RESULT_LABELS.scanResults) ?? "Scan Results"}</span>
      <!-- ConstructFilterCont's solarSystemMapButton (24 wide, solarSystem.png, btnSolarsystemMap): MapBtnClicked -->
      <button type="button" class="ps-map" title={word("UI/Map/MapPallet/btnSolarsystemMap") ?? "Solar System Map"}
        onclick={() => window.dispatchEvent(new CustomEvent("companion:toggle-solar-system-map"))}><img alt="" src="/client-res/ui/texture/shared/brackets/solarsystem.png" /></button>{/if}
    <!-- The filtered box and its panel, "Show results for" (_LoadFilterTooltipPanel, 445 to 480): the anomalies' box
         and each standard filter's. -->
    <div class="ignored-box">
      <button type="button" class="minor" aria-expanded={filterOpen} onclick={() => (filterOpen = !filterOpen)}>
        {word(PROBE_RESULT_LABELS.filtered, { noFiltered: filteredCount }) ?? `${filteredCount} Filtered`}
      </button>
      {#if filterOpen}
        <fieldset class="filter-panel" use:probePopup={"filter"}>
          <legend>{word(PROBE_RESULT_LABELS.showResultsFor) ?? "Show results for"}</legend>
          <label><input type="checkbox" checked={held.filter.showingAnomalies}
            onchange={(event) => flow.setShowingProbeAnomalies(event.currentTarget.checked)} />
            <span class="ps-shortcut">1</span> {word(PROBE_RESULT_LABELS.anomalies) ?? "Anomalies"}</label>
          {#each STANDARD_RESULT_FILTERS as standard, index (standard.id)}
            <label><input type="checkbox" checked={held.filter.active.includes(standard.id)}
              onchange={(event) => flow.setProbeResultFilterActive(standard.id, event.currentTarget.checked)} />
              <span class="ps-shortcut">{index + 2}</span> {word(standard.label) ?? standard.label.split("/").at(-1)}</label>
          {/each}
          <!-- The pilot's own filters, each with its box, edit and delete (_LoadFilterTooltipPanel, 470 to 477). -->
          {#each held.filter.custom as custom (custom.id)}
            <span class="custom-filter">
              <label><input type="checkbox" checked={held.filter.active.includes(custom.id)}
                onchange={(event) => flow.setProbeResultFilterActive(custom.id, event.currentTarget.checked)} /> {custom.name}</label>
              <button type="button" class="minor" onclick={() => { if (retail) filterOpen = false; editorFor = custom; filterNotice = null; }}>Edit</button>
              <button type="button" class="minor" onclick={() => askDelete(custom)}>Delete</button>
            </span>
          {/each}
          <button type="button" class="minor" onclick={createFilter}>{word(PROBE_RESULT_LABELS.createNewFilter) ?? "Create New Filter"}</button>
          {#if deleting !== null}
            <!-- DeleteFilter (553 to 560), asked keeping Yes. -->
            <span class="filter-question" role="alertdialog">
              <strong>{dialogWord("DeleteFilter", "title", "Delete?")}</strong>
              <span>{dialogWord("DeleteFilter", "body", "Delete the filter {filterName}?", { filterName: deleting.name })}</span>
              {#if $words.templates[suppressableKey("DeleteFilter")] === "1"}
                <label><input type="checkbox" bind:checked={dontAskAgain} /> {word(DO_NOT_ASK_AGAIN_LABEL) ?? "Skip this question from now on"}</label>
              {/if}
              <button type="button" onclick={() => answerDelete(true)}>{word(PROBE_RESULT_LABELS.yes) ?? "Yes"}</button>
              <button type="button" class="minor" onclick={() => answerDelete(false)}>{word(PROBE_RESULT_LABELS.no) ?? "No"}</button>
            </span>
          {/if}
          {#if filterNotice !== null}
            <span class="error">{filterNotice}</span>
          {/if}
        </fieldset>
      {/if}
      {#if editorFor !== undefined}
        <div class="probe-editor" use:probePopup={"editor"}>
          <ProbeFilterEditor {store} {flow} editing={editorFor} settings={held.filter} onDone={() => (editorFor = undefined)} />
        </div>
      {/if}
    </div>
    {#if ignoredCount > 0 || ignoredRows.length > 0}
      <div class="ignored-box">
        <button type="button" class="minor" title={word(PROBE_RESULT_LABELS.resetIgnored) ?? "Show ignored results again"}
          aria-expanded={ignoredOpen} onclick={() => (ignoredOpen = !ignoredOpen)}>
          {word(PROBE_RESULT_LABELS.ignored, { noIgnored: ignoredCount }) ?? `${ignoredCount} Ignored`}
        </button>
        {#if ignoredOpen}
          <ul class="ignored-list" use:probePopup={"ignored"}>
            {#if ignoredRows.length > 1}
              <li><button type="button" class="minor" onclick={() => { flow.clearIgnoredProbeResults(); ignoredOpen = false; }}>
                {word(PROBE_RESULT_LABELS.clearAllIgnored) ?? "Clear All Ignored Results"}
              </button></li>
            {/if}
            {#each ignoredRows as ignoredRow (ignoredRow.id)}
              <li><button type="button" class="minor" onclick={() => flow.showIgnoredProbeResult(ignoredRow.id)}>
                {ignoredRow.name
                  ? word(PROBE_RESULT_LABELS.resultIdAndDesc, { id: ignoredRow.id, desc: ignoredRow.name }) ?? `${ignoredRow.id} (${ignoredRow.name})`
                  : ignoredRow.id}
              </button></li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
    {#if rows.length === 0}
      <p class="note">{word(PROBE_RESULT_LABELS.noResults) ?? "No signatures or anomalies in current system"}</p>
    {:else}
      <table class="guests" class:ps-overflow={retail && available < MIN_RESULT_WIDTH} style:min-width={retail ? `${MIN_RESULT_WIDTH}px` : null}>
        <thead>
          <tr>
            {#each PROBE_COLUMNS as col (col.key)}
              {@const label = col.key === "icon" ? col.own : word(PROBE_RESULT_LABELS[col.key]) ?? (!retail && col.key === "signalStrength" ? "Signal" : col.own)}
              {#if retail}
                {@const active = layout.sort.column === col.key}
                {@const width = "fixed" in col ? col.fixed : "def" in col ? sizes[col.key] : null}
                <th scope="col" class:ps-ic={col.key === "icon"} style:width={width === null ? null : `${width}px`}
                  aria-sort={active ? layout.sort.ascending ? "ascending" : "descending" : undefined}>
                  <button type="button" class="ps-sort" aria-label={label} title={label} onkeydown={activateKey}
                    onclick={(e) => {
                      e.stopPropagation();
                      const next = { ...layout, sort: nextProbeSort(layout.sort, col.key) };
                      keepLayout(e.detail === 2 && "def" in col ? resizeProbeColumn(next, col, null, available) : next);
                    }}>{col.key === "icon" ? "" : label}</button>
                  {#if "def" in col}
                    <button type="button" class="ps-scaler" aria-label={`Resize ${label}`}
                      onpointerdown={(e) => startScale(col, e)} onpointermove={scale} onpointerup={(e) => finishScale(e)}
                      onpointercancel={(e) => finishScale(e, true)} onlostpointercapture={(e) => finishScale(e, true)}
                      onkeydown={(e) => sizeKey(col, e)}
                      onclick={(e) => {
                        e.stopPropagation();
                        if (e.detail === 0 || e.detail === 2) keepLayout(resizeProbeColumn(layout, col, null, available));
                      }}></button>
                  {/if}
                </th>
              {:else if col.key !== "icon"}
                <th class:num={col.key === "signalStrength"}>{label}</th>
              {/if}
            {/each}
            {#if !retail}<th></th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.id)}
            <tr class:ps-row={retail} class:ps-selected={retail && $selectedSites.has(row.id)} use:previewSite={row.id}
              class:ps-arrived={retail && highlights?.has(row.id)} use:revealSignal={retail ? held.scanNumber : null}
              onclick={retail ? (event) => clickSite(event, row.id) : undefined}
              ondblclick={retail ? (event) => focusSite(event, row.id) : undefined}
              style={retail ? probeSignalStyle(row.certainty, row.prevCertainty) : undefined}
              tabindex={retail ? -1 : undefined}
              onkeydown={retail ? (event) => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openSiteMenu(event, row); else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") { event.preventDefault(); event.stopPropagation(); void copyResults(); } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") { event.preventDefault(); event.stopPropagation(); setSelectedSites(rows.map((x) => x.id)); } else if (event.key === "Home" || event.key === "End") { event.preventDefault(); event.stopPropagation(); scrollListHomeEnd(event.currentTarget as HTMLElement, event.key === "End"); } else if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); browse(event.key === "ArrowUp", event.shiftKey, event.currentTarget as HTMLElement); } } : undefined}
              oncontextmenu={retail ? (event) => openSiteMenu(event, row) : undefined}>
              {#if retail}<td class="ps-ic"><span class="ps-result-icon" style={`--icon: url(/client-res/${row.icon})`}></span></td>{/if}
              <td class="num" title={retail || row.distance === null ? undefined : fmtDist(row.distance)}>{row.distance === null ? "" : fmtDist(row.distance)}</td>
              <td title={retail ? undefined : row.id}>{row.id}</td>
              <td title={retail ? undefined : row.name}>{row.name}</td>
              <td title={retail ? undefined : row.group}>{row.group}</td>
              <td class="num">
                {#if retail && row.isPerfect && accurateIDs.has(row.id) && row.distance !== null && row.distance > MIN_WARP_DISTANCE}
                  <button type="button" class="ps-warp" onkeydown={activateKey} aria-label={`${word(PROBE_RESULT_LABELS.warpTo) ?? "Warp To"} ${row.id}`} title={word(PROBE_RESULT_LABELS.warpTo) ?? "Warp To"} onclick={() => warpTo(row.id, defaultWarp)}><img alt="" src="/client-res/ui/texture/icons/44_32_18.png" /></button>
                {:else}{row.signal}{/if}
              </td>
              {#if !retail}
                <td>
                  <button type="button" class="minor" aria-label="Result menu" aria-expanded={menuFor === row.id}
                    onclick={() => (menuFor = menuFor === row.id ? null : row.id)}>⋯</button>
                  {#if menuFor === row.id}
                    <span class="result-menu">
                      {#if accurateIDs.has(row.id) && row.distance !== null && row.distance > MIN_WARP_DISTANCE}
                        <button type="button" class="minor" onclick={() => warpTo(row.id, defaultWarp)}>
                          {word(PROBE_RESULT_LABELS.warpToWithinDistance, { distance: fmtDist(defaultWarp) }) ?? `Warp to Within ${fmtDist(defaultWarp)}`}
                        </button>
                        <button type="button" class="minor" aria-expanded={warpListFor === row.id}
                          onclick={() => (warpListFor = warpListFor === row.id ? null : row.id)}>
                          {word(PROBE_RESULT_LABELS.warpToWithinMenu, { distance: 0 }) ?? "Warp to Within"} {warpListFor === row.id ? "▾" : "▸"}
                        </button>
                        {#if warpListFor === row.id}
                          {#each WARP_RANGES as choice (choice.metres)}
                            <button type="button" class="minor" onclick={() => warpTo(row.id, choice.metres)}>
                              {word(PROBE_RESULT_LABELS.warpToWithin, { distance: fmtDist(choice.metres) }) ?? `Within ${fmtDist(choice.metres)}`}
                            </button>
                          {/each}
                        {/if}
                      {/if}
                      {#if accurateIDs.has(row.id)}
                        <button type="button" class="minor" onclick={() => alignTo(row.id)}>
                          {word(PROBE_RESULT_LABELS.alignTo) ?? "Align To"}
                        </button>
                        <button type="button" class="minor" onclick={() => { menuFor = null; bookmarking = { resultID: row.id, name: `${row.id} ${row.name}` }; }}>
                          {word(PROBE_RESULT_LABELS.bookmarkLocation) ?? "Save Location"}
                        </button>
                      {/if}
                      <button type="button" class="minor" onclick={() => { flow.ignoreProbeResults([row.id]); menuFor = null; }}>
                        {word(PROBE_RESULT_LABELS.ignoreResult) ?? "Ignore Result"}
                      </button>
                      <button type="button" class="minor" onclick={() => { flow.ignoreOtherProbeResults([row.id]); menuFor = null; }}>
                        {word(PROBE_RESULT_LABELS.ignoreOtherResults) ?? "Ignore Other Results"}
                      </button>
                    </span>
                  {/if}
                </td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
      {#if retail && explanation && hintResult && hintRow}
        <ProbeResultTooltip anchor={explanation.anchor} result={hintResult} row={hintRow} {wording} {flow}
          hold={holdHint} leave={leaveHint} close={closeHint} />
      {/if}
    {/if}
    {#if actionError !== null}
      <p class="error">{actionError}</p>
    {/if}
    {#if bookmarking !== null}
      <BookmarkWindow {store} {flow} scanResult={bookmarking} onDone={() => (bookmarking = null)} />
    {/if}
  </section>
{/if}

<style>
  .probe-results.ps-retail {
    min-width: 0;
    background: none;
    padding: 2px;
    margin: 0;
    border: 0;
    box-shadow: none;
  }
  .ps-retail :is(.probe-editor, .filter-panel, .ignored-list) {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    width: min(238px, calc(100vw - 16px));
    min-width: 0;
    max-height: min(360px, calc(100vh - 16px));
    overflow: auto;
    overscroll-behavior: contain;
    margin: 0;
    padding: 8px;
    color: var(--text, #ddd);
    background: rgb(12 16 21 / 98%);
    border: 1px solid rgb(255 255 255 / 22%);
    box-shadow: 0 4px 12px #0009;
    font: inherit;
    pointer-events: auto;
  }
  .ps-retail .probe-editor { width: min(400px, calc(100vw - 16px)); max-height: calc(100vh - 16px); }
  .ps-retail .filter-panel { gap: 0; }
  .ps-retail .filter-panel legend { float: left; padding: 2px 6px 6px; font-size: 14px; color: #fff; }
  .ps-retail .filter-panel label { display: flex; align-items: center; gap: 6px; min-height: 25px; padding: 0 4px; }
  .ps-retail .filter-panel label:hover { background-color: rgb(255 255 255 / 10%); }
  .ps-retail .filter-panel input[type="checkbox"] { margin: 0; }
  .ps-retail .filter-panel > button { margin-top: 6px; }
  .ps-retail .ignored-list button { width: 100%; text-align: left; }
  .ps-retail .custom-filter { overflow-wrap: anywhere; padding: 3px 0; }
  .ps-retail .custom-filter label { flex: 1; min-width: 0; }
  .ps-shortcut { display: none; }
  .ps-retail .ps-shortcut { display: inline-block; min-width: 1em; opacity: .65; }
  /* the map button left of the filtered box (TORIGHT after it) */
  .ps-map { all: unset; display: inline-grid; place-items: center; width: 24px; height: 24px; cursor: pointer; opacity: 0.7; vertical-align: middle; }
  .ps-map:hover { opacity: 1; }
  .ps-map img { width: 16px; height: 16px; }
  .ignored-box {
    margin-bottom: 0.4rem;
  }
  .ignored-list {
    list-style: none;
    margin: 0.3rem 0 0;
    padding: 0;
  }
  .custom-filter,
  .filter-question {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    align-items: center;
  }
  .filter-panel {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin: 0.3rem 0 0;
  }
  .result-menu {
    display: inline-flex;
    gap: 0.3rem;
    margin-left: 0.3rem;
  }
</style>

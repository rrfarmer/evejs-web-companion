<script lang="ts">
  import { onMount } from "svelte";
  import type { Session } from "../app/sessions.ts";
  import type { TypeMetaFacts } from "../app/api.ts";
  import { iskAndRound } from "../bridge/miningScanResults.ts";
  import { resolvedName } from "../store/names.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { cargoLines, hardwareLines, noScanSelection, SCAN_ATTRIBUTES, SCAN_WORDS, scanCapacitor,
    scanValue, scanWords, selectScanRow, type FlightScan, type ScanLine } from "../play/flightScan.ts";
  import { typeItemMenuEntries, TYPE_ITEM_MENU_WORDS } from "./typeItemMenu.ts";
  import { MARKET_ITEM_DRAG_MIME } from "./dragDrop.ts";
  import { showInfo } from "./showInfo.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  let { scan, session, minimized, onClose }: {
    scan: FlightScan; session: Session; minimized: boolean; onClose: () => void;
  } = $props();

  const names = $derived(session.store.names);
  const words = $derived(session.store.words);
  const typeName = (id: number) => resolvedName($names.resolved, "type", id, `Type ${id}`);
  const say = $derived(scanWords($words.templates, typeName));
  const menu = new ContextMenu();
  let list: HTMLDivElement;
  let facts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null> | null>(null);
  let prices = $state.raw<ReadonlyMap<number, number | null> | null>(null);
  let icons = $state.raw<ReadonlyMap<number, string>>(new Map());
  let selected = $state.raw(noScanSelection);
  const cap = $derived("groups" in scan ? scanCapacitor(scan, say) : null);
  const lines = $derived("groups" in scan ? hardwareLines(scan, typeName, say)
    : cargoLines(scan, typeName, say, facts ?? new Map()));
  const count = $derived(selected.indices.size);
  const estimate = $derived(prices && facts ? iskAndRound(scanValue(lines, selected.indices, prices)) : null);
  const description = $derived(cap ? say("UI/Ship/ShipScan/hdrModulesFitted", "modules fitted")
    : say("UI/Ship/ShipScan/hdrCargoScan", "Items in container"));

  // The parent keys by the original result rows. A later group lookup keeps
  // this instance. A new scan of the same target starts with no selection.
  onMount(() => {
    const { flow } = session;
    flow.requestWords([...SCAN_WORDS, ...TYPE_ITEM_MENU_WORDS]);
    void flow.typeFacts(scan.rows.map(r => r.typeID)).then(read => { facts = read; }).catch(() => {});
    if ("groups" in scan) {
      void flow.attributeDisplay(SCAN_ATTRIBUTES).then(read => {
        const paths = new Map<number, string>();
        for (const [id, display] of read ?? []) if (display.iconFile) paths.set(id, clientTexture(display.iconFile));
        icons = paths;
      }).catch(() => {});
    } else {
      void flow.cfgAveragePrices().then(read => { prices = read; }).catch(() => {});
    }
    return () => menu.close();
  });
  $effect(() => { if (minimized) menu.close(); });

  function select(index: number, e: MouseEvent | KeyboardEvent) {
    selected = selectScanRow(selected, index, e.ctrlKey || e.metaKey, e.shiftKey);
  }
  function context(e: MouseEvent | KeyboardEvent, index: number, row: ScanLine) {
    e.preventDefault();
    e.stopPropagation();
    if (!selected.indices.has(index)) select(index, e);
    const button = e.currentTarget as HTMLButtonElement;
    const rect = button.getBoundingClientRect();
    menu.open(e instanceof MouseEvent ? e.clientX : rect.left, e instanceof MouseEvent ? e.clientY : rect.bottom,
      typeItemMenuEntries(row.typeID, typeName(row.typeID), facts?.get(row.typeID) ?? null, say), button);
  }

  function keys(e: KeyboardEvent, index: number, row: ScanLine) {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) return context(e, index, row);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      selected = { anchor: index, indices: new Set(lines.keys()) };
    } else if (e.key === "Enter") {
      showInfo({ kind: "type", typeID: row.typeID }, { shift: e.shiftKey });
    } else {
      const next = e.key === "ArrowDown" ? Math.min(index + 1, lines.length - 1)
        : e.key === "ArrowUp" ? Math.max(0, index - 1)
        : e.key === "Home" ? 0 : e.key === "End" ? lines.length - 1 : null;
      if (next === null) return;
      select(next, e);
      list.querySelector<HTMLButtonElement>(`[data-row="${next}"]`)?.focus();
    }
    e.preventDefault();
    e.stopPropagation();
  }
  function drag(e: DragEvent, index: number) {
    if (!e.dataTransfer) return;
    if (!selected.indices.has(index)) selected = selectScanRow(noScanSelection, index, false, false);
    // A scan exposes type and quantity only. No ownership or inventory item
    // identity comes with it, even for a singleton.
    const types = lines.flatMap(({ typeID, quantity }, i) => selected.indices.has(i) ? [{ typeID, quantity }] : []);
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData(MARKET_ITEM_DRAG_MIME, JSON.stringify(types));
  }
</script>

<div class="scan-results" data-ship-scan-target={cap ? scan.targetID : undefined}
  data-cargo-scan-target={!cap ? scan.targetID : undefined}>
  {#if cap}
    <div class="ship-readout">
      <span>{cap.reading}</span>
      <div class="cap-bar" role="meter" aria-label="Capacitor" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow={cap.percent} aria-valuetext={cap.reading}>
        <div style:width={`${cap.percent}%`}></div>
      </div>
      <strong>{description}</strong>
    </div>
  {:else}
    <strong>{description}</strong>
  {/if}

  <div class="scan-scroll" bind:this={list} role="group" aria-label={description}>
    {#each lines as row, i}
      {@const name = typeName(row.typeID)}
      {@const style = blueprintIconStyle(facts?.get(row.typeID)?.categoryID, facts?.get(row.typeID)?.groupID, row.blueprint === "copy")}
      {#if row.header}
        {@const path = row.header.attributeID && icons.get(row.header.attributeID)}
        <div class="slot" data-slot-group={row.header.name}>
          {#if path}<img src={path} alt="" width="16" height="16" />{/if}
          <span>{row.header.label}</span>
        </div>
      {/if}
      <div class="scan-row" data-type-id={row.typeID} class:indented={!!cap} class:selected={selected.indices.has(i)}>
        <button type="button" class="scan-item" data-row={i} aria-pressed={selected.indices.has(i)}
          aria-label={row.label} title={row.label} aria-haspopup="menu"
          onclick={e => select(i, e)} onkeydown={e => keys(e, i, row)} oncontextmenu={e => context(e, i, row)}
          ondblclick={e => showInfo({ kind: "type", typeID: row.typeID }, { shift: e.shiftKey })}
          draggable="true" ondragstart={e => drag(e, i)}>
          {#if style}
            <BlueprintIcon typeID={row.typeID} {name} size="sm" {style} />
          {:else}
            <TypeIcon typeID={row.typeID} {name} size="sm" />
          {/if}
          <span>{row.label}</span>
        </button>
        <button type="button" class="scan-info" title={say("UI/Commands/ShowInfo", "Show Info")}
          aria-label={`${say("UI/Commands/ShowInfo", "Show Info")} · ${name}`}
          onclick={e => showInfo({ kind: "type", typeID: row.typeID }, { shift: e.shiftKey })}>
          <img src="/client-res/ui/texture/icons/38_16_208.png" width="16" height="16" alt="" />
        </button>
      </div>
    {:else}
      <span class="empty">{cap ? say("UI/Ship/ShipScan/hintNoModulesDetected", "No modules detected")
        : say("UI/Ship/ShipScan/NoBookmarksFound", "No Items Found")}</span>
    {/each}
    {#if count}
      <button type="button" class="clear" tabindex="-1" aria-label="Clear selection" onclick={() => selected = noScanSelection}></button>
    {/if}
  </div>
  {#if !cap}
    <div class="totals" aria-live="polite">
      <span class="counts">{count ? say("UI/Inventory/NumItemsAndSelected", `${count}/${lines.length} Items`,
        { numItems: lines.length, numSelected: count, numFilteredTxt: "" })
        : say("UI/Inventory/NumItems", `${lines.length} ${lines.length === 1 ? "Item" : "Items"}`,
          { numItems: lines.length, numFilteredTxt: "" })}</span>
      <span class="estimate">{say("UI/Inventory/EstIskPrice", `${estimate ?? "—"} Est. price`, { iskString: estimate ?? "—" })}</span>
    </div>
  {/if}
  <footer><button type="button" class="client-btn" onclick={onClose}>{say("UI/Common/Buttons/Close", "Close")}</button></footer>
</div>

<style>
  .scan-results {
    display: flex; flex-direction: column; height: 100%; min-width: 0;
    container: result / size;
    font-size: 13px; color: rgba(255, 255, 255, 0.9); user-select: none;
    font-variant-numeric: tabular-nums;
  }
  .scan-results strong { font-weight: 500; font-size: 14px; line-height: 18px; }
  .ship-readout { flex: 0 0 52px; display: flex; flex-direction: column; align-items: flex-end; }
  .ship-readout span { margin: 4px 8px 2px 0; line-height: 16px; font-size: 14px; }
  .cap-bar { width: 100px; height: 7px; margin-right: 4px; outline: 1px solid #8080804d; background: #0085ab1a; }
  .cap-bar div { height: 100%; background: #0085ab99; }
  .ship-readout strong { margin: auto 0 0 8px; align-self: flex-start; }
  .scan-scroll {
    flex: 1; min-height: 24px; margin: 4px 0; display: flex; flex-direction: column; overflow: auto;
    scrollbar-width: thin; scrollbar-color: #77828c77 transparent; background: #0002;
  }
  .slot, .scan-row, .scan-item, .scan-info { display: flex; align-items: center; min-width: 0; }
  .slot { flex: 0 0 22px; gap: 6px; padding-left: 4px; font-weight: 600; border-bottom: 1px solid #ffffff22; }
  .scan-row { flex: 0 0 29px; border-bottom: 1px solid #ffffff09; }
  .scan-row.indented { padding-left: 16px; }
  .scan-row:hover { background: rgba(255, 255, 255, 0.08); }
  .scan-row.selected { background: rgb(83 159 193 / 28%); }
  .scan-row.selected:hover { background: rgb(94 174 209 / 36%); }
  .scan-row button, .clear {
    background: transparent; font: inherit; color: inherit; padding: 0; border: 0; height: 100%; text-align: left;
    outline-offset: -2px;
  }
  .scan-item { flex: 1; gap: 8px; cursor: default; }
  .scan-item > :global(.type-icon), .scan-item > :global(.bp-icon) {
    width: 24px; height: 24px; flex: 0 0 24px; pointer-events: none;
  }
  .scan-item > span, .slot span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .scan-info { flex: 0 0 20px; justify-content: center; opacity: 0.72; cursor: pointer; }
  .scan-info:hover, .scan-info:focus-visible { opacity: 1; }
  .scan-info img { pointer-events: none; }
  .clear { flex: 1 0 0; min-height: 0; height: auto; cursor: default; }
  .empty { margin: auto; text-align: center; opacity: 0.7; }
  .totals { display: flex; flex: 0 0 40px; padding-right: 5px; flex-direction: column; align-items: flex-end; justify-content: center; line-height: 16px; }
  footer { display: flex; justify-content: center; padding-top: 4px; }
  footer button { min-width: 80px; }
  /* Leave the first slot heading and at least one complete item in view
     when the result window is at its 200px minimum. */
  @container result (max-height: 150px) {
    .ship-readout { flex-basis: 38px; }
    .ship-readout span { margin: 0 4px 1px 0; line-height: 14px; }
    .ship-readout strong { line-height: 15px; margin-left: 0; }
    .slot { flex-basis: 20px; }
    .scan-scroll { margin-block: 3px; }
  }
</style>

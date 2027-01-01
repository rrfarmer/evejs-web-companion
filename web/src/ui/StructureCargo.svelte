<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { InventoryItemRow } from "../store/types.ts";
  import { resolvedName } from "../store/names.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import {
    STRUCTURE_BAYS, STRUCTURE_HANGAR, structureBayAccepts, structureBayVolume, fittedFighterCapacity,
    type StructureBayFlag, type StructureCargo, type StructureOrder, type StructurePlace,
  } from "../bridge/structureCargo.ts";
  import { INV_ITEMS_DRAG_TYPE, INV_FROM_DRAG_TYPE } from "./droneGroups.ts";
  import FighterBayTubes from "./FighterBayTubes.svelte";
  import { allowGaugeDrop, dropGauge } from "./fighterGaugeDrag.ts";
  import { rackUnload } from "../play/rackUnload.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, structureID, fightersOnly, onClose }: {
    store: ClientStore; flow: AppFlow; structureID: number; fightersOnly: boolean; onClose: () => void;
  } = $props();

  const names = $derived(store.names);
  const words = $derived(store.words);
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const itemName = (r: InventoryItemRow) => resolvedName($names.resolved, "type", r.typeID, `Type ${r.typeID}`);
  const volume = (m3: number) => m3.toLocaleString(undefined, { maximumFractionDigits: 3 }) + " m³";
  const hangarName = $derived(word("UI/Inventory/ItemHangar", "Item Hangar"));
  let cargo = $state.raw<StructureCargo | null>(null);
  let selectedBay = $state<StructureBayFlag>(5);
  let active = $state<number[]>([]);
  let amount = $state<number | undefined>();
  let confirmCore = $state(false);
  let busy = $state(false);
  let error = $state("");
  const fitting = $derived(store.fitting);
  const fighterCapacity = $derived(fittedFighterCapacity(structureID, $fitting) ?? cargo?.fighterCapacity ?? 0);
  const bays = $derived(STRUCTURE_BAYS.filter(b => (!fightersOnly || b.flag === 158) && (b.flag !== 158 || fighterCapacity > 0)));
  const bay = $derived(STRUCTURE_BAYS.find(b => b.flag === selectedBay)!);
  const bayName = $derived(word(bay.label, bay.name));
  const inBay = $derived(cargo?.rows.filter(r => r.flagID === selectedBay) ?? []);
  const inHangar = $derived(cargo?.rows.filter(r => r.flagID === STRUCTURE_HANGAR && structureBayAccepts(selectedBay, r)) ?? []);
  const selection = $derived([...inBay, ...inHangar].filter(row => active.includes(row.itemID)));
  const depositing = $derived(selection[0]?.flagID === STRUCTURE_HANGAR);
  const used = $derived(structureBayVolume(inBay));
  const valid = $derived(!busy && selection.length > 0 && (selection.length > 1 ||
    (Number.isSafeInteger(amount) && amount! > 0 && amount! <= selection[0]!.quantity)));
  const installed = $derived(selectedBay === 180 && inBay.length > 0);

  let disposed = false, pending = false;
  function clear() {
    active = [];
    amount = undefined;
    confirmCore = false;
  }
  function choose(flag: StructureBayFlag) {
    if (flag === selectedBay) return;
    selectedBay = flag;
    clear();
    error = "";
  }

  async function refresh(order?: StructureOrder) {
    if (disposed) return;
    if (busy) { if (!order) pending = true; return; }
    busy = true;
    error = "";
    try {
      if (order) {
        try { await flow.moveStructureCargo(structureID, order); }
        catch (e) { error = e instanceof Error ? e.message : "The transfer failed."; }
        clear();
      }
      if (disposed) return;
      pending = false;
      const data = await flow.loadStructureCargo(structureID);
      if (disposed) return;
      if (fightersOnly && !data.fighterCapacity) {
        flow.sayDialog("ShipHasNoFighterBay", null, "This structure has no fighter bay.");
        onClose();
        return;
      }
      if (selection.some(r => !data.rows.some(i => i.itemID === r.itemID && i.flagID === r.flagID &&
          i.typeID === r.typeID && i.quantity === r.quantity && i.ownerID === r.ownerID))) clear();
      cargo = data;
    } catch (e) {
      cargo = null;
      clear();
      if (!error) error = e instanceof Error ? e.message : "Could not read the structure inventory.";
    } finally {
      busy = false;
      if (!disposed && pending) void refresh();
    }
  }

  onMount(() => {
    if (fightersOnly) selectedBay = 158;
    flow.requestWords([...STRUCTURE_BAYS.map(b => b.label), "UI/Inventory/ItemHangar", "UI/Inventory/StackAll", "UI/Common/Quantity"]);
    let queued: ReturnType<typeof setTimeout> | undefined;
    const stop = flow.structureCargoChanged.subscribe(() => {
      clearTimeout(queued);
      if (busy) pending = true;
      else queued = setTimeout(() => void refresh(), 150);
    });
    clearTimeout(queued);
    void refresh();
    return () => { disposed = true; clearTimeout(queued); stop(); };
  });

  function pick(rows: readonly InventoryItemRow[]) {
    active = rows.map(r => r.itemID);
    amount = rows.length === 1 ? rows[0]!.quantity : undefined;
    confirmCore = false;
    error = "";
  }

  function select(row: InventoryItemRow, event: MouseEvent) {
    if (!(event.ctrlKey || event.metaKey) || selection[0]?.flagID !== row.flagID || selectedBay === 180) pick([row]);
    else pick(active.includes(row.itemID) ? selection.filter(i => i.itemID !== row.itemID) : [...selection, row]);
  }

  function transfer(to: StructurePlace, mergeInto?: number) {
    if (!valid || installed) return;
    if (to === 180 && !confirmCore) { confirmCore = true; return; }
    void refresh({ kind: "move", rows: selection, to, quantity: amount, mergeInto });
  }

  function drag(row: InventoryItemRow, event: DragEvent) {
    if (!active.includes(row.itemID)) pick([row]);
    event.dataTransfer?.setData(INV_ITEMS_DRAG_TYPE, JSON.stringify(selection.map(({ itemID, typeID }) => ({ itemID, typeID }))));
    event.dataTransfer?.setData(INV_FROM_DRAG_TYPE, JSON.stringify(row.flagID === STRUCTURE_HANGAR
      ? { kind: "hangar" } : { kind: "structureBay", structureID, flag: row.flagID }));
  }

  function allow(event: DragEvent, place: StructurePlace) {
    if (busy) return;
    if (allowGaugeDrop(event, flow.fighters, "bay")) return;
    const rack = place === 5 && rackUnload.preview(event.dataTransfer, structureID);
    if (!event.dataTransfer || (!(rack && rack.source.charge) && !event.dataTransfer.types.includes(INV_ITEMS_DRAG_TYPE))) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function drop(event: DragEvent, to: StructurePlace, onto?: InventoryItemRow) {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !cargo) return;
    if (dropGauge(event, flow.fighters, "bay")) return;
    const rack = to === 5 && rackUnload.take(event.dataTransfer, structureID);
    if (rack) {
      const here = () => !disposed && selectedBay === 5 && structureID === rack.shipID;
      error = "";
      void flow.dropRackOnInventory(rack, { kind: "cargo" }, here).catch(e => {
        if (here()) error = e instanceof Error ? e.message : "Could not unload the charge.";
      });
      return;
    }
    try {
      const items = JSON.parse(event.dataTransfer?.getData(INV_ITEMS_DRAG_TYPE) || "[]");
      const source = JSON.parse(event.dataTransfer?.getData(INV_FROM_DRAG_TYPE) || "null");
      const from = source?.kind === "hangar" ? STRUCTURE_HANGAR : source?.kind === "structureBay" && source.structureID === structureID ? source.flag : null;
      if (!from || !Array.isArray(items) || !items.length) return;
      const rows = items.map(i => cargo!.rows.find(r => r.itemID === i.itemID && r.typeID === i.typeID && r.flagID === from));
      const flag = to === STRUCTURE_HANGAR ? selectedBay : to;
      if (!rows.every((row): row is InventoryItemRow => !!row && structureBayAccepts(flag, row))) {
        error = "Choose compatible items from this structure or your item hangar.";
        return;
      }
      if (to !== STRUCTURE_HANGAR) choose(to);
      if (installed || from === 180) { error = "The installed core cannot be moved."; return; }
      if (onto && from === to && rows.some(r => r.itemID === onto.itemID)) return;
      const quantity = rows.length === 1 && active.length === 1 && active[0] === rows[0]!.itemID ? amount : undefined;
      pick(rows);
      if (quantity !== undefined) amount = quantity;
      if (rows.length === 1 && event.shiftKey && rows[0]!.quantity > 1) {
        amount = Math.floor(rows[0]!.quantity / 2);
        return;
      }
      if (flag === 172 && (to === 172 || from === 172) && onto && rows.length === 1 && rows[0]!.typeID === onto.typeID) transfer(to, onto.itemID);
      else if (from !== to) transfer(to);
    } catch {
      error = "Could not read the dragged items.";
    }
  }
</script>

{#snippet stacks(rows: readonly InventoryItemRow[], place: StructurePlace)}
  {@const personal = place === STRUCTURE_HANGAR}
  <div role="region" class="stacks" data-place={place} aria-label={personal ? hangarName : bayName}
    ondragover={e => allow(e, place)} ondrop={e => drop(e, place)}>
    <header>
      <strong>{personal ? hangarName : bayName}</strong>
      {#if personal}
        <span>Compatible items</span>
      {:else}
        <span>{used === null ? "—" : volume(used)}{selectedBay === 158 ? " / " + volume(fighterCapacity) : ""}</span>
      {/if}
    </header>
    {#if !personal && selectedBay === 158 && used !== null && fighterCapacity}
      <progress aria-label="Fighter bay volume" value={used} max={fighterCapacity}></progress>
    {/if}
    <div class="items">
      {#each rows as row (row.itemID)}
        {@const name = itemName(row)}
        <div class="row" class:current={active.includes(row.itemID)}>
          <button class="stack" data-stack={row.itemID} data-type={row.typeID}
            aria-pressed={active.includes(row.itemID)} disabled={busy} title={name}
            draggable={!busy && !installed} ondragstart={e => drag(row, e)} ondragover={e => allow(e, place)} ondrop={e => drop(e, place, row)}
            onclick={event => select(row, event)}>
            <img src={typeIconUrl(row.typeID)} alt="" width="26" height="26"/>
            <span class="name">{name}</span>
            <span>{row.quantity.toLocaleString()}</span>
            <span class="volume">{row.volume == null ? "—" : volume(row.quantity * row.volume)}</span>
          </button>
          <button class="info" aria-label={"Show info for " + name}
            onclick={() => showInfo({ kind: "type", typeID: row.typeID, itemID: row.itemID })}>i</button>
        </div>
      {:else}
        <p class="empty-stacks">{personal ? "No compatible items in your hangar." : "Empty"}</p>
      {/each}
    </div>
  </div>
{/snippet}

<div class="structure-cargo" data-structure={structureID} aria-busy={busy}>
  <div class="toolbar">
    {#if cargo && !fightersOnly}
      <nav aria-label="Structure bays">
        {#each bays as b (b.flag)}
          <button type="button" data-bay={b.flag} aria-pressed={selectedBay === b.flag} disabled={busy}
            ondragover={e => allow(e, b.flag)} ondrop={e => drop(e, b.flag)} onclick={() => choose(b.flag)}>
            <img src={clientTexture("res:/UI/Texture/WindowIcons/" + b.icon + ".png")} alt="" width="20" height="20"/>
            {word(b.label, b.name)}
          </button>
        {/each}
      </nav>
    {/if}
    <button class="refresh" disabled={busy} onclick={() => void refresh()}>{busy ? "Updating…" : "Refresh"}</button>
  </div>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
  {#if cargo}
    {#if selectedBay === 158}
      <FighterBayTubes {flow} {store} host={structureID} structure />
    {/if}
    {@render stacks(inBay, selectedBay)}
    {@render stacks(inHangar, STRUCTURE_HANGAR)}
    <footer>
      {#if confirmCore && selection.length === 1}
        <span>Install {itemName(selection[0]!)}? The installed core cannot be removed.</span>
        <button disabled={busy} onclick={() => confirmCore = false}>Cancel</button>
        <button class="transfer" disabled={busy} onclick={() => transfer(180)}>Install</button>
      {:else if installed}
        <span>Quantum Core installed</span>
      {:else}
        {#if selection.length === 1 && selection[0]!.quantity > 1}
          <label>{word("UI/Common/Quantity", "Quantity")}
            <input type="number" min="1" max={selection[0]!.quantity} step="1" bind:value={amount} disabled={busy}/>
          </label>
        {:else if selection.length > 1}
          <span>{selection.length} stacks</span>
        {/if}
        {#if selectedBay === 172}
          {#if !depositing && selection.length === 1 && selection[0]!.quantity > 1}
            <button class="split" disabled={!valid || amount! >= selection[0]!.quantity} onclick={() => transfer(172)}>Split</button>
          {/if}
          <button class="stack-all" disabled={busy || inBay.length < 2} onclick={() => void refresh({ kind: "stack", flag: 172 })}>
            {word("UI/Inventory/StackAll", "Stack All")}
          </button>
        {/if}
        <button class="transfer" disabled={!valid} onclick={() => transfer(depositing ? selectedBay : STRUCTURE_HANGAR)}>
          {selectedBay === 180 ? "Install core" : selection.length ? "Move to " + (depositing ? bayName : hangarName) : "Move"}
        </button>
      {/if}
    </footer>
  {/if}
</div>

<style>
  .structure-cargo {
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    height: 100%;
    overflow-y: auto;
    min-height: 262px;
    color: #d7e0e5;
    font-size: 13px;
    gap: 7px;
  }
  .toolbar, nav, footer, header, button, label, .row { display: flex; align-items: center; }
  .toolbar, nav, footer { flex-wrap: wrap; gap: 4px; }
  .toolbar, footer { justify-content: space-between; }
  button, input {
    color: inherit;
    background: #a6c6d313;
    border: 1px solid #abbcce44;
    min-height: 25px;
    font: inherit;
    gap: 5px;
    cursor: pointer;
  }
  button:not(:disabled):hover { color: white; background: #a5d7ed30; }
  button:focus-visible, input:focus-visible { outline: 1px solid #bddfe8; outline-offset: -2px; }
  button:disabled { opacity: .52; cursor: default; }
  nav button { border-color: transparent; background: transparent; padding: 4px 6px; }
  nav button[aria-pressed="true"], .current { background: #2599b23d; }
  nav button[aria-pressed="true"] { box-shadow: inset 0 -2px #88ddec; color: white; }
  .refresh, .transfer { margin-left: auto; }
  .stacks {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 74px;
    border: 1px solid #687a875c;
    background: #09101680;
  }
  header { padding: 4px 9px; justify-content: space-between; gap: 4px; background: #d1edfc12; }
  header span, .volume, .empty-stacks { color: #a1b2bf; }
  progress { width: 100%; height: 4px; accent-color: #65b6d8; }
  .items { flex: 1; overflow-y: auto; }
  .row { padding-right: 7px; border-bottom: 1px solid #a9c3d511; }
  .stack {
    flex: 1;
    display: grid;
    min-width: 0;
    border: none;
    background: transparent;
    text-align: right;
    grid-template-columns: 26px 1fr minmax(55px,auto) minmax(90px,auto);
    gap: 8px;
    padding: 2px 9px;
    font-variant-numeric: tabular-nums;
  }
  .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
  .info { justify-content: center; border-radius: 50%; min-height: 0; height: 16px; width: 16px; font: bold 12px Georgia,serif; }
  .empty-stacks { margin: 8px; }
  footer { gap: 6px; }
  footer span { flex: 1; }
  label { gap: 6px; }
  input { box-sizing: border-box; width: 90px; padding: 3px; cursor: text; }
  .transfer { background: #1b586b80; border-color: #60a7be88; padding: 4px 12px; }
  .error { color: #ffbc99; }
  @container (max-width: 390px) {
    .volume { display: none; }
    .stack { grid-template-columns: 26px 1fr minmax(42px, auto); }
    nav button { padding: 2px 3px; }
    nav img { display: none; }
  }
</style>

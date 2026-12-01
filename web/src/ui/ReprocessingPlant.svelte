<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { refinableHangarStacks } from "../bridge/mining.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { carriesOurPayload, decodeDrag, DRAG_MIME } from "./dragDrop.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { plainText, formatTemplate } from "../bridge/clientWords.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, inputItems, onInputTaken }: {
    store: ClientStore;
    flow: AppFlow;
    inputItems?: readonly number[] | null;
    onInputTaken?: () => void;
  } = $props();
  const inventory = $derived(store.inventory);
  const mining = $derived(store.mining);
  const names = $derived(store.names);
  const flight = $derived(store.flight);
  const materials = (rows: typeof $inventory.hangar.rows) => {
    const ore = new Set(refinableHangarStacks(rows).map(item => item.itemID));
    return rows.filter(item => item.itemID !== $inventory.activeShipID &&
      item.quantity > 0 && (item.reprocessable || ore.has(item.itemID)));
  };
  const candidates = $derived([
    ...materials($inventory.hangar.rows).map(item => ({ ...item, location: "Item Hangar" })),
    ...materials($inventory.cargo.rows).map(item => ({ ...item, location: "Cargo hold" })),
    ...$mining.holds.filter(hold => hold.key !== "cargo")
      .flatMap(hold => (hold.items ?? []).map(item => ({ ...item, location: hold.label }))),
  ]);
  let selected = $state<number[]>([]);
  let quoteRequested = $state(false);
  let confirming = $state(false);
  let busy = $state(false);
  let inventoryReady = $state(false);
  let error = $state("");
  let result = $state("");
  const selectedHere = $derived(selected.filter(id => candidates.some(item => item.itemID === id)));
  const hasQuote = $derived(quoteRequested && !$mining.quotesError && selectedHere.length > 0 &&
    selectedHere.length === $mining.quotesFor.length && selectedHere.every(id => $mining.quotesFor.includes(id)));
  const quotes = $derived(hasQuote ? $mining.quotes : []);
  const output = $derived.by(() => {
    const quantities = new Map<number, number>();
    for (const row of quotes) {
      for (const item of row.outputs) quantities.set(item.typeID, (quantities.get(item.typeID) ?? 0) + item.quantity);
    }
    return [...quantities].filter(([, quantity]) => quantity > 0);
  });
  const cost = $derived(quotes.length === 0 || quotes.some(row => row.iskCost === null)
    ? null : quotes.reduce((sum, row) => sum + (row.iskCost ?? 0), 0));
  const name = (typeID: number) => resolvedName($names.resolved, "type", typeID, "Unknown item");
  /**
   * ReprocessingWnd (reprocessing/ui/reprocessingWnd.py: caption UI/Station/ReprocessingPlant, 600 x 400): Input Materials
   * (ReprocessInputContainer, 0.48 wide: only the items given it - dropped, or preselected by Reprocess on an item - with
   * DropHereToReprocess where none, each item's menu ending Remove Item) and Predicted Output Results (the output with its
   * summary: EstIskPrice, NumItems, TotalVolume); a bar below with Cancel at the left (closing the window) and Reprocess
   * at the right (disabled with NoReprocessableItems as its hint until there is output; reprocessing at once) beside the
   * total ISK cost in red. The quote follows every change of the input.
   */
  const words = $derived(store.words);
  const WORDS = ["UI/Reprocessing/ReprocessingWindow/InputMaterials", "UI/Reprocessing/ReprocessingWindow/PredictedOutputResults",
    "UI/Reprocessing/ReprocessingWindow/DropHereToReprocess", "UI/Reprocessing/ReprocessingWindow/ReprocessButton",
    "UI/Reprocessing/ReprocessingWindow/NoReprocessableItems", "UI/Common/Buttons/Cancel", "UI/Generic/RemoveItem", "UI/Inventory/NumItems",
    "UI/Commands/ShowInfo"];
  function word(label: string, fallback: string, args: Record<string, string | number> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") })) || fallback : fallback;
  }
  const inputRows = $derived(candidates.filter((item) => selectedHere.includes(item.itemID)));
  const itemMenu = new ContextMenu();
  function openItemMenu(event: MouseEvent, item: { itemID: number; typeID: number }): void {
    event.preventDefault();
    itemMenu.open(event.clientX, event.clientY, [
      { label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "type", typeID: item.typeID, itemID: item.itemID }) },
      null,
      { label: word("UI/Generic/RemoveItem", "Remove Item"), run: () => { select(selectedHere.filter((id) => id !== item.itemID)); requestQuote(); } },
    ]);
  }
  const isk = (amount: number) => amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ISK";

  $effect(() => {
    const types = new Set([...candidates.map(item => item.typeID), ...output.map(([typeID]) => typeID)]);
    if (types.size) flow.requestNames([...types].map(id => ({ kind: "type" as const, id })));
  });

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    try { await action(); }
    catch (cause) { error = panelErrorWords(cause); }
    finally { busy = false; }
  }

  onMount(() => {
    flow.requestWords(WORDS);
    void run(() => flow.loadMiningWindow()).then(() => { inventoryReady = true; });
  });

  $effect(() => {
    if (!inventoryReady || busy || !inputItems?.length) return;
    const ids = inputItems;
    untrack(() => {
      onInputTaken?.();
      appendInputs(ids);
    });
  });

  function select(ids: number[]): void {
    selected = ids;
    quoteRequested = false;
    confirming = false;
    result = "";
  }

  function requestQuote(): void {
    const ids = selectedHere;
    if (ids.length === 0 || !$flight.status?.docked) return;
    confirming = false;
    quoteRequested = false;
    void run(async () => {
      await flow.loadReprocessingQuote(ids);
      quoteRequested = true;
    });
  }

  function overInput(event: DragEvent): void {
    if (!busy && $flight.status?.docked && carriesOurPayload(event.dataTransfer?.types)) event.preventDefault();
  }

  function appendInputs(itemIDs: readonly number[]): void {
    const valid = itemIDs.filter(id => candidates.some(item => item.itemID === id));
    if (valid.length === 0) {
      error = "Choose reprocessable items in your Item Hangar or active ship.";
      return;
    }
    select([...new Set([...selectedHere, ...valid])]);
    requestQuote();
  }

  function addInput(event: DragEvent): void {
    if (busy || !$flight.status?.docked) return;
    const payload = decodeDrag(event.dataTransfer?.getData(DRAG_MIME));
    if (payload?.kind !== "inventoryItem") return;
    event.preventDefault();
    appendInputs(payload.itemIDs ?? [payload.itemID]);
  }

  function reprocess(): void {
    if (!hasQuote || cost === null || output.length === 0 || !$flight.status?.docked) return;
    const selection = selectedHere;
    const approved = JSON.stringify(quotes);
    const ids = quotes.filter(row => (row.quantityToProcess ?? 0) > 0).map(row => row.itemID);
    if (!ids.length) return;
    confirming = false;
    void run(async () => {
      await flow.loadReprocessingQuote(selection);
      const refreshed = store.mining.get();
      if (refreshed.quotesError || JSON.stringify(refreshed.quotes) !== approved) {
        error = refreshed.quotesError || "The quote changed. Review the updated yield and cost.";
        return;
      }
      await flow.reprocessItems(ids);
      const state = store.mining.get();
      select([]);
      result = state.actionError || state.silentDecline || (state.lastAction === "Reprocess" ? "Output delivered to your Item Hangar." : "");
    });
  }
</script>

<div class="plant" data-window="reprocessing">
  <div class="plant-panes">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="plant-pane" ondragover={overInput} ondrop={addInput} data-reprocess-input>
      <h3>{word("UI/Reprocessing/ReprocessingWindow/InputMaterials", "Input Materials")}</h3>
      {#each inputRows as item (item.itemID)}
        {@const batch = quotes.find(row => row.itemID === item.itemID)}
        <div class="material input" role="group" data-reprocess-item={item.itemID} oncontextmenu={(event) => openItemMenu(event, item)}>
          <TypeIcon typeID={item.typeID} name={name(item.typeID)} size="sm" />
          <span>{name(item.typeID)} <small>{item.location}</small>
            {#if batch?.leftOvers}<small>{batch.leftOvers.toLocaleString()} left over</small>{/if}
          </span>
          <span>{item.quantity.toLocaleString()}</span>
        </div>
      {:else}
        <p class="hint" data-reprocess-hint>{busy ? "" : word("UI/Reprocessing/ReprocessingWindow/DropHereToReprocess", "Drop items here to reprocess them")}</p>
      {/each}
    </div>
    <div class="plant-pane">
      <h3>{word("UI/Reprocessing/ReprocessingWindow/PredictedOutputResults", "Predicted Output Results")}</h3>
      {#each output as [typeID, quantity] (typeID)}
        <div class="material output">
          <TypeIcon {typeID} name={name(typeID)} size="sm" />
          <span>{name(typeID)}</span>
          <span>{quantity.toLocaleString()}</span>
        </div>
      {:else}
        <p>{hasQuote ? "The refinery quoted no output." : "Select materials to see their yield."}</p>
      {/each}
      {#if output.length}<p class="summary" data-reprocess-summary>{word("UI/Inventory/NumItems", `${output.length} items`, { numItems: output.length, numFilteredTxt: "" })}</p>{/if}
    </div>
  </div>
  {#if error || (quoteRequested && $mining.quotesError) || result}
    <p role="status">{error || (quoteRequested && $mining.quotesError) || result}</p>
  {/if}
  <div class="plant-actions">
    <button type="button" class="cancel" data-reprocess-cancel onclick={() => { select([]); }}>{word("UI/Common/Buttons/Cancel", "Cancel")}</button>
    {#if hasQuote && cost !== null && cost > 0}<span class="cost" data-reprocess-cost>{isk(-cost)}</span>{/if}
    <button type="button" data-reprocess-button disabled={busy || cost === null || !output.length}
      title={busy || cost === null || !output.length ? word("UI/Reprocessing/ReprocessingWindow/NoReprocessableItems", "There are no reprocessable items") : ""}
      onclick={reprocess}>{word("UI/Reprocessing/ReprocessingWindow/ReprocessButton", "Reprocess")}</button>
  </div>
</div>

<style>
  .plant { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 13px; gap: 8px; }
  .plant-panes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); flex: 1; min-height: 0; gap: 8px; }
  .plant-pane { min-width: 0; overflow: auto; border: 1px solid rgb(255 255 255 / .14); }
  h3 { font: inherit; font-weight: 600; margin: 0; padding: 6px 8px; background: rgb(255 255 255 / .08); }
  p { margin: 5px 8px; }
  .material { box-sizing: border-box; display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: center; gap: 6px; padding: 4px; }
  .material.output { grid-template-columns: auto minmax(0, 1fr) auto; }
  small { display: block; opacity: .7; }
  .plant-actions { display: flex; justify-content: end; align-items: center; gap: 8px; flex-wrap: wrap; padding: 3px 4px; background: rgb(255 255 255 / .05); }
  .plant-actions .cancel { margin-right: auto; }
  .plant-actions .cost { color: rgb(255, 75, 75); }
  .material.input { grid-template-columns: auto minmax(0, 1fr) auto; }
  .hint { opacity: .6; text-align: center; margin-top: 40%; }
  .summary { opacity: .8; }
</style>

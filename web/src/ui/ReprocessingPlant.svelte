<script lang="ts">
  /**
   * ReprocessingWnd (reprocessing/ui/reprocessingWnd.py: caption UI/Station/ReprocessingPlant, 600 x 400 at least). Two
   * columns of 0.48 each: the input (ReprocessInputContainer: only the items given it - dropped, or preselected by
   * Reprocess on an item) and the predicted output (ReprocessOutputContainer), which the actual one takes the place of
   * once it is reprocessed (ReprocessResultsContainer). A name over each panel, the groups in it (a 24 px header, then
   * tiles of 52), the number of items, the price and the volume under it; below, Cancel (closing the window), the tax in
   * red and Reprocess. The quote follows every change of the input.
   */
  import { onMount, untrack } from "svelte";
  import type { TypeMetaFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText, formatTemplate } from "../bridge/clientWords.ts";
  import { addType } from "../bridge/marketQuickbar.ts";
  import { iskAndRound } from "../bridge/miningScanResults.ts";
  import { fmtAmt, fmtAmtShort, formatNumeric } from "../bridge/pyNumbers.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { theoreticalEfficiency, type YieldBonus } from "../bridge/reprocessingYield.ts";
  import type { ReprocessTo } from "../bridge/reprocessWrites.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { ReprocessingQuote } from "../store/types.ts";
  import BlueprintIcon from "./BlueprintIcon.svelte";
  import { blueprintIconStyle } from "./blueprintIconStyle.ts";
  import { carriesOurPayload, decodeDrag, DRAG_MIME } from "./dragDrop.ts";
  import { INV_ITEMS_DRAG_TYPE } from "./droneGroups.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import { changeQuickbar } from "./marketQuickbar.ts";
  import { showInfo } from "./showInfo.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import TooltipPanel from "./TooltipPanel.svelte";
  import TypeIcon from "./TypeIcon.svelte";
  import { TYPE_ITEM_MENU_WORDS, typeItemMenuEntries } from "./typeItemMenu.ts";

  let { store, flow, inputItems, onInputTaken, onClose }: {
    store: ClientStore;
    flow: AppFlow;
    inputItems?: readonly number[] | null;
    onInputTaken?: () => void;
    onClose?: () => void;
  } = $props();
  const inventory = $derived(store.inventory);
  const mining = $derived(store.mining);
  const names = $derived(store.names);
  const flight = $derived(store.flight);
  const words = $derived(store.words);
  const station = $derived(store.station);
  const docked = $derived($flight.status?.docked ?? ($station.online?.stationID != null || $station.online?.structureID != null));

  /** inventorycommon/const.py: categoryAsteroid, groupMineral, groupRookieship, flagReward. */
  const CATEGORY_ASTEROID = 25, GROUP_MINERAL = 18, GROUP_ROOKIE_SHIP = 237, FLAG_REWARD = 8;

  const W = "UI/Reprocessing/ReprocessingWindow/", R = "UI/Reprocessing/";
  /** The client's own words in English, for when it has not told them. */
  const OWN: Readonly<Record<string, string>> = {
    [`${W}InputMaterials`]: "Input materials", [`${W}PredictedOutputResults`]: "Predicted Output Results", [`${W}ActualOutputResults`]: "Output results",
    [`${W}DropHereToReprocess`]: "Drop items here to reprocess", [`${W}ReprocessButton`]: "Reprocess", [`${W}NoReprocessableItems`]: "You have no reprocessable items",
    [`${W}TotalVolume`]: "{volume} m³ <color=gray>Volume", [`${W}InputLocationComboBoxLabel`]: "Input Location",
    [`${W}ItemYieldHint`]: "{itemName} reprocessing yield: {itemYield}", [`${W}CannotReprocessHint`]: "Cannot reprocess: {noOfItems} units required",
    [`${W}CannotReprocessNoValueHint`]: "Cannot reprocess: this item does not yield any valuable material",
    [`${W}ReprocessingWarningHint`]: "Warning: non-repackaged and valuable item",
    [`${W}RandomizedOutputHint`]: "When this item is reprocessed, it will yield a random amount of the output materials between the range listed for each batch.",
    [`${W}ReprocessedFurtherHint`]: "This material may be reprocessed further", [`${W}DetailedYieldHint`]: "Detailed yield:", [`${W}BaseYield`]: "base yield",
    [`${W}BonusFromSkill`]: "bonus from <b>{skillName}</b>", [`${W}YouWillReceiveHint`]: "You will receive as net yield:",
    [`${W}ReprocessedFrom`]: "Reprocessed from:", [`${W}ReprocessedFromType`]: "from {typeName}", [`${W}NotRecoverableHint`]: "not recoverable",
    [`${W}TotalOutputHint`]: "total", [`${W}IskPaidPerItem`]: "ISK paid for items", [`${W}ReprocessingCalculations`]: "Reprocessing calculations",
    [`${W}OreProcessingHint`]: "bonus from Ore Processing skills average",
    [`${R}NumBatches`]: "{numBatches} batches", [`${R}EfficiencyValue`]: "Efficiency: {percentage}%", [`${R}VariableQty`]: "Variable quantity per batch",
    [`${R}VariableQtyAndType`]: "Variable type and quantity per batch", [`${R}TooltipRandomQtyOutput`]: "Each refining batch yields a random amount of the output.",
    [`${R}TooltipRandomQtyAndTypeOutput`]: "Each refining batch yields a random amount of one of {numOutputTypes} outputs, revealed at random after reprocessing",
    [`${R}RandomQtyOutputHeader`]: "Reprocesses into 1 of {numOutputTypes} outputs at random",
    [`${R}AffectedBySkillsAndImplants`]: "* affected by facility, skills and implants",
    "UI/Industry/OutputLocation": "Output location", "UI/Inventory/ItemHangar": "Item hangar", "UI/Inventory/CorporationHangars": "Corporation hangars",
    "UI/Common/Buttons/Cancel": "Cancel", "UI/Generic/RemoveItem": "Remove Item", "UI/Commands/ShowInfo": "Show Info",
    "UI/Inventory/EstIskPrice": "{iskString} <color=gray>Est. price", "UI/Inventory/NumItems": "{numItems} <color=gray>Items",
    "UI/Inventory/ItemActions/ViewTypesMarketDetails": "View Market Details", "UI/Inventory/ItemActions/AddTypeToMarketQuickbar": "Add to Market Quickbar",
  };
  type Arguments = Readonly<Record<string, string | number>>;
  function worded(label: string, args: Arguments = {}): string {
    const template = $words.templates[label];
    return formatTemplate(typeof template === "string" && template !== "" ? template : OWN[label] ?? "", args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") });
  }
  const word = (label: string, args: Arguments = {}) => plainText(worded(label, args));
  /** A line of the summary: the amount, and what it is of after its <color=gray>. */
  const halves = (label: string, args: Arguments) => worded(label, args).split(/<color=gray>/i).map(plainText);

  interface InputItem { readonly itemID: number; readonly typeID: number; readonly groupID: number | null; readonly categoryID: number | null; readonly stacksize: number; readonly copy: boolean }
  /** What may be given (controller.py IsValid): not a mineral, nor the ship flown, nor a gift not redeemed; from the hangar and the ship's holds. */
  const candidates = $derived.by(() => {
    const found = new Map<number, InputItem>();
    for (const row of [...$inventory.hangar.rows, ...$inventory.cargo.rows, ...$mining.holds.flatMap((hold) => hold.items ?? [])]) {
      if (found.has(row.itemID) || row.itemID === $inventory.activeShipID || row.groupID === GROUP_MINERAL || ("flagID" in row && row.flagID === FLAG_REWARD)) continue;
      // a thing assembled is one of it, whatever the server keeps as its quantity
      const stacksize = "singleton" in row && row.singleton ? 1 : row.quantity;
      if (stacksize > 0) found.set(row.itemID, { itemID: row.itemID, typeID: row.typeID, groupID: row.groupID, categoryID: row.categoryID, stacksize, copy: row.blueprintCopy === true });
    }
    return found;
  });
  let selected = $state.raw<readonly number[]>([]);
  let quoteRequested = $state(false);
  let busy = $state(false);
  let quoting = $state(false);
  let inventoryReady = $state(false);
  let error = $state("");
  /** What was made by type, once it is: the panel of the actual output, until something is given again. */
  let results = $state.raw<ReadonlyMap<number, number> | null>(null);
  const inputRows = $derived(selected.flatMap((id) => candidates.get(id) ?? []));
  const selectedHere = $derived(inputRows.map((item) => item.itemID));
  const hasQuote = $derived(quoteRequested && !$mining.quotesError && selectedHere.length > 0 &&
    selectedHere.length === $mining.quotesFor.length && selectedHere.every((id) => $mining.quotesFor.includes(id)));
  // An item's quote is its own, so those known stay on show while the input changes.
  const quotes = $derived($mining.quotesError ? [] : $mining.quotes.filter((quote) => selectedHere.includes(quote.itemID)));
  const quoteOf = $derived(new Map(quotes.map((quote) => [quote.itemID, quote])));

  /** outputItemAdder.py _GetContainerInfo: each material of the quotes, what comes of it, is lost and is paid, and of what it is. */
  interface Output { readonly typeID: number; quantity: number; unrecoverable: number | null; iskCost: number; again: boolean; readonly from: Map<number, number> }
  const output = $derived.by(() => {
    const byType = new Map<number, Output>();
    for (const quote of quotes) {
      for (const made of quote.outputs) {
        const one = byType.get(made.typeID) ?? { typeID: made.typeID, quantity: 0, unrecoverable: 0, iskCost: 0, again: false, from: new Map<number, number>() };
        one.quantity += made.quantity;
        one.unrecoverable = one.unrecoverable === null || made.unrecoverable === undefined ? null : one.unrecoverable + made.unrecoverable;
        one.iskCost += made.iskCost ?? 0;
        one.again ||= made.reprocessable === true;
        if (quote.typeID !== null) one.from.set(quote.typeID, (one.from.get(quote.typeID) ?? 0) + made.quantity + (made.unrecoverable ?? 0));
        byType.set(made.typeID, one);
      }
    }
    return [...byType.values()];
  });
  /** RandomisedOutputContainer: the input types whose output is drawn at random, each with its quotes. */
  const randomized = $derived.by(() => {
    const byType = new Map<number, ReprocessingQuote[]>();
    for (const quote of quotes) if (quote.randomized && quote.typeID !== null) byType.set(quote.typeID, [...(byType.get(quote.typeID) ?? []), quote]);
    return [...byType];
  });
  const cost = $derived(quotes.length === 0 || quotes.some((row) => row.iskCost === null) ? null : quotes.reduce((sum, row) => sum + (row.iskCost ?? 0), 0));
  const ready = $derived(!busy && hasQuote && cost !== null && (output.length > 0 || randomized.length > 0));

  const name = (typeID: number) => resolvedName($names.resolved, "type", typeID, "");
  /** The input in groups by category (GetCategoryGrouper), the output by group (GetGroupGrouper), in the order they were given. */
  function groupsBy<T extends { readonly typeID: number }>(rows: readonly T[], kind: "typeCategory" | "typeGroup"): { name: string; rows: T[] }[] {
    const byName = new Map<string, T[]>();
    for (const row of rows) {
      const key = resolvedName($names.resolved, kind, row.typeID, "");
      byName.set(key, [...(byName.get(key) ?? []), row]);
    }
    return [...byName].map(([groupName, groupRows]) => ({ name: groupName, rows: groupRows }));
  }

  let prices = $state.raw<ReadonlyMap<number, number | null> | null>(null);
  let volumes = $state.raw<Readonly<Record<string, number>>>({});
  let facts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null>>(new Map());
  let yields = $state.raw<Awaited<ReturnType<AppFlow["reprocessingFacts"]>>>(new Map());
  const asked = new Set<string>();
  const unasked = (kind: string, ids: readonly number[]) => ids.filter((id) => !asked.has(`${kind}:${id}`) && asked.add(`${kind}:${id}`));
  $effect(() => {
    const given = [...new Set(inputRows.map((item) => item.typeID))];
    const made = [...new Set([...output.map((item) => item.typeID), ...(results?.keys() ?? []), ...randomized.flatMap(([, of]) => of[0]!.randomized!.map((each) => each.typeID))])];
    const types = [...new Set([...given, ...made])];
    if (!types.length) return;
    flow.requestNames([...types.flatMap((id) => [{ kind: "type" as const, id }, { kind: "typeCategory" as const, id }, { kind: "typeGroup" as const, id }])]);
    untrack(() => {
      if (prices === null) void flow.cfgAveragePrices().then((read) => { prices = read; }).catch(() => {});
      const weighed = unasked("volume", made);
      if (weighed.length) void flow.typeVolumes(weighed).then((read) => { volumes = { ...volumes, ...read }; }).catch(() => {});
      const described = unasked("facts", types);
      if (described.length) void flow.typeFacts(described).then((read) => { if (read) facts = new Map([...facts, ...read]); }).catch(() => {});
      const yielding = unasked("yield", given);
      if (yielding.length) void flow.reprocessingFacts(yielding).then((read) => {
        yields = new Map([...yields, ...read]);
        flow.requestNames([...read.values()].flatMap(({ bonuses }) => [...(bonuses.ore ? [bonuses.ore] : []), ...bonuses.skills, ...bonuses.implants]).map(({ typeID: id }) => ({ kind: "type" as const, id })));
      }).catch(() => {});
    });
  });
  const priceOf = (typeID: number) => prices?.get(typeID) ?? 0;

  /** UpdateSummaryLabels: the items, their price, and for the output its volume. */
  interface Summary { readonly count: number; readonly price: number; readonly volume: number | null }
  const inputSummary = $derived<Summary>({ count: inputRows.length, price: inputRows.reduce((sum, item) => sum + priceOf(item.typeID) * item.stacksize, 0), volume: null });
  const summaryOf = (rows: readonly (readonly [number, number])[]): Summary => ({
    count: rows.length,
    price: rows.reduce((sum, [typeID, quantity]) => sum + priceOf(typeID) * quantity, 0),
    volume: rows.reduce((sum, [typeID, quantity]) => sum + (volumes[typeID] ?? 0) * quantity, 0),
  });
  const outputSummary = $derived(summaryOf(output.map(({ typeID, quantity }) => [typeID, quantity] as const)));
  const resultSummary = $derived(summaryOf([...(results ?? [])]));
  /** FmtISK: no fractions on a whole amount. */
  const isk = (amount: number) => Number.isInteger(amount) ? fmtAmt(amount) : formatNumeric(amount, { useGrouping: true, decimalPlaces: 2 });
  const percent1 = (share: number) => `${formatNumeric(share * 100, { decimalPlaces: 1 })}%`;

  /** Quotes._GetReprocessingYield and Controller.SetEfficiency: the station's share of these types with the pilot's skills and implants. */
  function efficiencyOf(rows: readonly { readonly itemID: number; readonly typeID: number }[]): number | null {
    const known = rows.flatMap((row) => quoteOf.get(row.itemID) ?? []);
    const station = known.find((quote) => quote.stationEfficiency !== undefined)?.stationEfficiency;
    const bonuses = rows.map((row) => yields.get(row.typeID)?.bonuses);
    if (station !== undefined && bonuses.length > 0 && bonuses.every((each) => each !== undefined)) return theoreticalEfficiency(bonuses, station);
    const said = known.flatMap((quote) => quote.efficiency ?? []);
    return said.length ? said.reduce((sum, each) => sum + each, 0) / said.length : null;
  }

  /** states.py GetState, and util.py GetStateResPathAndColor: what stands at a tile's top right. */
  const STATES = {
    randomized: ["Randomized", "rgb(255, 178, 0)"], restricted: ["Restricted", "rgb(255, 0, 15)"],
    suspicious: ["Suspicious", "rgb(255, 178, 0)"], reprocess: ["Reprocess", "rgb(77, 230, 26)"],
  } as const;
  type State = keyof typeof STATES;
  function stateOf(item: InputItem): State | null {
    const quote = quoteOf.get(item.itemID);
    if (quote === undefined) return hasQuote ? "restricted" : null;
    if (quote.randomized) return "randomized";
    if (quote.outputs.length === 0 || item.groupID === GROUP_ROOKIE_SHIP) return "restricted";
    const value = quote.outputs.reduce((sum, made) => sum + priceOf(made.typeID) * made.quantity, 0);
    return value * 2 < priceOf(item.typeID) * item.stacksize ? "suspicious" : null;
  }
  function stateHint(state: State, item: InputItem): string {
    if (state === "suspicious") return word(`${W}ReprocessingWarningHint`);
    if (state === "randomized") return word(`${W}RandomizedOutputHint`);
    const portion = yields.get(item.typeID)?.portionSize ?? 0;
    return portion > item.stacksize ? word(`${W}CannotReprocessHint`, { noOfItems: fmtAmt(portion) }) : word(`${W}CannotReprocessNoValueHint`);
  }

  // --- Output location (ReprocessOutputContainer._CreateOutputCombo) ---
  let office = $state.raw<Awaited<ReturnType<AppFlow["corporationOfficeHere"]>>>(null);
  let outputTo = $state("hangar");
  const outputChosen = $derived<ReprocessTo>(outputTo === "input" || outputTo === "hangar" || office === null ? (outputTo === "input" ? "input" : "hangar")
    : { officeID: office.officeID, flagID: Number(outputTo) });
  const outputIcon = $derived(outputTo === "hangar" ? "itemHangar" : outputTo === "input" ? null : "corporation");

  let hovered = $state<number | null>(null);
  const lit = $derived(hovered === null ? null : new Set(quoteOf.get(hovered)?.outputs.map((made) => made.typeID) ?? []));
  type Tip = { readonly anchor: Element } & ({ readonly input: InputItem } | { readonly output: Output } | { readonly gauge: string; readonly rows: readonly InputItem[] } | { readonly random: readonly ReprocessingQuote[] } | { readonly plain: string });
  let tip = $state.raw<Tip | null>(null);

  const itemMenu = new ContextMenu();
  const quickbarEntry = (typeID: number): ContextEntry => ({ label: word("UI/Inventory/ItemActions/AddTypeToMarketQuickbar"), run: () => { changeQuickbar((quickbar) => addType(quickbar, typeID)); } });
  const typeMenu = (typeID: number) => typeItemMenuEntries(typeID, name(typeID), facts.get(typeID) ?? null, (path, fallback) => word(path) || fallback);
  function openMenu(event: MouseEvent, entries: (ContextEntry | null)[]): void {
    event.preventDefault();
    tip = null;
    itemMenu.open(event.clientX, event.clientY, entries);
  }
  /** GetItemMenu of the input: the item's own menu with its market details, then Remove Item. */
  const inputMenu = (item: InputItem): (ContextEntry | null)[] => [
    { label: word("UI/Commands/ShowInfo"), info: true, run: () => showInfo({ kind: "type", typeID: item.typeID, itemID: item.itemID }) },
    ...typeMenu(item.typeID).slice(1),
    null,
    { label: word("UI/Generic/RemoveItem"), run: () => { select(selectedHere.filter((id) => id !== item.itemID)); requestQuote(); } },
  ];
  /** GetItemMenu of the output: Show Info, and of a type on the market its details and the quickbar. */
  const outputMenu = (typeID: number): ContextEntry[] => [
    { label: word("UI/Commands/ShowInfo"), info: true, run: () => showInfo({ kind: "type", typeID }) },
    ...(facts.get(typeID)?.marketGroupID != null
      ? [{ label: word("UI/Inventory/ItemActions/ViewTypesMarketDetails"), run: () => showMarketDetails(typeID) }, quickbarEntry(typeID)] : []),
  ];

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    try { await action(); }
    catch (cause) { error = panelErrorWords(cause); }
    finally { busy = false; }
  }

  onMount(() => {
    flow.requestWords([...Object.keys(OWN), ...TYPE_ITEM_MENU_WORDS]);
    void run(() => flow.loadMiningWindow()).then(() => { inventoryReady = true; });
    void flow.corporationOfficeHere().then((found) => {
      office = found;
      if (found) flow.requestWords(found.divisions.map((division) => division.label));
    }).catch(() => {});
    return () => itemMenu.close();
  });

  $effect(() => {
    if (!inventoryReady || busy || !inputItems?.length) return;
    const ids = inputItems;
    untrack(() => {
      onInputTaken?.();
      appendInputs(ids);
    });
  });

  function select(ids: readonly number[]): void {
    selected = ids;
    quoteRequested = false;
    results = null;
    hovered = null;
    tip = null;
  }

  function requestQuote(): void {
    const ids = selectedHere;
    if (ids.length === 0 || !docked) return;
    quoting = true;
    void run(async () => {
      await flow.loadReprocessingQuote(ids);
      quoteRequested = true;
    }).finally(() => { quoting = false; });
  }

  function overInput(event: DragEvent): void {
    const types = event.dataTransfer?.types;
    if (!busy && docked && (carriesOurPayload(types) || types?.includes(INV_ITEMS_DRAG_TYPE))) event.preventDefault();
  }

  function appendInputs(itemIDs: readonly number[]): void {
    const valid = itemIDs.filter((id) => candidates.has(id));
    if (valid.length === 0) {
      error = "Choose reprocessable items in your Item Hangar or active ship.";
      return;
    }
    select([...new Set([...selectedHere, ...valid])]);
    requestQuote();
  }

  function draggedItems(raw: string | undefined): number[] {
    try {
      const rows: unknown = JSON.parse(raw || "[]");
      return (Array.isArray(rows) ? rows : []).map((row) => Number(row?.itemID)).filter((id) => Number.isSafeInteger(id) && id > 0);
    } catch {
      return [];
    }
  }

  function addInput(event: DragEvent): void {
    if (busy || !docked) return;
    const payload = decodeDrag(event.dataTransfer?.getData(DRAG_MIME));
    // the Inventory window's own drag names its items in its own type
    const ids = payload?.kind === "inventoryItem" ? payload.itemIDs ?? [payload.itemID] : draggedItems(event.dataTransfer?.getData(INV_ITEMS_DRAG_TYPE));
    if (!ids.length) return;
    event.preventDefault();
    appendInputs(ids);
  }

  function reprocess(): void {
    if (!ready || !docked) return;
    const selection = selectedHere, to = outputChosen;
    const approved = JSON.stringify($mining.quotes);
    const ids = quotes.filter((row) => (row.quantityToProcess ?? 0) > 0).map((row) => row.itemID);
    if (!ids.length) return;
    void run(async () => {
      await flow.loadReprocessingQuote(selection);
      const refreshed = store.mining.get();
      if (refreshed.quotesError || JSON.stringify(refreshed.quotes) !== approved) {
        error = refreshed.quotesError || "The quote changed. Review the updated yield and cost.";
        return;
      }
      const made = await flow.reprocessItems(ids, to);
      const state = store.mining.get();
      error = state.actionError || state.silentDecline || "";
      // Refused: nothing was made, and the input stands as it was.
      if (state.actionError) return;
      select([]);
      results = made;
    });
  }

  /** CopyItemsToClipboard: each item's name and its quantity, a line each. */
  function copy(event: ClipboardEvent, rows: readonly (readonly [number, number])[]): void {
    if (!rows.length) return;
    event.preventDefault();
    event.clipboardData?.setData("text/plain", rows.map(([typeID, quantity]) => `${name(typeID)}\t${quantity}`).join("\n"));
  }
</script>

{#snippet summary(of: Summary, what: Record<string, string>)}
  <div class="summary" {...what}>
    {#each [halves("UI/Inventory/NumItems", { numItems: of.count, numFilteredTxt: "" }), halves("UI/Inventory/EstIskPrice", { iskString: iskAndRound(of.price) }),
      ...(of.volume === null ? [] : [halves(`${W}TotalVolume`, { volume: of.volume === 0 ? "0" : formatNumeric(of.volume, { useGrouping: true, decimalPlaces: 2 }) })])] as line}
      <span>{line[0]}<i>{line.slice(1).join("")}</i></span>
    {/each}
  </div>
{/snippet}

{#snippet icon(typeID: number, quantity: number, state: State | null, on: boolean, bp: "original" | "copy" | "reaction" | null)}
  {@const tech = techLevelIcon(facts.get(typeID)?.metaGroupID)}
  <span class="icon">
    {#if bp}<BlueprintIcon {typeID} name={name(typeID)} size="lg" style={bp} />{:else}<TypeIcon {typeID} name={name(typeID)} size="lg" />{/if}
    {#if tech}<img class="tech" src={clientTexture(tech.path)} alt="" />{/if}
    {#if state}<span class="state" style:--mark={`url(${clientTexture(`res:/UI/Texture/Reprocessing/${STATES[state][0]}.png`)})`} style:background-color={STATES[state][1]} data-reprocess-state={state}></span>{/if}
    <span class="hilite" class:on></span>
  </span>
  {#if quantity}<span class="qty">{fmtAmtShort(quantity)}</span>{/if}
{/snippet}

{#snippet bonusLine(bonus: YieldBonus)}
  <b class="num green" class:faint={bonus.bonus <= 0}>x{formatNumeric(1 + bonus.bonus / 100, { decimalPlaces: 2 })}</b>
  <span class:faint={bonus.bonus <= 0}>{word(`${W}BonusFromSkill`, { skillName: name(bonus.typeID) })}</span>
{/snippet}

<div class="plant" data-window="reprocessing">
  <div class="plant-panes">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="plant-pane" ondragover={overInput} ondrop={addInput} data-reprocess-input>
      <h3>{word(`${W}InputMaterials`)}</h3>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="scroll" tabindex="0" role="group" aria-label={word(`${W}InputMaterials`)} oncopy={(event) => copy(event, inputRows.map((item) => [item.typeID, item.stacksize]))}>
        {#each groupsBy(inputRows, "typeCategory") as group (group.name)}
          {@const ores = group.rows.some((item) => item.categoryID === CATEGORY_ASTEROID)}
          {@const share = ores ? efficiencyOf(group.rows) : null}
          <div class="group-head" data-reprocess-group={group.name}>
            <span>{group.name}</span>
            {#if share !== null}
              <img src={clientTexture("res:/UI/Texture/Reprocessing/Reprocess.png")} alt="" />
              <span class="gauge" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(share * 1000) / 10} data-reprocess-efficiency
                onmouseenter={(event) => { tip = { anchor: event.currentTarget, gauge: group.name, rows: group.rows }; }} onmouseleave={() => { tip = null; }}>
                <span class="fill" style:width="{share * 100}%"></span><b>{percent1(share)}</b>
              </span>
            {/if}
          </div>
          <div class="tiles">
            {#each group.rows as item (item.itemID)}
              <div class="tile given" role="group" aria-label={name(item.typeID)} data-reprocess-item={item.itemID} oncontextmenu={(event) => openMenu(event, inputMenu(item))}
                onmouseenter={(event) => { hovered = item.itemID; tip = { anchor: event.currentTarget, input: item }; }} onmouseleave={() => { hovered = null; tip = null; }}>
                {@render icon(item.typeID, item.stacksize, stateOf(item), hovered === item.itemID, blueprintIconStyle(item.categoryID, item.groupID, item.copy))}
              </div>
            {/each}
          </div>
        {:else}
          {#if !quoting}<p class="hint" data-reprocess-hint>{word(`${W}DropHereToReprocess`)}</p>{/if}
        {/each}
        {#if quoting}<div class="loading"><span></span></div>{/if}
      </div>
      <div class="info">{@render summary(inputSummary, { "data-reprocess-input-summary": "" })}</div>
    </div>
    {#if results === null}
      <div class="plant-pane">
        <h3>{word(`${W}PredictedOutputResults`)}</h3>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="scroll" tabindex="0" role="group" aria-label={word(`${W}PredictedOutputResults`)} oncopy={(event) => copy(event, output.map((row) => [row.typeID, row.quantity]))}>
          {#each groupsBy(output, "typeGroup") as group (group.name)}
            <div class="group-head" data-reprocess-output-group={group.name}><span>{group.name}</span></div>
            <div class="tiles">
              {#each group.rows as row (row.typeID)}
                <div class="tile foretold" role="group" aria-label={name(row.typeID)} data-reprocess-output={row.typeID} oncontextmenu={(event) => openMenu(event, outputMenu(row.typeID))}
                  onmouseenter={(event) => { tip = { anchor: event.currentTarget, output: row }; }} onmouseleave={() => { tip = null; }}>
                  {@render icon(row.typeID, row.quantity, row.again ? "reprocess" : null, lit?.has(row.typeID) === true, null)}
                </div>
              {/each}
            </div>
          {/each}
          {#each randomized as [typeID, of] (typeID)}
            {@const kinds = of[0]!.randomized!}
            <div class="group-head"><span>{worded(`${R}TypeRandomizedOutput`, { typeID }) ? word(`${R}TypeRandomizedOutput`, { typeID }) : `${name(typeID)} Randomized Output`}</span></div>
            <div class="random" data-reprocess-randomized={typeID}>
              <div class="tile">{@render icon(kinds.length > 1 ? typeID : kinds[0]!.typeID, 0, kinds.length > 1 ? "randomized" : null, false, null)}</div>
              <div class="batches">
                <b>{word(`${R}NumBatches`, { numBatches: of.reduce((sum, quote) => sum + (quote.numPortions ?? 0), 0) })}</b>
                <small>{kinds.length > 1 ? word(`${R}VariableQtyAndType`, { numTypes: kinds.length }) : word(`${R}VariableQty`)}</small>
                {#if of[0]!.efficiency !== undefined}<small>{word(`${R}EfficiencyValue`, { percentage: of[0]!.efficiency * 100 })}</small>{/if}
              </div>
              <span class="about" role="img" aria-label={word("UI/Commands/ShowInfo")} onmouseenter={(event) => { tip = { anchor: event.currentTarget, random: of }; }} onmouseleave={() => { tip = null; }}></span>
            </div>
          {/each}
        </div>
        <div class="info">
          <span class="to-label">{word("UI/Industry/OutputLocation")}</span>
          <span class="to">
            <select class="client-combo" class:pictured={outputIcon !== null} bind:value={outputTo} disabled={busy} aria-label={word("UI/Industry/OutputLocation")} data-reprocess-output-location>
              <option value="input">{word(`${W}InputLocationComboBoxLabel`)}</option>
              <option value="hangar">{word("UI/Inventory/ItemHangar")}</option>
              {#if office}
                <optgroup label={word("UI/Inventory/CorporationHangars")}>
                  {#each office.divisions as division (division.flagID)}<option value={String(division.flagID)}>{division.name || word(division.label)}</option>{/each}
                </optgroup>
              {/if}
            </select>
            {#if outputIcon}<img src={clientTexture(`res:/UI/Texture/WindowIcons/${outputIcon}.png`)} alt="" />{/if}
          </span>
          {#if randomized.length === 0}{@render summary(outputSummary, { "data-reprocess-summary": "" })}{/if}
        </div>
      </div>
    {:else}
      <div class="plant-pane done" data-reprocess-results>
        <h3>{word(`${W}ActualOutputResults`)}</h3>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="scroll" tabindex="0" role="group" aria-label={word(`${W}ActualOutputResults`)} oncopy={(event) => copy(event, [...results!])}>
          {#each groupsBy([...results].map(([typeID, quantity]) => ({ typeID, quantity })), "typeGroup") as group (group.name)}
            <div class="group-head" data-reprocess-output-group={group.name}><span>{group.name}</span></div>
            <div class="tiles">
              {#each group.rows as row (row.typeID)}
                <div class="tile" role="group" aria-label={name(row.typeID)} data-reprocess-result={row.typeID} oncontextmenu={(event) => openMenu(event, typeMenu(row.typeID))}
                  onmouseenter={(event) => { tip = { anchor: event.currentTarget, plain: name(row.typeID) }; }} onmouseleave={() => { tip = null; }}>
                  {@render icon(row.typeID, row.quantity, null, false, null)}
                </div>
              {/each}
            </div>
          {/each}
        </div>
        <div class="info">{@render summary(resultSummary, { "data-reprocess-result-summary": "" })}</div>
      </div>
    {/if}
  </div>
  <div class="plant-actions">
    <button type="button" class="client-btn cancel" data-reprocess-cancel onclick={() => { if (onClose) onClose(); else select([]); }}>{word("UI/Common/Buttons/Cancel")}</button>
    <span class="said" role="status" title={error || $mining.quotesError}>{error || (quoteRequested && $mining.quotesError) || ""}</span>
    {#if cost !== null}<span class="cost" data-reprocess-cost>{isk(cost === 0 ? 0 : -cost)} ISK</span>{/if}
    <button type="button" class="client-btn" data-reprocess-button disabled={!ready} title={ready ? "" : word(`${W}NoReprocessableItems`)} onclick={reprocess}>{word(`${W}ReprocessButton`)}</button>
  </div>
</div>

{#if tip}
  <TooltipPanel anchor={tip.anchor}>
    {#if "plain" in tip}
      {tip.plain}
    {:else if "input" in tip}
      {@const item = tip.input}
      {@const share = efficiencyOf([item])}
      {@const state = stateOf(item)}
      {@const bonuses = yields.get(item.typeID)?.bonuses}
      {@const quote = quoteOf.get(item.itemID)}
      <div class="tip">
        <div class="tip-head">
          <TypeIcon typeID={item.typeID} name={name(item.typeID)} size="lg" />
          <div><b>{share === null ? name(item.typeID) : word(`${W}ItemYieldHint`, { itemName: name(item.typeID), itemYield: percent1(share) })}</b>
            {#if state}<span style:color={state === "randomized" ? "rgb(76, 140, 176)" : STATES[state][1]}>{stateHint(state, item)}</span>{/if}</div>
        </div>
        {#if quote?.stationEfficiency !== undefined && bonuses}
          <div class="tip-grid">
            <strong>{word(`${W}DetailedYieldHint`)}</strong>
            <b class="num">{formatNumeric(quote.stationEfficiency * 100, { decimalPlaces: 0 })}%</b><span>{word(`${W}BaseYield`)}</span>
            {#each [...(bonuses.ore ? [bonuses.ore] : []), ...bonuses.skills, ...bonuses.implants] as bonus (bonus.typeID)}{@render bonusLine(bonus)}{/each}
          </div>
        {/if}
        {#if quote?.outputs.length}
          <div class="tip-grid">
            <strong>{word(`${W}YouWillReceiveHint`)}</strong>
            {#each quote.outputs as made (made.typeID)}<b class="num">{fmtAmt(made.quantity)}</b><span>{name(made.typeID)}</span>{/each}
          </div>
        {/if}
      </div>
    {:else if "output" in tip}
      {@const row = tip.output}
      <div class="tip">
        <div class="tip-head"><TypeIcon typeID={row.typeID} name={name(row.typeID)} size="lg" /><div><b>{name(row.typeID)}</b></div></div>
        <div class="tip-grid">
          <strong>{word(`${W}ReprocessedFrom`)}</strong>
          {#each [...row.from] as [typeID, quantity] (typeID)}<b class="num">{fmtAmt(quantity)}</b><span>{word(`${W}ReprocessedFromType`, { typeName: name(typeID) })}</span>{/each}
          {#if row.unrecoverable !== null}<b class="num red">{fmtAmt(row.unrecoverable)}</b><span>{word(`${W}NotRecoverableHint`)}</span>{/if}
          <b class="num green">{fmtAmt(row.quantity)}</b><span>{word(`${W}TotalOutputHint`)}</span>
          {#if row.iskCost}<b class="num plain">{fmtAmt(row.iskCost)}</b><span>{word(`${W}IskPaidPerItem`)}</span>{/if}
        </div>
      </div>
    {:else if "gauge" in tip}
      {@const rows = tip.rows}
      {@const of = rows.flatMap((item) => yields.get(item.typeID)?.bonuses ?? [])}
      {@const station = rows.map((item) => quoteOf.get(item.itemID)?.stationEfficiency).find((each) => each !== undefined)}
      <div class="tip">
        <div class="tip-head"><img src={clientTexture("res:/UI/Texture/Reprocessing/Reprocess.png")} alt="" />
          <div><b>{word(`${W}ItemYieldHint`, { itemName: tip.gauge, itemYield: percent1(efficiencyOf(rows) ?? 0) })}</b></div></div>
        {#if station !== undefined && of.length}
          {@const average = of.reduce((sum, each) => sum + (each.ore?.bonus ?? 0), 0) / of.length}
          <div class="tip-grid">
            <strong>{word(`${W}ReprocessingCalculations`)}</strong>
            <b class="num">{formatNumeric(station * 100, { decimalPlaces: 0 })}%</b><span>{word(`${W}BaseYield`)}</span>
            <b class="num green" class:faint={average <= 0}>x{formatNumeric(1 + average / 100, { decimalPlaces: 2 })}</b><span class:faint={average <= 0}>{word(`${W}OreProcessingHint`)}</span>
            {#each [...(of.find((each) => each.ore) ?? of[0]!).skills, ...(of.find((each) => each.ore) ?? of[0]!).implants] as bonus (bonus.typeID)}{@render bonusLine(bonus)}{/each}
          </div>
        {/if}
      </div>
    {:else}
      {@const kinds = tip.random[0]!.randomized!}
      {@const share = tip.random[0]!.efficiency ?? 1}
      <div class="tip">
        <span>{kinds.length > 1 ? word(`${R}TooltipRandomQtyAndTypeOutput`, { numOutputTypes: kinds.length }) : word(`${R}TooltipRandomQtyOutput`)}</span>
        {#if kinds.length > 1}<b>{word(`${R}RandomQtyOutputHeader`, { numOutputTypes: kinds.length })}</b>{/if}
        <div class="tip-kinds">
          {#each [...kinds].sort((a, b) => name(a.typeID).localeCompare(name(b.typeID))) as kind (kind.typeID)}
            <TypeIcon typeID={kind.typeID} name={name(kind.typeID)} size="sm" /><span>{name(kind.typeID)}</span>
            <span class="range"><em>{fmtAmt(Math.trunc(kind.min * share))} - {fmtAmt(Math.trunc(kind.max * share))}*</em> units</span>
          {/each}
        </div>
        <small>{word(`${R}AffectedBySkillsAndImplants`)}</small>
      </div>
    {/if}
  </TooltipPanel>
{/if}

<style>
  /* mainCont: defaultPadding 4; bottomCont 36 high with the buttons' gradient, 4 out at each side; the columns above it */
  .plant { display: flex; flex-direction: column; box-sizing: border-box; height: 100%; min-height: 0; padding: 4px; color: rgba(255, 255, 255, 0.75); font-size: 13px; line-height: 17px; letter-spacing: 0.2px; }
  .plant-panes { display: flex; justify-content: space-between; flex: 1; min-height: 0; }
  .plant-pane { position: relative; display: flex; flex-direction: column; width: 48%; min-width: 0; }
  /* captionLabel: EveLabelMediumBold 6 in, in a row of 18 */
  h3 { flex: none; height: 18px; margin: 0; padding: 0 0 0 6px; border: 0; background: none; color: inherit; font: inherit; font-weight: 700; line-height: 17px; letter-spacing: 0.2px; text-transform: none; white-space: nowrap; }
  /* ScrollContainer with its ScrollUnderlay */
  .scroll { position: relative; flex: 1; min-height: 0; overflow: hidden auto; background: rgba(255, 255, 255, 0.05); outline: 0; scrollbar-width: thin; }
  .hint { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 0 8px; font-size: 22px; line-height: 28px; letter-spacing: 0; text-align: center; color: rgba(255, 255, 255, 0.3); pointer-events: none; }
  .loading { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0, 0, 0, 0.3); }
  .loading span { width: 38px; height: 38px; box-sizing: border-box; border: 2px solid rgba(255, 255, 255, 0.1); border-top-color: var(--theme-focus, #58a7bf); border-radius: 50%; animation: plant-spin 850ms linear infinite; }
  @keyframes plant-spin { to { transform: rotate(360deg); } }

  /* ReprocessingHeaderContainer: 24 high, black 0.5, its name 6 in; the gauge's 100 at the right of an ore group's */
  .group-head { display: flex; align-items: center; height: 24px; padding: 0 2px 0 6px; background: rgba(0, 0, 0, 0.5); white-space: nowrap; }
  .group-head > span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .group-head img { flex: none; width: 24px; height: 24px; }
  .gauge { position: relative; flex: none; width: 74px; height: 15px; background: rgba(0, 0, 0, 0.8); box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.05); }
  .gauge .fill { position: absolute; inset: 0 auto 0 0; background: linear-gradient(rgba(255, 178, 0, 0.6), rgba(255, 178, 0, 0.4) 50%, rgba(255, 178, 0, 0.6)); }
  .gauge b { position: absolute; inset: 0; text-align: center; font-size: 11px; line-height: 15px; letter-spacing: 0.8px; }

  /* FlowContainer: 8 around, 8 between; ReprocessingItemContainer: 52 (TILE_SIZE) with its icon of 48 in the middle */
  .tiles { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px; }
  .tile { position: relative; flex: none; width: 52px; height: 52px; }
  .icon { position: absolute; inset: 2px; }
  .given .icon { background: url(/client-res/ui/texture/classes/invitem/bgnormal.png) center / 100% 100%; }
  .foretold .icon::after { content: ""; position: absolute; inset: 0; background-color: rgb(255, 178, 0); pointer-events: none;
    mask: url(/client-res/ui/texture/reprocessing/dash_frame_48.png) center / 100% 100%; }
  .icon :global(.type-icon), .icon :global(.bp-icon) { display: block; width: 48px; height: 48px; border: 0; background: none; }
  .icon :global(.type-icon img) { width: 48px; height: 48px; }
  .tech { position: absolute; left: 0; top: 0; width: 16px; height: 16px; }
  .state { position: absolute; right: -4px; top: -4px; width: 32px; height: 32px; mask: var(--mark) center / 32px 32px no-repeat; }
  .hilite { position: absolute; inset: 0; background: url(/client-res/ui/texture/classes/invitem/bghover.png) center / 100% 100%; mix-blend-mode: plus-lighter; opacity: 0; transition: opacity 0.2s; pointer-events: none; }
  .hilite.on { opacity: 1; }
  .qty { position: absolute; right: 3px; bottom: 3px; z-index: 1; padding: 1px 4px 0; background: rgba(0, 0, 0, 0.95); font-size: 11px; line-height: 14px; letter-spacing: 0.5px; pointer-events: none; }
  .done .tile { animation: plant-come 0.5s; }
  @keyframes plant-come { from { opacity: 0; } }

  /* RandomisedOutputContainer: the icon, the batches and an info glyph */
  .random { display: flex; align-items: center; min-height: 64px; }
  .batches { flex: 1; min-width: 0; padding: 8px 0 8px 8px; }
  .batches > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .batches small, .tip small { font-size: 12px; line-height: 16px; color: rgba(255, 255, 255, 0.5); }
  .about { flex: none; width: 16px; height: 16px; margin: 0 10px; background-color: rgba(255, 255, 255, 0.75); mask: url(/client-res/ui/texture/classes/menu/icons/info.png) center / 16px 16px no-repeat; }

  /* infoCont 54 high: numItemsLabel, totalPriceLabel and volumeLabel 5 from the right and 16 apart; the output's combo at the left */
  .info { position: relative; flex: none; height: 54px; }
  .summary { position: absolute; right: 5px; top: 1px; display: flex; flex-direction: column; align-items: flex-end; }
  .summary span { height: 16px; white-space: nowrap; }
  .summary i { font-style: normal; color: rgb(128, 128, 128); }
  .to-label { position: absolute; left: 0; top: 15px; z-index: 1; font-size: 11px; font-weight: 700; line-height: 14px; letter-spacing: 0.7px; pointer-events: none; }
  .to { position: absolute; left: 0; bottom: 0; width: 120px; }
  .plant .to select.client-combo { width: 120px; height: 32px; text-overflow: clip; }
  .plant .to select.pictured { padding-left: 32px; }
  .to img { position: absolute; left: 8px; top: 8px; width: 16px; height: 16px; pointer-events: none; }
  /* ReprocessResultsContainer: its scroll goes on under the labels */
  .done .scroll { margin-bottom: -54px; padding-bottom: 54px; box-sizing: border-box; }

  .plant-actions { flex: none; display: flex; align-items: center; gap: 8px; height: 37px; margin: 1px -4px -2px; padding: 0 8px; box-sizing: border-box; background: linear-gradient(90deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0.06) 50%, rgba(255, 255, 255, 0.03)); }
  .plant-actions .client-btn { flex: none; min-width: 0; font-size: 13px; letter-spacing: 0.4px; }
  .said { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; color: rgb(255, 178, 0); }
  .cost { flex: none; color: rgb(255, 0, 15); white-space: nowrap; }

  /* LoadTooltipPanel: the icon of 64 and the yield, then lines of a number at the right of its column and what it is */
  .tip { display: flex; flex-direction: column; gap: 8px; }
  .tip-head { display: flex; align-items: center; gap: 6px; }
  .tip-head > img, .tip-head :global(.type-icon), .tip-head :global(.type-icon img) { flex: none; width: 64px; height: 64px; border: 0; background: none; }
  .tip-head > div { max-width: 170px; }
  .tip-head > div > * { display: block; }
  .tip-grid { display: grid; grid-template-columns: auto 1fr; column-gap: 6px; }
  .tip-grid strong { grid-column: 1 / -1; color: rgb(76, 140, 176); }
  .tip-grid .num { text-align: right; color: rgb(195, 233, 255); }
  .tip-grid .num.green { color: rgb(77, 230, 26); }
  .tip-grid .num.red { color: rgb(255, 0, 15); }
  .tip-grid .num.plain { color: inherit; }
  .faint { opacity: 0.35; }
  .tip-kinds { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 4px 6px; }
  .range { text-align: right; }
  .range em, .tip > small { font-style: normal; color: rgb(88, 167, 191); }
</style>

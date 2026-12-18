<script lang="ts">
  // The fitting window's inventory panel (the cube: invPanel.InvPanel): a hold's items the ship can be fitted with. Its hold
  // in a combo 32 high; the slot filters and the charges' one; the view buttons (icons, details, list) and a search 120
  // wide; the items. An item is dragged onto the wheel, or double-clicked into its first free slot.
  import type { AppFlow } from "../app/flow.ts";
  import { chargeLooksCompatible, type ChargeFitment } from "../bridge/fitting.ts";
  import type { InventoryItemRow } from "../store/types.ts";
  import FittingFilterButton from "./FittingFilterButton.svelte";
  import { DEFAULT_MODULE_FILTERS, type ModuleFilters } from "./fittingPanels.ts";
  import { hardwareFacts, hardwareShown, readHardwareFacts, type HardwareResources, type HardwareShip } from "./fittingHardware.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import TypeIcon from "./TypeIcon.svelte";

  type Source = "hangar" | "cargo";
  let { flow, places, shipTypeID, resources, chargeModules, pickedItemID, busy, loaded, word, nameOf, onPick, onFit, onDrag, onMenu }: {
    flow: AppFlow;
    /** The holds to choose from (invPanel's location combo), each with its rows. */
    places: readonly { readonly source: Source; readonly name: string; readonly icon: string; readonly rows: readonly InventoryItemRow[] }[];
    shipTypeID: number | null;
    resources: HardwareResources | null;
    chargeModules: readonly { readonly typeID: number; readonly name: string; readonly fitment: ChargeFitment | undefined }[];
    pickedItemID: number | null;
    busy: boolean;
    loaded: boolean;
    word: (label: string) => string;
    nameOf: (typeID: number) => string;
    onPick: (itemID: number, source: Source) => void;
    onFit: (itemID: number, source: Source) => void;
    onDrag: (event: DragEvent, itemID: number, typeID: number, source: Source) => void;
    onMenu: (typeID: number, event: MouseEvent) => void;
  } = $props();

  let source = $state<Source>("hangar");
  let filters = $state<ModuleFilters>({ ...DEFAULT_MODULE_FILTERS });
  /** The charges' filter: off, every charge's, or those a fitted module takes. */
  let charges = $state<"all" | number | null>(null);
  let chargeMenu = $state(false);
  let view = $state<"icons" | "details" | "list">("icons");
  let revision = $state(0);
  let ship = $state.raw<HardwareShip | null>(null);
  let skilled = $state.raw<ReadonlySet<number> | null>(null);

  const place = $derived(places.find((each) => each.source === source) ?? places[0]);
  const FILTERS = [
    { key: "low", icon: "filterIconLowSlot", label: "UI/Fitting/FittingWindow/FilterLowSlot" },
    { key: "mid", icon: "filterIconMediumSlot", label: "UI/Fitting/FittingWindow/FilterMedSlot" },
    { key: "high", icon: "filterIconHighSlot", label: "UI/Fitting/FittingWindow/FilterHiSlot" },
    { key: "rig", icon: "filterIconRigSlot", label: "UI/Fitting/FittingWindow/FilterRigSlot" },
    { key: "drones", icon: "filterIconDrones", label: "UI/Fitting/FittingWindow/FilterDrones" },
    { key: "ship", icon: "tabFittings", label: "UI/Fitting/FittingWindow/FilterCanShipUse" },
    { key: "resources", icon: "filterIconResources", label: "UI/Fitting/FittingWindow/FilterResources" },
    { key: "skills", icon: "filterIconSkills", label: "UI/Fitting/FittingWindow/FilterSkills" },
  ] as const;
  const VIEWS = [
    { key: "icons", icon: "grid_view_16px", label: "UI/Inventory/Icons" },
    { key: "details", icon: "details_view_16px", label: "UI/Inventory/Details" },
    { key: "list", icon: "list_view_16px", label: "UI/Inventory/List" },
  ] as const;

  $effect(() => {
    const typeIDs = [...(place?.rows ?? []).map((row) => row.typeID), ...(shipTypeID === null ? [] : [shipTypeID])];
    const hull = shipTypeID;
    let current = true;
    void readHardwareFacts(typeIDs, flow.requestOptions()).then(() => {
      if (!current) return;
      const facts = hull === null ? null : hardwareFacts.get(hull);
      ship = hull !== null && facts ? { typeID: hull, facts, modular: facts.groupID === 963 } : null;
      revision++;
    }).catch(() => {});
    return () => { current = false; };
  });
  $effect(() => {
    if (!filters.skills) return;
    let current = true;
    void flow.hullsWithSkills([...new Set((place?.rows ?? []).map((row) => row.typeID))]).then((met) => { if (current) skilled = met; }).catch(() => {});
    return () => { current = false; };
  });

  const shown = $derived.by(() => {
    void revision;
    const text = filters.text.trim().toLowerCase();
    return (place?.rows ?? []).filter((row) => {
      const facts = hardwareFacts.get(row.typeID);
      if (text && !nameOf(row.typeID).toLowerCase().includes(text)) return false;
      if (row.categoryID === 8) {
        if (charges === null) return false;
        if (charges === "all" || !facts) return true;
        const module = chargeModules.find((each) => each.typeID === charges);
        return chargeLooksCompatible(module?.fitment, facts.groupID, facts.attributes.find(([id]) => id === 128)?.[1] ?? null) !== false;
      }
      if (charges !== null) return false;
      return !facts || hardwareShown(facts, filters, ship, resources, skilled === null ? null : skilled.has(row.typeID));
    }).sort((a, b) => nameOf(a.typeID).localeCompare(nameOf(b.typeID)));
  });
</script>

<div class="inv">
  <!-- invPanel's location combo: the hold's icon before its name -->
  <div class="place">
    <img src={clientTexture(place?.icon ?? "")} alt="" />
    <select class="client-combo" aria-label={word("UI/Inventory/ItemHangar")} bind:value={source}>
      {#each places as each (each.source)}<option value={each.source}>{each.name}</option>{/each}
    </select>
  </div>
  <div class="filters">
    {#each FILTERS as filter (filter.key)}
      <FittingFilterButton icon={`res:/UI/Texture/classes/Fitting/${filter.icon}.png`} label={word(filter.label)} checked={filters[filter.key]}
        disabled={filter.key === "resources" && resources === null} onclick={() => { filters[filter.key] = !filters[filter.key]; }} />
    {/each}
    <button type="button" class="charge-filter" class:on={charges !== null} title={word("UI/Fitting/FittingWindow/Charges")} aria-haspopup="menu" aria-expanded={chargeMenu}
      onclick={() => (chargeMenu = !chargeMenu)}><img src={clientTexture("res:/UI/Texture/Icons/14_64_16.png")} alt="" /><span></span></button>
    {#if chargeMenu}
      <div class="charge-menu" role="menu">
        <button type="button" role="menuitemradio" aria-checked={charges === null} onclick={() => { charges = null; chargeMenu = false; }}>{word("UI/Fitting/FittingWindow/Hardware")}</button>
        <button type="button" role="menuitemradio" aria-checked={charges === "all"} onclick={() => { charges = "all"; chargeMenu = false; }}>{word("UI/Fitting/FittingWindow/Charges")}</button>
        {#each chargeModules as module (module.typeID)}
          <button type="button" role="menuitemradio" aria-checked={charges === module.typeID} onclick={() => { charges = module.typeID; chargeMenu = false; }}>{module.name}</button>
        {/each}
      </div>
    {/if}
  </div>
  <div class="tools">
    {#each VIEWS as each (each.key)}
      <button type="button" class="tool" class:on={view === each.key} aria-pressed={view === each.key} aria-label={word(each.label)} title={word(each.label)}
        onclick={() => (view = each.key)}><img src={clientTexture(`res:/UI/Texture/eveicon/system_icons/${each.icon}.png`)} alt="" /></button>
    {/each}
    <input class="client-field" type="search" placeholder={word("UI/Common/Search")} aria-label={word("UI/Common/Search")} bind:value={filters.text} />
  </div>
  <div class="items {view}" role="listbox" aria-label={place?.name}>
    {#each shown as row (row.itemID)}
      <button type="button" role="option" aria-selected={row.itemID === pickedItemID} class:picked={row.itemID === pickedItemID} disabled={busy} draggable="true" title={nameOf(row.typeID)}
        ondragstart={(event) => onDrag(event, row.itemID, row.typeID, source)}
        onclick={() => onPick(row.itemID, source)}
        ondblclick={() => onFit(row.itemID, source)}
        oncontextmenu={(event) => onMenu(row.typeID, event)}>
        <span class="pic"><TypeIcon typeID={row.typeID} name={nameOf(row.typeID)} size="lg" />{#if view === "icons" && !row.singleton}<b>{row.quantity.toLocaleString()}</b>{/if}</span>
        <span class="name">{nameOf(row.typeID)}</span>
        {#if view !== "icons" && !row.singleton}<span class="qty">{row.quantity.toLocaleString()}</span>{/if}
      </button>
    {:else}
      <p class="nothing">{loaded ? word("UI/Common/NothingFound") : "..."}</p>
    {/each}
  </div>
</div>

<style>
  .inv { position: absolute; inset: 0; display: flex; flex-direction: column; padding-top: 8px; font-size: 14px; color: rgba(255, 255, 255, 0.75); }
  button { all: unset; box-sizing: border-box; cursor: pointer; }
  button:focus-visible { outline: 1px solid var(--theme-focus, #58a7bf); }
  .place { position: relative; flex: none; height: 32px; }
  .place img { position: absolute; left: 8px; top: 8px; width: 16px; height: 16px; pointer-events: none; z-index: 1; opacity: 0.75; }
  .place select { width: 100%; padding-left: 32px; }
  .filters { position: relative; display: flex; gap: 4px; flex: none; margin-top: 12px; height: 32px; }
  .charge-filter { display: flex; align-items: center; width: 50px; height: 30px; }
  .charge-filter img { width: 30px; height: 30px; }
  .charge-filter span { width: 16px; height: 16px; background: url("/client-res/ui/texture/icons/38_16_229.png") center / 16px no-repeat; opacity: 0.8; }
  .charge-filter.on { box-shadow: inset 0 0 0 1px var(--theme-focus, #58a7bf); }
  .charge-menu { position: absolute; z-index: 5; right: 0; top: 34px; min-width: 180px; padding: 4px 0; background: rgba(10, 12, 14, 0.97); border: 1px solid rgba(255, 255, 255, 0.15); }
  .charge-menu button { display: block; width: 100%; padding: 4px 12px; }
  .charge-menu button:hover { background: rgba(255, 255, 255, 0.1); }
  .charge-menu button[aria-checked="true"] { color: var(--theme-focus, #58a7bf); }
  .tools { display: flex; align-items: center; flex: none; margin-top: 8px; height: 24px; }
  .tool { width: 24px; height: 24px; padding: 4px; opacity: 0.5; }
  .tool.on, .tool:hover { opacity: 1; }
  .tool img { display: block; width: 16px; height: 16px; }
  .tools input[type="search"].client-field { margin-left: auto; width: 120px; height: 24px; min-height: 0; }
  .items { flex: 1; min-height: 0; margin-top: 12px; overflow: auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  .items button:hover { background: rgba(255, 255, 255, 0.1); }
  .items button.picked { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 30%, transparent); }
  .items button:disabled { opacity: 0.5; }
  .items.icons { display: grid; grid-template-columns: repeat(auto-fill, 80px); gap: 8px 14px; align-content: start; }
  .items.icons button { width: 80px; height: 104px; padding: 4px 8px; text-align: center; overflow: hidden; }
  .pic { position: relative; display: block; width: 64px; height: 64px; flex: none; }
  .pic :global(.type-icon), .pic :global(.type-icon img) { width: 100%; height: 100%; }
  .pic b { position: absolute; right: 0; bottom: 0; padding: 0 2px; background: rgba(0, 0, 0, 0.7); font-size: 12px; font-weight: 400; }
  .items.icons .name { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; line-height: 14px; }
  .items:not(.icons) button { display: flex; align-items: center; gap: 8px; width: 100%; height: 24px; padding: 0 8px; }
  .items.details button { height: 40px; }
  .items:not(.icons) .pic { width: 20px; height: 20px; }
  .items.details .pic { width: 32px; height: 32px; }
  .items:not(.icons) .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nothing { grid-column: 1 / -1; margin: 8px 0 8px 12px; text-align: center; font-size: 22px; color: rgba(255, 255, 255, 0.5); }
</style>

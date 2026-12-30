<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow, AssetRepairShop } from "../app/flow.ts";
  import { repairDisplayCost, type RepairQuotePart } from "../bridge/repairQuotes.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { iskWords } from "../bridge/questions.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { nameKey, resolvedName } from "../store/names.ts";
  import { isNamedItem } from "./inventoryModel.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { showInfo } from "./showInfo.ts";
  import type { InventoryItemRow } from "../store/types.ts";
  import DesktopWindow from "./DesktopWindow.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, shop, embedded = false }: { store: ClientStore; flow: AppFlow; shop: AssetRepairShop; embedded?: boolean } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  const LABELS = {
    title: "UI/Station/Repair/RepairShopHeader",
    pick: "UI/Commands/PickNewItem",
    repair: "UI/Commands/RepairItem",
    all: "UI/Commands/RepairAll",
    type: "UI/Common/Type",
    damage: "UI/Common/Damage",
    cost: "UI/Common/Cost",
    average: "UI/Station/Repair/AverageDamage",
    total: "UI/Station/Repair/RepairCost",
    lineCost: "UI/Station/Repair/RepairCostNumberOnly",
    current: "UI/Station/Repair/CurrentDamage",
    empty: "UI/Station/Repair/NothingToRepair",
    facilities: "UI/Station/Repair/RepairFacilities",
    quoteMenu: "UI/Inventory/ItemActions/GetRepairQuote",
    repairMenu: "UI/Commands/Repair",
    showInfo: "UI/Commands/ShowInfo",
  } as const;
  // svelte-ignore state_referenced_locally
  const inventory = store.inventory;
  const nameOf = (kind: Parameters<typeof resolvedName>[1], id: number) => resolvedName($names.resolved, kind, id);
  const typeName = (typeID: number | null) => typeID === null ? "Unknown item" : nameOf("type", typeID);
  function word(label: string, fallback: string, args: Record<string, string | number> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf })) || fallback : fallback;
  }
  const isk = (amount: number) => iskWords(amount, 2, $words.templates, nameOf) ?? `${amount.toFixed(2)} ISK`;

  let picked = $state<ReadonlySet<number>>(new Set());
  let win = $state({ x: 0, y: 0, w: 400, h: 300, z: 1, minimized: false });
  onMount(() => {
    flow.requestWords(Object.values(LABELS));
    if (embedded) return;
    win.w = Math.min(400, window.innerWidth);
    win.h = Math.min(300, window.innerHeight);
    win.x = Math.floor((window.innerWidth - win.w) / 2);
    win.y = Math.floor((window.innerHeight - win.h) / 2);
  });
  const selectionKey = $derived(shop.n);
  $effect(() => {
    void selectionKey;
    picked = new Set();
  });
  // DisplayRepairQuote: a part whose damage, rounded up, is nought is left out (damage == 0: continue); one whose damage
  // the row does not say is kept, its damage shown as unknown.
  const parts = $derived(shop.list.kind === "quote" ? shop.list.parts.filter(part => part.damage === null || Math.ceil(part.damage) > 0) : []);
  /**
   * DisplayItems' labels: a ship by its own name (cfg.evelocations, uix.GetItemName), anything else by its type's;
   * GetNodeSortValue puts the active ship first.
   */
  function rowName(row: { readonly itemID: number; readonly typeID: number | null }): string {
    if (shop.list.kind === "pick" && "singleton" in row && isNamedItem(row as InventoryItemRow)) {
      const own = $names.resolved[nameKey("evelocation", row.itemID)];
      if (typeof own === "string" && own !== "") return own;
    }
    return typeName(row.typeID);
  }
  $effect(() => {
    if (shop.list.kind !== "pick") return;
    const named = shop.list.items.filter((row) => isNamedItem(row));
    if (named.length) flow.requestNames(named.map((row) => ({ kind: "evelocation" as const, id: row.itemID })));
  });
  const activeShipID = $derived($inventory.activeShipID);
  const rows = $derived((shop.list.kind === "quote" ? [...parts] : [...shop.list.items])
    .sort((a, b) => Number(b.itemID === activeShipID) - Number(a.itemID === activeShipID)
      || rowName(a).localeCompare(rowName(b)) || a.itemID - b.itemID));
  /**
   * GetItemInHangarMenu (a hangar item: its menu, then Get Repair Quote of the selection with it) and GetItemMenu (a
   * quote part: its menu, then Repair of the selection with it where it has damage). The item's own menu is the page's
   * Show Info here (the hangar's full item menu is StationPanel's own).
   */
  const rowMenu = new ContextMenu();
  // The hangar offers quotes. A quoted row represents an individual part, often
  // fitted inside the ship, and goes straight to the repair confirmation.
  function rowAction(itemID: number): ContextEntry | null {
    const ids = [...new Set([...selected.map(item => item.itemID), itemID])];
    const revision = shop.n;
    if (shop.list.kind === "pick") {
      return { label: word(LABELS.quoteMenu, "Get Repair Quote"), path: LABELS.quoteMenu,
        run: () => { if (shop.n === revision && !shop.busy) quote(ids); } };
    }
    if (!parts.some(p => p.itemID === itemID && (p.damage ?? 0) > 0)) return null;
    return { label: word(LABELS.repairMenu, "Repair"), path: LABELS.repairMenu,
      run: () => void flow.repairAssetParts(revision, ids).catch(() => {}) };
  }
  function openRowMenu(event: MouseEvent, row: { readonly itemID: number; readonly typeID: number | null }): void {
    event.preventDefault();
    const entries: (ContextEntry | null)[] = [];
    if (row.typeID !== null) {
      const typeID = row.typeID;
      const isShip = "categoryID" in row && row.categoryID === 6;
      entries.push({ label: word(LABELS.showInfo, "Show Info"), info: true,
        run: () => showInfo(isShip ? { kind: "ship", itemID: row.itemID, typeID } : { kind: "type", typeID, itemID: row.itemID }) });
    }
    const action = rowAction(row.itemID);
    if (action) entries.push(null, action);
    rowMenu.open(event.clientX, event.clientY, entries);
  }
  /** The quote's damage (totaldamage): Repair All only where there is some (DisplayRepairQuote's btnSetup). */
  const anyDamage = $derived(parts.some(part => part.damage !== null && Math.ceil(part.damage) > 0));
  const selected = $derived(rows.filter(row => picked.has(row.itemID)));
  const total = $derived(parts.some(part => part.cost === null) ? null : parts.reduce((sum, part) => sum + (part.cost ?? 0), 0));
  const percent = (part: RepairQuotePart) => part.damage === null ? 0 : Math.ceil(part.damage) / (part.maxHealth || 1) * 100;
  const average = $derived(parts.reduce((sum, part) => sum + percent(part), 0) / (parts.length || 1));

  function costText(cost: number, label: typeof LABELS.total | typeof LABELS.lineCost): string {
    const amount = repairDisplayCost(cost);
    return word(label, label === LABELS.total ? `Repair cost ${isk(amount)}` : isk(amount), { isk: amount });
  }

  function damageText(part: RepairQuotePart): string {
    if (part.damage === null || part.maxHealth === null) return "—";
    const dmg = Math.ceil(part.damage);
    const current = Math.max(0, Math.floor(part.maxHealth - dmg));
    return word(LABELS.current, `${current} / ${part.maxHealth} (${percent(part).toFixed(1)}%)`,
      { curHealth: current, maxHealth: part.maxHealth, percentHealth: percent(part) });
  }
  function select(id: number, event: MouseEvent): void {
    if (!event.ctrlKey && !event.metaKey) {
      picked = new Set([id]);
      return;
    }
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    picked = next;
  }
  function quote(ids: readonly number[]): void {
    const targets = rows.filter(row => ids.includes(row.itemID) && row.typeID !== null)
      .map(row => ({ itemID: row.itemID, typeID: row.typeID!, stationID: shop.stationID }));
    if (targets.length > 0) void flow.openAssetRepair(targets).catch(() => {});
  }
</script>

{#snippet contents()}
  <div class="repair-shop" data-window="repairshop" data-view={shop.list.kind} aria-busy={shop.busy}>
    {#if shop.list.kind === "quote"}
      <div class="repair-summary">
        <span>{word(LABELS.average, `Average damage ${average.toFixed(1)}%`, { damage: average })}</span>
        <span>{total === null ? "Repair cost unavailable" : costText(total, LABELS.total)}</span>
      </div>
    {/if}
    {#if shop.error}<div class="repair-status" role="status">{shop.error}</div>{/if}
    <div class="repair-rows" class:quotes={shop.list.kind === "quote"} role="group" aria-label={word(LABELS.title, "Repair Shop")}>
      <div class="repair-head">
        <span>{word(LABELS.type, "Type")}</span>
        {#if shop.list.kind === "quote"}<span>{word(LABELS.damage, "Damage")}</span><span>{word(LABELS.cost, "Cost")}</span>{/if}
      </div>
      {#each rows as row (row.itemID)}
        {@const name = rowName(row)}
        <button type="button" class="repair-row" data-item-id={row.itemID} aria-pressed={picked.has(row.itemID)} disabled={shop.busy}
          onclick={(event) => select(row.itemID, event)} ondblclick={() => rowAction(row.itemID)?.run?.()}
          oncontextmenu={(event) => openRowMenu(event, row)}>
          <span class="repair-type">{#if row.typeID !== null}<TypeIcon typeID={row.typeID} {name} size="sm" />{/if}<span title={name}>{name}</span></span>
          {#if "damage" in row}
            <span>{damageText(row)}</span>
            <span>{row.cost === null ? "—" : costText(row.cost, LABELS.lineCost)}</span>
          {/if}
        </button>
      {:else}
        {#if !shop.error}<p class="repair-status">{shop.busy ? "Loading…" : word(LABELS.empty, "There is nothing to repair.",
          { repairShop: word(LABELS.facilities, "Repair Facilities") })}</p>{/if}
      {/each}
    </div>
    <div class="repair-actions">
      {#if shop.list.kind === "pick"}
        <button type="button" disabled={shop.busy || selected.length === 0} onclick={() => quote(selected.map(row => row.itemID))}>
          {word(LABELS.repair, "Repair Item")}
        </button>
      {:else}
        <button type="button" disabled={shop.busy} onclick={() => void flow.openAssetRepair().catch(() => {})}>
          {word(LABELS.pick, "Pick New Item")}
        </button>
        <!-- DisplayRepairQuote hides Repair Item in the quote view (a part is repaired by its menu's Repair or a double
             click); Repair All shows only where the quote has damage. -->
        {#if anyDamage}
          <button type="button" disabled={shop.busy || total === null}
            onclick={() => void flow.repairAssetParts(shop.n, parts.map(part => part.itemID)).catch(() => {})}>
            {word(LABELS.all, "Repair All")}
          </button>
        {/if}
      {/if}
    </div>
  </div>
{/snippet}

{#if embedded}
  {@render contents()}
{:else}
  <div class="repair-shop-layer">
    <DesktopWindow {win} title={word(LABELS.title, "Repair Shop")} focused={true} onFocus={() => {}}
      onClose={() => flow.closeAssetRepair(shop.n)} onMove={(x, y) => { win.x = x; win.y = y; }}
      minWidth={350} minHeight={270} onResizeRect={(rect) => { win = { ...win, ...rect }; }}>
      {@render contents()}
    </DesktopWindow>
  </div>
{/if}

<style>
  .repair-shop-layer { position: fixed; inset: 0; z-index: 44; pointer-events: none; }
  .repair-shop-layer :global(.win) { pointer-events: auto; }
  .repair-shop { display: flex; flex-direction: column; height: 100%; box-sizing: border-box; padding: .55rem; gap: .45rem; font-size: .8rem; }
  .repair-summary { display: grid; gap: .15rem; font-size: .9rem; }
  .repair-rows { flex: 1; min-height: 0; overflow: auto; border-block: 1px solid var(--line, #ffffff20); }
  .repair-head, .repair-row { display: grid; grid-template-columns: minmax(0, 1fr); width: 100%; box-sizing: border-box; align-items: center; gap: .35rem; text-align: left; padding: .25rem .35rem; }
  .quotes :is(.repair-head, .repair-row) { grid-template-columns: minmax(0, 1fr) minmax(5rem, .8fr) minmax(4rem, .6fr); }
  .repair-head { position: sticky; top: 0; z-index: 1; background: var(--win-bg, #171a1c); font-weight: 600; }
  .repair-row { min-height: 35px; border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
  .repair-row:hover, .repair-row[aria-pressed=true] { background: #ffffff1a; }
  .repair-type { display: flex; align-items: center; gap: .35rem; min-width: 0; }
  .repair-type > span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .repair-actions { display: flex; justify-content: center; gap: .35rem; padding-top: .2rem; }
  .repair-actions button { padding: .2rem .55rem; }
  .repair-status { opacity: .8; margin: .3rem; }
</style>

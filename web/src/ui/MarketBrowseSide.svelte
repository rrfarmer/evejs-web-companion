<script lang="ts">
  // The market's left side (marketbase.MarketBase): Browse, the tree of market groups that opens in its place with a search
  // over it, and Quickbar, the pilot's own folders and types (bridge/marketQuickbar.ts) with their import and export.
  //
  // A group that holds types shuts the other ones that do and is shown on the Groups page (OnOpenGroup). The filters leave
  // out what is not on sale, or not usable; a search takes no notice of them. A type with no order in the chosen range is
  // drawn at half, and so is a quickbar's type that the market does not sell.
  import { onDestroy } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import type { MarketGroupNode, MarketTypeLocation, MarketTypeMatch, TypeMetaFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { assetSearchTextForType } from "../bridge/assetSearch.ts";
  import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
  import { addFolder, addType, childrenOf, deleteFolder, importQuickbar, isFolder, isType, quickbarLines, quickbarQuantity, quickbarText,
    removeType, renameFolder, setExtraText, typesUnderFolder, EMPTY_QUICKBAR, type QuickbarEntry } from "../bridge/marketQuickbar.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { MARKET_POINTERS } from "../play/uiPointer.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { findInPersonalAssets } from "./assetsSearch.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { ASSET_ITEM_DRAG_MIME, MARKET_ITEM_DRAG_MIME, decodeAssetItemDrag, decodeMarketItemDrag } from "./dragDrop.ts";
  import { carriesRackLink, rackLink } from "../play/rackDrag.ts";
  import { dragMarketType } from "./marketDetails.ts";
  import { changeQuickbar, marketQuickbar } from "./marketQuickbar.ts";
  import NamePopup from "./NamePopup.svelte";
  import { showInfo } from "./showInfo.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { compareType } from "./typeCompare.ts";

  let { store, flow, word, selected, shown, outOfRange, filterHint, tickerFolderID, onSelect, onGroup, onFilters, onTickerFolder, onIndustry }: {
    store: ClientStore; flow: AppFlow;
    word: (label: string, args?: Readonly<Record<string, JsonValue>>) => string;
    selected: number | null;
    /** The groups and types the filters leave in; null while they are not known. */
    shown: { readonly types: ReadonlySet<number>; readonly branches: ReadonlySet<number> } | null;
    outOfRange: (typeID: number) => boolean;
    filterHint: string;
    tickerFolderID: number | null;
    onSelect: (typeID: number) => void;
    onGroup: (group: { readonly id: number; readonly name: string }) => void;
    onFilters: (event: MouseEvent) => void;
    onTickerFolder: (folderID: number | null) => void;
    onIndustry?: (typeID: number, categoryID: number) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const names = store.names;
  const quickbar = marketQuickbar;
  const typeName = (typeID: number): string => resolvedName($names.resolved, "type", typeID, "");
  let tab = $state<"browse" | "quickbar">("browse");
  let list = $state<HTMLElement | null>(null);

  // --- Browse ------------------------------------------------------------------------------------------------------
  type Branch = { readonly groups: readonly MarketGroupNode[]; readonly types: readonly MarketTypeMatch[] };
  let branches = $state.raw<ReadonlyMap<number, Branch>>(new Map());
  const open = new SvelteSet<string>();
  let failed = $state("");

  async function load(groupID: number): Promise<void> {
    if (branches.has(groupID)) return;
    try {
      const [groups, items] = await Promise.all([flow.loadMarketGroups(groupID), groupID === 0 ? null : flow.loadMarketGroupTypes(groupID)]);
      branches = new Map(branches).set(groupID, { groups, types: items?.types ?? [] });
      failed = "";
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : String(cause);
    }
  }
  $effect(() => { void load(0); });

  function toggle(node: MarketGroupNode): void {
    const key = String(node.marketGroupID);
    if (open.has(key)) { open.delete(key); return; }
    if (node.hasTypes) {
      for (const [id, branch] of branches) if (branch.types.length && id !== node.marketGroupID) open.delete(String(id));
      onGroup({ id: node.marketGroupID, name: node.name });
    }
    open.add(key);
    void load(node.marketGroupID);
  }
  const visibleGroups = (branch: Branch) => (shown ? branch.groups.filter((group) => shown.branches.has(group.marketGroupID)) : branch.groups);
  const visibleTypes = (branch: Branch) => (shown ? branch.types.filter((item) => shown.types.has(item.typeID)) : branch.types);

  type Folder = { readonly id: string; readonly name: string; readonly items: MarketTypeMatch[] };
  /** The types, the faction, officer, deadspace and other variants each in a folder of its own (GetGroupSubContent). */
  function withFolders(types: readonly MarketTypeMatch[], within: string): (MarketTypeMatch | Folder)[] {
    const rows: (MarketTypeMatch | Folder)[] = [];
    const folders = new Map<string, Folder>();
    for (const item of types) {
      const variant = item.variantGroup;
      if (!variant) { rows.push(item); continue; }
      const id = `${within}:${variant.categoryID ?? 0}:${variant.metaGroupID}`;
      let folder = folders.get(id);
      if (!folder) {
        folder = { id, name: variant.metaGroupID === 4 ? word("UI/Market/FactionAndStoryline") : variant.name, items: [] };
        folders.set(id, folder);
        rows.push(folder);
      }
      folder.items.push(item);
    }
    return rows;
  }

  /** Opens the tree down to a type (OpenOnType), or down to its group alone. */
  export async function reveal(location: MarketTypeLocation, withType: boolean): Promise<void> {
    search = "";
    found = null;
    tab = "browse";
    await load(0);
    for (const group of location.groups) {
      await load(group.marketGroupID);
      open.add(String(group.marketGroupID));
    }
    const last = location.groups.at(-1), variant = location.item.variantGroup;
    if (withType && last && variant) open.add(`${last.marketGroupID}:${variant.categoryID ?? 0}:${variant.metaGroupID}`);
    requestAnimationFrame(() => list?.querySelector(withType ? '[aria-current="true"]' : `[data-group="${last?.marketGroupID}"]`)?.scrollIntoView({ block: "nearest" }));
  }

  // --- Search ------------------------------------------------------------------------------------------------------
  let search = $state("");
  let found = $state.raw<readonly MarketTypeMatch[] | null>(null);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  function searchSoon(now = false): void {
    clearTimeout(searchTimer);
    const text = search.trim();
    if (text.length < 2) { found = null; return; }
    searchTimer = setTimeout(() => {
      void flow.findMarketTypes(text).then((matches) => { if (search.trim() === text) found = matches; })
        .catch((cause) => { failed = cause instanceof Error ? cause.message : String(cause); });
    }, now ? 0 : 300);
  }
  onDestroy(() => clearTimeout(searchTimer));

  // --- Quickbar ----------------------------------------------------------------------------------------------------
  const openFolders = new SvelteSet<number>();
  let facts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null>>(new Map());
  let naming = $state<{ caption: string; label: string; value: string; maxLength: number | null; refuses: boolean; ok: (text: string) => void } | null>(null);
  $effect(() => {
    const typeIDs = $quickbar.entries.flatMap((entry) => (isType(entry) ? [entry.label] : []));
    if (!typeIDs.length) return;
    flow.requestNames(typeIDs.map((id) => ({ kind: "type" as const, id })));
    void flow.typeFacts(typeIDs).then((answer) => { if (answer) facts = answer; }).catch(() => {});
  });
  const notSold = (typeID: number): boolean => facts.has(typeID) && (facts.get(typeID)?.marketGroupID ?? null) === null;
  function inFolder(parent: number) {
    const entries = childrenOf($quickbar, parent);
    return {
      folders: entries.filter(isFolder).sort((a, b) => a.label.localeCompare(b.label)),
      types: entries.filter(isType).sort((a, b) => typeName(a.label).localeCompare(typeName(b.label))),
    };
  }
  function entryText(entry: QuickbarEntry): string {
    const name = typeName(Number(entry.label));
    return (entry.extraText ?? "") === "" ? name : word("UI/Market/Marketbase/QuickbarTypeNameWithExtraText", { typeName: name, extraText: String(entry.extraText) });
  }
  function flip<Key>(set: SvelteSet<Key>, key: Key): void {
    if (set.has(key)) set.delete(key); else set.add(key);
  }
  function newFolder(parent: number): void {
    naming = { caption: word("UI/Market/Marketbase/FolderName"), label: word("UI/Market/Marketbase/TypeFolderName"), value: "", maxLength: 20, refuses: true,
      ok: (text) => { changeQuickbar((bar) => addFolder(bar, text, parent).quickbar); if (parent) openFolders.add(parent); } };
  }
  async function emptyQuickbar(): Promise<void> {
    if (await flow.askClientDialogWith("ResetQuickbar", {}, "Everything in the quickbar goes. Go on?")) changeQuickbar(() => EMPTY_QUICKBAR);
  }
  async function addToQuickbar(typeIDs: readonly number[], parent = 0): Promise<void> {
    const answer = await flow.typeFacts(typeIDs);
    for (const typeID of typeIDs) {
      const type = answer?.get(typeID) ?? null;
      if (type !== null && type.marketGroupID === null) {
        flow.sayDialog("cannotTradeOnMarket", { type: "dict", entries: [["typeID", typeID]] }, word("dialog:cannotTradeOnMarket/body", { typeID }));
        return;
      }
      changeQuickbar((bar) => addType(bar, typeID, parent, ""));
    }
  }

  // The import: each line's type is the longest run of its first words that is a type's whole name.
  let importing = $state(false);
  async function typeNamed(text: string): Promise<number | null> {
    const parts = text.split(/\s+/);
    for (let count = parts.length; count > 0; count -= 1) {
      const name = parts.slice(0, count).join(" ");
      if (name.length < 2) return null;
      const match = (await flow.findMarketTypes(name)).find((each) => each.name.toLowerCase() === name.toLowerCase());
      if (match) return match.typeID;
    }
    return null;
  }
  async function importFromClipboard(replace: boolean): Promise<void> {
    const say = (text: string) => flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", text]] }, text);
    const text = await navigator.clipboard.readText().catch(() => null);
    if (text === null) { say("The browser did not let the clipboard be read."); return; }
    importing = true;
    try {
      const lines = quickbarLines(text);
      const wanted = [...new Set(lines.flatMap((line) => (line.kind === "type" ? [line.text] : [])))];
      const types = new Map<string, number | null>();
      const worker = async () => { for (let name = wanted.shift(); name !== undefined; name = wanted.shift()) types.set(name, await typeNamed(name)); };
      await Promise.all(Array.from({ length: 6 }, worker));
      const read = importQuickbar($quickbar, lines, (name) => types.get(name) ?? null, replace);
      if (read.added > 0) changeQuickbar(() => read.quickbar);
      if (read.failed.length || !lines.length) say([word("UI/SkillQueue/CouldNotReadLines"), ...read.failed].join("<br>"));
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause));
    } finally {
      importing = false;
    }
  }

  // --- Menus -------------------------------------------------------------------------------------------------------
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  function buttonMenu(event: MouseEvent, entries: (ContextEntry | null)[]): void {
    const button = event.currentTarget as HTMLButtonElement, box = button.getBoundingClientRect();
    menu.open(box.left, box.bottom, entries, button);
  }
  async function typeMenu(event: MouseEvent, typeID: number, first: (ContextEntry | null)[]): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const { clientX, clientY } = event;
    const type = facts.get(typeID) ?? (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    const entry = (path: string, run: () => void): ContextEntry => ({ path, label: word(path), run });
    const category = type?.categoryID ?? null, industry = onIndustry;
    menu.open(clientX, clientY, [
      ...first, null,
      { ...entry("UI/Commands/ShowInfo", () => showInfo({ kind: "type", typeID })), info: true },
      ...(type?.marketGroupID != null ? [entry("UI/Inventory/ItemActions/ViewTypesMarketDetails", () => onSelect(typeID))] : []),
      ...(industry && (category === 9 || category === 34) ? [entry("UI/Industry/ViewInIndustry", () => industry(typeID, category))] : []),
      ...(type?.published ? [entry("UI/Inventory/ItemActions/FindInContracts", () => findInContracts(typeID)),
        entry("UI/Inventory/ItemActions/FindPersonalAssets", () => findInPersonalAssets(assetSearchTextForType(word("UI/Inventory/AssetSearch/KeywordTypeExact"), typeName(typeID))))] : []),
      ...(category !== null && COMPARE_CATEGORIES.includes(category) ? [entry("UI/Compare/CompareButton", () => compareType(typeID))] : []),
    ]);
  }
  function browseMenu(event: MouseEvent, typeID: number): void {
    void typeMenu(event, typeID, [{ label: word("UI/Inventory/ItemActions/AddTypeToMarketQuickbar"), run: () => void addToQuickbar([typeID]).catch(() => {}) }]);
  }
  function entryMenu(event: MouseEvent, entry: QuickbarEntry): void {
    const typeID = Number(entry.label);
    void typeMenu(event, typeID, [
      { label: word(entry.extraText ? "UI/Market/Marketbase/EditAdditionalText" : "UI/Market/Marketbase/AddAdditionalText"), run: () => {
        naming = { caption: typeName(typeID), label: word("UI/Market/Marketbase/TypeInAdditionalText"), value: String(entry.extraText ?? ""), maxLength: 25, refuses: false,
          ok: (text) => changeQuickbar((bar) => setExtraText(bar, entry.id, text)) };
      } },
      { label: word("UI/Market/Remove"), run: () => changeQuickbar((bar) => removeType(bar, entry.parent, typeID)) },
    ]);
  }
  function folderMenu(event: MouseEvent, folder: QuickbarEntry): void {
    event.preventDefault();
    event.stopPropagation();
    const all = typesUnderFolder($quickbar, folder.id), inTicker = tickerFolderID === folder.id;
    const path = "/Carbon/UI/Controls/ScrollEntries/";
    menu.open(event.clientX, event.clientY, [
      { label: word(openFolders.has(folder.id) ? "UI/Common/Collapse" : "UI/Common/Expand"), run: () => flip(openFolders, folder.id) },
      { label: word(`${path}ChangeLabel`), run: () => {
        naming = { caption: word(`${path}TypeInNewName`), label: word(`${path}TypeInNewFolderName`), value: "", maxLength: null, refuses: true,
          ok: (text) => changeQuickbar((bar) => renameFolder(bar, folder.id, text)) };
      } },
      { path: `${path}DeleteFolder`, label: word(`${path}DeleteFolder`), run: () => {
        void flow.askClientDialogWith("ConfirmDeleteFolder", {}, "The folder and all in it go. Go on?")
          .then((yes) => { if (yes) changeQuickbar((bar) => deleteFolder(bar, folder.id)); }).catch(() => {});
      } },
      null,
      { label: word("UI/Market/NewFolder"), run: () => newFolder(folder.id) },
      ...(all.size ? [{ label: word("UI/Market/MarketQuote/BuyAll"), run: () => void flow.openMultiBuy(all).catch(() => {}) }] : []),
      { label: word(inTicker ? "UI/Market/TickerRemoveAsMarketTickerFolder" : "UI/Market/TickerSetAsMarketTickerFolder"), run: () => onTickerFolder(inTicker ? null : folder.id) },
    ]);
  }

  // --- Drag and drop -----------------------------------------------------------------------------------------------
  function overQuickbar(event: DragEvent): void {
    const data = event.dataTransfer;
    if (!data || !(carriesRackLink(data.types) || data.types.includes(ASSET_ITEM_DRAG_MIME) || data.types.includes(MARKET_ITEM_DRAG_MIME))) return;
    event.preventDefault();
    data.dropEffect = "copy";
  }
  function dropOnQuickbar(event: DragEvent, parent: number): void {
    const types = new Set([...decodeAssetItemDrag(event.dataTransfer?.getData(ASSET_ITEM_DRAG_MIME)).map((row) => row.typeID),
      ...decodeMarketItemDrag(event.dataTransfer?.getData(MARKET_ITEM_DRAG_MIME)).keys()]);
    const reference = rackLink(event.dataTransfer);
    if (reference) types.add(reference.typeID);
    if (!types.size) return;
    event.preventDefault();
    event.stopPropagation();
    void addToQuickbar([...types], parent).catch(() => {});
  }
  const icon = (name: string): string => `/client-res/ui/texture/eveicon/system_icons/${name}_16px.png`;
</script>

{#snippet typeRow(typeID: number, label: string, depth: number, dead: boolean, quantity: number, onmenu: (event: MouseEvent) => void)}
  {@const away = !dead && outOfRange(typeID)}
  <div class="type" class:faded={dead || away} class:selected={selected === typeID} style:--depth={depth}>
    <button type="button" aria-current={selected === typeID ? "true" : undefined} oncontextmenu={onmenu} onclick={() => { if (!dead) onSelect(typeID); }}
      title={dead ? word("UI/Market/Marketbase/NotAvailableOnMarket") : away ? word("UI/Market/Marketbase/NotAvailableInRange") : label}
      draggable="true" ondragstart={(event) => dragMarketType(event, typeID, quantity)}>{label}</button>
    <button type="button" class="info" title={word("UI/Commands/ShowInfo")} aria-label={word("UI/Commands/ShowInfo")} onclick={() => showInfo({ kind: "type", typeID })}></button>
  </div>
{/snippet}
{#snippet marketType(item: MarketTypeMatch, depth: number)}
  {@render typeRow(item.typeID, item.name, depth, false, 1, (event) => browseMenu(event, item.typeID))}
{/snippet}
{#snippet marketTypes(types: readonly MarketTypeMatch[], within: string, depth: number)}
  {#each withFolders(types, within) as row ("items" in row ? row.id : row.typeID)}
    {#if "items" in row}
      <button type="button" class="group" aria-expanded={open.has(row.id)} style:--depth={depth} onclick={() => flip(open, row.id)}><i></i><span>{row.name}</span></button>
      {#if open.has(row.id)}{#each row.items as item (item.typeID)}{@render marketType(item, depth + 1)}{/each}{/if}
    {:else}
      {@render marketType(row, depth)}
    {/if}
  {/each}
{/snippet}
{#snippet marketBranch(groupID: number, depth: number)}
  {@const branch = branches.get(groupID)}
  {#if branch}
    {#each visibleGroups(branch) as node (node.marketGroupID)}
      {@const isOpen = open.has(String(node.marketGroupID))}
      <button type="button" class="group" class:top={depth === 0} data-group={node.marketGroupID} aria-expanded={isOpen} style:--depth={depth} title={node.name} onclick={() => toggle(node)}>
        <i></i><img src={node.iconFile ? clientTexture(node.iconFile) : icon("folder")} alt="" /><span>{node.name}</span>
      </button>
      {#if isOpen}{@render marketBranch(node.marketGroupID, depth + 1)}{/if}
    {/each}
    {@render marketTypes(visibleTypes(branch), String(groupID), depth)}
  {/if}
{/snippet}
{#snippet quickbarFolder(parent: number, depth: number)}
  {@const entries = inFolder(parent)}
  {#each entries.folders as folder (folder.id)}
    <button type="button" class="group" aria-expanded={openFolders.has(folder.id)} style:--depth={depth} onclick={() => flip(openFolders, folder.id)}
      oncontextmenu={(event) => folderMenu(event, folder)} ondragover={overQuickbar} ondrop={(event) => dropOnQuickbar(event, folder.id)}>
      <i></i><img src={icon("folder")} alt="" /><span>{folder.label}</span>
    </button>
    {#if openFolders.has(folder.id)}{@render quickbarFolder(folder.id, depth + 1)}{/if}
  {/each}
  {#each entries.types as entry (entry.id)}
    {@render typeRow(entry.label, entryText(entry), depth, notSold(entry.label), quickbarQuantity(entry.extraText) ?? 1, (event) => entryMenu(event, entry))}
  {/each}
{/snippet}
{#snippet tool(name: string, label: string, run: (event: MouseEvent) => void, menuOf: boolean)}
  <button type="button" class="tool" disabled={importing} title={word(label)} aria-label={word(label)} aria-haspopup={menuOf ? "menu" : undefined} onclick={run}><img src={icon(name)} alt="" /></button>
{/snippet}

<nav class="client-tabs">
  <button type="button" class:active={tab === "browse"} aria-pressed={tab === "browse"} onclick={() => (tab = "browse")}>{word("UI/Market/Browse")}</button>
  <button type="button" class:active={tab === "quickbar"} aria-pressed={tab === "quickbar"} onclick={() => (tab = "quickbar")}>{word("UI/Market/QuickBar")}</button>
</nav>
<div class="tools">
  {#if tab === "browse"}
    <label class="search"><img src={icon("search")} alt="" /><input type="text" bind:value={search} placeholder={word("UI/Common/Search")} aria-label={word("UI/Common/Search")}
      oninput={() => searchSoon()} onkeydown={(event) => {
        if (event.key === "Enter") searchSoon(true);
        if (event.key === "Escape" && search) { event.stopPropagation(); search = ""; found = null; }
      }} /></label>
  {:else}
    {@render tool("add_folder", "Tooltips/Market/MarketQuickbarNewFolder", () => newFolder(0), false)}
    {@render tool("load", "UI/Market/Marketbase/ImportQuickbar", (event) => buttonMenu(event, [
      { label: word("UI/Market/Marketbase/ImportNewQuickbar"), run: () => void importFromClipboard(false) },
      { label: word("UI/Market/Marketbase/ImportQuickbarReplace"), run: () => void importFromClipboard(true) },
    ]), true)}
    {@render tool("export", "UI/Market/Marketbase/ExportQuickbar", (event) => buttonMenu(event, [
      { label: word("UI/Market/Marketbase/CopyQuickbarToClipboard"), run: () => void navigator.clipboard.writeText(quickbarText($quickbar, typeName)).catch(() => {}) },
    ]), true)}
    {@render tool("trashcan", "Tooltips/Market/MarketQuickbarReset", () => void emptyQuickbar().catch(() => {}), false)}
    <span class="filler"></span>
  {/if}
  <button type="button" class="tool small" title={word("UI/Common/Buttons/CollapseAll")} aria-label={word("UI/Common/Buttons/CollapseAll")}
    onclick={() => { if (tab === "quickbar") openFolders.clear(); else open.clear(); }}><img src="/client-res/ui/texture/classes/scroll/collapse.png" alt="" /></button>
  <button type="button" class="tool" data-ui-pointer={MARKET_POINTERS.browseSettings} disabled={tab === "browse" && found !== null}
    title={tab === "browse" && found !== null ? word("UI/Market/FiltersDontApply") : filterHint} aria-label={word("UI/Market/Marketbase/BrowseFilters")} aria-haspopup="menu" onclick={onFilters}><img src={icon("tune")} alt="" /></button>
</div>
{#if tab === "browse"}
  <div class="tree" bind:this={list}>
    {#if found}
      {#if found.length}{@render marketTypes(found, "search", 0)}{:else}<p>{word("UI/Market/NothingFoundWithSearch", { search: search.trim() })}</p>{/if}
    {:else}
      {@render marketBranch(0, 0)}
    {/if}
    {#if failed}<p role="alert">{failed}</p>{/if}
  </div>
{:else}
  <div class="tree" role="group" aria-label={word("UI/Market/QuickBar")} ondragover={overQuickbar} ondrop={(event) => dropOnQuickbar(event, 0)}>
    {#if $quickbar.entries.length}{@render quickbarFolder(0, 0)}{:else}<p>{word("UI/Common/NothingFound")}</p>{/if}
  </div>
{/if}
{#if naming}
  {@const held = naming}
  <NamePopup caption={held.caption} label={held.label} value={held.value} maxLength={held.maxLength} refusal={held.refuses ? word("UI/Common/PleaseTypeSomething") : null}
    okWord={word("UI/Common/Buttons/OK")} cancelWord={word("UI/Common/Buttons/Cancel")} onok={(text) => { naming = null; held.ok(text); }} oncancel={() => (naming = null)} />
{/if}

<style>
  .client-tabs { margin-right: 8px; }
  .tools { display: flex; align-items: center; flex: none; height: 24px; margin: 8px 8px 8px 0; }
  .search { display: flex; align-items: center; flex: 1; min-width: 0; height: 24px; margin: 0 8px 0 0; padding: 0 4px 0 8px; gap: 8px; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(0, 0, 0, 0.3); }
  .search:focus-within { border-color: var(--theme-focus-dark, #305665); }
  .search img { width: 16px; height: 16px; opacity: 0.6; }
  .search input { flex: 1; width: 0; min-width: 0; height: 22px; min-height: 0; padding: 0; border: 0; outline: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.9); font: inherit; font-size: 14px; letter-spacing: 0; }
  .search input::placeholder { color: rgba(255, 255, 255, 0.5); }
  .filler { flex: 1; }
  .tool { display: grid; place-items: center; flex: none; width: 24px; height: 24px; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; opacity: 0.75; cursor: pointer; }
  .tool:hover { opacity: 1; background: none; }
  .tool:disabled { opacity: 0.3; cursor: default; }
  .tool img { width: 16px; height: 16px; }
  .tool.small img { width: 12px; height: 12px; }
  .tree { flex: 1; min-height: 0; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  .tree > p { margin: 8px; color: rgba(255, 255, 255, 0.5); }
  .group, .type > button:first-child { border: 0; border-radius: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.75); font: inherit; font-size: 14px; letter-spacing: 0; text-align: left; text-transform: none; cursor: pointer; }
  .group { display: flex; align-items: center; width: 100%; height: 24px; min-height: 0; padding: 0 0 0 calc(8px + 16px * var(--depth)); }
  .group.top { background: rgba(255, 255, 255, 0.05); }
  .group:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
  .group i { flex: none; width: 0; height: 0; margin: 0 8px 0 4px; border: 4px solid transparent; border-right: 0; border-left: 5px solid rgba(255, 255, 255, 0.75); }
  .group[aria-expanded="true"] i { transform: rotate(90deg); }
  .group img { flex: none; width: 16px; height: 16px; margin-right: 4px; object-fit: contain; }
  .group span { overflow: hidden; white-space: nowrap; }
  .type { display: flex; align-items: center; height: 21px; }
  .type > button:first-child { flex: 1; min-width: 0; height: 21px; min-height: 0; padding: 0 4px 0 calc(8px + 16px * var(--depth)); overflow: hidden; white-space: nowrap; }
  .type:hover { background: rgba(255, 255, 255, 0.06); }
  .type.selected { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 30%, transparent); }
  .type.faded > button:first-child { opacity: 0.5; }
  .info, .info:hover { flex: none; width: 16px; height: 16px; min-width: 0; min-height: 0; margin-right: 4px; padding: 0; border: 0; background: url(/client-res/ui/texture/icons/38_16_208.png) center / 16px no-repeat; box-shadow: none; opacity: 0.75; cursor: pointer; }
  .info:hover { opacity: 1; }
</style>

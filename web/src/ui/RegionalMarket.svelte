<script lang="ts">
  // The play page's market window (marketbase.py RegionalMarket and MarketBase): the browse side at the left, 180 wide, a
  // divider that can be dragged, the details of a type or the cards of a group at the right, and the price ticker along the
  // foot. What is bought goes through the buy window (BuyItemWindow.svelte), which the page has on its own.
  import { onDestroy, onMount, untrack } from "svelte";
  import type { MarketBrowseIndex, MarketTypeLocation } from "../app/api.ts";
  import { isSessionLost, type AppFlow } from "../app/flow.ts";
  import { filteredMarketOrders, marketFiltersInUse } from "../bridge/marketFilters.ts";
  import { buyOrderInReach, formatIsk, type MarketGroupScope } from "../bridge/market.ts";
  import { linkScheme, parseShowInfoUrl } from "../bridge/showInfoLink.ts";
  import { LINK_DRAG_TYPE } from "../bridge/skillPlanLink.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { MARKET_POINTERS } from "../play/uiPointer.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import type { MarketOrderRow } from "../store/types.ts";
  import { openBuyWindow, openModifyWindow } from "./buyWindow.ts";
  import { findInContracts } from "./contractsSearch.ts";
  import { ASSET_ITEM_DRAG_MIME, MARKET_ITEM_DRAG_MIME, decodeAssetItemDrag, decodeMarketItemDrag } from "./dragDrop.ts";
  import MarketBrowseSide from "./MarketBrowseSide.svelte";
  import MarketDetailSettings from "./MarketDetailSettings.svelte";
  import { keptMarketFilters } from "./marketDetailSettings.ts";
  import { marketDetailsTarget } from "./marketDetails.ts";
  import MarketGroupsPage from "./MarketGroupsPage.svelte";
  import MarketOrderList from "./MarketOrderList.svelte";
  import MarketPlaceMenu from "./MarketPlaceMenu.svelte";
  import MarketPriceHistory from "./MarketPriceHistory.svelte";
  import MarketRequirements from "./MarketRequirements.svelte";
  import { keepMarketSetting, marketSetting, marketSettingsChanged } from "./marketSettings.ts";
  import MarketTicker from "./MarketTicker.svelte";
  import MarketTypeIcon from "./MarketTypeIcon.svelte";
  import { MARKET_WORDS, marketWord } from "./marketWords.ts";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, onOpenOrders, onToggleStore, onOpenIndustry, onBuyPlex, onShowSystem, onShowMapBrowser, onOpenStructureProfile }: {
    store: ClientStore; flow: AppFlow;
    onOpenOrders?: () => void;
    onToggleStore?: () => void;
    onOpenIndustry?: () => void;
    onBuyPlex?: () => void;
    onShowSystem?: (solarSystemID: number) => void;
    onShowMapBrowser?: (constellationID: number, focusSystemID?: number) => void;
    onOpenStructureProfile?: (structureID: number) => void;
  } = $props();

  /** PLEX has one market for all the stations (does_global_market_apply). */
  const PLEX = 44992;
  // svelte-ignore state_referenced_locally
  const market = store.market, station = store.station, flight = store.flight, identity = store.session, names = store.names, words = store.words, skills = store.skills, fitting = store.fitting;
  // svelte-ignore state_referenced_locally
  const ordersChanged = flow.ownMarketOrdersChanged, waypoints = flow.waypoints;
  // svelte-ignore state_referenced_locally
  flow.requestWords(Object.keys(MARKET_WORDS));
  const nameOf = (kind: NameKind, id: number): string => resolvedName($names.resolved, kind, id, "");
  const word = (label: string, args: Readonly<Record<string, JsonValue>> = {}): string => marketWord($words.templates, label, args, nameOf);
  const stationName = (stationID: number): string => resolvedName($names.resolved, "station", stationID, "");

  // --- Settings ----------------------------------------------------------------------------------------------------
  const accountID = $derived($identity.accountID);
  const changed = marketSettingsChanged;
  const setting = <Value extends string | number | boolean>(key: string, own: Value): Value => (void $changed, marketSetting(accountID, key, own));
  const keep = (key: string, value: string | number | boolean | null): void => keepMarketSetting(accountID, key, value);

  // --- Where the pilot is ------------------------------------------------------------------------------------------
  const here = $derived($flight.status ? $flight.status.solarSystemID : $station.online?.solarSystemID ?? null);
  const dockedAt = $derived($flight.status ? ($flight.status.docked ? $flight.status.structureID ?? $flight.status.stationID ?? null : null)
    : $station.online?.structureID ?? $station.online?.stationID ?? null);

  // --- What the browse side leaves out -----------------------------------------------------------------------------
  const SCOPES: Readonly<Record<MarketGroupScope, string>> = { station: "UI/Common/LocationTypes/Station", system: "UI/Common/LocationTypes/SolarSystem", region: "UI/Common/LocationTypes/Region" };
  const NEEDS = { showonlyskillsfor: "UI/Market/Marketbase/FilterBySkills", showhavecpuandpower: "UI/Market/Marketbase/FilterByCPUAndPowergrid", shownewskills: "UI/Market/Marketbase/FilterByUntrainedSkills" } as const;
  const scopeKey = $derived(dockedAt === null ? "marketRangeFilterSpace" : "marketRangeFilterStation");
  const scope = $derived.by((): MarketGroupScope => {
    const kept = setting(scopeKey, "region");
    return kept === "system" || (kept === "station" && dockedAt !== null) ? kept : "region";
  });
  const onlyAvailable = $derived(setting("showonlyavailable", true));
  const bySkills = $derived(setting("showonlyskillsfor", false)), byFitting = $derived(setting("showhavecpuandpower", false)), byUntrained = $derived(setting("shownewskills", false));

  let index = $state.raw<MarketBrowseIndex | null>(null);
  let asks = $state.raw<Awaited<ReturnType<AppFlow["marketGroupAsks"]>> | null>(null);
  let asksTurn = $state(0);
  $effect(() => {
    const wanted = scope;
    void asksTurn;
    if (here === null) return;
    void dockedAt;
    let current = true;
    void flow.marketGroupAsks(wanted).then((answer) => { if (current) asks = answer; }).catch(() => {});
    return () => { current = false; };
  });
  $effect(() => {
    if ((bySkills || byUntrained) && $skills.skills === null && !$skills.error) void flow.loadSkills().catch(() => {});
    if (byFitting && !untrack(() => $fitting.loaded)) void flow.loadFitting().catch(() => {});
  });
  const shown = $derived.by(() => {
    if (!index) return null;
    const parents = new Map(index.groups), trained = $skills.skills === null ? null : new Map($skills.skills.map((skill) => [skill.typeID, skill.level]));
    const cpu = $fitting.resources?.cpu, power = $fitting.resources?.powergrid;
    const types = new Set<number>(), branches = new Set<number>();
    for (const [typeID, groupID, skillbook, needs, load] of index.types) {
      if (onlyAvailable && asks && !asks.asks.has(typeID)) continue;
      if (byUntrained && skillbook && trained?.has(typeID)) continue;
      if (bySkills && trained && needs?.some(([id, level]) => (trained.get(id) ?? -1) < level)) continue;
      if (byFitting && load && ((cpu?.known && cpu.total <= load[0]) || (power?.known && power.total <= load[1]))) continue;
      types.add(typeID);
      for (let id = groupID; id && !branches.has(id); id = parents.get(id) ?? 0) branches.add(id);
    }
    return { types, branches };
  });
  const outOfRange = (typeID: number): boolean => asks !== null && !asks.asks.has(typeID);
  const filterHint = $derived.by(() => {
    const on = [...(onlyAvailable ? ["UI/Market/ShowOnlyAvailable"] : []), ...(bySkills ? [NEEDS.showonlyskillsfor] : []), ...(byFitting ? [NEEDS.showhavecpuandpower] : []), ...(byUntrained ? [NEEDS.shownewskills] : [])];
    return [word("UI/Market/Marketbase/BrowseFilters"), ...(on.length ? on : ["UI/Common/Show all"]).map((label) => word(label))].join("\n");
  });
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  function openFilters(event: MouseEvent): void {
    const button = event.currentTarget as HTMLButtonElement, box = button.getBoundingClientRect();
    const scopes: readonly MarketGroupScope[] = dockedAt === null ? ["system", "region"] : ["station", "system", "region"];
    menu.open(box.left, box.bottom, [
      { label: word("UI/Market/ShowOnlyAvailable"), checked: onlyAvailable, checkbox: true, run: () => keep("showonlyavailable", !onlyAvailable) },
      null,
      { label: word("UI/Market/RangeFilter"), caption: true },
      ...scopes.map((each) => ({ label: word(SCOPES[each]), checked: scope === each, run: () => keep(scopeKey, each) })),
      null,
      ...Object.entries(NEEDS).map(([key, label]) => ({ label: word(label), checked: setting(key, false), checkbox: true, run: () => keep(key, !marketSetting(accountID, key, false)) })),
      null,
      { label: word("UI/Browser/BrowserSettings/ResetCacheLocation"), run: () => { for (const key of ["showonlyavailable", scopeKey, ...Object.keys(NEEDS)]) keep(key, null); } },
    ], button);
  }

  // --- The type shown ----------------------------------------------------------------------------------------------
  let page = $state<"details" | "groups">("details");
  let detail = $state<"data" | "history">("data");
  let typeID = $state<number | null>(null);
  let groupID = $state<number | null>(null);
  let reading = $state(false);
  let failed = $state("");
  let reload = $state(false);
  let location = $state.raw<MarketTypeLocation | null>(null);
  let categoryID = $state<number | null>(null);
  let browse = $state<ReturnType<typeof MarketBrowseSide>>();
  let placeMenu = $state<ReturnType<typeof MarketPlaceMenu>>();
  let visited = $state.raw<readonly number[]>([]);
  let visitedAt = $state(-1);
  const global = $derived(typeID === PLEX);

  let turn = 0;
  async function read(wanted: number | null): Promise<void> {
    const mine = ++turn;
    reading = true;
    failed = "";
    reload = false;
    try {
      await flow.loadMarket(wanted);
    } catch (cause) {
      if (mine === turn) failed = isSessionLost(cause) ? "Your session ended. Pick your character again." : cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (mine === turn) reading = false;
    }
  }
  function select(wanted: number, remember = true): void {
    page = "details";
    if (remember && visited[visitedAt] !== wanted) {
      visited = [...visited.slice(0, visitedAt + 1), wanted];
      visitedAt = visited.length - 1;
    }
    typeID = wanted;
    flow.requestNames([{ kind: "type", id: wanted }]);
    void read(wanted);
  }
  function step(by: number): void {
    const next = visited[visitedAt + by];
    if (next === undefined) return;
    visitedAt += by;
    select(next, false);
  }
  $effect(() => {
    const wanted = typeID;
    location = null;
    categoryID = null;
    if (wanted === null) return;
    let current = true;
    void flow.loadMarketTypeLocation(wanted).then((answer) => { if (current) location = answer; }).catch(() => {});
    void flow.typeFacts([wanted]).then((facts) => { if (current) categoryID = facts?.get(wanted)?.categoryID ?? null; }).catch(() => {});
    return () => { current = false; };
  });
  async function showInBrowse(): Promise<void> {
    const found = location;
    if (!found) return;
    if (shown && !shown.types.has(found.item.typeID)) for (const key of ["showonlyavailable", ...Object.keys(NEEDS)]) keep(key, false);
    await browse?.reveal(found, true);
  }
  function showGroup(): void {
    const group = location?.groups.at(-1);
    if (!location || !group) return;
    groupID = group.marketGroupID;
    page = "groups";
    void browse?.reveal(location, false);
  }

  // The type whose market details were asked for from elsewhere, as the window opens and while it is open. The window opened
  // on nothing still reads its own pages: the orders of the pilot's and the broker's fee.
  const requests = marketDetailsTarget.requests;
  $effect(() => {
    void $requests;
    const wanted = marketDetailsTarget.take();
    untrack(() => {
      if (wanted) {
        select(wanted.typeID);
        if (wanted.buy) openBuyWindow(wanted.typeID, { quantity: wanted.quantity });
      } else if (typeID === null && !reading) void read(null);
    });
  });
  onMount(() => {
    void flow.loadMarketBrowseIndex().then((answer) => { index = answer; }).catch(() => {});
    return flow.watchMarketProgression();
  });

  // An own order changed: the lists read again, at most each five seconds, or a Reload button where the pilot turned that off.
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  // svelte-ignore state_referenced_locally
  let ordersSeen = $ordersChanged;
  let refreshedAt = 0;
  $effect(() => {
    if ($ordersChanged === ordersSeen) return;
    ordersSeen = $ordersChanged;
    untrack(() => {
      if (!setting("autorefresh", true)) { reload = typeID !== null; return; }
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { refreshedAt = Date.now(); asksTurn += 1; void read(typeID); }, Math.max(0, refreshedAt + 5000 - Date.now()));
    });
  });
  onDestroy(() => clearTimeout(refreshTimer));

  // --- The order lists ---------------------------------------------------------------------------------------------
  let settingsButton = $state<HTMLButtonElement | null>(null);
  let settingsOpen = $state(false);
  const sides = ["sell", "buy"] as const;
  let filtersOn = $state({ sell: true, buy: true });
  const ready = $derived($market.loaded && $market.typeID === typeID && !(reading && $market.typeID !== typeID));
  const filters = $derived((void $changed, keptMarketFilters(accountID)));
  const lists = $derived.by(() => {
    const list = (side: "sell" | "buy") => {
      const all = !ready || typeID === null ? [] : side === "sell" ? $market.sells : $market.buys;
      const used = marketFiltersInUse(filters, side);
      const orders = used && filtersOn[side] ? filteredMarketOrders(all, side, filters, (systemID) => flow.systemSecurity(systemID)) : all;
      const empty = typeID === null ? null : !ready ? word("UI/Market/Marketbase/FetchingOrders")
        : all.length ? word("UI/Market/Marketbase/NoOrdersMatched") : word("UI/Market/Orders/NoOrdersFound");
      return { used, orders, empty, hidden: all.length - orders.length };
    };
    return { sell: list("sell"), buy: list("buy") };
  });
  const ownOrders = $derived(setting("hilitemyorders", true) ? new Set($market.ownOrders.map((order) => order.orderID)) : new Set<string>());
  let route = $state.raw<ReadonlySet<number>>(new Set());
  $effect(() => {
    const places = $waypoints;
    if (!places.length) { route = new Set(); return; }
    let current = true;
    void flow.routeOfWaypoints().then((answer) => { if (current) route = new Set([...places, ...(answer?.markers ?? []).map((marker) => marker.solarSystemID)]); }).catch(() => {});
    return () => { current = false; };
  });
  const onRoute = (order: MarketOrderRow): boolean => route.has(order.solarSystemID) || route.has(order.stationID) || (dockedAt === null && order.solarSystemID === here);
  const inReach = (order: MarketOrderRow): boolean => order.side === "buy" && !global && buyOrderInReach(order, dockedAt, here);

  async function orderMenu(order: MarketOrderRow, event: MouseEvent): Promise<void> {
    const { clientX, clientY } = event;
    const shownType = typeID;
    if (shownType === null) return;
    const place = global ? null : await flow.marketOrderLocation(order.stationID, order.solarSystemID).catch(() => null);
    const actions = place ? placeMenu?.entries(place) ?? [] : [];
    const mine = $market.ownOrders.find((own) => own.orderID === order.orderID);
    const entry = (path: string, run: () => void): ContextEntry => ({ path, label: word(path), run });
    menu.open(clientX, clientY, [
      order.side === "sell" ? entry("UI/Market/Marketbase/BuyThis", () => openBuyWindow(shownType, { order, ignoreAdvanced: true }))
        : entry("UI/Market/Marketbase/CommandPlaceBuyOrder", () => openBuyWindow(shownType, { placeOrder: true })),
      null,
      { ...entry("UI/Commands/ShowInfo", () => showInfo({ kind: "type", typeID: shownType })), info: true },
      ...(actions.length ? [{ label: word("UI/Common/Location"), sub: actions }] : []),
      ...(mine ? [null, entry("UI/Market/Orders/ModifyOrder", () => openModifyWindow(mine)), entry("UI/Market/Orders/CancelOrder", () => {
        void flow.askClientDialogWith("CancelMarketOrder", {}, "Cancel this order?", true)
          .then((yes) => (yes ? flow.cancelMarketOrder(mine.orderID, mine.isCorp) : undefined))
          .catch((cause) => { failed = cause instanceof Error ? cause.message : String(cause); });
      })] : []),
    ]);
  }
  function placeBuyOrder(): void {
    if (typeID === null) {
      const text = word("UI/Market/Marketbase/NoTypeToBuy");
      flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text);
    } else openBuyWindow(typeID, { placeOrder: true });
  }
  async function exportOrders(): Promise<void> {
    if (typeID === null) return;
    const name = nameOf("type", typeID);
    try {
      const answer = await flow.exportMarketBook(typeID);
      const say = (text: string) => flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", text]] }, text);
      if (answer === null) { say(word("UI/Market/MarketWindow/ExportNoData")); return; }
      const time = new Date().toISOString().slice(0, 19).replaceAll("-", ".").replace("T", " ").replaceAll(":", "");
      const url = URL.createObjectURL(new Blob([answer.text], { type: "text/plain;charset=utf-8" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: `${`${answer.region}-${name}`.replace(/[\\/:*?"<>|]+/g, "_")}-${time}.txt` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : String(cause);
    }
  }
  function viewInIndustry(blueprintID: number, category: number): void {
    flow.requestIndustryBlueprintPreview(blueprintID, category !== 34);
    onOpenIndustry?.();
  }

  // --- Multibuy, which also takes what is dropped on it ------------------------------------------------------------
  function dropOnMultibuy(event: DragEvent): void {
    const data = event.dataTransfer;
    const wanted = new Map(decodeMarketItemDrag(data?.getData(MARKET_ITEM_DRAG_MIME)));
    if (!wanted.size) for (const row of decodeAssetItemDrag(data?.getData(ASSET_ITEM_DRAG_MIME))) wanted.set(row.typeID, 1);
    const links = data?.getData(LINK_DRAG_TYPE);
    if (!wanted.size && links) {
      try {
        const dropped: unknown = JSON.parse(links);
        for (const item of Array.isArray(dropped) ? dropped : [dropped]) {
          if (!item || typeof item !== "object" || !("url" in item) || typeof item.url !== "string" || linkScheme(item.url) !== "showinfo") continue;
          const linked = parseShowInfoUrl(item.url)?.typeID;
          if (linked && linked > 0) wanted.set(linked, 1);
        }
      } catch { /* not a link of ours */ }
    }
    if (!wanted.size) return;
    event.preventDefault();
    event.stopPropagation();
    if (wanted.delete(PLEX)) flow.sayDialog("CannotPutPlexInMarketMultiBuy", null, "PLEX cannot be added to Multibuy.");
    void flow.openMultiBuy(wanted).catch(() => {});
  }
  function overMultibuy(event: DragEvent): void {
    if (!event.dataTransfer?.types.some((type) => type === MARKET_ITEM_DRAG_MIME || type === ASSET_ITEM_DRAG_MIME || type === LINK_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  // --- The dividers ------------------------------------------------------------------------------------------------
  const LEAST_SIDE = 180, MOST_SIDE = 450, LEAST_LIST = 64;
  let sideWidth = $derived(Math.max(LEAST_SIDE, Math.min(MOST_SIDE, setting("marketLeftWidth", LEAST_SIDE))));
  let split = $derived(Math.max(0, Math.min(1, setting("detailScrollHeight", 0.5))));
  let dataBox = $state<HTMLElement | null>(null);
  function dragDivider(event: PointerEvent, move: (event: PointerEvent) => void, done: () => void): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const divider = event.currentTarget as HTMLElement;
    divider.setPointerCapture(event.pointerId);
    const end = () => {
      divider.removeEventListener("pointermove", move);
      divider.removeEventListener("pointerup", end);
      divider.removeEventListener("pointercancel", end);
      done();
    };
    divider.addEventListener("pointermove", move);
    divider.addEventListener("pointerup", end);
    divider.addEventListener("pointercancel", end);
  }
  function dragSide(event: PointerEvent): void {
    const start = event.clientX - sideWidth;
    dragDivider(event, (next) => { sideWidth = Math.max(LEAST_SIDE, Math.min(MOST_SIDE, next.clientX - start)); }, () => keep("marketLeftWidth", sideWidth));
  }
  function dragLists(event: PointerEvent): void {
    const box = dataBox?.getBoundingClientRect();
    if (!box) return;
    const room = box.height - 16;
    dragDivider(event, (next) => { split = Math.max(LEAST_LIST, Math.min(room - LEAST_LIST, next.clientY - box.top - 8)) / room; }, () => keep("detailScrollHeight", split));
  }

  const tickerFolder = $derived.by(() => { const kept = setting("quickbar_marketTickerFolderID", 0); return kept > 0 ? kept : null; });
  const keepTickerFolder = (folderID: number | null): void => keep("quickbar_marketTickerFolderID", folderID);
</script>

{#snippet iconButton(name: string, label: string, disabled: boolean, run: () => void, direction: "back" | "forward")}
  <button type="button" class="icon" data-window-history={direction} {disabled} title={label} aria-label={label} onclick={run}><img src={`/client-res/ui/texture/eveicon/system_icons/${name}_16px.png`} alt="" /></button>
{/snippet}

<div class="regional-market">
  <div class="sides">
    <div class="browse" style:width={`${sideWidth + 16}px`}>
      <MarketBrowseSide bind:this={browse} {store} {flow} {word} selected={typeID} {shown} {outOfRange} {filterHint} tickerFolderID={tickerFolder}
        onSelect={select} onGroup={(group) => { groupID = group.id; page = "groups"; }} onFilters={openFilters} onTickerFolder={keepTickerFolder}
        onIndustry={onOpenIndustry ? viewInIndustry : undefined} />
    </div>
    <div class="splitter upright" role="separator" aria-orientation="vertical" onpointerdown={dragSide}></div>
    <div class="content">
      <div class="top">
        <nav class="client-tabs">
          <button type="button" class:active={page === "details"} aria-pressed={page === "details"} data-ui-pointer={MARKET_POINTERS.details} title={word("Tooltips/Market/MarketDetailsTab")} onclick={() => (page = "details")}>{word("UI/Common/Details")}</button>
          <button type="button" class:active={page === "groups"} aria-pressed={page === "groups"} title={word("Tooltips/Market/MarketGroupsTab")} onclick={() => (page = "groups")}>{word("UI/Common/Groups")}</button>
        </nav>
        <div class="windows client-buttons">
          {#if onToggleStore}<button type="button" class="client-btn compact ghost" title={word("Tooltips/Neocom/Vgs_description")} onclick={onToggleStore}>{word("UI/VirtualGoodsStore/VgsName")}</button>{/if}
          {#if onOpenOrders}<button type="button" class="client-btn compact ghost" onclick={onOpenOrders}>{word("Tooltips/StationServices/MarketOrders")}</button>{/if}
          <button type="button" class="client-btn compact ghost cut-blr" title={word("UI/Market/Multibuy_description")} onclick={() => void flow.openMultiBuy(new Map()).catch(() => {})}
            ondragover={overMultibuy} ondrop={dropOnMultibuy}>{word("UI/Market/Multibuy")}</button>
        </div>
      </div>

      {#if page === "groups"}
        <MarketGroupsPage {store} {flow} {word} {groupID} shown={shown?.types ?? null} {asks} {scope} {onlyAvailable} onSelect={select} onIndustry={onOpenIndustry ? viewInIndustry : undefined} {onBuyPlex} />
      {:else}
        <header>
          {#if typeID !== null}
            {@const name = nameOf("type", typeID)}
            <MarketTypeIcon {flow} {typeID} {name} size="lg" />
            <div class="named">
              {#if location}<button type="button" class="trace" onclick={showGroup}>{location.groups.map((group) => `${group.name} / `).join("")}</button>{/if}
              <h2>{name}
                <button type="button" class="info" title={word("UI/Commands/ShowInfo")} aria-label={word("UI/Commands/ShowInfo")} onclick={() => { if (typeID !== null) showInfo({ kind: "type", typeID }); }}></button>
                {#if location}<button type="button" class="find" title={word("UI/Market/Marketbase/FindInBrowseTab")} aria-label={word("UI/Market/Marketbase/FindInBrowseTab")} data-ui-pointer={MARKET_POINTERS.findInBrowse} onclick={() => void showInBrowse()}></button>{/if}
              </h2>
              {#if categoryID !== null}<MarketRequirements {store} {flow} {typeID} {categoryID} {word} />{/if}
              {#if global && onBuyPlex}<button type="button" class="client-btn compact primary" onclick={onBuyPlex}>{word("UI/VirtualGoodsStore/Buttons/BuyPlex")}</button>{/if}
            </div>
          {:else}<h2 class="none">{word("UI/Market/Marketbase/NoTypeSelected")}</h2>{/if}
          <div class="actions">
            {#if reload}<button type="button" class="client-btn compact ghost" onclick={() => void read(typeID)}>{word("UI/Market/Marketbase/Reload")}</button>{/if}
            {@render iconButton("navigate_back", word("UI/Control/EveWindow/Previous"), visitedAt <= 0, () => step(-1), "back")}
            {@render iconButton("navigate_forward", word("UI/Control/EveWindow/Next"), visitedAt >= visited.length - 1, () => step(1), "forward")}
            <button type="button" class="icon" bind:this={settingsButton} aria-haspopup="dialog" aria-expanded={settingsOpen} title={word("UI/Market/Marketbase/DetailFilters")} aria-label={word("UI/Market/Marketbase/DetailFilters")}
              onclick={() => (settingsOpen = !settingsOpen)}><img src="/client-res/ui/texture/eveicon/system_icons/tune_16px.png" alt="" /></button>
            {#if settingsOpen && settingsButton}<MarketDetailSettings {accountID} {word} anchor={settingsButton} onClose={() => (settingsOpen = false)} />{/if}
          </div>
        </header>
        <nav class="client-tabs">
          <button type="button" class:active={detail === "data"} aria-pressed={detail === "data"} data-ui-pointer={MARKET_POINTERS.data} title={word("Tooltips/Market/MarketDetailsData")} onclick={() => (detail = "data")}>{word("UI/Market/MarketData")}</button>
          <button type="button" class:active={detail === "history"} aria-pressed={detail === "history"} data-ui-pointer={MARKET_POINTERS.history} title={word("Tooltips/Market/MarketDetailsHistory")} onclick={() => (detail = "history")}>{word("UI/Market/Marketbase/PriceHistory")}</button>
        </nav>
        {#if failed || (ready && $market.bookError)}<p class="failed" role="alert">{failed || $market.bookError}</p>{/if}
        {#if detail === "history"}
          {#if ready && typeID !== null}<MarketPriceHistory rows={$market.priceHistory} {word} isk={(value) => formatIsk(value === null ? null : String(value))} {accountID} />{/if}
        {:else}
          <div class="data" bind:this={dataBox} style:grid-template-rows={`minmax(${LEAST_LIST}px, ${split}fr) 16px minmax(${LEAST_LIST}px, ${1 - split}fr)`}>
            {#each sides as side (side)}
              {@const list = lists[side]}
              {#if side === "buy"}<div class="splitter level" role="separator" aria-orientation="horizontal" onpointerdown={dragLists}></div>{/if}
              <MarketOrderList {side} orders={list.orders} empty={list.empty} hiddenOrders={list.hidden} filtersUsed={list.used && typeID !== null} filtersOn={filtersOn[side]} {dockedAt} {global} {word} {stationName}
                isOwn={(order) => ownOrders.has(order.orderID)} {inReach} {onRoute} onToggleFilters={() => (filtersOn[side] = !filtersOn[side])}
                onMenu={(order, event) => void orderMenu(order, event)} onOpen={(order) => { if (side === "sell" && typeID !== null) openBuyWindow(typeID, { order, ignoreAdvanced: true }); }} />
            {/each}
          </div>
          <footer class="client-buttons">
            <button type="button" class="client-btn primary" onclick={placeBuyOrder}><img src="/client-res/ui/texture/eveicon/category_icons/isk_16px.png" alt="" />{word("UI/Market/Marketbase/CommandPlaceBuyOrder")}</button>
            <button type="button" class="client-btn ghost" onclick={() => findInContracts(typeID)}>{word("UI/Inventory/ItemActions/FindInContracts")}</button>
            <button type="button" class="client-btn ghost" title={word("Tooltips/Market/MarketDetailsExportFile")} onclick={() => void exportOrders()}>{word("UI/Market/Marketbase/ExportToFile")}</button>
          </footer>
        {/if}
      {/if}
    </div>
  </div>
  {#if setting("market_ticker_enabled", true)}
    <MarketTicker {store} {flow} {word} folderID={tickerFolder} onSelect={select} onReset={() => keepTickerFolder(null)} />
  {/if}
</div>
<MarketPlaceMenu bind:this={placeMenu} {store} {flow} {onShowSystem} {onShowMapBrowser} {onOpenStructureProfile} />

<style>
  .regional-market { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 14px; line-height: 18px; color: rgba(255, 255, 255, 0.75); }
  .sides { display: flex; flex: 1; min-height: 0; }
  .browse { display: flex; flex-direction: column; flex: none; box-sizing: border-box; min-height: 0; padding-left: 16px; background: rgba(255, 255, 255, 0.04); }
  .content { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; padding: 0 16px 8px 0; }
  .splitter.upright { flex: none; width: 8px; margin-right: 8px; cursor: ew-resize; touch-action: none; }
  .splitter.level { display: flex; align-items: center; height: 16px; cursor: ns-resize; touch-action: none; }
  .splitter.level::after { content: ""; flex: 1; height: 1px; background: rgba(255, 255, 255, 0.1); }
  .splitter.upright:hover { background: linear-gradient(to right, transparent 3px, rgba(255, 255, 255, 0.2) 3px 4px, transparent 4px); }
  .top { display: flex; align-items: flex-end; flex: none; }
  .regional-market :global(.client-tabs) { width: fit-content; }
  .windows { display: flex; gap: 4px; margin: 0 0 4px auto; }
  .windows .client-btn.compact { min-width: 106px; }
  header { display: flex; align-items: flex-start; flex: none; gap: 8px; min-height: 64px; margin: 8px 0; }
  header > :global(.type-icon), header > :global(.type-icon img) { flex: none; width: 64px; height: 64px; }
  .named { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; }
  .trace { min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.5); font: inherit; letter-spacing: 0; text-align: left; text-transform: none; white-space: pre-wrap; cursor: pointer; }
  .trace:hover { color: #fff; background: none; }
  h2 { display: flex; align-items: center; gap: 8px; margin: 0; font: 20px / 24px "EVE Sans Neue Condensed", var(--font); letter-spacing: 0; text-transform: none; color: rgba(255, 255, 255, 0.9); }
  h2.none { margin-left: 72px; }
  h2 button { flex: none; width: 16px; height: 16px; min-width: 0; min-height: 0; padding: 0; border: 0; box-shadow: none; opacity: 0.75; cursor: pointer; }
  h2 button:hover { opacity: 1; }
  .info, .info:hover { background: url(/client-res/ui/texture/icons/38_16_208.png) center / 16px no-repeat; }
  .find, .find:hover { background: url(/client-res/ui/texture/classes/mapview/focusicon.png) center / 16px no-repeat; }
  .actions { display: flex; align-items: center; margin-left: auto; }
  .icon { display: grid; place-items: center; width: 24px; height: 24px; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; opacity: 0.75; cursor: pointer; }
  .icon:hover { opacity: 1; background: none; }
  .icon:disabled { opacity: 0.25; cursor: default; }
  .icon img { width: 16px; height: 16px; }
  .data { display: grid; flex: 1; min-height: 0; margin-top: 8px; }
  footer { display: flex; justify-content: flex-end; flex: none; gap: 8px; padding-top: 16px; }
  footer .client-btn { display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 142px; }
  footer img { width: 16px; height: 16px; }
  .failed { margin: 8px 0 0; color: #ff5050; }
</style>

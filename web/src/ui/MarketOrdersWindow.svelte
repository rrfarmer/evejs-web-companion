<script lang="ts">
  // The Market Orders window (marketOrdersWnd.py): the pilot's open orders (personalMarketOrders.py), the corporation's
  // (corpMarketOrders.py) or the finished ones (marketHistory.py), each as a Selling list above a Buying list with a name
  // filter. The pilot's page ends with what is left of the orders, the fees and the reaches. The tabs are in the header.
  import { onDestroy } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import type { MarketOwnOrderRow } from "../store/types.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import { RANGE_REGION, RANGE_SOLAR_SYSTEM, RANGE_STATION, averageOrderBrokerRate, formatIsk, marketSkillLimits } from "../bridge/market.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { openModifyWindow } from "./buyWindow.ts";
  import { dragMarketType, showMarketDetails } from "./marketDetails.ts";
  import { marketOrdersPage } from "./marketOrderPages.ts";
  import { keepMarketSetting, marketSetting, marketSettingsChanged } from "./marketSettings.ts";
  import { MARKET_WORDS, marketWord } from "./marketWords.ts";
  import MarketPlaceMenu from "./MarketPlaceMenu.svelte";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, onShowSystem, onShowMapBrowser, onOpenStructureProfile }: {
    store: ClientStore; flow: AppFlow;
    onShowSystem?: (systemID: number) => void;
    onShowMapBrowser?: (systemID: number) => void;
    onOpenStructureProfile?: (structureID: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words, names = store.names, market = store.market, station = store.station, identity = store.session, skills = store.skills;
  // svelte-ignore state_referenced_locally
  const ownChanged = flow.ownMarketOrdersChanged, corporationChanged = flow.corporationMarketChanged;
  const page = marketOrdersPage, settingsChanged = marketSettingsChanged;
  // svelte-ignore state_referenced_locally
  flow.requestWords(Object.keys(MARKET_WORDS));
  const nameOf = (kind: NameKind, id: number): string => resolvedName($names.resolved, kind, id, "");
  const word = (label: string, args: Readonly<Record<string, JsonValue>> = {}): string => marketWord($words.templates, label, args, nameOf);
  const accountID = $derived($identity.accountID);
  const limits = $derived(marketSkillLimits(new Map(($skills.skills ?? []).map((skill) => [skill.typeID, skill.level])),
    $market.salesTaxBase, { solarSystemID: $station.online?.solarSystemID, warFactionID: $station.online?.warFactionID }));

  let ready = $state(false);
  let failed = $state("");
  let corporate = $state.raw<readonly MarketOwnOrderRow[]>([]);
  let divisions = $state.raw<Readonly<Record<string, string | null>>>({});
  $effect(() => { if ($skills.skills === null) void flow.loadSkills().catch(() => {}); });
  // Read as a page is chosen and as the server says the orders changed.
  $effect(() => {
    const ofCorporation = $page === "corporation";
    void (ofCorporation ? $corporationChanged : $ownChanged);
    let current = true;
    failed = "";
    ready = false;
    void (ofCorporation ? flow.readCorporationMarketOrders().then((rows) => { if (current) corporate = rows; }) : flow.loadMarketOrders())
      .catch((cause) => { if (current) failed = cause instanceof Error ? cause.message : String(cause); })
      .finally(() => { if (current) ready = true; });
    if (ofCorporation) void flow.corporationWalletDivisionNames().then((found) => { if (current) divisions = found; }).catch(() => {});
    return () => { current = false; };
  });

  type Side = "sell" | "buy";
  type Column = "owner" | "status" | "updated" | "type" | "qty" | "remaining" | "price" | "station" | "region" | "range" | "minvol" | "expires" | "issuer" | "division";
  const COLUMNS: Readonly<Record<Column, { label: string; number?: boolean }>> = {
    owner: { label: "" }, status: { label: "UI/Generic/Status" }, updated: { label: "UI/Common/Updated" }, type: { label: "UI/Common/Type" },
    qty: { label: "UI/Common/Quantity", number: true }, remaining: { label: "UI/Market/MarketQuote/RemainingQuantity" },
    price: { label: "UI/Market/MarketQuote/headerPrice", number: true }, station: { label: "UI/Common/Station" }, region: { label: "UI/Common/LocationTypes/Region" },
    range: { label: "UI/Common/Range" }, minvol: { label: "UI/Market/MarketQuote/HeaderMinVolumn", number: true }, expires: { label: "UI/Market/Marketbase/ExpiresIn" },
    issuer: { label: "UI/Market/MarketQuote/headerIssuedBy" }, division: { label: "UI/Market/MarketQuote/headerWalletDivision" },
  };
  const history = $derived($market.orderHistory.filter((order) => order.durationDays >= 1));
  const withCorporation = $derived(history.some((order) => order.isCorp));
  let owner = $state<"all" | "personal" | "corporation">("all");
  // svelte-ignore state_referenced_locally
  owner = marketSetting(accountID, "marketOrderHistory", "all");
  function columnsOf(side: Side): readonly Column[] {
    if ($page === "history") return [...(withCorporation && owner === "all" ? ["owner" as const] : []), "status", "updated", "type", "remaining", "price", "station", "region"];
    return ["type", "qty", "price", "station", "region", ...(side === "buy" ? ["range", "minvol"] as const : []), "expires", ...($page === "corporation" ? ["issuer", "division"] as const : [])];
  }
  const rows = $derived($page === "corporation" ? corporate.filter((order) => order.state === "open") : $page === "orders" ? $market.ownOrders.filter((order) => order.state === "open")
    : history.filter((order) => !withCorporation || owner === "all" || order.isCorp === (owner === "corporation")));
  $effect(() => {
    const regions = [...new Set(rows.map((order) => order.regionID ?? 0))].filter((id) => id > 0);
    if (regions.length) flow.requestNames(regions.map((id) => ({ kind: "region" as const, id })));
  });
  $effect(() => {
    const pilots = [...new Set(rows.map((order) => order.issuerID ?? 0))].filter((id) => id > 0);
    if (pilots.length) flow.requestNames(pilots.map((id) => ({ kind: "character" as const, id })));
  });

  let filters = $state<Record<Side, string>>({ sell: "", buy: "" });
  let sorts = $state<Record<Side, { column: Column; up: boolean }>>({ sell: { column: "type", up: true }, buy: { column: "type", up: true } });
  let scrolled = $state<Record<Side, number>>({ sell: 0, buy: 0 });
  let chosen = $state<string | null>(null);
  const ends = (order: MarketOwnOrderRow): number => (order.issuedAt === null ? 0 : Number(order.issuedAt / 10000n - 11644473600000n) + order.durationDays * 86_400_000);
  /** When a finished order ended: the server's own date, or for an order that ran out, its last day. */
  const updated = (order: MarketOwnOrderRow): number | null => (order.changedAt != null ? Number(order.changedAt / 10000n - 11644473600000n) : order.state === "expired" ? ends(order) : null);
  function value(order: MarketOwnOrderRow, column: Column): number | string {
    switch (column) {
      case "qty": case "remaining": return order.volumeRemaining;
      case "price": return Number(order.price);
      case "range": return order.range === RANGE_STATION ? 0 : order.range === RANGE_SOLAR_SYSTEM ? 0.5 : order.range;
      case "minvol": return Math.min(order.volumeRemaining, order.minimumVolume);
      case "expires": return ends(order);
      case "updated": return updated(order) ?? -1;
      default: return text(order, column).toLowerCase();
    }
  }
  function left(order: MarketOwnOrderRow): string {
    const seconds = Math.floor((ends(order) - Date.now()) / 1000);
    if (!(seconds >= 0)) return word("UI/Market/MarketQuote/Expired");
    const parts: readonly (readonly [number, string])[] = [[Math.floor(seconds / 86400), "d"], [Math.floor(seconds / 3600) % 24, "h"], [Math.floor(seconds / 60) % 60, "m"], [seconds % 60, "s"]];
    return parts.filter(([count, unit]) => count > 0 || unit === "s").map(([count, unit]) => `${count}${unit}`).join(" ");
  }
  function status(order: MarketOwnOrderRow): { readonly label: string; readonly kind: "good" | "bad" | "" } {
    if (order.state === "cancelled") return { label: "UI/Market/Orders/StatusCancelled", kind: "" };
    if (order.state === "filled") return { label: "UI/Market/Orders/StatusCompleted", kind: "good" };
    return order.state === "expired" ? { label: "UI/Market/Orders/StatusExpired", kind: "bad" } : { label: "UI/Generic/Unknown", kind: "" };
  }
  function text(order: MarketOwnOrderRow, column: Column): string {
    switch (column) {
      case "owner": return word(order.isCorp ? "UI/Market/Orders/CorporationOrderShort" : "UI/Market/Orders/PersonalOrderShort");
      case "status": return word(status(order).label);
      case "updated": { const at = updated(order); return at === null ? "-" : new Date(at).toISOString().slice(0, 16).replaceAll("-", ".").replace("T", " "); }
      case "type": return nameOf("type", order.typeID);
      case "qty": return `${order.volumeRemaining.toLocaleString("en-US")}/${order.volumeEntered.toLocaleString("en-US")}`;
      case "remaining": return `${order.volumeRemaining} / ${order.volumeEntered}`;
      case "price": return formatIsk(order.price);
      case "station": return nameOf("station", order.stationID);
      case "region": return nameOf("region", order.regionID ?? 0);
      case "range": return order.range === RANGE_STATION ? word("UI/Common/LocationTypes/Station") : order.range === RANGE_SOLAR_SYSTEM ? word("UI/Common/LocationTypes/SolarSystem")
        : order.range === RANGE_REGION ? word("UI/Common/LocationTypes/Region") : word("UI/Market/MarketQuote/NumberOfJumps", { num: order.range });
      case "minvol": return Math.min(order.volumeRemaining, order.minimumVolume).toLocaleString("en-US");
      case "expires": return left(order);
      case "issuer": return nameOf("character", order.issuerID ?? 0);
      case "division": {
        const key = order.walletDivision ?? 0;
        return divisions[String(key - 999)] ?? (key === 1000 ? word("UI/Corporations/Common/CorporateDivisionMasterWallet") : "");
      }
    }
  }
  const shown = (side: Side): readonly MarketOwnOrderRow[] => {
    const wanted = filters[side].trim().toLowerCase(), { column, up } = sorts[side];
    return rows.filter((order) => order.side === side && (!wanted || nameOf("type", order.typeID).toLowerCase().includes(wanted))).sort((a, b) => {
      const x = value(a, column), y = value(b, column);
      const difference = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
      return up ? difference : -difference;
    });
  };

  // personalMarketOrders.UpdateOrderTotals and UpdateCounter
  const whole = (amount: number): string => `${Math.round(amount).toLocaleString("en-US")} ISK`;
  const totals = $derived.by(() => {
    let escrow = 0, expenses = 0, income = 0;
    for (const order of rows) {
      const worth = Number(order.price) * order.volumeRemaining;
      if (order.side === "buy") { expenses += worth; escrow += Number(order.escrow); } else income += worth;
    }
    return word("UI/Market/Orders/OrdersRemaining", { remaining: limits.maxOrders - rows.length, maxCount: limits.maxOrders, escrow: whole(escrow), totalLeft: whole(expenses - escrow),
      feeLimit: { type: "float", value: Math.round(averageOrderBrokerRate(rows, $market.structureID, $market.brokersFeeRate) * 10000) / 100 },
      accLimit: { type: "float", value: Math.round(limits.salesTax * 10000) / 100 },
      income: whole(income), expenses: whole(expenses) });
  });
  const reach = (limit: number): string => limit === RANGE_STATION ? word("UI/Market/Orders/LimitedToStations") : limit === RANGE_SOLAR_SYSTEM ? word("UI/Market/Orders/LimitedToSystem")
    : limit === RANGE_REGION ? word("UI/Market/Orders/LimitedToRegions") : word("UI/Market/Orders/LimitedToJumps", { jumps: limit });
  const ranges = $derived([limits.ask, limits.bid, limits.modify, limits.visibility].every((limit) => limit === RANGE_STATION) ? word("UI/Market/Orders/OrderRangesWithoutRemote")
    : word("UI/Market/Orders/OrderRanges", { askLimit: reach(limits.ask), bidLimit: reach(limits.bid), modLimit: reach(limits.modify), visLimit: reach(limits.visibility) }));

  // OrderEntry.GetMenu
  let placeMenu = $state<ReturnType<typeof MarketPlaceMenu>>();
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  async function rowMenu(order: MarketOwnOrderRow, event: MouseEvent): Promise<void> {
    event.preventDefault();
    chosen = order.orderID;
    const { clientX, clientY } = event;
    const place = await flow.marketOrderLocation(order.stationID, order.solarSystemID).catch(() => null);
    const actions = place ? placeMenu?.entries(place) ?? [] : [];
    const entry = (path: string, run: () => void): ContextEntry => ({ path, label: word(path), run });
    const mine = $page !== "history" && (!order.isCorp || order.issuerID === $station.online?.characterID);
    menu.open(clientX, clientY, [
      ...(mine ? [entry("UI/Market/Orders/CancelOrder", () => void cancel(order)), entry("UI/Market/Orders/ModifyOrder", () => openModifyWindow(order)), null] : []),
      { ...entry("UI/Commands/ShowInfo", () => showInfo({ kind: "type", typeID: order.typeID })), info: true },
      entry("UI/Inventory/ItemActions/ViewTypesMarketDetails", () => showMarketDetails(order.typeID)),
      ...(actions.length ? [null, { label: word("UI/Common/Location"), sub: actions }] : []),
    ]);
  }
  async function cancel(order: MarketOwnOrderRow): Promise<void> {
    try {
      if (await flow.askClientDialogWith("CancelMarketOrder", {}, "Cancel this order?", true)) await flow.cancelMarketOrder(order.orderID, order.isCorp);
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : String(cause);
    }
  }

  // DragResizeCont: a quarter to three quarters, kept for the orders and the history apart
  const splitKey = $derived($page === "history" ? "marketOrderHistorySplit" : "marketOrdersSplit");
  let dragged = $state<number | null>(null);
  const split = $derived(dragged ?? (void $settingsChanged, marketSetting(accountID, splitKey, 0.5)));
  let lists = $state<HTMLElement>();
  function drag(event: PointerEvent): void {
    const handle = event.currentTarget as HTMLElement, box = lists!.getBoundingClientRect();
    handle.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent) => { dragged = Math.max(0.25, Math.min(0.75, (moved.clientY - box.top) / box.height)); };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      if (dragged !== null) keepMarketSetting(accountID, splitKey, dragged);
      dragged = null;
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop, { once: true });
    handle.addEventListener("pointercancel", stop, { once: true });
  }
</script>

<div class="orders">
  {#if failed}<p class="failed" role="alert">{failed}</p>{/if}
  {#if $page === "history" && withCorporation}
    <select class="client-combo" bind:value={owner} onchange={() => keepMarketSetting(accountID, "marketOrderHistory", owner)} aria-label={word("UI/Market/Orders/AllOrders")}>
      <option value="all">{word("UI/Market/Orders/AllOrders")}</option>
      <option value="personal">{word("UI/Market/Orders/PersonalOrders")}</option>
      <option value="corporation" title={word("UI/Market/Orders/CorpHistoryHint")}>{word("UI/Market/Orders/CorporationOrders")}</option>
    </select>
  {/if}
  <div class="lists" bind:this={lists} style:grid-template-rows={`minmax(0, ${split}fr) 16px minmax(0, ${1 - split}fr)`}>
    {#each ["sell", "buy"] as const as side (side)}
      {@const found = shown(side)}
      {@const columns = columnsOf(side)}
      {#if side === "buy"}<div class="splitter" role="separator" aria-orientation="horizontal" onpointerdown={drag}></div>{/if}
      <div class="list">
        <header>
          <h3>{word(side === "sell" ? "UI/Market/Orders/Selling" : "UI/Market/Orders/Buying")}</h3>
          <input type="text" placeholder={word("UI/Market/Orders/FilterTypes")} aria-label={word("UI/Market/Orders/FilterTypes")} bind:value={filters[side]} />
        </header>
        {#if found.length}
          <div class="rows" onscroll={(event) => (scrolled[side] = event.currentTarget.scrollTop)}>
            <table>
              <thead><tr>
                {#each columns as column (column)}
                  <th class:number={COLUMNS[column].number} aria-sort={sorts[side].column === column ? (sorts[side].up ? "ascending" : "descending") : undefined}>
                    <button type="button" onclick={() => (sorts[side] = { column, up: sorts[side].column === column ? !sorts[side].up : true })}>{COLUMNS[column].label && word(COLUMNS[column].label)}{#if sorts[side].column === column}<i class:down={!sorts[side].up}></i>{/if}</button>
                  </th>
                {/each}
              </tr></thead>
              <tbody style:clip-path={`inset(${scrolled[side]}px 0 0 0)`}>
                {#each found as order (order.orderID)}
                  <tr class:chosen={chosen === order.orderID} draggable="true" ondragstart={(event) => dragMarketType(event, order.typeID)} onclick={() => (chosen = order.orderID)}
                    ondblclick={() => showMarketDetails(order.typeID)} oncontextmenu={(event) => void rowMenu(order, event)}>
                    {#each columns as column (column)}
                      <td class:number={COLUMNS[column].number} class:price={column === "price" && $page !== "history"}
                        class:good={column === "status" && status(order).kind === "good"} class:bad={column === "status" && status(order).kind === "bad"}>{text(order, column)}</td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else if ready || rows.length}
          <p class="none">{word(filters[side].trim() && $page !== "history" && rows.some((order) => order.side === side) ? "UI/Market/Marketbase/NoOrdersMatched" : "UI/Market/Orders/NoOrdersFound")}</p>
        {/if}
      </div>
    {/each}
  </div>
  {#if $page === "orders"}<footer><p>{totals}</p><p>{ranges}</p></footer>{/if}
</div>
<MarketPlaceMenu bind:this={placeMenu} {store} {flow} {onShowSystem} {onShowMapBrowser} {onOpenStructureProfile} />

<style>
  .orders { box-sizing: border-box; display: flex; flex-direction: column; height: 100%; padding: 16px 8px 0; min-height: 0; font-size: 14px; line-height: 18px; color: rgba(255, 255, 255, 0.75); }
  .lists { display: grid; flex: 1; min-height: 0; }
  .list { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  header { display: flex; align-items: center; justify-content: space-between; flex: none; height: 32px; }
  h3 { margin: 0; font: 18px / 24px "EVE Sans Neue Condensed", var(--font); letter-spacing: 0; text-transform: none; color: rgba(255, 255, 255, 0.9); }
  header input { box-sizing: border-box; width: 150px; height: 32px; min-height: 0; padding: 0 8px 0 30px; font-size: 14px;
    background: rgba(0, 0, 0, 0.25) url(/client-res/ui/texture/eveicon/system_icons/search_16px.png) 8px center / 16px no-repeat; }
  .splitter { display: flex; align-items: center; cursor: ns-resize; touch-action: none; }
  .splitter::after { content: ""; flex: 1; height: 1px; background: rgba(255, 255, 255, 0.1); }
  .rows { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  table { width: 100%; border-collapse: separate; border-spacing: 0 1px; font-size: 14px; line-height: 21px; }
  th { position: sticky; top: 0; z-index: 1; padding: 0; border: 0; background: none; text-align: left; font-weight: 400; }
  th button { display: flex; align-items: center; gap: 12px; width: 100%; height: 22px; min-height: 0; padding: 0 8px; border: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.5); font: inherit; font-size: 13px; letter-spacing: 0; text-transform: none; white-space: nowrap; cursor: pointer; }
  th button:hover { color: rgba(255, 255, 255, 0.9); background: none; }
  th i { border: 4px solid transparent; border-top: 0; border-bottom: 5px solid rgba(255, 255, 255, 0.75); }
  th i.down { transform: rotate(180deg); }
  td { height: 21px; padding: 0 8px; border: 0; white-space: nowrap; color: rgba(255, 255, 255, 0.75); }
  td.number { text-align: right; font-variant-numeric: tabular-nums; }
  td.price { color: #fff; }
  td.good { color: #008000; }
  td.bad { color: #f00; }
  th:last-child, td:last-child { width: 100%; }
  tbody tr:hover { background: rgba(255, 255, 255, 0.06); }
  tbody tr.chosen { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 30%, transparent); }
  .none { margin: auto; font: 20px / 24px "EVE Sans Neue Condensed", var(--font); color: rgba(255, 255, 255, 0.5); text-align: center; }
  .failed { margin: 0 0 8px; color: #ff5050; }
  select.client-combo { flex: none; width: 200px; margin-bottom: 8px; }
  footer { display: flex; gap: 8px; flex: none; padding: 8px 0 4px; font-size: 13px; line-height: 17px; }
  footer p { margin: 0; white-space: pre; }
</style>

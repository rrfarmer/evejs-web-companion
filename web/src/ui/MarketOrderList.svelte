<script lang="ts">
  // One of MarketData's two lists (marketbase.MarketData and quote.py's columns): Sellers (Jumps, Quantity, Price, Location,
  // Expires in, the cheapest first) or Buyers (with Range and Min Volume, the highest first). A heading clicked sorts by it.
  // An order of the pilot's own, a buy order the pilot can sell to from here and an order on the pilot's route are marked.
  import type { MarketOrderRow } from "../store/types.ts";
  import { comparePrice, formatIsk } from "../bridge/market.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import { MARKET_POINTERS } from "../play/uiPointer.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { side, orders, empty, hiddenOrders, filtersUsed, filtersOn, dockedAt, global, word, stationName, isOwn, inReach, onRoute, onToggleFilters, onMenu, onOpen }: {
    side: "sell" | "buy";
    orders: readonly MarketOrderRow[];
    /** What is said where there is no order; null where no type is chosen, so that the list has no columns. */
    empty: string | null;
    hiddenOrders: number;
    filtersUsed: boolean;
    filtersOn: boolean;
    dockedAt: number | null;
    /** PLEX: one market for all the stations, so no places. */
    global: boolean;
    word: (label: string, args?: Readonly<Record<string, JsonValue>>) => string;
    stationName: (stationID: number) => string;
    isOwn: (order: MarketOrderRow) => boolean;
    inReach: (order: MarketOrderRow) => boolean;
    onRoute: (order: MarketOrderRow) => boolean;
    onToggleFilters: () => void;
    onMenu: (order: MarketOrderRow, event: MouseEvent) => void;
    onOpen: (order: MarketOrderRow) => void;
  } = $props();

  type Column = "jumps" | "qty" | "price" | "location" | "range" | "minvol" | "expires";
  const COLUMNS: Readonly<Record<Column, { label: string; number?: boolean }>> = {
    jumps: { label: "UI/Market/Marketbase/Jumps" }, qty: { label: "UI/Common/Quantity", number: true }, price: { label: "UI/Market/Marketbase/Price", number: true },
    location: { label: "UI/Common/Location" }, range: { label: "UI/Common/Range" }, minvol: { label: "UI/Market/MarketQuote/HeaderMinVolumn", number: true },
    expires: { label: "UI/Market/Marketbase/ExpiresIn" },
  };
  const ORDER: Readonly<Record<"sell" | "buy", readonly Column[]>> = {
    sell: ["jumps", "qty", "price", "location", "expires"],
    buy: ["jumps", "qty", "price", "location", "range", "minvol", "expires"],
  };
  const columns = $derived(ORDER[side].filter((column) => !global || !["jumps", "location", "range"].includes(column)));
  const pointers = $derived<Partial<Record<Column | "list", string>>>(side === "sell" ? MARKET_POINTERS.sellers : MARKET_POINTERS.buyers);
  // svelte-ignore state_referenced_locally
  let sort = $state<{ column: Column; up: boolean }>({ column: "price", up: side === "sell" });
  let chosen = $state<string | null>(null);

  function value(order: MarketOrderRow, column: Column): number | string {
    switch (column) {
      case "jumps": return order.jumps === 0 && order.stationID === dockedAt ? -1 : order.jumps;
      case "qty": return order.volumeRemaining;
      case "price": return order.price;
      case "location": return stationName(order.stationID).toLowerCase();
      case "range": return order.range === -1 ? 0 : order.range === 0 ? 0.5 : order.range;
      case "minvol": return Math.min(order.volumeRemaining, order.minimumVolume);
      case "expires": return order.issuedAt === null ? 0 : Number(order.issuedAt) + order.durationDays * 864_000_000_000;
    }
  }
  const sorted = $derived([...orders].sort((a, b) => {
    if (sort.column === "price") {
      const price = comparePrice(a.price, b.price);
      if (price) return sort.up ? price : -price;
      // MarketQuote.GetOrders gives both sides a secondary, ascending distance sort.
      const distance = Number(value(a, "jumps")) - Number(value(b, "jumps"));
      if (distance || a.issuedAt == null || b.issuedAt == null) return distance;
      return a.issuedAt < b.issuedAt ? -1 : a.issuedAt > b.issuedAt ? 1 : 0;
    }
    const x = value(a, sort.column), y = value(b, sort.column);
    const difference = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
    return sort.up ? difference : -difference;
  }));
  function expires(order: MarketOrderRow): string {
    if (order.issuedAt === null) return "-";
    const left = Number(order.issuedAt / 10000n - 11644473600000n) + order.durationDays * 86_400_000 - Date.now();
    if (!(left >= 0)) return word("UI/Market/MarketQuote/Expired");
    const seconds = Math.floor(left / 1000);
    const parts: readonly (readonly [number, string])[] = [[Math.floor(seconds / 86400), "d"], [Math.floor(seconds / 3600) % 24, "h"],
      [Math.floor(seconds / 60) % 60, "m"], [seconds % 60, "s"]];
    return parts.filter(([count, unit]) => count > 0 || unit === "s").map(([count, unit]) => `${count}${unit}`).join(" ");
  }
  function text(order: MarketOrderRow, column: Column): string {
    switch (column) {
      case "jumps": return order.jumps === 0 ? word(order.stationID === dockedAt ? "UI/Common/LocationTypes/Station" : "UI/Common/LocationTypes/System")
        : order.jumps === 1_000_000 ? word("UI/Common/LocationTypes/Unreachable") : String(order.jumps);
      case "qty": return order.volumeRemaining.toLocaleString("en-US");
      case "price": return formatIsk(order.price);
      case "location": return stationName(order.stationID);
      case "range": return order.range === -1 ? word("UI/Common/LocationTypes/Station") : order.range === 0 ? word("UI/Common/LocationTypes/SolarSystem")
        : order.range === 32767 ? word("UI/Common/LocationTypes/Region") : word("UI/Market/MarketQuote/NumberOfJumps", { num: order.range });
      case "minvol": return Math.min(order.volumeRemaining, order.minimumVolume).toLocaleString("en-US");
      case "expires": return expires(order);
    }
  }
  const marked = $derived(orders.some((order) => isOwn(order) || inReach(order) || onRoute(order)));
  function mark(order: MarketOrderRow): { icon: string; hint: string } | null {
    if (isOwn(order)) return { icon: "person", hint: "UI/Market/Marketbase/YourOrderHint" };
    if (inReach(order)) return { icon: "checkmark", hint: "UI/Market/Marketbase/CanSellToOrderHint" };
    return onRoute(order) ? { icon: "location", hint: "UI/Market/Marketbase/InRouteHint" } : null;
  }
  /** How far the rows went under the heading row, which has no fill: they are cut off there. */
  let scrolled = $state(0);
</script>

<div class="order-list" data-ui-pointer={pointers.list}>
  <header>
    <h3>{word(side === "sell" ? "UI/Market/Marketbase/Sellers" : "UI/Market/Marketbase/Buyers")}</h3>
    {#if filtersUsed}
      <button type="button" class="filters" onclick={onToggleFilters}>
        <span>{#if filtersOn}{word("UI/Market/Marketbase/AdditionalEntriesFound", { foundCounter: hiddenOrders })}<br />{word("UI/Market/Marketbase/TurnFiltersOff")}{:else}{word("UI/Market/Marketbase/TurnFiltersOn")}{/if}</span>
        <img src={clientTexture(`res:/UI/Texture/Icons/38_16_${filtersOn ? 205 : 204}.png`)} alt="" />
      </button>
    {/if}
  </header>
  {#if empty !== null}<div class="scroll" onscroll={(event) => (scrolled = event.currentTarget.scrollTop)}>
    <table>
      <thead><tr>
        {#each columns as column (column)}
          <th class:number={COLUMNS[column].number} data-ui-pointer={pointers[column]} aria-sort={sort.column === column ? (sort.up ? "ascending" : "descending") : undefined}>
            <button type="button" onclick={() => (sort = { column, up: sort.column === column ? !sort.up : true })}>{word(COLUMNS[column].label)}{#if sort.column === column}<i class:down={!sort.up}></i>{/if}</button>
          </th>
        {/each}
      </tr></thead>
      <tbody style:clip-path={`inset(${scrolled}px 0 0 0)`}>
        {#each sorted as order (order.orderID)}
          {@const sign = mark(order)}
          <tr class:own={isOwn(order)} class:reach={!isOwn(order) && inReach(order)} class:route={onRoute(order)} class:chosen={chosen === order.orderID}
            title={sign ? word(sign.hint) : undefined} onclick={() => (chosen = order.orderID)} ondblclick={() => onOpen(order)}
            oncontextmenu={(event) => { event.preventDefault(); chosen = order.orderID; onMenu(order, event); }}>
            {#each columns as column, at (column)}
              <td class:number={COLUMNS[column].number} class:price={column === "price"} class:marked={at === 0 && marked}
                class:place={column === "location"} title={column === "location" ? stationName(order.stationID) : undefined}>
                {#if at === 0 && sign}<img src={`/client-res/ui/texture/eveicon/system_icons/${sign.icon}_16px.png`} alt="" />{/if}{text(order, column)}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    {#if !orders.length}<p>{empty}</p>{/if}
  </div>{/if}
</div>

<style>
  .order-list { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; }
  header { display: flex; align-items: center; flex: none; min-height: 32px; }
  h3 { margin: 0; font: 20px / 24px "EVE Sans Neue Condensed", var(--font); letter-spacing: 0; text-transform: none; color: rgba(255, 255, 255, 0.9); }
  .filters { display: flex; align-items: center; gap: 8px; margin-left: auto; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.75); font: inherit; font-size: 12px; line-height: 14px; letter-spacing: 0; text-align: right; text-transform: none; cursor: pointer; }
  .filters:hover { color: #fff; }
  .filters img { width: 16px; height: 16px; }
  .scroll { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  table { width: 100%; border-collapse: separate; border-spacing: 0 1px; font-size: 14px; line-height: 21px; }
  th { position: sticky; top: 0; z-index: 1; padding: 0; border: 0; background: none; text-align: left; font-weight: 400; }
  th button { display: flex; align-items: center; gap: 12px; width: 100%; height: 22px; min-height: 0; padding: 0 8px; border: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.5); font: inherit; font-size: 13px; letter-spacing: 0; text-transform: none; white-space: nowrap; cursor: pointer; }
  th button:hover { color: rgba(255, 255, 255, 0.9); background: none; }
  th i { border: 4px solid transparent; border-top: 0; border-bottom: 5px solid rgba(255, 255, 255, 0.75); }
  th i.down { transform: rotate(180deg); }
  td { position: relative; height: 21px; padding: 0 8px; border: 0; white-space: nowrap; color: rgba(255, 255, 255, 0.75); }
  td.number { text-align: right; font-variant-numeric: tabular-nums; }
  td.price { color: #fff; font-weight: 700; }
  td.marked { padding-left: 20px; }
  td img { position: absolute; left: 2px; top: 3px; width: 16px; height: 16px; }
  td.place { width: 100%; min-width: 120px; max-width: 0; overflow: hidden; text-overflow: ellipsis; }
  tbody tr:hover { background: rgba(255, 255, 255, 0.06); }
  tbody tr.own { background: rgba(33, 120, 170, 0.3); }
  tbody tr.reach { background: rgba(120, 200, 60, 0.3); }
  tbody tr.reach td img { filter: sepia(1) saturate(6) hue-rotate(50deg); }
  tbody tr.route td { color: #ffe566; }
  tbody tr.chosen { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 30%, transparent); }
  p { margin: 8px; font-size: 16px; color: rgba(255, 255, 255, 0.5); }
</style>

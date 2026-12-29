<script lang="ts">
  // The Sell Items window (sellMulti.py SellItems, its rows sellItemEntry.py): open while flow.assetSaleAsked has a sale.
  // The stacks to sell, each with its quantity, its ask price, its total and how far the price is from the average; then
  // how long the orders last, the fees and what is left after them.
  import { onDestroy, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import { canReadCorporationOrders, estimateBrokerFee, formatIsk, marketSkillLimits, sellableAtOnce } from "../bridge/market.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { locationKind } from "../bridge/clientWords.ts";
  import DesktopWindow from "./DesktopWindow.svelte";
  import { ASSET_ITEM_DRAG_MIME, decodeAssetItemDrag } from "./dragDrop.ts";
  import { showMarketDetails } from "./marketDetails.ts";
  import MarketNumberField from "./MarketNumberField.svelte";
  import { keepMarketSetting, marketSetting } from "./marketSettings.ts";
  import { MARKET_WORDS, marketWord } from "./marketWords.ts";
  import { readSalePrices, saleLines } from "./salePrices.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import type { WindowRect } from "./windowResize.ts";
  import WindowMenuButton from "./WindowMenuButton.svelte";

  let { store, flow, focused, z, desktop, place, onFocus, onPlaced, onMinimize }: {
    store: ClientStore; flow: AppFlow;
    focused: boolean;
    z: number;
    desktop: () => { readonly w: number; readonly h: number };
    /** Where the window was last left; null before it was. */
    place: () => { readonly x: number; readonly y: number; readonly w?: number; readonly h?: number } | null;
    onFocus: () => void;
    onPlaced: (place: WindowRect) => void;
    onMinimize: () => void;
  } = $props();

  const WIDTH = 520, HEIGHT = 390;
  const ID = "SellItemsWindow", Q = "UI/Market/MarketQuote/";
  /** security/common/const.py MARKET_SECURITY_TAX_RATE, for an order in a system of security 0.95 and up. */
  const SAFETY_TAX = 0.05;
  /** marketutil/const.py marketSccCommissionPercentage, for an order in a player's structure. */
  const SURCHARGE = 0.005;
  // svelte-ignore state_referenced_locally
  const sale = flow.assetSaleAsked;
  // svelte-ignore state_referenced_locally
  const words = store.words, names = store.names, market = store.market, station = store.station, identity = store.session, skills = store.skills;
  // svelte-ignore state_referenced_locally
  flow.requestWords(Object.keys(MARKET_WORDS));
  const nameOf = (kind: NameKind, id: number): string => resolvedName($names.resolved, kind, id, "");
  const word = (label: string, args: Readonly<Record<string, JsonValue>> = {}): string => marketWord($words.templates, label, args, nameOf);
  const accountID = $derived($identity.accountID);
  const limits = $derived(marketSkillLimits(new Map(($skills.skills ?? []).map((skill) => [skill.typeID, skill.level])),
    $market.salesTaxBase, { stationID: $sale?.stationID, solarSystemID: $sale?.solarSystemID, warFactionID: $station.online?.warFactionID }));

  let frame = $state<WindowRect>({ x: 0, y: 0, w: WIDTH, h: HEIGHT });
  let minimized = $state(false);
  let drafts = $state<Record<number, { quantity: number; price: number }>>({});
  let averages = $state<Record<number, number | null>>({});
  let duration = $state(0);
  let useCorp = $state(false);
  let corpAccount = $state("");
  let notice = $state("");
  let asking = $state(false);
  let over = $state(false);

  let shown = false;
  let servedN = -1;
  $effect(() => {
    const asked = $sale;
    untrack(() => {
      if (!asked) { shown = false; drafts = {}; notice = ""; return; }
      if (!shown) {
        const room = desktop(), kept = place();
        const w = Math.max(WIDTH, kept?.w ?? WIDTH), h = Math.max(HEIGHT, kept?.h ?? HEIGHT);
        frame = { w, h, x: Math.max(0, Math.min(kept?.x ?? (room.w - w) / 2, room.w - w)), y: Math.max(0, Math.min(kept?.y ?? (room.h - h) / 2, room.h - 40)) };
        duration = marketSetting(accountID, "multiSellDuration", 0);
        useCorp = marketSetting(accountID, "sellUseCorp", false);
        shown = true;
        void flow.loadMarketOrders().catch(() => {});
        if ($skills.skills === null) void flow.loadSkills().catch(() => {});
        if (canReadCorporationOrders($station.online?.corpRole)) void flow.corpAccountName().then((name) => { corpAccount = name; }).catch(() => {});
      }
      if (asked.n !== servedN) { servedN = asked.n; minimized = false; onFocus(); }
      for (const row of asked.rows) {
        drafts[row.itemID] ??= { quantity: row.units, price: row.bid === null ? 0 : Number(row.bid) };
        if (averages[row.typeID] !== undefined) { priceFromAverage(row.typeID); continue; }
        averages[row.typeID] = null;
        void flow.marketAveragePrice(row.typeID).then((average) => { averages[row.typeID] = average; priceFromAverage(row.typeID); }).catch(() => {});
      }
    });
  });
  /** marketsvc.GetBestPrice: the best bid in reach, else the average. */
  function priceFromAverage(typeID: number): void {
    const average = averages[typeID];
    if (average == null) return;
    for (const row of sale.get()?.rows ?? []) {
      const draft = drafts[row.itemID];
      if (row.typeID === typeID && draft && draft.price === 0) draft.price = Math.round(average * 100) / 100;
    }
  }
  const atOnce = $derived(duration === 0);
  function durationChosen(): void {
    keepMarketSetting(accountID, "multiSellDuration", duration);
    if (duration !== 0) return;
    for (const row of $sale?.rows ?? []) {
      const draft = drafts[row.itemID];
      if (draft) draft.price = row.bid === null ? averages[row.typeID] ?? draft.price : Number(row.bid);
    }
  }

  // sellItemEntry: what a row sells, and what it comes to
  const lines = $derived(($sale?.rows ?? []).toReversed().flatMap((row) => {
    const draft = drafts[row.itemID];
    if (!draft) return [];
    const { quantity, price } = draft;
    const sells = !atOnce ? quantity : row.bids ? sellableAtOnce(row.bids, price, quantity) : row.bid !== null && Number(row.bid) >= price ? quantity : 0;
    const average = averages[row.typeID] ?? null;
    return [{ row, quantity, price, sells, total: sells * price, shown: (sells || quantity) * price, delta: average === null || average <= 0 ? null : (price - average) / average }];
  }));
  const security = $derived($sale?.solarSystemID == null ? null : flow.systemSecurity($sale.solarSystemID));
  const rate = $derived($sale?.plexVault ? $sale.plexVault.feeRate ?? limits.brokerFee
    : $sale && ($market.structureID ?? $market.stationID) === $sale.stationID && $market.brokersFeeRate !== null ? $market.brokersFeeRate : limits.brokerFee);
  const worth = $derived(lines.reduce((sum, line) => sum + line.total, 0));
  const fee = $derived(atOnce ? 0 : lines.reduce((sum, line) => sum + Number(estimateBrokerFee(line.price, line.quantity, rate).amount), 0));
  const salesTax = $derived(worth * limits.salesTax);
  const safetyTax = $derived(!atOnce && security !== null && security >= 0.95 ? Math.round(worth * SAFETY_TAX * 100) / 100 : 0);
  const inStructure = $derived($sale != null && locationKind($sale.stationID) !== "station");
  const surcharge = $derived(atOnce || !inStructure ? 0 : worth * SURCHARGE);
  const left = $derived(worth - fee - surcharge - salesTax - safetyTax);
  const share = (amount: number): number => (worth > 0 ? Math.round(amount / worth * 10000) / 100 : 0);
  const isk = (amount: number): string => formatIsk((Object.is(amount, -0) ? 0 : amount).toFixed(2));
  const percent = (delta: number): string => `${(delta * 100).toLocaleString("en-US", { maximumFractionDigits: Math.abs(delta) < 1 ? 1 : 0, minimumFractionDigits: Math.abs(delta) < 1 ? 1 : 0 })}%`;
  /** A rate as Python writes a float: "8.0", "3.37". */
  const oneOrTwo = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));
  const open = $derived($market.ownOrders.filter((order) => order.state === "open").length);
  const single = $derived(lines.length === 1);
  const caption = $derived(!$sale?.rows.length ? word("UI/Inventory/ItemActions/MultiSell")
    : `${word("UI/Inventory/ItemActions/MultiSell")} (${$sale.rows.length})${$sale.plexVault ? "" : ` - ${nameOf(locationKind($sale.stationID), $sale.stationID)}`}`);
  const DURATIONS: readonly (readonly [number, string])[] = [[0, `${Q}Immediate`], [1, "UI/Common/DateWords/Day"], [3, `${Q}ThreeDays`], [7, "UI/Common/DateWords/Week"],
    [14, `${Q}TwoWeeks`], [30, "UI/Common/DateWords/Month"], [90, `${Q}ThreeMonths`]];
  $effect(() => { if ($sale) flow.requestNames([{ kind: locationKind($sale.stationID), id: $sale.stationID }]); });

  const hint = (line: (typeof lines)[number]): string => {
    const average = averages[line.row.typeID] ?? null;
    return [`${word(`${Q}AskPrice`)}: ${isk(line.price)}`, ...(average === null ? [] : [`${word(`${Q}RegionalAdverage`)} ${line.delta === null ? "" : percent(line.delta)}: ${isk(average)}`]),
      `${word(`${Q}BestRegional`)}: ${line.row.bid === null ? `${word("UI/Contracts/ContractEntry/NoBids")}\n${word(`${Q}ImmediateWillFail`)}` : isk(Number(line.row.bid))}`].join("\n");
  };
  const close = (): void => { if ($sale && !$sale.busy) void flow.answerAssetSale($sale.n, null); };

  /** SellItems._PerformTrade */
  async function sell(): Promise<void> {
    const asked = $sale;
    if (!asked || asked.busy || asking) return;
    const orders = lines.filter((line) => line.sells > 0 && line.price > 0);
    if (!orders.length) return;
    asking = true;
    try {
      const units = orders.reduce((sum, line) => sum + line.sells, 0);
      if (!await flow.askClientDialogWith("ConfirmSellingItems", { noOfItems: units }, `Sell ${units.toLocaleString("en-US")} items?`, true)) return;
      const low = orders.filter((line) => line.delta !== null && line.delta < -0.5);
      if (low.length) {
        const question = [word(`${Q}MultiSellTypesBelowAverage`), ...low.map((line) => `- ${nameOf("type", line.row.typeID)} (${Math.round(line.delta! * 100)}%)`), "", word(`${Q}MultiBuyAboveAverageConfirmation`)];
        if (!await flow.askClientDialogWith("CustomQuestion", { header: word("UI/Generic/Warning"), question: question.join("<br>") }, question.join("\n"))) return;
      }
      await flow.answerAssetSale(asked.n, { rows: orders.map((line) => ({ itemID: line.row.itemID, price: line.price, quantity: line.sells })), durationDays: duration, useCorp: useCorp && corpAccount !== "" && !asked.plexVault });
    } finally {
      asking = false;
    }
  }

  // The two buttons over the rows: prices read from the clipboard, and the rows copied to it.
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  function below(event: MouseEvent): [number, number] {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return [box.left, box.bottom];
  }
  async function readPrices(decimalMark: "." | ","): Promise<void> {
    const text = await navigator.clipboard.readText().catch(() => "");
    const types = new Map(($sale?.rows ?? []).map((row) => [nameOf("type", row.typeID).toLowerCase(), row.typeID]));
    const { prices, failed } = readSalePrices(text, decimalMark, (name) => types.get(name.toLowerCase()) ?? null);
    let changed = 0;
    for (const row of $sale?.rows ?? []) {
      const price = prices.get(row.typeID), draft = drafts[row.itemID];
      if (price !== undefined && draft) { draft.price = price; changed += 1; }
    }
    notice = changed ? word(`${Q}UpdatedPriceForItems`, { numItems: changed }) : word(`${Q}UpdatedNoPriceForItems`);
    if (failed.length) {
      const info = [word("UI/SkillQueue/CouldNotReadLines"), ...failed];
      flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", info.join("<br>")]] }, info.join("\n"));
    }
  }
  const importMenu = (event: MouseEvent) => menu.open(...below(event), [
    { label: `${word(`${Q}ImportPricesFromClipboard`)} (${word(`${Q}DecimalPoint`)})`, run: () => void readPrices(".") },
    { label: `${word(`${Q}ImportPricesFromClipboard`)} (${word(`${Q}DecimalComma`)})`, run: () => void readPrices(",") },
  ]);
  const exportMenu = (event: MouseEvent) => menu.open(...below(event), [{ label: word(`${Q}CopyItemsToClipboard`), run: () => {
    void navigator.clipboard.writeText(saleLines(lines.toReversed().map((line) => ({ typeID: line.row.typeID, name: nameOf("type", line.row.typeID), quantity: line.quantity, price: line.price })))).catch(() => {});
  } }]);

  function drop(event: DragEvent): void {
    over = false;
    const items = decodeAssetItemDrag(event.dataTransfer?.getData(ASSET_ITEM_DRAG_MIME));
    if (!items.length) return;
    event.preventDefault();
    event.stopPropagation();
    void flow.openAssetSale(items).catch((cause) => { notice = cause instanceof Error ? cause.message : String(cause); });
  }
</script>

{#if $sale}
  <DesktopWindow win={{ id: ID, ...frame, z, minimized }} title={caption} icon="/client-res/ui/texture/windowicons/market.png" {focused} minWidth={WIDTH} minHeight={HEIGHT}
    {onFocus} onClose={close} onToggleMinimize={() => { minimized = true; onMinimize(); }}
    onMove={(x, y) => (frame = { ...frame, x, y })} onResize={(w, h) => (frame = { ...frame, w, h })} onResizeRect={(next) => (frame = next)} onGeometryCommit={() => onPlaced(frame)}>
    {#snippet headerActions()}<WindowMenuButton id={ID} {store} {flow} offers={{ lock: true, light: true, collapse: false }} />{/snippet}
    <form class="sale" onsubmit={(event) => { event.preventDefault(); void sell(); }} ondrop={drop}
      ondragover={(event) => { if (event.dataTransfer?.types.includes(ASSET_ITEM_DRAG_MIME)) { event.preventDefault(); over = true; } }} ondragleave={() => (over = false)}>
      <header>
        <button type="button" class="import" title={word(`${Q}ImportPrices`)} aria-label={word(`${Q}ImportPrices`)} aria-haspopup="menu" onclick={importMenu}></button>
        <span class:over>{word("UI/Market/Marketbase/DropItemsToAdd")}</span>
        <button type="button" class="export" title={word(`${Q}ExportItems`)} aria-label={word(`${Q}ExportItems`)} aria-haspopup="menu" onclick={exportMenu}></button>
      </header>
      {#if $sale.error || notice}<p class:failed={$sale.error} role="status">{$sale.error ?? notice}</p>{/if}
      <ul class:single>
        {#each lines as line (line.row.itemID)}
          {@const draft = drafts[line.row.itemID]!}
          {@const name = nameOf("type", line.row.typeID)}
          <li class:fails={atOnce && line.sells === 0}>
            <button type="button" class="item" title={word("UI/Commands/ShowInfo")} onclick={() => showInfo({ kind: "type", typeID: line.row.typeID })}>
              <TypeIcon typeID={line.row.typeID} {name} size="sm" /><b>{name}</b></button>
            <button type="button" class="remove" title={word("UI/Generic/RemoveItem")} aria-label={word("UI/Generic/RemoveItem")} disabled={$sale.busy} onclick={() => { flow.removeAssetSaleRow($sale.n, line.row.itemID); delete drafts[line.row.itemID]; }}></button>
            {#if atOnce && line.sells > 0 && line.sells < line.quantity}<img class="warning" src="/client-res/ui/texture/icons/44_32_7.png" alt="" title={word(`${Q}QtyPriceWarning`, { estimatedSellNum: line.sells, tryingToSellNum: line.quantity })} />{/if}
            <span class="fields">
              <span class="quantity" class:short={atOnce && line.sells > 0 && line.sells < line.quantity}><MarketNumberField bind:value={draft.quantity} min={1} max={line.row.units} compact width={single ? 98 : 68} disabled={$sale.busy} label={word("UI/Common/Quantity")} /></span>
              <MarketNumberField bind:value={draft.price} min={0.01} decimals={2} compact width={98} disabled={$sale.busy} label={word(`${Q}AskPrice`)} />
            </span>
            <span class="sums">
              <span class:struck={line.shown !== line.total} title={word(`${Q}AskTotal`)}>{isk(line.shown)}</span>
              {#if line.delta !== null}
                <button type="button" class="delta" class:above={line.delta > 0} class:below={line.delta < 0} title={hint(line)} onclick={() => showMarketDetails(line.row.typeID)}>
                  {line.delta === 0 ? "" : percent(line.delta)}<img src={`/client-res/ui/texture/classes/multisell/${line.delta > 0 ? "up" : line.delta < 0 ? "down" : "equal"}.png`} alt="" /></button>
              {/if}
            </span>
          </li>
        {/each}
      </ul>
      <div class="totals">
        <div>
          <select class="client-combo" bind:value={duration} onchange={durationChosen} disabled={$sale.busy} aria-label={word(`${Q}Duration`)}>{#each DURATIONS as [days, label] (days)}<option value={days}>{word(label)}</option>{/each}</select>
          {#if corpAccount && !$sale.plexVault}
            <label><input type="checkbox" bind:checked={useCorp} onchange={() => keepMarketSetting(accountID, "sellUseCorp", useCorp)} />{word(`${Q}UseCorpAccount`, { accountName: corpAccount })}</label>
          {/if}
          <small>{word(`${Q}OpenOrdersRemaining`, { orders: String(limits.maxOrders - open), maxOrders: String(limits.maxOrders) })}</small>
        </div>
        <dl>
          {#if inStructure}<dt>{word(`${Q}SccSurchargeFeePerc`, { percentage: oneOrTwo(share(surcharge)) })}</dt><dd>{isk(-surcharge)}</dd>{/if}
          <dt title={word(`${Q}BrokersFeeTooltipDescription`)}>{word(`${Q}BrokersFeePerc`, { percentage: oneOrTwo(share(fee)) })}</dt><dd>{isk(-fee)}</dd>
          <dt title={word(`${Q}SalesTaxTooltipDescription`)}>{word(`${Q}SalesTaxPerc`, { percentage: oneOrTwo(share(salesTax)) })}</dt><dd>{isk(-salesTax)}</dd>
          <dt>{word(`${Q}MarketSecurityTax`)} ({share(safetyTax).toFixed(2)}%)</dt><dd>{isk(-safetyTax)}</dd>
          <dd class="left" class:bad={left < 0}>{isk(left)}</dd>
        </dl>
      </div>
      <footer class="client-buttons"><button type="submit" class="client-btn primary" disabled={$sale.busy || asking || !lines.some((line) => line.sells > 0)}>{word(`${Q}CommandSell`)}</button>
        <button type="button" class="client-btn" disabled={$sale.busy} onclick={close}>{word("UI/Generic/Cancel")}</button></footer>
    </form>
  </DesktopWindow>
{/if}

<style>
  .sale { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 14px; line-height: 18px; color: rgba(255, 255, 255, 0.75); }
  header { display: flex; align-items: center; justify-content: space-between; flex: none; height: 32px; }
  header span { font: 18px / 24px "EVE Sans Neue Condensed", var(--font); color: rgba(255, 255, 255, 0.5); transition: color 0.15s; }
  header span.over { color: var(--theme-focus, #58a7bf); }
  header button, header button:hover { width: 28px; height: 28px; min-width: 0; min-height: 0; padding: 0; border: 0; box-shadow: none; opacity: 0.75; cursor: pointer; }
  header button:hover { opacity: 1; }
  .import, .import:hover { background: url(/client-res/ui/texture/shared/pastefrom.png) center / 28px no-repeat; }
  .export, .export:hover { background: url(/client-res/ui/texture/shared/copyto.png) center / 28px no-repeat; }
  p { margin: 4px 0 0; text-align: center; white-space: pre-line; }
  p.failed { color: #ff5050; }
  ul { flex: 1; min-height: 0; margin: 8px 0; padding: 0; overflow: auto; list-style: none; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  li { display: grid; grid-template-columns: minmax(0, 33fr) 37% 30%; align-items: center; position: relative; min-height: 44px; }
  li.fails { background: rgba(255, 0, 0, 0.15); box-shadow: inset 0 0 0 1px rgba(255, 70, 70, 0.35); }
  .item, .item:hover { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 0; height: auto; padding: 0 4px; border: 0; background: none; box-shadow: none; color: inherit; font: inherit; font-size: 13px; letter-spacing: 0; text-align: left; text-transform: none; cursor: pointer; }
  .item b { flex: 1; overflow: hidden; white-space: nowrap; mask-image: linear-gradient(90deg, #000 calc(100% - 24px), transparent); }
  .item :global(.type-icon) { flex: none; width: 32px; height: 32px; }
  .remove, .remove:hover { position: absolute; left: calc(33% - 20px); width: 16px; height: 16px; min-width: 0; min-height: 0; padding: 0; border: 0; box-shadow: none; background: url(/client-res/ui/texture/icons/73_16_210.png) center / 16px no-repeat; opacity: 0; cursor: pointer; }
  li:hover .remove, .remove:focus-visible { opacity: 1; }
  .warning { position: absolute; left: calc(33% - 2px); width: 16px; height: 16px; filter: brightness(0) invert(38%) sepia(80%) saturate(2000%) hue-rotate(335deg); }
  .fields { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
  .quantity.short :global(input.client-field) { background-color: rgba(255, 0, 0, 0.3); }
  .sums { display: grid; justify-items: end; padding-right: 4px; line-height: 17px; }
  .struck { text-decoration: line-through; }
  .delta, .delta:hover { display: flex; align-items: center; gap: 4px; min-width: 0; min-height: 0; height: 16px; padding: 0; border: 0; background: none; box-shadow: none; color: inherit; font: inherit; font-size: 12px; letter-spacing: 0; cursor: pointer; }
  .delta.above { color: #0f0; }
  .delta.below { color: #ff5050; }
  .delta img { width: 16px; height: 16px; }
  ul.single li { grid-template-columns: minmax(0, 42fr) 22% 36%; min-height: 80px; }
  ul.single .item { font-size: 14px; }
  ul.single .item :global(.type-icon) { width: 64px; height: 64px; }
  ul.single .fields { flex-direction: column; align-items: flex-end; }
  ul.single .remove { left: calc(42% - 20px); }
  ul.single .warning { left: calc(42% - 2px); }
  .totals { display: flex; justify-content: space-between; gap: 16px; flex: none; min-height: 92px; }
  .totals select.client-combo.client-combo { width: 100px; padding-right: 24px; }
  .totals > div { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding-top: 6px; }
  .totals label { display: flex; align-items: center; gap: 8px; margin: 0; color: inherit; font-size: 14px; cursor: pointer; }
  .totals input { width: 16px; height: 16px; min-height: 0; margin: 0; accent-color: var(--theme-focus, #58a7bf); }
  .totals small { font-size: 12px; }
  dl { display: grid; grid-template-columns: auto auto; align-content: start; gap: 0 8px; margin: 6px 0 0; line-height: 17px; }
  dt { font-weight: 400; }
  dd { margin: 0; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; }
  dd.left { grid-column: 1 / -1; margin-top: 12px; font-size: 16px; line-height: 20px; color: #4de61a; }
  dd.left.bad { color: #ff4600; }
  footer { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; align-self: center; flex: none; margin-top: 8px; }
</style>

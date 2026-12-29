<script lang="ts">
  // MarketActionWindow (buyThisTypeWindow.py) as the client draws it: Buy <type>, its simple side (a match bought at once)
  // and its advanced side (an order set up), and Modify Order for one of the pilot's own.
  //
  // The header has the type's icon, the caption and two icons, its market details and Show Info. Under it each row is 40
  // high, its label in a column 122 wide. The window is as high as its rows are.
  import { untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import type { MarketOrderRow } from "../store/types.ts";
  import { resolvedName, type NameKind } from "../store/names.ts";
  import { BUY_RANGES, MINIMUM_BROKER_FEE, RANGE_REGION, RANGE_SOLAR_SYSTEM, RANGE_STATION, bestAskInRange, canReadCorporationOrders,
    estimateBrokerFee, formatIsk, marketSkillLimits, modificationFee } from "../bridge/market.ts";
  import { closeMarketActionWindow, type MarketActionAsk } from "./buyWindow.ts";
  import { marketSetting, keepMarketSetting } from "./marketSettings.ts";
  import { MARKET_WORDS, marketWord } from "./marketWords.ts";
  import MarketNumberField from "./MarketNumberField.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, ask, onCaption }: {
    store: ClientStore; flow: AppFlow; ask: MarketActionAsk; onCaption: (caption: string) => void;
  } = $props();

  /** PLEX has one market for all the stations (does_global_market_apply): no place and no range. */
  const PLEX = 44992;
  /** security/common/const.py MARKET_SECURITY_TAX_RATE, for an order in a system of security 0.95 and up. */
  const SAFETY_TAX = 0.05;

  // svelte-ignore state_referenced_locally
  const words = store.words, names = store.names, market = store.market, station = store.station, identity = store.session, flight = store.flight, skills = store.skills;
  // svelte-ignore state_referenced_locally
  flow.requestWords(Object.keys(MARKET_WORDS));

  const nameOf = (kind: NameKind, id: number): string => resolvedName($names.resolved, kind, id, "");
  const w = (label: string, args: Readonly<Record<string, JsonValue>> = {}): string => marketWord($words.templates, label, args, nameOf);
  const Q = "UI/Market/MarketQuote/";
  const typeID = $derived(ask.kind === "buy" ? ask.typeID : ask.order.typeID);
  const global = $derived(typeID === PLEX);
  const accountID = $derived($identity.accountID);
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  const dockedAt = $derived($flight.status ? ($flight.status.docked ? $flight.status.structureID ?? $flight.status.stationID ?? null : null)
    : $station.online?.structureID ?? $station.online?.stationID ?? null);

  let advanced = $state(false);
  let book = $state.raw<{ readonly sells: readonly MarketOrderRow[] } | null>(null);
  let average = $state<number | null>(null);
  let failed = $state("");
  let corpAccount = $state("");
  let quantity = $state(1);
  let minimum = $state(1);
  let price = $state(0);
  let duration = $state(1);
  let range = $state(RANGE_STATION);
  let useCorp = $state(false);
  let remember = $state(false);
  let sending = $state(false);

  // A new ask: its side, what the pilot last kept, and the type's orders and average read.
  let servedAsk = -1;
  $effect(() => {
    if (ask.n === servedAsk) return;
    servedAsk = ask.n;
    const now = ask;
    untrack(() => {
      failed = "";
      sending = false;
      book = null;
      average = null;
      const asked = now.kind === "buy" ? now.typeID : now.order.typeID;
      flow.requestNames([{ kind: "type", id: asked }]);
      if ($skills.skills === null) void flow.loadSkills().catch(() => {});
      if (now.kind === "buy") {
        advanced = now.placeOrder || (marketSetting(accountID, "advancedBuyWnd", false) && !now.ignoreAdvanced);
        quantity = now.quantity;
        minimum = 1;
        duration = marketSetting(accountID, "buydefault.duration", 1);
        range = marketSetting(accountID, "buydefault.range", RANGE_STATION);
        useCorp = marketSetting(accountID, "buydefault.useCorpWallet", false);
        remember = false;
        price = now.order ? Number(now.order.price) : 0;
      } else price = Number(now.order.price);
      void flow.marketAveragePrice(asked).then((answer) => { if (ask.n === now.n) { average = answer; if (price === 0 && book !== null && !best && answer !== null) price = answer; } }).catch(() => {});
      void flow.marketOrderBook(asked).then((answer) => {
        if (ask.n !== now.n) return;
        book = { sells: [...answer.sells].sort((a, b) => Number(a.price) - Number(b.price)) };
        if (price === 0) price = best ? Number(best.price) : average ?? 0;
      }).catch((cause) => { if (ask.n === now.n) { failed = cause instanceof Error ? cause.message : String(cause); book = { sells: [] }; } });
    });
  });
  $effect(() => {
    if (!canReadCorporationOrders($station.online?.corpRole)) return;
    void flow.corpAccountName().then((name) => { corpAccount = name; }).catch(() => {});
  });
  $effect(() => onCaption(ask.kind === "modify" ? w(`${Q}labelModifyOrder`) : w(`${Q}BuyType`, { typeID })));

  /** marketutils.GetMarketRange: the range chosen in the market's filter. */
  const scope = $derived(marketSetting(accountID, dockedAt === null ? "marketRangeFilterSpace" : "marketRangeFilterStation", "region"));
  const scopeRange = $derived(scope === "station" ? RANGE_STATION : scope === "system" ? RANGE_SOLAR_SYSTEM : RANGE_REGION);
  const scopeWord = $derived(`UI/Common/LocationTypes/${scope === "station" ? "Station" : scope === "system" ? "SolarSystem" : "Region"}`);
  /** The sell order bought from on the simple side: the one asked for, else the best in range. */
  const match = $derived(ask.kind !== "buy" || !book ? null : ask.order ?? (global ? book.sells[0] ?? null : bestAskInRange(book.sells, dockedAt ?? 0, here, scopeRange)));
  /** Where the order goes: the order's own station, else the one the pilot is docked in; in space, the best match's. */
  const placeID = $derived(ask.kind === "modify" ? ask.order.stationID : ask.order?.stationID ?? (advanced ? dockedAt ?? match?.stationID : match?.stationID ?? dockedAt) ?? null);
  const placeSystem = $derived(ask.kind === "modify" ? ask.order.solarSystemID : placeID === dockedAt ? here : ask.order?.solarSystemID ?? match?.solarSystemID ?? here);
  const limits = $derived(marketSkillLimits(new Map(($skills.skills ?? []).map((skill) => [skill.typeID, skill.level])),
    $market.salesTaxBase, { stationID: placeID }));
  const best = $derived(!book ? null : global ? book.sells[0] ?? null : bestAskInRange(book.sells, placeID ?? 0, placeSystem, RANGE_REGION));
  const matchable = $derived(!book ? null : global ? book.sells.find((order) => order.volumeRemaining >= minimum) ?? null
    : bestAskInRange(book.sells, placeID ?? 0, placeSystem, range, minimum));
  /** marketsvc.GetMaxAvailableAtPrice: everything on sale in that station at that price. */
  const available = $derived(!match || !book ? 0 : book.sells.filter((order) => order.stationID === match.stationID && Number(order.price) === Number(match.price))
    .reduce((sum, order) => sum + order.volumeRemaining, 0) || match.volumeRemaining);
  const rate = $derived(($market.structureID ?? $market.stationID) === placeID && $market.brokersFeeRate !== null ? $market.brokersFeeRate : limits.brokerFee);
  const fee = $derived(duration === 0 ? null : estimateBrokerFee(price, quantity, rate));
  const security = $derived(placeSystem === null ? null : flow.systemSecurity(placeSystem));
  const safetyTax = $derived(security !== null && security >= 0.95 ? price * quantity * SAFETY_TAX : null);
  const total = $derived(price * quantity + (fee ? Number(fee.amount) : 0) + (safetyTax ?? 0));

  // Modify Order's sums (UpdateTotals, its 'modify' part)
  const own = $derived(ask.kind === "modify" ? ask.order : null);
  const oldPrice = $derived(own ? Number(own.price) : 0);
  const change = $derived(own ? (price - oldPrice) * own.volumeRemaining : 0);
  const changeFee = $derived(own ? modificationFee(oldPrice * own.volumeRemaining, price * own.volumeRemaining, rate, limits.modificationDiscount) : MINIMUM_BROKER_FEE);
  const changeTotal = $derived((own?.side === "buy" ? change : 0) + changeFee);

  const isk = (amount: number): string => formatIsk(amount.toFixed(2));
  /** The price beside the region's average: how far, and whether above it. */
  const apart = (amount: number): { percentage: number; aboveBelow: string; above: boolean } | null => average === null || average <= 0 ? null : {
    percentage: Math.round((amount - average) / average * 10000) / 100,
    above: amount >= average,
    aboveBelow: w(amount < average ? `${Q}PercentBelow` : `${Q}PercentAbove`),
  };
  /** A decimal number for a label, which writes it with two places ("4900.00"). */
  const decimal = (value: number): JsonValue => ({ type: "float", value });
  /** How far a price is from the average in words, and the part of them the client colours. */
  const beside = (amount: number): { readonly coloured: string; readonly rest: string } => {
    const found = apart(amount);
    if (!found) return { coloured: "", rest: "" };
    const [, coloured = "", rest = ""] = w(`${Q}BuyQuantity`, { percentage: decimal(found.percentage), aboveBelow: found.aboveBelow, colorText: "|", colorTextEnd: "|" }).split("|");
    return { coloured, rest };
  };
  function askText(order: MarketOrderRow | null): string {
    if (!order) return book ? w(`${Q}NoMatchesAsk`) : w("UI/Market/Marketbase/FetchingOrders");
    const found = apart(Number(order.price));
    return w(`${Q}BestAskDisplay`, {
      price: isk(Number(order.price)), percentage: decimal(found?.percentage ?? 0), aboveBelow: found?.aboveBelow ?? "", volRemaining: order.volumeRemaining,
      jumps: order.stationID === placeID ? w(`${Q}InSameStation`) : w(`${Q}JumpsAway`, { jumps: order.jumps }),
    });
  }
  const placeName = $derived(placeID === null ? "" : nameOf("station", placeID));
  /** The warnings of the simple side: another station here, or one some jumps away. */
  const warning = $derived(!match || global || match.stationID === dockedAt ? "" : match.jumps > 0 ? w(`${Q}InDifferentStationInDifferntSystem`, { jumps: match.jumps })
    : dockedAt !== null ? w(`${Q}InDifferentStationInSystem`) : "");
  const DURATIONS: readonly (readonly [number, string])[] = [[0, `${Q}Immediate`], [1, "UI/Common/DateWords/Day"], [3, `${Q}ThreeDays`], [7, "UI/Common/DateWords/Week"],
    [14, `${Q}TwoWeeks`], [30, "UI/Common/DateWords/Month"], [90, `${Q}ThreeMonths`]];
  const rangeWord = (reach: number): string => reach === RANGE_STATION ? w("UI/Common/LocationTypes/Station") : reach === RANGE_SOLAR_SYSTEM ? w("UI/Common/LocationTypes/SolarSystem")
    : reach === RANGE_REGION ? w("UI/Common/LocationTypes/Region") : w(`${Q}NumberOfJumps`, { num: reach });

  function side(next: boolean): void {
    keepMarketSetting(accountID, "advancedBuyWnd", next);
    if (next && price === 0) price = match ? Number(match.price) : average ?? 0;
    advanced = next;
  }

  async function buy(): Promise<void> {
    if (ask.kind !== "buy" || sending || quantity <= 0) return;
    const simple = !advanced;
    const unit = simple ? Number(match?.price ?? 0) : price;
    const where = placeID;
    if (!(unit > 0) || where === null) return;
    sending = true;
    try {
      if (simple && dockedAt !== null && where !== dockedAt && !global &&
        !await flow.askClientDialogWith("ConfirmRemoteBuy", { numItems: quantity, stationLink: placeName }, `The items are in ${placeName}. Buy them there?`, true)) return;
      if (!simple && fee && !await flow.askClientDialogWith("ConfirmMarketOrder", { isk: feeText, starterTax: safetyTax === null ? "-" : isk(safetyTax) },
        `The broker's fee is ${feeText}. Place the order?`, true)) return;
      const far = apart(unit);
      if (far && far.percentage > 100) {
        const amount = w(`${Q}PercentAboveWithQuantity`, { amount: far.percentage });
        if (!await flow.askClientDialogWith(global ? "MktConfirmTradeGlobal" : "MktConfirmTrade", { amount }, `The price is ${amount} the average. Go on?`)) return;
      }
      if (!simple && remember) {
        keepMarketSetting(accountID, "buydefault.duration", duration);
        keepMarketSetting(accountID, "buydefault.range", range);
        keepMarketSetting(accountID, "buydefault.useCorpWallet", useCorp);
      }
      const request = {
        side: "buy" as const, typeID, price: unit, quantity, stationID: where, useCorp: useCorp && corpAccount !== "",
        durationDays: simple ? 0 : duration, range: global ? RANGE_REGION : simple ? RANGE_STATION : range, minVolume: simple ? 1 : minimum,
      };
      closeMarketActionWindow();
      await flow.placeMarketOrder(request);
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : String(cause);
    } finally {
      sending = false;
    }
  }

  async function modify(): Promise<void> {
    if (!own || sending || !(price > 0)) return;
    sending = true;
    try {
      const far = apart(price);
      if (far && (far.percentage < -50 || far.percentage > 100)) {
        const amount = w(far.percentage < 0 ? `${Q}PercentBelowWithQuantity` : `${Q}PercentAboveWithQuantity`, { amount: Math.abs(far.percentage) });
        if (!await flow.askClientDialogWith(global ? "MktConfirmTradeGlobal" : "MktConfirmTrade", { amount }, `The price is ${amount} the average. Go on?`)) return;
      }
      const { orderID, isCorp } = own, next = price;
      closeMarketActionWindow();
      await flow.modifyMarketOrder(orderID, next, isCorp);
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : String(cause);
    } finally {
      sending = false;
    }
  }
  /** MarketFee: the fee, and its rate or that it is the least one. */
  const feeText = $derived(fee === null ? "-" : `${fee.atMinimum ? `${MINIMUM_BROKER_FEE} ISK` : formatIsk(fee.amount)} (${fee.atMinimum ? w("UI/Generic/Minimum") : `${(fee.rate * 100).toFixed(2)}%`})`);
</script>

{#snippet corporation()}
  {#if corpAccount}
    <label class="check"><input type="checkbox" bind:checked={useCorp} />{w(`${Q}UseCorpAccount`, { accountName: corpAccount })}</label>
  {/if}
{/snippet}

<form class="market-action" onsubmit={(event) => { event.preventDefault(); void (ask.kind === "buy" ? buy() : modify()); }}>
  {#if failed}<p class="failed" role="alert">{failed}</p>{/if}
  {#if own}
    <dl>
      <div class="first"><dt>{w("UI/Common/Type")}</dt><dd class="typed"><TypeIcon {typeID} name={nameOf("type", typeID)} size="sm" />{nameOf("type", typeID)}</dd></div>
      <div><dt>{w("UI/Common/Location")}</dt><dd>{placeName}</dd></div>
      <div><dt>{w(own.side === "buy" ? `${Q}labelOldBuyPrice` : `${Q}labelOldSellPrice`)}</dt><dd>{isk(oldPrice)}</dd></div>
      <div><dt>{w(`${Q}labelQuantityRemaining`)}</dt><dd>{own.volumeRemaining.toLocaleString("en-US")}</dd></div>
      <div><dt>{w(own.side === "buy" ? `${Q}NewBuyPrice` : `${Q}NewSellPrice`)}</dt>
        <dd class="price"><MarketNumberField bind:value={price} min={0.01} decimals={2} width={240} autofocus label={w(own.side === "buy" ? `${Q}NewBuyPrice` : `${Q}NewSellPrice`)} />
          <span><span class:good={apart(price)?.above === (own.side !== "buy")} class:bad={apart(price)?.above === (own.side === "buy")}>{beside(price).coloured}</span>{beside(price).rest}</span></dd></div>
      <div><dt>{w(`${Q}labelTotalChange`)}</dt><dd>{isk(change)}</dd></div>
      <div><dt>{w(`${Q}BrokersFee`)}</dt><dd>{isk(changeFee)}</dd></div>
      <div><dt>{w(changeTotal < 0 ? `${Q}Refund` : "UI/Generic/Total")}</dt><dd class="total" class:good={changeTotal < 0}>{isk(Math.abs(changeTotal))}</dd></div>
    </dl>
    <footer><span class="client-buttons"><button type="submit" class="client-btn" disabled={sending}>{w("UI/Common/Buttons/OK")}</button>
      <button type="button" class="client-btn" onclick={closeMarketActionWindow}>{w("UI/Common/Buttons/Cancel")}</button></span></footer>
  {:else if !advanced}
    {#if !book}
      <p class="none" role="status">{w("UI/Market/Marketbase/FetchingOrders")}</p>
    {:else if match}
      <dl>
        {#if !global}<div><dt>{w("UI/Common/Location")}</dt><dd>{placeName}</dd></div>{/if}
        {#if warning}<div><dt>{w(`${Q}headerWarrning`)}</dt><dd class="warning">{warning}</dd></div>{/if}
        <div><dt>{w(`${Q}headerPrice`)}</dt><dd><span class="unit">{isk(Number(match.price))}</span> <span class:good={apart(Number(match.price))?.above === false} class:bad={apart(Number(match.price))?.above}>{beside(Number(match.price)).coloured}{beside(Number(match.price)).rest}</span></dd></div>
        <div><dt>{w("UI/Common/Quantity")}</dt><dd><MarketNumberField bind:value={quantity} min={1} max={available} autofocus label={w("UI/Common/Quantity")} />
          <span class="one-line">{w(`${Q}SimpleOrderQuantity`, { qty: available })}</span></dd></div>
        <div><dt>{w("UI/Generic/Total")}</dt><dd class="total">{isk(Number(match.price) * quantity)}</dd></div>
      </dl>
      {@render corporation()}
    {:else}
      <p class="none">{w(`${Q}NoOneIsSellingHere`, { typeID, location: w(scopeWord) })}</p>
    {/if}
    <footer><span class="client-buttons">{#if match}<button type="submit" class="client-btn primary" disabled={sending}>{w(`${Q}CommandBuy`)}</button>{/if}
      <button type="button" class="client-btn" onclick={closeMarketActionWindow}>{w("UI/Common/Buttons/Cancel")}</button></span>
      <button type="button" class="client-btn ghost" onclick={() => side(true)}>{w(`${Q}btnAdvancedOrder`)}</button></footer>
  {:else}
    <dl>
      {#if !global}<div><dt>{w("UI/Common/Location")}</dt><dd class="place">{placeName}</dd></div>{/if}
      <div class="tall"><dt>{w(`${Q}labelBidPrice`)}</dt><dd class="price"><MarketNumberField bind:value={price} min={0.01} decimals={2} width={240} autofocus label={w(`${Q}labelBidPrice`)} />
        <span><span class:good={apart(price)?.above === false} class:bad={apart(price)?.above}>{beside(price).coloured}</span>{beside(price).rest}</span></dd></div>
      <div><dt>{w(`${Q}RegionalAdverage`)}</dt><dd>{average === null ? "-" : isk(average)}</dd></div>
      <div><dt>{w(`${Q}BestRegional`)}</dt><dd>{askText(best)}</dd></div>
      <div><dt>{w(`${Q}BestMatchable`)}</dt><dd>{askText(matchable)}</dd></div>
      <div><dt>{w("UI/Common/Quantity")}</dt><dd><MarketNumberField bind:value={quantity} min={1} max={2147483647} label={w("UI/Common/Quantity")} onchange={(next) => { if (minimum > next) minimum = next; }} />
        <span>{w("UI/Generic/Minimum")}</span><MarketNumberField bind:value={minimum} min={1} max={quantity} label={w("UI/Generic/Minimum")} /></dd></div>
      <div><dt>{w(`${Q}Duration`)}</dt><dd><select class="client-combo" bind:value={duration}>{#each DURATIONS as [days, label] (days)}<option value={days}>{w(label)}</option>{/each}</select></dd></div>
      {#if !global}<div><dt>{w("UI/Common/Range")}</dt><dd><select class="client-combo" bind:value={range}>{#each BUY_RANGES as reach (reach)}<option value={reach}>{rangeWord(reach)}</option>{/each}</select></dd></div>{/if}
      <div><dt>{w(`${Q}BrokersFee`)}</dt><dd>{feeText}</dd></div>
      <div><dt>{w(`${Q}MarketSecurityTax`)}</dt><dd>{safetyTax === null ? "-" : isk(safetyTax)}</dd></div>
      <div><dt>{w("UI/Generic/Total")}</dt><dd class="total">{isk(total)}</dd></div>
    </dl>
    {@render corporation()}
    <label class="check"><input type="checkbox" bind:checked={remember} />{w(`${Q}RememberSettings`)}</label>
    <footer><span class="client-buttons"><button type="submit" class="client-btn primary" disabled={sending || placeID === null}>{w(`${Q}CommandBuy`)}</button>
      <button type="button" class="client-btn" onclick={closeMarketActionWindow}>{w("UI/Common/Buttons/Cancel")}</button></span>
      <button type="button" class="client-btn ghost" onclick={() => side(false)}>{w(`${Q}SimpleOrder`)}</button></footer>
  {/if}
</form>

<style>
  .market-action { font-size: 14px; line-height: 18px; color: rgba(255, 255, 255, 0.75); }
  dl { margin: 0; }
  dl > div { display: grid; grid-template-columns: 122px minmax(0, 1fr); align-items: center; min-height: 40px; }
  dt { color: rgba(255, 255, 255, 0.5); font-weight: 400; }
  dd { display: flex; align-items: center; gap: 4px 8px; margin: 0; min-width: 0; }
  dd .unit { color: rgba(255, 255, 255, 0.75); }
  dd.typed :global(.type-icon) { width: 24px; height: 24px; }
  dl > div:has(dd.price) { align-items: start; padding: 4px 0; }
  dl > div:has(dd.price) dt { line-height: 32px; }
  dd.price { display: grid; gap: 4px; }
  dd.total { font: 20px / 24px "EVE Sans Neue Condensed", var(--font); color: rgba(255, 255, 255, 0.9); }
  dd.place { color: #ffbb00; }
  .one-line { white-space: nowrap; }
  .warning { color: #f00; }
  .good { color: #0f0; }
  .bad { color: #ff5050; }
  .failed { margin: 0 0 8px; color: #ff5050; }
  .none { margin: 11px 0; }
  select.client-combo { width: 112px; }
  .check { display: flex; align-items: center; gap: 8px; min-height: 40px; margin: 0; color: inherit; font-size: 14px; cursor: pointer; }
  .check input { width: 16px; height: 16px; min-height: 0; margin: 0; accent-color: var(--theme-focus, #58a7bf); }
  footer { position: relative; display: flex; justify-content: center; margin-top: 16px; min-height: 32px; }
  footer > span { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
  footer > .ghost { position: absolute; right: 0; top: 0; }
</style>

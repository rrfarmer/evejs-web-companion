<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import type { StationLpOffer, StationLpStore } from "../bridge/stationLpStore.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import CorpLogo from "./CorpLogo.svelte";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { showInfo } from "./showInfo.ts";
  import ConcordLpExchange from "./ConcordLpExchange.svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { CONCORD_LP_ISSUER } from "../bridge/concordLp.ts";

  let { store, flow, placeID, stationID, issuerID }: {
    store: ClientStore;
    flow: AppFlow;
    placeID: number;
    stationID: number | null;
    issuerID: number;
  } = $props();
  const names = $derived(store.names);
  const words = $derived(store.words);
  const EXCHANGE_LABEL = "UI/LPStore/ConcordExchange";
  /**
   * LPOfferEntry2 (station/loyaltyPointStore/lpOfferEntry2.py): 88 high; Reward (260: the reward's 64 px icon and
   * GetItemText - UI/LPStore/RewardItem, or BlueprintRunsLeft for a blueprint), Cost (124: a line per requirement with an
   * amount - UI/LPStore/AmountLP, the ISK by FmtISK, UI/LPStore/AmountAK), Required Items (300: GetItemText of each), and
   * Purchase (100) enabled where every requirement is met; on hover the unmet ones in TextColor.DANGER.
   * NoMatchingOffers where none.
   */
  const OFFER_WORDS = ["UI/LPStore/Reward", "UI/LPStore/cost", "UI/LPStore/RequiredItems", "UI/LPStore/RewardItem", "UI/LPStore/BlueprintRunsLeft",
    "UI/LPStore/AmountLP", "UI/LPStore/AmountAK", "UI/LPStore/NoMatchingOffers"];
  function word(label: string, fallback: string, args: Record<string, string | number> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string"
      ? plainText(formatTemplate(template, args, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") })) || fallback
      : fallback;
  }
  const itemText = (typeID: number, quantity: number) => word("UI/LPStore/RewardItem", `${quantity.toLocaleString()} x ${name(typeID)}`, { quantity, rewardItem: typeID });
  let hoveredOffer = $state<number | null>(null);
  const name = (id: number) => resolvedName($names.resolved, "type", id, "Unknown item");
  const isk = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ISK";
  let data = $state.raw<StationLpStore | null>(null);
  let picked = $state<number | null>(null);
  let query = $state("");
  let quantity = $state<number | undefined>(1);
  let review = $state<{ offer: StationLpOffer; count: number } | null>(null);
  let busy = $state(false);
  let error = $state("");
  let status = $state("");
  let exchange = $state(false);
  let rate = $state(0);
  /**
   * LPStorePanel's header (lpStorePanel.py 65 to 186): the corporation's 64 px logo (a click its Show Info), CurrentLPs in
   * EveCaptionSmall, Use Corporation Wallets where the pilot may (not here), and the CONCORD exchange button (ghost, at
   * the right; enabled with ConvertLPMsg as its hint where the pilot holds CONCORD LP worth more than 1 here, else
   * disabled with ExchangeUnavailable / ExchangeProhibited / the rate hint). LPStoreFilters (lpStoreFilters.py 57 to
   * 130): the presets combo (180, PresetNone and Edit Filters), Filter Price (ghost: the LP and ISK ranges, min - max),
   * and the quick filter at the right (120, Search).
   */
  const HEAD_WORDS = ["UI/LPStore/CurrentLPs", "UI/LPStore/ConvertLPMsg", "UI/LPStore/ExchangeUnavailable", "UI/LPStore/ExchangeProhibited",
    "UI/LPStore/PresetNone", "UI/LPStore/EditFilters", "UI/LPStore/filterPrice", "UI/LPStore/lpPriceRange", "UI/LPStore/iskPriceRange",
    "UI/LPStore/min", "UI/LPStore/max", "UI/Common/Search"];
  // svelte-ignore state_referenced_locally
  const corpLogos = flow.corpLogos;
  // svelte-ignore state_referenced_locally
  const corpLogoLibrary = flow.corpLogoLibrary;
  // svelte-ignore state_referenced_locally
  const ownerLogos = flow.ownerLogos;
  const logo = $derived.by(() => {
    const l = $corpLogos[String(issuerID)] ?? null;
    if (l && l.shapes.some((shape) => shape !== null)) return { kind: "corp" as const, l };
    const t = $ownerLogos?.corporations[String(issuerID)];
    return { kind: "img" as const, url: t ? clientTexture(t) : null };
  });
  const corpName = $derived(resolvedName($names.resolved, "corporation", issuerID, "Station store"));
  const concordName = $derived(resolvedName($names.resolved, "corporation", CONCORD_LP_ISSUER, "CONCORD"));
  const canExchange = $derived(!!data && data.concordLp * rate > 1);
  const exchangeHint = $derived(canExchange
    ? word("UI/LPStore/ConvertLPMsg", `Convert CONCORD LP into ${corpName} LP`, { toCorpName: corpName, exchangeRate: rate, fromCorpName: concordName })
    : issuerID === CONCORD_LP_ISSUER ? word("UI/LPStore/ExchangeProhibited", "", { fromCorpName: concordName })
      : word("UI/LPStore/ExchangeUnavailable", "", { fromCorpName: concordName, toCorpName: corpName }));
  let priceOpen = $state(false);
  let range = $state<{ minLP: number | null; maxLP: number | null; minISK: number | null; maxISK: number | null }>({ minLP: null, maxLP: null, minISK: null, maxISK: null });
  /** hookUpNumberEditField: a value of 0 or none removes that bound. */
  function setBound(key: keyof typeof range, text: string): void {
    const value = Number.parseInt(text, 10);
    range = { ...range, [key]: Number.isFinite(value) && value !== 0 ? value : null };
  }
  const lp = $derived(BigInt(data?.lp ?? "0"));
  const selected = $derived(data?.offers.find(offer => offer.id === picked));
  const matches = $derived((data?.offers ?? []).filter(offer =>
    name(offer.reward.typeID).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (range.minLP === null || Number(offer.lp) >= range.minLP) && (range.maxLP === null || Number(offer.lp) <= range.maxLP) &&
    (range.minISK === null || offer.isk >= range.minISK) && (range.maxISK === null || offer.isk <= range.maxISK)));

  function canAffordCurrency(offer: StationLpOffer, count: number): boolean {
    return offer.ak === 0 && BigInt(offer.lp) * BigInt(count) <= lp &&
      (offer.isk === 0 || (data?.isk != null && offer.isk * count <= data.isk));
  }

  const count = $derived(quantity ?? 0);
  const valid = $derived(!!selected && Number.isSafeInteger(count) && count >= 1 && count <= 100 && canAffordCurrency(selected, count));

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    status = "";
    try { await task(); }
    catch (cause) { error = panelErrorWords(cause); }
    finally { busy = false; }
  }

  function refresh(): Promise<void> {
    return run(async () => {
      review = null;
      data = await flow.loadStationLpStore(placeID, issuerID);
      rate = stationID !== null && data.concordLp > 0 ? (await flow.concordLpExchangeRates()).get(issuerID) ?? 0 : 0;
    });
  }

  function pick(id: number): void {
    picked = id;
    quantity = 1;
    review = null;
    status = "";
  }

  function buy(): void {
    const terms = review;
    if (!terms || busy) return;
    review = null;
    void run(async () => {
      await flow.buyStationLpOffer(placeID, issuerID, terms.offer, terms.count);
      status = "Offer accepted. Check your item hangar.";
      data = null;
      data = await flow.loadStationLpStore(placeID, issuerID);
    });
  }

  onMount(() => {
    flow.requestWords([EXCHANGE_LABEL, ...OFFER_WORDS, ...HEAD_WORDS]);
    flow.requestCorpLogos([issuerID]);
    flow.loadOwnerLogos();
    void refresh();
    const changed = flow.walletLpChanged;
    let previous = changed.get();
    return changed.subscribe(value => {
      if (value === previous) return;
      previous = value;
      if (value && !exchange && (value.issuerID === issuerID || value.issuerID === CONCORD_LP_ISSUER)) void refresh();
    });
  });
</script>

<div class="lp-store" data-window="lpstore" aria-busy={busy}>
  <header class="store-head">
    <button type="button" class="corp-logo" aria-label={corpName} title={corpName} onclick={() => showInfo({ kind: "corporation", corporationID: issuerID })}>
      {#if logo.kind === "corp" && $corpLogoLibrary}<CorpLogo library={$corpLogoLibrary} logo={logo.l} name={corpName} />
      {:else if logo.kind === "img"}<OwnerPicture name={corpName} urls={logo.url ? [logo.url] : []} size={64} />{/if}
    </button>
    <span class="lp-caption" data-lp-balance>{data ? word("UI/LPStore/CurrentLPs", `${lp.toLocaleString()} LP`, { lpAmount: Number(lp) }) : ""}</span>
      <button type="button" class="station-concord-exchange ghost" disabled={busy || !canExchange} title={exchangeHint} onclick={() => (exchange = true)}>
        {plainText($words.templates[EXCHANGE_LABEL] ?? "") || "CONCORD Exchange"}
      </button>
  </header>
  <div class="store-filters">
    <select class="presets" aria-label={word("UI/LPStore/PresetNone", "None")} value="none">
      <option value="none">{word("UI/LPStore/PresetNone", "None")}</option>
      <option value="edit" disabled>{word("UI/LPStore/EditFilters", "Edit Filters")}</option>
    </select>
    <span class="price-filter">
      <button type="button" class="ghost" data-filter-price aria-expanded={priceOpen} onclick={() => (priceOpen = !priceOpen)}>{word("UI/LPStore/filterPrice", "Filter Price")}</button>
      {#if priceOpen}
        <div class="price-menu" data-filter-price-menu>
          <label><span>{word("UI/LPStore/lpPriceRange", "LP Price Range")}</span>
            <input type="number" min="0" placeholder={word("UI/LPStore/min", "Min")} value={range.minLP ?? ""} oninput={(e) => setBound("minLP", e.currentTarget.value)} /> -
            <input type="number" min="0" placeholder={word("UI/LPStore/max", "Max")} value={range.maxLP ?? ""} oninput={(e) => setBound("maxLP", e.currentTarget.value)} /></label>
          <label><span>{word("UI/LPStore/iskPriceRange", "ISK Price Range")}</span>
            <input type="number" min="0" value={range.minISK ?? ""} oninput={(e) => setBound("minISK", e.currentTarget.value)} /> -
            <input type="number" min="0" value={range.maxISK ?? ""} oninput={(e) => setBound("maxISK", e.currentTarget.value)} /></label>
        </div>
      {/if}
    </span>
    <input type="search" class="quick-filter" maxlength="64" aria-label={word("UI/Common/Search", "Search")} placeholder={word("UI/Common/Search", "Search")} bind:value={query} />
  </div>
  <div class="offer-list">
    <table>
      <thead><tr><th>{word("UI/LPStore/Reward", "Reward")}</th><th>{word("UI/LPStore/cost", "Cost")}</th><th>{word("UI/LPStore/RequiredItems", "Required Items")}</th><th></th></tr></thead>
      <tbody>
        {#each matches as offer (offer.id)}
          {@const hovered = hoveredOffer === offer.id}
          {@const lpShort = BigInt(offer.lp) > lp}
          {@const iskShort = offer.isk > 0 && (data?.isk == null || offer.isk > data.isk)}
          <tr class="offer-row" class:sel={picked === offer.id} data-offer-id={offer.id}
            onmouseenter={() => (hoveredOffer = offer.id)} onmouseleave={() => { if (hoveredOffer === offer.id) hoveredOffer = null; }}>
            <td class="reward"><button type="button" disabled={busy} aria-pressed={picked === offer.id} onclick={() => pick(offer.id)}>
              <TypeIcon typeID={offer.reward.typeID} name={name(offer.reward.typeID)} size="lg" />
              <span>{itemText(offer.reward.typeID, offer.reward.quantity)}</span>
            </button></td>
            <td class="cost">
              {#if Number(offer.lp) > 0}<span class:danger={hovered && lpShort} data-offer-cost="lp">{word("UI/LPStore/AmountLP", `${offer.lp.toLocaleString()} LP`, { lpAmount: Number(offer.lp) })}</span>{/if}
              {#if offer.isk > 0}<span class:danger={hovered && iskShort} data-offer-cost="isk">{isk(offer.isk)}</span>{/if}
              {#if offer.ak > 0}<span class:danger={hovered} data-offer-cost="ak">{word("UI/LPStore/AmountAK", `${offer.ak.toLocaleString()} AK`, { akAmount: offer.ak })}</span>{/if}
            </td>
            <td class="required">{#each offer.requires as item, i (i)}<span>{itemText(item.typeID, item.quantity)}</span>{/each}</td>
            <td class="purchase"><button type="button" disabled={busy || !canAffordCurrency(offer, 1)} data-offer-purchase={offer.id}
              onclick={() => { pick(offer.id); }}>Purchase</button></td>
          </tr>
        {:else}
          {#if data}<tr><td colspan="4">{word("UI/LPStore/NoMatchingOffers", "No offers match.")}</td></tr>{/if}
        {/each}
      </tbody>
    </table>
  </div>
  {#if error || status}<p role="status">{status}{status && error ? " " : ""}{error}</p>{/if}
  {#if review}
    <div class="offer-summary">
      <strong>Accept {review.count.toLocaleString()} × {name(review.offer.reward.typeID)} offer?</strong>
      <span>{(review.offer.lp * review.count).toLocaleString()} LP · {isk(review.offer.isk * review.count)}</span>
      {#each review.offer.requires as item, i (i)}
        <span>Give {(item.quantity * review.count).toLocaleString()} × {name(item.typeID)}</span>
      {/each}
      <div><button type="button" onclick={buy}>Confirm</button> <button type="button" onclick={() => (review = null)}>Cancel</button></div>
    </div>
  {:else if selected}
    <div class="offer-summary">
      <strong><TypeIcon typeID={selected.reward.typeID} name={name(selected.reward.typeID)} size="sm" /> {selected.reward.quantity.toLocaleString()} × {name(selected.reward.typeID)}</strong>
      {#each selected.otherRewards as item, i (i)}<span>Also includes {item.quantity.toLocaleString()} × {name(item.typeID)}</span>{/each}
      {#each selected.requires as item, i (i)}<span>Requires {item.quantity.toLocaleString()} × {name(item.typeID)}</span>{/each}
      {#if selected.ak > 0}<span>Requires {selected.ak.toLocaleString()} Analysis Kredits.</span>{/if}
      {#if selected.standing !== null}<span>Standing requirement applies.</span>{/if}
      <div>
        <label>Offers <input type="number" min="1" max="100" step="1" bind:value={quantity} disabled={busy} /></label>
        <button type="button" disabled={busy || !valid} onclick={() => (review = { offer: selected!, count })}>Review Offer</button>
      </div>
    </div>
  {/if}
</div>
{#if stationID !== null && exchange && data && rate > 0}
  <ConcordLpExchange {store} {flow} {stationID} {issuerID} {rate} source={data.concordLp} target={Number(data.lp)}
    close={() => (exchange = false)} exchanged={() => void refresh()} />
{/if}

<style>
  .lp-store { display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 6px; font-size: 13px; }
  .store-head, .store-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .store-head { flex-wrap: nowrap; }
  .corp-logo { width: 64px; height: 64px; padding: 0; border: 0; background: none; flex: none; }
  .lp-caption { margin: 0 auto 0 16px; font-size: 15px; }
  .ghost { background: none; border: 1px solid rgb(255 255 255 / .2); }
  .presets { width: 180px; }
  .price-filter { position: relative; margin-left: 8px; }
  .price-menu { position: absolute; z-index: 5; top: 100%; left: 0; width: 334px; padding: 8px; display: grid; gap: 8px;
    background: var(--win-bg, #161b20); border: 1px solid rgb(255 255 255 / .2); }
  .price-menu label { display: flex; align-items: center; gap: 2px; }
  .price-menu label span { margin-right: auto; }
  .price-menu input { width: 100px; }
  .quick-filter { width: 120px; margin-left: auto; }
  .offer-list { flex: 1; min-height: 60px; overflow: auto; }
  table { width: 100%; border-collapse: collapse; text-align: left; }
  th, td { padding: 3px 6px; border-bottom: 1px solid rgb(255 255 255 / .12); }
  th { position: sticky; top: 0; background: var(--win-bg, #161b20); }
  td button { width: 100%; text-align: left; min-height: 0; padding: 4px; }
  .offer-row { height: 88px; }
  .offer-row.sel { background: rgb(255 255 255 / .06); }
  td.reward { width: 260px; }
  td.reward button { display: flex; align-items: center; gap: 8px; background: none; border: 0; }
  td.cost { width: 124px; }
  td.cost span, td.required span { display: block; }
  td.required { width: 300px; }
  td.purchase { width: 100px; text-align: center; }
  td.purchase button { width: auto; padding: 4px 10px; }
  /* TextColor.DANGER */
  .danger { color: rgb(255, 75, 75); }
  td button[aria-pressed="true"] { outline: 1px solid var(--theme-focus, #58a7bf); }
  .offer-summary { display: grid; gap: 4px; padding: 6px; background: rgb(255 255 255 / .06); }
  .offer-summary strong { display: flex; align-items: center; gap: 6px; }
  .offer-summary input { width: 4.8em; }
  p { margin: 0; }
</style>

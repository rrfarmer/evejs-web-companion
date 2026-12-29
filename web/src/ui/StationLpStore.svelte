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
    "UI/LPStore/AmountLP", "UI/LPStore/AmountAK", "UI/LPStore/NoMatchingOffers", "UI/LPStore/selectAmount", "UI/LPStore/PriceInLP",
    "UI/LPStore/PriceInAK", "UI/LPStore/OfferItems"];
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
  /**
   * lpStoreSvc's current filters (Check_* in lpStorePanel.py 289 to 384): rewardCategory / Group / Type (the reward's),
   * reqCategory / Group / Type (any required item's), reqNotInHangar (every required item held), min / max LP and ISK.
   */
  type LpFilters = { rewardCategory?: number; rewardGroup?: number; rewardType?: number; reqCategory?: number; reqGroup?: number; reqType?: number;
    reqNotInHangar?: true; minLP?: number; maxLP?: number; minISK?: number; maxISK?: number };
  let filters = $state<LpFilters>({});
  const range = $derived({ minLP: filters.minLP ?? null, maxLP: filters.maxLP ?? null, minISK: filters.minISK ?? null, maxISK: filters.maxISK ?? null });
  /** hookUpNumberEditField: a value of 0 or none removes that bound. */
  function setBound(key: "minLP" | "maxLP" | "minISK" | "maxISK", text: string): void {
    const value = Number.parseInt(text, 10);
    const next = { ...filters };
    if (Number.isFinite(value) && value !== 0) next[key] = value; else delete next[key];
    filters = next;
    presetLabel = null;
  }
  /**
   * LPStoreFiltersWindow (lpStoreFiltersWindow.py: caption UI/LPStore/Filters): the Reward tab (Category, Group, Type
   * combos, each All first, a group combo only once a category is chosen, a type combo once a group is), the Required
   * Items tab (FilterRequiredItemsHeader, FilterRequiredItemsAreIllegal, FilterRequiredItemsNotInHangar,
   * FilterRequiredItemsType and its three combos) and Filter Presets (ActivePresetName, the presets, New / Load /
   * Overwrite / Delete). Presets kept per character.
   */
  const FILTER_WORDS = ["UI/LPStore/Filters", "UI/LPStore/FilterPresets", "UI/Common/Category", "UI/Common/Group", "UI/Common/Type", "UI/Common/All",
    "UI/LPStore/FilterRequiredItemsHeader", "UI/LPStore/FilterRequiredItemsAreIllegal", "UI/LPStore/FilterRequiredItemsNotInHangar",
    "UI/LPStore/FilterRequiredItemsType", "UI/LPStore/ActivePresetName", "UI/LPStore/PresetAll", "UI/Common/Buttons/New", "UI/Common/Buttons/Load",
    "UI/Common/Buttons/Overwrite", "UI/Common/Buttons/Delete"];
  // svelte-ignore state_referenced_locally
  const stationState = store.station;
  // svelte-ignore state_referenced_locally
  const inventory = store.inventory;
  const presetsKey = $derived(`companion.char.${$stationState.online?.characterID ?? 0}.lpStorePresets`);
  let presets = $state<readonly { readonly label: string; readonly filters: LpFilters }[]>([]);
  let presetLabel = $state<string | null>(null);
  $effect(() => {
    try { const read = JSON.parse(localStorage.getItem(presetsKey) ?? "[]"); presets = Array.isArray(read) ? read : []; } catch { presets = []; }
  });
  function savePresets(next: readonly { readonly label: string; readonly filters: LpFilters }[]): void {
    presets = next;
    try { localStorage.setItem(presetsKey, JSON.stringify(next)); } catch { /* kept for the window */ }
  }
  let filtersOpen = $state(false);
  let filterTab = $state<"reward" | "req" | "presets">("reward");
  let categories = $state<readonly { readonly id: number; readonly name: string }[]>([]);
  const groupsOf = $state<Record<number, readonly { readonly id: number; readonly name: string }[]>>({});
  const typesOf = $state<Record<number, readonly number[]>>({});
  function openFilters(): void {
    filtersOpen = true;
    if (!categories.length) void flow.corporationAssetCategories().then((rows) => { categories = rows; }).catch(() => {});
  }
  function loadGroups(categoryID: number | undefined): void {
    if (categoryID === undefined || groupsOf[categoryID]) return;
    void flow.corporationAssetGroups(categoryID).then((rows) => { groupsOf[categoryID] = rows; }).catch(() => {});
  }
  function loadTypes(groupID: number | undefined): void {
    if (groupID === undefined || typesOf[groupID]) return;
    void flow.groupTypeIDs(groupID).then((ids) => { typesOf[groupID] = ids; }).catch(() => {});
  }
  /** A combo's change (MakeOnCategoryComboChange / MakeOnGroupComboChange): its dependants back to All. */
  function choose(suite: "reward" | "req", level: "Category" | "Group" | "Type", text: string): void {
    const value = text === "all" ? undefined : Number(text);
    const next: Record<string, unknown> = { ...filters };
    const key = `${suite}${level}`;
    if (value === undefined) delete next[key]; else next[key] = value;
    if (level === "Category") { delete next[`${suite}Group`]; delete next[`${suite}Type`]; loadGroups(value); }
    if (level === "Group") { delete next[`${suite}Type`]; loadTypes(value); }
    filters = next as LpFilters;
    presetLabel = null;
  }
  // The offers' types' group and category (evetypes.GetGroupID / GetCategoryID) for the filters.
  let typeKinds = $state.raw<ReadonlyMap<number, { groupID: number | null; categoryID: number | null }>>(new Map());
  $effect(() => {
    const offers = data?.offers ?? [];
    const wanted = [...new Set(offers.flatMap((offer) => [offer.reward.typeID, ...offer.requires.map((item) => item.typeID)]))];
    if (!wanted.length) return;
    void flow.typeFacts(wanted).then((facts) => {
      if (!facts) return;
      typeKinds = new Map([...facts].map(([id, fact]) => [id, { groupID: fact?.groupID ?? null, categoryID: fact?.categoryID ?? null }]));
    }).catch(() => {});
  });
  const held = $derived.by(() => {
    const out = new Map<number, number>();
    for (const row of $inventory.hangar.rows) out.set(row.typeID, (out.get(row.typeID) ?? 0) + row.quantity);
    return out;
  });
  function passes(offer: StationLpOffer): boolean {
    const f = filters, kind = (id: number) => typeKinds.get(id);
    if (f.rewardCategory !== undefined && kind(offer.reward.typeID)?.categoryID !== f.rewardCategory) return false;
    if (f.rewardGroup !== undefined && kind(offer.reward.typeID)?.groupID !== f.rewardGroup) return false;
    if (f.rewardType !== undefined && offer.reward.typeID !== f.rewardType) return false;
    if (f.reqCategory !== undefined && !offer.requires.some((item) => kind(item.typeID)?.categoryID === f.reqCategory)) return false;
    if (f.reqGroup !== undefined && !offer.requires.some((item) => kind(item.typeID)?.groupID === f.reqGroup)) return false;
    if (f.reqType !== undefined && !offer.requires.some((item) => item.typeID === f.reqType)) return false;
    if (f.reqNotInHangar && !offer.requires.every((item) => (held.get(item.typeID) ?? 0) >= item.quantity)) return false;
    return true;
  }
  let selectedPreset = $state<string | null>(null);
  let newPresetName = $state("");
  function presetChosen(value: string): void {
    if (value === "edit" || value === "none") { openFilters(); filterTab = "presets"; return; }
    const preset = presets.find((p) => p.label === value);
    if (preset) { filters = { ...preset.filters }; presetLabel = preset.label; }
  }
  const lp = $derived(BigInt(data?.lp ?? "0"));
  const selected = $derived(data?.offers.find(offer => offer.id === picked));
  const matches = $derived((data?.offers ?? []).filter(offer =>
    name(offer.reward.typeID).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    passes(offer) && (range.minLP === null || Number(offer.lp) >= range.minLP) && (range.maxLP === null || Number(offer.lp) <= range.maxLP) &&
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

  /**
   * LPOfferEntry2.AmountConfirmationDialogue: SelectQuantityWnd.ConfirmPurchaseQuantity (selectQuantityWnd.py: caption
   * UI/LPStore/selectAmount, 300 x 230; the offer's GetItemText, an integer field from 1 to GetMaxPurchaseable at 1,
   * Purchase and Cancel); its Purchase - lpStoreSvc.AcceptOffer: ConfirmAcceptLPOffer (OKCANCEL, default OK) with the
   * offer's text for the number of offers and its price (_GetPrice: each cost's PriceIn* line or OfferItems of the ISK,
   * then OfferItems of each required item), TakeOfferForCharacter, LPStoreOfferAccepted.
   * GetMaxPurchaseable: the fewest of the required items held / needed, the LP / LP cost, the ISK / ISK cost.
   */
  let quantityFor = $state<StationLpOffer | null>(null);
  let quantityValue = $state(1);
  function maxPurchasable(offer: StationLpOffer): number {
    let most = 100;
    for (const item of offer.requires) most = Math.min(most, Math.floor((held.get(item.typeID) ?? 0) / item.quantity));
    if (Number(offer.lp) > 0) most = Math.min(most, Number(lp / BigInt(offer.lp)));
    if (offer.isk > 0) most = Math.min(most, Math.floor((data?.isk ?? 0) / offer.isk));
    return Math.max(0, most);
  }
  function openQuantity(offer: StationLpOffer): void {
    pick(offer.id);
    quantityFor = offer;
    quantityValue = 1;
  }
  function priceText(offer: StationLpOffer, n: number): string {
    const lines: string[] = [];
    if (Number(offer.lp) > 0) lines.push(word("UI/LPStore/PriceInLP", `${(Number(offer.lp) * n).toLocaleString()} LP`, { lpCost: (Number(offer.lp) * n).toLocaleString() }));
    if (offer.isk > 0) lines.push(word("UI/LPStore/OfferItems", isk(offer.isk * n), { itemText: isk(offer.isk * n) }));
    if (offer.ak > 0) lines.push(word("UI/LPStore/PriceInAK", `${(offer.ak * n).toLocaleString()} AK`, { akCost: (offer.ak * n).toLocaleString() }));
    for (const item of offer.requires) lines.push(word("UI/LPStore/OfferItems", itemText(item.typeID, item.quantity * n), { itemText: itemText(item.typeID, item.quantity * n) }));
    return lines.join("\n");
  }
  async function purchase(): Promise<void> {
    const offer = quantityFor;
    const n = Math.max(1, Math.min(maxPurchasable(offer!), Math.trunc(quantityValue) || 1));
    if (!offer || busy) return;
    quantityFor = null;
    const offerText = itemText(offer.reward.typeID, offer.reward.quantity * n);
    const ok = await flow.askDialog("ConfirmAcceptLPOffer", { type: "dict", entries: [["offer", offerText], ["price", priceText(offer, n)]] },
      `Accept ${offerText} for:\n${priceText(offer, n)}`, "okcancel", { defaultAnswer: "ok" });
    if (!ok) return;
    void run(async () => {
      await flow.buyStationLpOffer(placeID, issuerID, offer, n);
      flow.sayDialog("LPStoreOfferAccepted", { type: "dict", entries: [["name", resolvedName($names.resolved, "character", $stationState.online?.characterID ?? 0, "")]] }, "Offer accepted. Check your item hangar.");
      data = null;
      data = await flow.loadStationLpStore(placeID, issuerID);
    });
  }

  onMount(() => {
    flow.requestWords([EXCHANGE_LABEL, ...OFFER_WORDS, ...HEAD_WORDS, ...FILTER_WORDS]);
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

<div class="lp-store" data-window="lpstore" data-lp-issuer={issuerID} aria-busy={busy}>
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
    <select class="presets" data-lp-presets aria-label={word("UI/LPStore/PresetNone", "None")} value={presetLabel ?? "none"}
      onchange={(e) => { const v = e.currentTarget.value; presetChosen(v); e.currentTarget.value = presetLabel ?? "none"; }}>
      <option value="none">{word("UI/LPStore/PresetNone", "None")}</option>
      {#each presets as preset (preset.label)}<option value={preset.label}>{preset.label}</option>{/each}
      <option value="edit">{word("UI/LPStore/EditFilters", "Edit Filters")}</option>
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
  {#if filtersOpen}
    <section class="lp-filters" data-lp-filters>
      <header><b>{word("UI/LPStore/Filters", "Filters")}</b><button type="button" aria-label="Close" onclick={() => (filtersOpen = false)}>×</button></header>
      <nav>
        <button type="button" class:sel={filterTab === "reward"} data-filter-tab="reward" onclick={() => (filterTab = "reward")}>{word("UI/LPStore/Reward", "Reward")}</button>
        <button type="button" class:sel={filterTab === "req"} data-filter-tab="req" onclick={() => (filterTab = "req")}>{word("UI/LPStore/RequiredItems", "Required Items")}</button>
        <button type="button" class:sel={filterTab === "presets"} data-filter-tab="presets" onclick={() => (filterTab = "presets")}>{word("UI/LPStore/FilterPresets", "Filter Presets")}</button>
      </nav>
      {#snippet combos(suite: "reward" | "req")}
        {@const cat = filters[`${suite}Category`]}
        {@const grp = filters[`${suite}Group`]}
        <label>{word("UI/Common/Category", "Category")}<select data-filter-combo={`${suite}Category`} value={cat ?? "all"} onchange={(e) => choose(suite, "Category", e.currentTarget.value)}>
          <option value="all">{word("UI/Common/All", "All")}</option>{#each categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
        {#if cat !== undefined}
          <label>{word("UI/Common/Group", "Group")}<select data-filter-combo={`${suite}Group`} value={grp ?? "all"} onchange={(e) => choose(suite, "Group", e.currentTarget.value)}>
            <option value="all">{word("UI/Common/All", "All")}</option>{#each groupsOf[cat] ?? [] as g (g.id)}<option value={g.id}>{g.name}</option>{/each}</select></label>
        {/if}
        {#if grp !== undefined}
          <label>{word("UI/Common/Type", "Type")}<select data-filter-combo={`${suite}Type`} value={filters[`${suite}Type`] ?? "all"} onchange={(e) => choose(suite, "Type", e.currentTarget.value)}>
            <option value="all">{word("UI/Common/All", "All")}</option>{#each [...(typesOf[grp] ?? [])].sort((a, b) => name(a).localeCompare(name(b))) as t (t)}<option value={t}>{name(t)}</option>{/each}</select></label>
        {/if}
      {/snippet}
      {#if filterTab === "reward"}
        {@render combos("reward")}
      {:else if filterTab === "req"}
        <p class="hdr">{word("UI/LPStore/FilterRequiredItemsHeader", "Required items")}</p>
        <label class="cb"><input type="checkbox" disabled /> {word("UI/LPStore/FilterRequiredItemsAreIllegal", "Hide offers with illegal required items")}</label>
        <label class="cb"><input type="checkbox" data-filter-not-in-hangar checked={!!filters.reqNotInHangar}
          onchange={(e) => { const next = { ...filters }; if (e.currentTarget.checked) next.reqNotInHangar = true; else delete next.reqNotInHangar; filters = next; presetLabel = null; }} />
          {word("UI/LPStore/FilterRequiredItemsNotInHangar", "Hide offers whose required items are not in my hangar")}</label>
        <p class="hdr">{word("UI/LPStore/FilterRequiredItemsType", "Required item type")}</p>
        {@render combos("req")}
      {:else}
        <p class="hdr">{word("UI/LPStore/ActivePresetName", "Active preset")}</p>
        <p data-active-preset>{presetLabel ?? word("UI/LPStore/PresetAll", "All")}</p>
        <ul class="preset-list">{#each presets as preset (preset.label)}<li><button type="button" class:sel={selectedPreset === preset.label} onclick={() => (selectedPreset = preset.label)}>{preset.label}</button></li>{/each}</ul>
        <div class="preset-buttons">
          <input type="text" maxlength="40" placeholder={word("UI/Common/Buttons/New", "New")} bind:value={newPresetName} />
          <button type="button" disabled={!newPresetName.trim() || presets.some((p) => p.label === newPresetName.trim())}
            onclick={() => { const label = newPresetName.trim(); savePresets([...presets, { label, filters: { ...filters } }]); presetLabel = label; newPresetName = ""; }}>{word("UI/Common/Buttons/New", "New")}</button>
          {#if selectedPreset}
            <button type="button" onclick={() => presetChosen(selectedPreset!)}>{word("UI/Common/Buttons/Load", "Load")}</button>
            <button type="button" onclick={() => { savePresets(presets.map((p) => p.label === selectedPreset ? { label: p.label, filters: { ...filters } } : p)); presetLabel = selectedPreset; }}>{word("UI/Common/Buttons/Overwrite", "Overwrite")}</button>
            <button type="button" onclick={() => { savePresets(presets.filter((p) => p.label !== selectedPreset)); if (presetLabel === selectedPreset) presetLabel = null; selectedPreset = null; }}>{word("UI/Common/Buttons/Delete", "Delete")}</button>
          {/if}
        </div>
      {/if}
    </section>
  {/if}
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
              onclick={() => openQuantity(offer)}>Purchase</button></td>
          </tr>
        {:else}
          {#if data}<tr><td colspan="4">{word("UI/LPStore/NoMatchingOffers", "No offers match.")}</td></tr>{/if}
        {/each}
      </tbody>
    </table>
  </div>
  {#if error || status}<p role="status">{status}{status && error ? " " : ""}{error}</p>{/if}
  {#if quantityFor}
    {@const most = maxPurchasable(quantityFor)}
    <div class="select-quantity" role="dialog" data-lp-quantity>
      <b>{word("UI/LPStore/selectAmount", "Select Amount")}</b>
      <div class="amount-row">
        <span>{itemText(quantityFor.reward.typeID, quantityFor.reward.quantity)}</span>
        <input type="number" min="1" max={most} step="1" bind:value={quantityValue} data-lp-quantity-amount />
      </div>
      <div class="quantity-buttons">
        <button type="button" disabled={busy || most < 1} onclick={() => void purchase()}>Purchase</button>
        <button type="button" onclick={() => (quantityFor = null)}>Cancel</button>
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
  .lp-filters { border: 1px solid rgb(255 255 255 / .2); padding: 6px; display: grid; gap: 4px; }
  .lp-filters header { display: flex; justify-content: space-between; }
  .lp-filters nav { display: flex; gap: 4px; }
  .lp-filters nav button.sel, .preset-list button.sel { background: rgb(255 255 255 / .12); }
  .lp-filters label { display: flex; align-items: center; gap: 8px; }
  .lp-filters label select { width: 150px; }
  .lp-filters .hdr { margin: 4px 0 0; font-weight: 600; }
  .preset-list { list-style: none; margin: 0; padding: 0; max-height: 90px; overflow: auto; }
  .preset-buttons { display: flex; gap: 4px; flex-wrap: wrap; }
  .select-quantity { width: 300px; align-self: center; display: grid; gap: 12px; padding: 8px; border: 1px solid rgb(255 255 255 / .2); background: var(--win-bg, #161b20); }
  .amount-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .amount-row span { width: 170px; }
  .amount-row input { width: 100px; }
  .quantity-buttons { display: flex; justify-content: center; gap: 6px; }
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

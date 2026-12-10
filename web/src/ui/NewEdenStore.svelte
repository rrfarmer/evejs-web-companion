<script lang="ts">
  import { onMount } from "svelte";
  import { bridgeAsk } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { decodeStoreOffers, IN_GAME_STORE_ID, storeEntries, storeEntryID, storeFieldText, type NewEdenStoreRequest } from "../bridge/newEdenStore.ts";
  import { isListValue, readDictEntry } from "../bridge/wire.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { readPlexVaultBalance } from "../bridge/plexVault.ts";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";

  let { store, flow, categoryRequest = null, openParagonHub, onBuyPlex }: { store: ClientStore; flow: AppFlow;
    categoryRequest?: NewEdenStoreRequest | null; openParagonHub?: () => void; onBuyPlex?: () => void } = $props();
  const words = $derived(store.words);
  const station = $derived(store.station);
  const ribbon = "UI/VirtualGoodsStore/SKINR/Ribbon";
  const description = "UI/VirtualGoodsStore/SKINR/Description";
  const shipSkinsRoot = 1; // ROOT_CATEGORY_SHIP_SKINS in aurumStoreContainer.py.
  type Category = { id: number; parentID: number | null; name: string; tags: string[] };
  let catalogue = $state<{ offers: ReturnType<typeof decodeStoreOffers>; categories: Category[] } | null>(null);
  let selectedCategory = $state<number | null>(null);
  let loading = $state(false);
  let error = $state("");
  let appliedRequest: typeof categoryRequest = null;
  let categoryUnavailable = $state(false);
  let productFilter = $state.raw<readonly number[]>([]);
  const selectedProduct = $derived(productFilter.length === 1 ? productFilter[0] : null);
  const offers = $derived.by(() => {
    const matches = catalogue?.offers.filter(offer => (selectedCategory === null || offer.categories.includes(selectedCategory)) &&
      (!productFilter.length || offer.productTypes.some(typeID => productFilter.includes(typeID)))) ?? [];
    // The native LoadTypeIdPage lists regular SKIN offers by name by default.
    if (productFilter.length) matches.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    return matches;
  });
  const selected = $derived(catalogue?.categories.find(row => row.id === selectedCategory));
  const parent = $derived(catalogue?.categories.find(row => row.id === selected?.parentID));
  const isSkinCategory = (category: Category | undefined) => category?.id === shipSkinsRoot || category?.tags.includes("skins");
  const showSkinrBanner = $derived(!!openParagonHub && !!$station.online?.characterID && !!catalogue &&
    (isSkinCategory(selected) || isSkinCategory(parent) || (selectedCategory === null && !productFilter.length && !categoryUnavailable)));
  $effect(() => { if (openParagonHub) flow.requestWords([ribbon, description]); });

  $effect(() => {
    const requested = categoryRequest;
    if (requested === appliedRequest || !catalogue) return;
    appliedRequest = requested;
    const tag = requested && "tag" in requested ? requested.tag : null;
    const category = tag ? catalogue.categories.find(row => row.tags.includes(tag)) : null;
    selectedCategory = category?.id ?? null;
    productFilter = requested && "typeIDs" in requested ? requested.typeIDs : requested && "typeID" in requested ? [requested.typeID] : [];
    categoryUnavailable = !!tag && !category;
    // LoadTypeIdPage opens details directly only when a SKIN search returns one offer.
    if (requested && "typeIDs" in requested) {
      const matches = catalogue.offers.filter(offer => offer.productTypes.some(typeID => requested.typeIDs.includes(typeID)));
      if (matches.length === 1) openOffer(matches[0]!);
      else { opened = null; gift = null; }
    }
  });

  async function load() {
    if (loading) return;
    loading = true;
    error = "";
    try {
      const read = bridgeAsk(flow.requestOptions());
      const [rawCategories, rawOffers] = await Promise.all([
        read("storeManager", "get_categories", [IN_GAME_STORE_ID]),
        read("storeManager", "get_offers", [IN_GAME_STORE_ID]),
      ]);
      if (!isListValue(rawCategories) || !isListValue(rawOffers)) throw new Error("The store catalogue could not be read.");
      const categories = rawCategories.items.flatMap((entry) => {
        const categoryID = storeEntryID(entry), title = storeFieldText(entry, "name");
        const tags = storeEntries(readDictEntry(entry, "tags")).filter(tag => typeof tag === "string");
        const parent = readDictEntry(entry, "parentId");
        const parentID = typeof parent === "number" && Number.isSafeInteger(parent) && parent > 0 ? parent :
          storeEntryID(readDictEntry(entry, "parent"));
        return categoryID === null || !title ? [] : [{ id: categoryID, parentID, name: title, tags }];
      });
      catalogue = { offers: decodeStoreOffers(rawOffers), categories };
      if (selectedCategory !== null && !categories.some(category => category.id === selectedCategory)) selectedCategory = null;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading = false;
    }
  }

  onMount(() => { void load(); });

  // vgsDetailContainer and PurchaseDetailsPanel: an opened offer, its quantity (QUANTITY_MIN 1 to QUANTITY_MAX 99), and
  // the bottom panel it shows: details, Processing, Completed or Failed.
  type Offer = ReturnType<typeof decodeStoreOffers>[number];
  const PURCHASE_WORDS: Record<string, string> = {
    "UI/VirtualGoodsStore/OfferDetailBuyNowButton": "Buy Now",
    "UI/VirtualGoodsStore/BuyAurOnline": "Buy PLEX",
    "UI/FastCheckout/AurumSavingsLabel": "Free",
    "UI/Common/Quantity": "Quantity",
    "UI/VirtualGoodsStore/Purchase/Processing": "Processing",
    "UI/VirtualGoodsStore/Purchase/Completed": "Purchase Completed",
    "UI/VirtualGoodsStore/Purchase/Failed": "Purchase Failed",
    "UI/VirtualGoodsStore/Purchase/FailureReasonUnknown": "Unknown failure reason",
    "UI/VirtualGoodsStore/Purchase/NewPurchaseInstruction": "Your new items are in the redeeming queue.",
    "UI/VirtualGoodsStore/Purchase/GameTimePurchaseSuccess": "Your game time has been added.",
    "UI/FastCheckout/PLEXPurchaseSuccessSubText": "Your PLEX has been added to your PLEX Vault.",
    "UI/VirtualGoodsStore/ContinueShopping": "Continue Shopping",
    "UI/VirtualGoodsStore/Buttons/BuyAsGift": "Buy as Gift",
    "UI/VirtualGoodsStore/Buttons/BuyGift": "Buy Gift",
    "UI/ActivatePlex/SearchHint": "Search for a character",
    "UI/VirtualGoodsStore/GiftingSubjectPlaceholder": "Subject",
    "UI/VirtualGoodsStore/GiftingMessagePlaceholder": "Message",
    "UI/VirtualGoodsStore/Purchase/NoRecipientErrorBody": "Select a character to receive the gift.",
    "UI/VirtualGoodsStore/Purchase/GiftingGametimeSuccess": "The game time has been gifted.",
    "UI/VirtualGoodsStore/Purchase/GiftingSuccessSubtext": "The gift has been sent.",
  };
  // giftInputPanel.py: MAX_SUBJECT_LENGTH, MAX_MESSAGE_LENGTH, MAX_NAME_LENGTH
  const MAX_SUBJECT = 78, MAX_MESSAGE = 140, MAX_NAME = 64;
  const imageServer = flow.imageServer;
  type Gift = { query: string; matches: readonly { characterID: number; name: string }[]; recipient: { characterID: number; name: string } | null;
    subject: string; message: string; missing: boolean };
  let gift = $state<Gift | null>(null);
  let giftSearch = 0;
  const word = (label: string) => plainText($words.templates[label] || PURCHASE_WORDS[label] || label);
  let opened = $state<{ offer: Offer; quantity: number; panel: "details" | "processing" | "success" | "failure"; giftedTo: number | null } | null>(null);
  let vaultCents = $state<bigint | null>(null);
  const tagged = (offer: Offer, tag: string) => offer.categories.some(id => catalogue?.categories.find(row => row.id === id)?.tags.includes(tag));
  const total = $derived(opened && opened.offer.plexPrice !== null ? opened.offer.plexPrice * opened.quantity : null);
  // _GetButtonFuncTextAndColor: too little PLEX in the vault offers Buy PLEX; a free offer its own word; else Buy Now
  const short = $derived(total !== null && vaultCents !== null && vaultCents < BigInt(Math.round(total * 100)));

  function openOffer(offer: Offer) {
    flow.requestWords(Object.keys(PURCHASE_WORDS));
    opened = { offer, quantity: 1, panel: "details", giftedTo: null };
    gift = null;
    vaultCents = null;
    void readPlexVaultBalance(flow.requestOptions()).then(cents => { if (opened?.offer.id === offer.id) vaultCents = cents; }).catch(() => {});
  }

  function setQuantity(text: string) {
    if (!opened) return;
    const value = Number.parseInt(text, 10);
    opened.quantity = Number.isFinite(value) ? Math.max(1, Math.min(99, value)) : 1;
  }

  // PurchaseDetailsPanel._UpdateGiftButtonState: Buy as Gift when the vault covers the total, the offer is not
  // single-purchase and a character is selected
  const canGift = $derived(!!opened && !short && total !== null && vaultCents !== null && !opened.offer.singlePurchase &&
    !!$station.online?.characterID);

  async function searchRecipients(text: string) {
    if (!gift) return;
    gift.query = text;
    gift.missing = false;
    const request = ++giftSearch;
    // GiftingInputPanel.search: nothing under three characters, else searchUtil.SearchCharacters (partial_terms, 0)
    const found = text.trim().length < 3 ? [] : await flow.searchCharacters(text.trim(), 0).catch(() => []);
    if (gift && request === giftSearch) gift.matches = found.map(row => ({ characterID: row.characterID, name: row.name }));
  }

  // GiftingInputPanel.get_message: subject and message joined by a newline, either alone, or empty
  function giftMessage(held: Gift): string {
    const subject = held.subject, message = held.message;
    return subject && message ? `${subject}\n${message}` : subject || message || "";
  }

  async function buy() {
    const held = opened;
    if (!held || held.panel !== "details" || held.offer.plexPrice === null) return;
    const offer = held.offer, quantity = held.quantity;
    const giving = gift;
    if (giving && !giving.recipient) {
      giving.missing = true;
      return;
    }
    const target = giving?.recipient ? { toCharacterID: giving.recipient.characterID, message: giftMessage(giving) } : undefined;
    held.giftedTo = target?.toCharacterID ?? null;
    held.panel = "processing";
    const started = Date.now();
    let bought = false;
    try {
      bought = await flow.buyStoreOffer(offer.id, quantity, tagged(offer, "gametime"), target);
    } catch {
      bought = false;
    }
    // vgsUiController.BuyOffer: the progress panel stays at least MINIMUM_PROGRESS_DISPLAY_TIME (1.2 s)
    await new Promise(resolve => setTimeout(resolve, Math.max(0, started + 1200 - Date.now())));
    if (opened === held) held.panel = bought ? "success" : "failure";
  }

  function successLines(offer: Offer, giftedTo: number | null): string[] {
    const lines: string[] = [];
    // vgsDetailContainer.SwitchToSuccessPanel: a gift's lines replace the game time line
    if (giftedTo !== null) {
      if (tagged(offer, "gametime")) lines.push(word("UI/VirtualGoodsStore/Purchase/GiftingGametimeSuccess"));
      if (offer.productTypes.some(typeID => typeID > 0)) lines.push(word("UI/VirtualGoodsStore/Purchase/GiftingSuccessSubtext"));
    } else if (tagged(offer, "gametime")) lines.push(word("UI/VirtualGoodsStore/Purchase/GameTimePurchaseSuccess"));
    if (tagged(offer, "plex")) lines.push(word("UI/FastCheckout/PLEXPurchaseSuccessSubText"));
    if (offer.productTypes.some(typeID => typeID > 0)) lines.push(word("UI/VirtualGoodsStore/Purchase/NewPurchaseInstruction"));
    return lines;
  }

  function continueShopping() {
    opened = null;
    gift = null;
    void load();
  }
</script>

<div class="new-eden-store" data-store-product={selectedProduct} data-store-products={productFilter.join(",")}>
  <div class="store-controls">
    {#if catalogue?.categories.length}
      <label>Category <select bind:value={selectedCategory} onchange={() => { categoryUnavailable = false; productFilter = []; }}>
        <option value={null}>All offers</option>
        {#each catalogue.categories as category (category.id)}
          <option value={category.id}>{category.name}</option>
        {/each}
      </select></label>
    {/if}
    {#if productFilter.length}<button type="button" onclick={() => (productFilter = [])}>Show all offers</button>{/if}
    <button type="button" disabled={loading} onclick={() => void load()}>Refresh catalogue</button>
  </div>
  {#if showSkinrBanner}
    <button type="button" class="paragon-banner" onclick={openParagonHub}>
      <img src={clientTexture("res:/UI/texture/classes/paintTool/paragon_logo.png")} alt="" width="34" height="32" />
      <span><strong>{plainText($words.templates[ribbon] || "Paragon Hub")}</strong>
        {#if $words.templates[description]}<span>{plainText($words.templates[description])}</span>{/if}
      </span>
    </button>
  {/if}
  {#if loading && catalogue === null}<p role="status">Loading store catalogue…</p>{/if}
  {#if categoryUnavailable}<p role="status">{categoryRequest && "tag" in categoryRequest && categoryRequest.tag === "plex" ? "PLEX offers are unavailable in this catalogue." : "Game time is unavailable in this catalogue."}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if catalogue !== null && offers.length === 0}
    <p role="status">{selectedProduct === 63188 ? "No Multiple Character Training offers are available." :
      productFilter.length ? "No offers for this item are available." :
        selectedCategory === null ? "No offers are available from this server." : "No offers in this category."}</p>
  {/if}
  {#if opened}
    {@const offer = opened.offer}
    <section class="offer-detail" aria-label={offer.name} data-offer-detail={offer.id} data-purchase-panel={opened.panel}>
      {#if opened.panel === "details"}<button type="button" class="minor" onclick={() => { if (gift) gift = null; else opened = null; }}>Back</button>{/if}
      <h2>{offer.name}</h2>
      {#if offer.description}<p>{offer.description}</p>{/if}
      {#if opened.panel === "details"}
        <div class="purchase-row">
          <label>{word("UI/Common/Quantity")}
            <input type="number" min="1" max="99" value={opened.quantity} disabled={gift !== null} onchange={(event) => setQuantity(event.currentTarget.value)} />
          </label>
          {#if total !== null}<strong class="price">{total.toLocaleString()} PLEX</strong>{/if}
          {#if short}
            <button type="button" disabled={!onBuyPlex} onclick={() => onBuyPlex?.()}>{word("UI/VirtualGoodsStore/BuyAurOnline")}</button>
          {:else if gift}
            <button type="button" class="buy-gift" onclick={() => void buy()}>{word("UI/VirtualGoodsStore/Buttons/BuyGift")}</button>
          {:else}
            {#if canGift}
              <button type="button" class="buy-as-gift" onclick={() => (gift = { query: "", matches: [], recipient: null, subject: "", message: "", missing: false })}>
                {word("UI/VirtualGoodsStore/Buttons/BuyAsGift")}</button>
            {/if}
            <button type="button" disabled={total === null || vaultCents === null} onclick={() => void buy()}>
              {word(total === 0 ? "UI/FastCheckout/AurumSavingsLabel" : "UI/VirtualGoodsStore/OfferDetailBuyNowButton")}</button>
          {/if}
        </div>
        {#if gift}
          {@const held = gift}
          <div class="gift-panel" data-gift-panel>
            {#if held.recipient}
              <div class="gift-recipient" data-gift-recipient={held.recipient.characterID}>
                <img alt="" width="32" height="32" src={portraitUrl($imageServer, held.recipient.characterID, 64) ?? clientTexture(portraitDefaultPath(64))} />
                <strong>{held.recipient.name}</strong>
                <button type="button" class="minor" aria-label="Clear" onclick={() => { held.recipient = null; held.matches = []; }}>✕</button>
              </div>
            {:else}
              <input type="search" maxlength={MAX_NAME} placeholder={word("UI/ActivatePlex/SearchHint")} value={held.query}
                oninput={(event) => void searchRecipients(event.currentTarget.value)} />
              {#if held.missing}<p role="alert">{word("UI/VirtualGoodsStore/Purchase/NoRecipientErrorBody")}</p>{/if}
              {#if held.matches.length}
                <ul class="gift-matches">
                  {#each held.matches as match (match.characterID)}
                    <li><button type="button" data-gift-match={match.characterID}
                      onclick={() => { held.recipient = match; held.query = ""; held.matches = []; held.missing = false; }}>{match.name}</button></li>
                  {/each}
                </ul>
              {/if}
            {/if}
            <input type="text" maxlength={MAX_SUBJECT} placeholder={word("UI/VirtualGoodsStore/GiftingSubjectPlaceholder")} bind:value={held.subject} />
            <textarea maxlength={MAX_MESSAGE} rows="3" placeholder={word("UI/VirtualGoodsStore/GiftingMessagePlaceholder")} bind:value={held.message}></textarea>
            <span class="gift-counter">{held.message.length}/{MAX_MESSAGE}</span>
          </div>
        {/if}
      {:else if opened.panel === "processing"}
        <p role="status">{word("UI/VirtualGoodsStore/Purchase/Processing")}</p>
      {:else}
        <div class="purchase-result" role="status">
          <img src={clientTexture(opened.panel === "success" ? "res:/UI/Texture/vgs/purchase_success_fg.png" : "res:/UI/Texture/vgs/purchase_fail_fg.png")} alt="" width="72" height="64" />
          <strong>{word(opened.panel === "success" ? "UI/VirtualGoodsStore/Purchase/Completed" : "UI/VirtualGoodsStore/Purchase/Failed")}</strong>
          {#if opened.panel === "success"}
            {#each successLines(offer, opened.giftedTo) as line}<p>{line}</p>{/each}
            <button type="button" onclick={continueShopping}>{word("UI/VirtualGoodsStore/ContinueShopping")}</button>
          {:else}
            <p>{word("UI/VirtualGoodsStore/Purchase/FailureReasonUnknown")}</p>
            <button type="button" class="minor" onclick={() => (opened = null)}>Close</button>
          {/if}
        </div>
      {/if}
    </section>
  {:else}
  <ul class="offers" aria-label="Store offers">
    {#each offers as offer (offer.id)}
      <li data-offer-id={offer.id}>
        <button type="button" class="offer-open" onclick={() => openOffer(offer)}>
          <h2>{offer.name}</h2>
          {#if offer.description}<p>{offer.description}</p>{/if}
          {#if offer.plexPrice !== null}<span class="price">{offer.plexPrice.toLocaleString()} PLEX</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
  {/if}
</div>

<style>
  .new-eden-store { padding: 16px; }
  .store-controls { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
  .paragon-banner { width: 100%; display: flex; align-items: center; gap: 14px; margin-bottom: 14px; padding: 14px; text-align: start; border-color: #5c9da8; background: #5c9da81a; }
  .paragon-banner img { flex: none; }
  .paragon-banner strong, .paragon-banner span { display: block; }
  .paragon-banner strong + span { margin-top: 4px; }
  .offers { list-style: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); padding: 0; margin: 0; gap: 10px; }
  .offers li { padding: 12px; border: 1px solid var(--line, #39444b); }
  h2 { font-size: 1rem; margin: 0; }
  li p { margin: 6px 0 0; }
  [role="alert"] { color: #fc9c95; }
  .offer-open { display: block; width: 100%; text-align: start; background: none; border: none; padding: 0; color: inherit; }
  .price { display: block; margin-top: 6px; }
  .offer-detail { padding: 12px; border: 1px solid var(--line, #39444b); }
  .offer-detail > p { margin: 6px 0 12px; }
  .purchase-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .purchase-row input { width: 4em; margin-inline-start: 6px; }
  .gift-panel { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
  .gift-recipient { display: flex; align-items: center; gap: 8px; }
  .gift-matches { list-style: none; padding: 0; margin: 0; max-height: 10em; overflow-y: auto; }
  .gift-counter { align-self: flex-end; opacity: 0.6; font-size: 12px; }
  .purchase-result { display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
</style>

<script lang="ts">
  import { onMount } from "svelte";
  import { bridgeAsk, getGlobalConfig, publicGatewayRequest } from "../app/api.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { isListValue, readDictEntry, readKeyVal } from "../bridge/wire.ts";

  let { store, flow, onShowStore, onOpenVault }: { store: ClientStore; flow: AppFlow; onShowStore?: () => void; onOpenVault?: () => void } = $props();
  const words = $derived(store.words);
  const station = $derived(store.station);
  type Offer = { id: number; name: string; quantity: number; price: number; currency: string };
  let offers = $state<Offer[] | null>(null);
  let loading = $state(true);
  let error = $state("");
  let mounted = false;

  async function load() {
    loading = true;
    error = "";
    try {
      const options = flow.requestOptions();
      const read = bridgeAsk(options);
      const funnel = "fake_china_funnel_enabled";
      const [config, enabled] = await Promise.all([
        getGlobalConfig([funnel], options).catch(() => null),
        read("FastCheckoutService", "IsFastCheckoutEnabledForUser", []),
      ]);
      if (!mounted) return;
      if (enabled === false || enabled === 0 || String(config?.values[funnel]) === "1") {
        offers = [];
        onShowStore?.();
        return;
      }
      const raw = readDictEntry(await read("FastCheckoutService", "GetOffersForUser", []), "plex");
      if (!isListValue(raw)) throw new Error("The PLEX offer list is unavailable.");
      offers = raw.items.flatMap(row => {
        const id = Number(readKeyVal(row, "id"));
        const quantity = Number(readKeyVal(row, "quantity"));
        const price = Number(readKeyVal(row, "price"));
        const currency = readKeyVal(row, "currency");
        const name = readKeyVal(row, "name");
        if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0 ||
            !Number.isFinite(price) || price < 0 || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return [];
        return [{ id, quantity, price, currency, name: typeof name === "string" ? plainText(name).trim() : "" }];
      }).sort((left, right) => left.quantity - right.quantity || left.id - right.id);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "The PLEX offer list is unavailable.";
    } finally {
      loading = false;
    }
  }

  // fastcheckout/client/purchaseView.py PlexPurchaseView: the chosen offer, its taxed cost
  // (store_payment_svc.get_taxed_price_info over the default quick-pay token), the password panel, then Completed or Failed.
  const CHECKOUT_WORDS: Record<string, string> = {
    "UI/FastCheckout/ItemsLabel": "Items",
    "UI/OmegaUpsell/TaxAmount": "Tax",
    "UI/FastCheckout/PasswordLabel": "Enter your password to confirm the purchase",
    "UI/FastCheckout/PasswordHint": "Password",
    "UI/FastCheckout/Purchase": "Purchase",
    "UI/VirtualGoodsStore/Purchase/Completed": "Purchase Completed",
    "UI/FastCheckout/PLEXPurchaseSuccessSubText": "Your PLEX has been added to your PLEX Vault.",
    "UI/VirtualGoodsStore/Purchase/Failed": "Purchase Failed",
    "UI/FastCheckout/ErrorPurchaseFailed": "The purchase failed.",
    "UI/FastCheckout/ErrorPurchaseFailedButton": "OK",
    "UI/FastCheckout/RedeemButtonLabel": "Redeem",
    "UI/FastCheckout/SellNow": "Sell Now",
    "UI/VirtualGoodsStore/ContinueShopping": "Continue Shopping",
    "UI/Common/Buttons/Back": "Back",
  };
  const word = (label: string) => plainText($words.templates[label] || CHECKOUT_WORDS[label] || label);
  type Cost = { catalog: number; tax: number; total: number; ratePoints: number; currency: string };
  let chosen = $state<{ offer: Offer; cost: Cost | null; token: number | null; panel: "password" | "loading" | "success" | "failure"; failure: string } | null>(null);
  let password = $state("");
  const cents = (value: unknown) => {
    const number = typeof value === "string" ? Number(value) : value;
    return typeof number === "number" && Number.isFinite(number) ? number : 0;
  };
  const money = (amountInCents: number, currency: string) =>
    (amountInCents / 100).toLocaleString(undefined, { style: "currency", currency });

  async function choose(offer: Offer) {
    flow.requestWords(Object.keys(CHECKOUT_WORDS));
    password = "";
    const held = { offer, cost: null as Cost | null, token: null as number | null, panel: "password" as const, failure: "" };
    chosen = held;
    const options = flow.requestOptions();
    try {
      // get_default_quick_pay_token_identifier: the first saved token, none when quick pay is off
      const tokens = await publicGatewayRequest("eve_public.payment.token.api.GetQuickPayRequest", {}, options);
      const list = tokens.statusCode === 200 && tokens.payload && typeof tokens.payload === "object" && "tokens" in tokens.payload &&
        Array.isArray(tokens.payload.tokens) ? tokens.payload.tokens : [];
      const first = list.map(row => cents(row && typeof row === "object" && !Array.isArray(row) && "sequential" in row ? row.sequential : 0)).find(id => id > 0) ?? null;
      // _get_taxed_price_info: the legacy price rounded to cents, the CostRequest's taxed cost for that token
      const catalog = Math.round(offer.price * 100);
      const answer = await publicGatewayRequest("eve_public.payment.purchase.api.CostRequest", {
        catalog_amount_in_cents: catalog, currency: offer.currency, ...(first ? { token: { sequential: first } } : {}),
      }, options);
      const cost = answer.statusCode === 200 && answer.payload && typeof answer.payload === "object" && "cost" in answer.payload ? answer.payload.cost : null;
      if (chosen?.offer.id !== offer.id) return;
      chosen.token = first;
      if (cost && typeof cost === "object" && !Array.isArray(cost)) {
        const field = (name: string) => cents((cost as Record<string, unknown>)[name]);
        chosen.cost = { catalog: field("catalog_amount_in_cents") || catalog, tax: field("tax_amount_in_cents"),
          total: field("total_amount_in_cents") || catalog, ratePoints: field("tax_rate_points"),
          currency: typeof (cost as Record<string, unknown>).currency === "string" ? String((cost as Record<string, unknown>).currency) : offer.currency };
      }
    } catch {
      // The cost stays unread; send_purchase_confirmation refuses without it (PlexPurchaseFailed).
    }
  }

  async function confirmPurchase() {
    const held = chosen;
    // send_purchase_confirmation: nothing without a password; the password is a confirmation and is not sent
    if (!held || held.panel !== "password" || !password) return;
    held.panel = "loading";
    try {
      if (!held.cost || !held.token) throw new Error("UI/FastCheckout/ErrorPurchaseFailed");
      const answer = await publicGatewayRequest("eve_public.payment.purchase.api.TokenRequest", {
        order: { offer: { store_offer: String(held.offer.id) }, quantity: 1, cost: {
          catalog_amount_in_cents: held.cost.catalog, tax_amount_in_cents: held.cost.tax, total_amount_in_cents: held.cost.total,
          tax_rate_points: held.cost.ratePoints, currency: held.cost.currency } },
        token: { sequential: held.token },
      }, { ...flow.requestOptions(), confirm: true });
      if (answer.statusCode !== 200) {
        // request_messenger: 400 carries its message, anything else is the generic failure
        throw new Error(answer.statusCode === 400 && answer.statusMessage ? answer.statusMessage : "UI/FastCheckout/ErrorPurchaseFailed");
      }
      if (chosen === held) held.panel = "success";
    } catch (cause) {
      if (chosen !== held) return;
      held.failure = cause instanceof Error ? cause.message : "UI/FastCheckout/ErrorPurchaseFailed";
      held.panel = "failure";
    } finally {
      password = "";
    }
  }

  onMount(() => {
    mounted = true;
    void load();
    return () => { mounted = false; };
  });
</script>

<div class="plex-checkout">
  {#if loading}<p role="status">Loading PLEX offers…</p>{/if}
  {#if error}
    <p role="alert">{error}</p>
    <button type="button" onclick={() => void load()}>Retry</button>
  {/if}
  {#if !loading && !error && offers?.length === 0}<p role="status">This server has no PLEX checkout offers.</p>{/if}
  {#if chosen}
    {@const offer = chosen.offer}
    <section class="checkout-purchase" data-checkout-offer={offer.id} data-checkout-panel={chosen.panel}>
      {#if chosen.panel === "password"}<button type="button" class="minor" onclick={() => (chosen = null)}>{word("UI/Common/Buttons/Back")}</button>{/if}
      <strong class="items">{word("UI/FastCheckout/ItemsLabel")}</strong>
      <div class="line"><span>{offer.name || `${offer.quantity.toLocaleString()} PLEX`}</span>
        <span>{offer.price.toLocaleString(undefined, { style: "currency", currency: offer.currency })}</span></div>
      {#if chosen.cost}
        <div class="line"><span>{word("UI/OmegaUpsell/TaxAmount")}</span><span data-checkout-tax>{money(chosen.cost.tax, chosen.cost.currency)}</span></div>
        <div class="total" data-checkout-total>{money(chosen.cost.total, chosen.cost.currency)}</div>
      {/if}
      {#if chosen.panel === "password"}
        <form class="password-panel" onsubmit={(event) => { event.preventDefault(); void confirmPurchase(); }}>
          <label>{word("UI/FastCheckout/PasswordLabel")}
            <input type="password" maxlength="128" autocomplete="current-password" placeholder={word("UI/FastCheckout/PasswordHint")} bind:value={password} />
          </label>
          <button type="submit">{word("UI/FastCheckout/Purchase")}</button>
        </form>
      {:else if chosen.panel === "loading"}
        <p role="status">…</p>
      {:else if chosen.panel === "success"}
        <div class="result" role="status">
          <strong>{word("UI/VirtualGoodsStore/Purchase/Completed")}</strong>
          <p>{word("UI/FastCheckout/PLEXPurchaseSuccessSubText")}</p>
          <div class="buttons">
            {#if $station.online?.stationID != null || $station.online?.structureID != null}
              <button type="button" class="minor" onclick={() => void flow.openVaultPlexSale().catch(() => {})}>{word("UI/FastCheckout/SellNow")}</button>
            {/if}
            <button type="button" onclick={() => { chosen = null; onOpenVault?.(); }}>{word("UI/FastCheckout/RedeemButtonLabel")}</button>
          </div>
        </div>
      {:else}
        <div class="result" role="alert">
          <strong>{word("UI/VirtualGoodsStore/Purchase/Failed")}</strong>
          <p>{chosen.failure.startsWith("UI/") ? word(chosen.failure) : chosen.failure}</p>
          <button type="button" onclick={() => (chosen = null)}>{word("UI/FastCheckout/ErrorPurchaseFailedButton")}</button>
        </div>
      {/if}
    </section>
  {:else if offers?.length}
    <ul aria-label="PLEX offers">
      {#each offers as offer (offer.id)}
        <li data-offer-id={offer.id} data-quantity={offer.quantity}>
          <button type="button" class="offer-open" onclick={() => void choose(offer)}>
            <h2>{offer.name || `${offer.quantity.toLocaleString()} PLEX`}</h2>
            <span>{offer.price.toLocaleString(undefined, { style: "currency", currency: offer.currency })}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .plex-checkout { padding: 14px; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 8px; }
  li { border: 1px solid var(--line, #39444b); padding: 12px; }
  h2 { font-size: 1rem; margin: 0 0 8px; }
  [role="alert"] { color: #fc9c95; }
  .offer-open { display: block; width: 100%; text-align: start; background: none; border: none; padding: 0; color: inherit; }
  .checkout-purchase { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--line, #39444b); padding: 12px; }
  .line { display: flex; justify-content: space-between; gap: 12px; }
  .total { align-self: flex-end; font-size: 1.6rem; }
  .password-panel { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
  .password-panel label { display: flex; flex-direction: column; gap: 4px; flex: 1; }
  .result { display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
  .result.buttons, .buttons { display: flex; gap: 8px; }
  .result[role="alert"] { color: inherit; }
</style>

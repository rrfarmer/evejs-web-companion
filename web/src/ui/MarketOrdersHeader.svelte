<script lang="ts">
  // The Market Orders window's own part of its header (marketOrdersWnd.py, TabNavigationWindowHeader): its pages as tabs in
  // place of a caption, and the More menu with the files of the pilot's and the corporation's orders.
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { canReadCorporationOrders } from "../bridge/market.ts";
  import type { ContextEntry } from "../play/contextMenu.ts";
  import { marketOrdersPage, showMarketOrdersPage, type MarketOrdersPage } from "./marketOrderPages.ts";
  import { MARKET_WORDS, marketWord } from "./marketWords.ts";
  import WindowMenuButton from "./WindowMenuButton.svelte";

  let { part, id, store, flow, offers }: {
    part: "tabs" | "menu"; id: string; store: ClientStore; flow: AppFlow; offers: { lock: boolean; light: boolean; collapse: boolean };
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words, station = store.station;
  const page = marketOrdersPage;
  // svelte-ignore state_referenced_locally
  flow.requestWords(Object.keys(MARKET_WORDS));
  const word = (label: string): string => marketWord($words.templates, label);
  const corporation = $derived(canReadCorporationOrders($station.online?.corpRole));
  const tabs = $derived<readonly (readonly [MarketOrdersPage, string])[]>([
    ["orders", "UI/Market/Orders/MyOrders"], ...(corporation ? [["corporation", "UI/Market/Orders/CorporationOrders"] as const] : []),
    ["history", "UI/Market/Orders/MyOrderHistory"]]);
  $effect(() => { if ($page === "corporation" && !corporation) showMarketOrdersPage("orders"); });

  /** marketOrdersUtil.ExportToFile */
  async function exportOrders(ofCorporation: boolean): Promise<void> {
    const say = (text: string) => flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", text]] }, text);
    try {
      const text = await flow.exportMarketOrders(ofCorporation);
      if (text === null) { say(word("UI/Market/MarketWindow/ExportNoData")); return; }
      const time = new Date().toISOString().slice(0, 19).replaceAll("-", ".").replace("T", " ").replaceAll(":", "");
      const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      Object.assign(document.createElement("a"), { href: url, download: `${word(ofCorporation ? "UI/Market/Orders/CorporationOrders" : "UI/Market/Orders/MyOrders")}-${time}.txt` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause));
    }
  }
  const exports = (): readonly ContextEntry[] => [
    { label: word("Tooltips/Market/MarketMyOrdersExportButton"), run: () => void exportOrders(false) },
    ...(corporation ? [{ label: word("Tooltips/Market/MarketCorpOrdersExport"), run: () => void exportOrders(true) }] : []),
  ];
</script>

{#if part === "menu"}
  <WindowMenuButton {id} {store} {flow} {offers} own={exports} />
{:else}
  <nav class="client-tabs">
    {#each tabs as [name, label] (name)}
      <button type="button" class:active={$page === name} aria-pressed={$page === name} onpointerdown={(event) => event.stopPropagation()} onclick={() => showMarketOrdersPage(name)}>{word(label)}</button>
    {/each}
  </nav>
{/if}

<style>
  nav.client-tabs { align-self: stretch; height: auto; box-shadow: none; }
  nav.client-tabs.client-tabs > button { height: 100%; }
</style>

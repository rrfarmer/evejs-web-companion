<script lang="ts">
  // The market window's own part of its header (marketbase.RegionalMarket, wallet_balance.py): the ISK button that opens the
  // wallet, the balance of the wallet the pilot chose, and the More menu with that choice and the ticker's.
  import { onDestroy, onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { canReceiveCorporationWealth } from "../bridge/corporationWealth.ts";
  import { formatIsk } from "../bridge/market.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { keepMarketSetting, marketSetting, marketSettingsChanged } from "./marketSettings.ts";
  import { MARKET_WORDS, marketWord } from "./marketWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { applyWindowFlags, windowActionEntries, WINDOW_ACTION_WORDS } from "./windowFlags.ts";

  let { id, store, flow, offers, onOpenWallet, onCaption }: {
    id: string; store: ClientStore; flow: AppFlow; offers: { lock: boolean; light: boolean; collapse: boolean }; onOpenWallet: () => void;
    onCaption: (caption: string) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words, names = store.names, flight = store.flight, identity = store.session, station = store.station, personal = flow.personalWalletChanged, corporate = flow.corporationWealthChanged;
  // svelte-ignore state_referenced_locally
  flow.requestWords([...Object.keys(MARKET_WORDS), ...WINDOW_ACTION_WORDS]);
  const word = (label: string): string => marketWord($words.templates, label);

  // "<region> Regional Market" (RegionalMarket.UpdateCaption)
  const regionID = $derived.by(() => {
    const systemID = $flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null;
    return systemID === null ? null : flow.systemRegion(systemID);
  });
  $effect(() => { if (regionID !== null) flow.requestNames([{ kind: "region", id: regionID }]); });
  $effect(() => {
    const regionName = regionID === null ? "" : resolvedName($names.resolved, "region", regionID, "");
    onCaption(regionName === "" ? "" : marketWord($words.templates, "UI/Market/MarketQuote/RegionalMarket", { regionName }));
  });

  /** The corporation's master wallet. */
  const DIVISION = 1000;
  const changed = marketSettingsChanged;
  const chosen = $derived((void $changed, marketSetting($identity.accountID, "selected_market_wallet_balance", "personal")));
  const readable = $derived(canReceiveCorporationWealth($station.online?.corpRole, DIVISION));
  let own = $state<number | null>(null);
  let corporation = $state<number | null>(null);
  $effect(() => {
    if (!$station.online) return;
    void flow.pilotWealth().then((balance) => { own = balance; }).catch(() => {});
  });
  $effect(() => {
    if (chosen !== "corporation" || !readable) { corporation = null; return; }
    void $corporate;
    let current = true;
    void flow.corporationWealth(DIVISION).then((balance) => { if (current) corporation = balance; }).catch(() => {});
    return () => { current = false; };
  });
  const balance = $derived(chosen === "corporation" ? corporation : $personal && $personal.characterID === $station.online?.characterID ? $personal.balance : own);

  const menu = new ContextMenu();
  onMount(() => applyWindowFlags(id));
  onDestroy(() => menu.close());
  function open(event: MouseEvent): void {
    const button = event.currentTarget as HTMLButtonElement;
    if (menu.isOpen) { menu.close(); return; }
    const box = button.getBoundingClientRect();
    const account = $identity.accountID;
    const ticker = marketSetting(account, "market_ticker_enabled", true);
    const wallet = (label: string, value: string): ContextEntry => ({ label: word(label), checked: chosen === value, run: () => keepMarketSetting(account, "selected_market_wallet_balance", value) });
    menu.open(box.left, box.bottom, [
      ...windowActionEntries(id, (label, fallback) => marketWord($words.templates, label) || fallback, offers), null,
      { label: word("UI/Market/WalletBalanceOptionsMenuTitle"), icon: "res:/UI/Texture/eveicon/category_icons/isk_16px.png",
        sub: [wallet("UI/Market/PersonalWallet", "personal"), wallet("UI/Market/CorporationWallet", "corporation")] },
      { label: word("UI/Market/ShowMarketTicker"), checked: ticker, checkbox: true, hint: word("UI/Market/TickerHint"),
        run: () => keepMarketSetting(account, "market_ticker_enabled", !ticker) },
    ], button);
  }
</script>

<span class="market-balance">
  <button type="button" title={word("UI/Commands/OpenWallet")} aria-label={word("UI/Commands/OpenWallet")} onpointerdown={(event) => event.stopPropagation()} onclick={onOpenWallet}>
    <img src="/client-res/ui/texture/eveicon/category_icons/isk_16px.png" alt="" />
  </button>
  <span class:unknown={balance === null}>{balance === null ? word("UI/Market/WalletBalanceUnavailable") : formatIsk(balance.toFixed(2)).replace(/\.\d\d(?= ISK)/, "")}</span>
</span>
<button type="button" class="win-btn win-more" title={word("UI/Common/More")} aria-label={word("UI/Common/More")}
  aria-haspopup="menu" aria-expanded="false" onpointerdown={(event) => event.stopPropagation()} onclick={open}></button>

<style>
  .market-balance { display: flex; align-items: center; gap: 4px; margin-right: 8px; color: rgba(255, 255, 255, 0.5); font-size: 12px; letter-spacing: 0; white-space: nowrap; }
  .market-balance button { display: grid; place-items: center; width: 24px; height: 24px; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; cursor: pointer; opacity: 0.8; }
  .market-balance button:hover { opacity: 1; }
  .market-balance img { width: 16px; height: 16px; }
  .unknown { color: rgba(255, 255, 255, 0.25); }
</style>

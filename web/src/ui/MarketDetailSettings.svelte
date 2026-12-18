<script lang="ts">
  // MarketBase.DetailsSettingsMenu: what the order lists leave out, whether the pilot's own orders are marked, and whether
  // the lists read themselves again. A panel beside its button, in the browser's top layer.
  import { keepMarketSetting, marketSetting, marketSettingsChanged } from "./marketSettings.ts";
  import MarketNumberField from "./MarketNumberField.svelte";
  import { MARKET_LIMITS, MARKET_SWITCHES, type MarketLimitKey } from "./marketDetailSettings.ts";

  let { accountID, word, anchor, onClose }: {
    accountID: number | null | undefined; word: (label: string) => string; anchor: HTMLElement; onClose: () => void;
  } = $props();

  const changed = marketSettingsChanged;
  const setting = <T extends number | boolean>(key: string, own: T): T => (void $changed, marketSetting(accountID, key, own));
  const keep = (key: string, value: number | boolean): void => keepMarketSetting(accountID, key, value);
  let panel = $state<HTMLElement | null>(null);
  let left = $state(0);
  let top = $state(0);
  $effect(() => {
    if (!panel) return;
    panel.showPopover?.();
    const button = anchor.getBoundingClientRect(), own = panel.getBoundingClientRect();
    left = Math.max(4, Math.min(button.left, innerWidth - own.width - 4));
    top = Math.max(4, Math.min(button.bottom + 2, innerHeight - own.height - 4));
    const away = (event: PointerEvent): void => {
      if (!panel?.contains(event.target as Node) && !anchor.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent): void => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    };
  });
  function reset(): void {
    for (const limit of MARKET_LIMITS) for (const key of [limit.key, `minEdit_${limit.key}`, `maxEdit_${limit.key}`]) keepMarketSetting(accountID, key, null);
    for (const key of Object.keys(MARKET_SWITCHES)) keepMarketSetting(accountID, key, null);
  }
</script>

{#snippet between(key: MarketLimitKey)}
  {@const limit = MARKET_LIMITS.find((each) => each.key === key)!}
  <div class="limit" title={limit.hint ? word(limit.hint) : undefined}>
    <label><input type="checkbox" checked={setting(key, false)} onchange={(event) => keep(key, event.currentTarget.checked)} />{word(limit.label)}</label>
    <MarketNumberField compact width={84} label={`${word(limit.label)} min`} value={setting(`minEdit_${key}`, limit.min)} min={limit.least} decimals={limit.decimals} onchange={(value) => keep(`minEdit_${key}`, value)} />
    <span>-</span>
    <MarketNumberField compact width={84} label={`${word(limit.label)} max`} value={setting(`maxEdit_${key}`, limit.max)} min={limit.least} decimals={limit.decimals} onchange={(value) => keep(`maxEdit_${key}`, value)} />
  </div>
{/snippet}
{#snippet toggle(key: keyof typeof MARKET_SWITCHES)}
  <label><input type="checkbox" checked={setting(key, MARKET_SWITCHES[key].on)} onchange={(event) => keep(key, event.currentTarget.checked)} />{word(MARKET_SWITCHES[key].label)}</label>
{/snippet}

<div class="settings" bind:this={panel} popover="manual" role="dialog" aria-label={word("UI/Market/Marketbase/DetailFilters")} style:left={`${left}px`} style:top={`${top}px`}>
  {@render between("market_filter_price")}
  {@render between("market_filter_jumps")}
  {@render between("market_filter_quantity")}
  <p>{word("UI/Market/Marketbase/ShowOrdersIn")}</p>
  <div class="kinds">{@render toggle("market_filter_highsec")}{@render toggle("market_filter_lowsec")}{@render toggle("market_filter_zerosec")}</div>
  {@render between("market_filters_sellorderdev")}
  {@render between("market_filters_buyorderdev")}
  <hr />
  {@render toggle("hilitemyorders")}
  {@render toggle("autorefresh")}
  <button type="button" onclick={reset}>{word("UI/Browser/BrowserSettings/ResetCacheLocation")}</button>
</div>

<style>
  .settings { position: fixed; inset: auto; margin: 0; padding: 8px 12px; border: 0; background: rgba(6, 10, 12, 0.96); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1), 0 2px 12px rgba(0, 0, 0, 0.6); color: rgba(255, 255, 255, 0.75); font: 14px/18px "EVE Sans Neue", "Barlow Semi Condensed", "Segoe UI", sans-serif; }
  .limit { display: grid; grid-template-columns: minmax(150px, 1fr) auto auto auto; align-items: center; gap: 8px; min-height: 32px; }
  label { display: flex; align-items: center; gap: 8px; min-height: 24px; margin: 0; color: inherit; font-size: 14px; white-space: nowrap; cursor: pointer; }
  input[type="checkbox"] { width: 14px; height: 14px; min-height: 0; margin: 0; accent-color: var(--theme-focus, #58a7bf); }
  p { margin: 8px 0 0; color: rgba(255, 255, 255, 0.5); }
  .kinds { display: flex; gap: 16px; }
  hr { margin: 8px 0; border: 0; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .settings > button { display: block; width: 100%; min-height: 0; height: 24px; padding: 0 0 0 22px; border: 0; background: none; box-shadow: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .settings > button:hover { color: #fff; background: rgba(255, 255, 255, 0.06); }
</style>

<script lang="ts">
  // The line of prices along the market's foot (market/ticker.py MarketTicker): 28 high, its entries moving to the left
  // at 20 pixels a second and standing still under the pointer. It shows the client's own list of items, or the types of
  // the quickbar folder the pilot chose with four that are always there; an item without a week of trade is left out.
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { tickerFigures, type TickerFigures } from "../bridge/marketFilters.ts";
  import { typesInFolder } from "../bridge/marketQuickbar.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { onDestroy } from "svelte";
  import { marketQuickbar } from "./marketQuickbar.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, word, folderID, onSelect, onReset }: {
    store: ClientStore; flow: AppFlow; word: (label: string) => string;
    /** The quickbar folder shown in place of the client's list; null for none. */
    folderID: number | null;
    onSelect: (typeID: number) => void;
    onReset: () => void;
  } = $props();

  const ALWAYS = [44992, 40520, 40519, 45635];
  const USUAL = [44992, 40520, 52568, 36, 9848, 28606, 21815, 28668, 25624, 17888, 16681, 34, 17918, 39, 33681, 28366, 40519,
    25591, 38, 17887, 25619, 40, 16274, 16275, 16272, 28758, 16273, 35, 17889, 21096, 33475, 45635];
  const SPEED = 20;
  const MOST = 16;

  // svelte-ignore state_referenced_locally
  const names = store.names;
  const quickbar = marketQuickbar;
  const typeIDs = $derived.by(() => {
    const chosen = folderID === null ? [] : typesInFolder($quickbar, folderID).slice(0, 50);
    return chosen.length ? [...new Set([...chosen, ...ALWAYS])] : USUAL;
  });
  let entries = $state.raw<readonly (TickerFigures & { readonly typeID: number })[] | null>(null);
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const systemID = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  let shownTypes: readonly number[] | null = null;
  $effect(() => {
    const asked = typeIDs;
    // The prices are the region's (flow.marketHistories): looked at again in another system, the line moving on until then.
    void systemID;
    let current = true;
    if (shownTypes !== asked) entries = null;
    shownTypes = asked;
    void flow.marketHistories(asked).then((histories) => {
      if (!current) return;
      const shown = asked.flatMap((typeID) => {
        const figures = tickerFigures(histories.get(typeID) ?? []);
        return figures ? [{ ...figures, typeID }] : [];
      }).slice(0, MOST);
      flow.requestNames(shown.map(({ typeID }) => ({ kind: "type" as const, id: typeID })));
      entries = shown;
    }).catch(() => { if (current) entries = []; });
    return () => { current = false; };
  });

  // The line moves as a whole, and its first entry goes to the end as it leaves: the same entries are drawn twice, and the
  // line starts again where the second run takes the first one's place.
  let line = $state<HTMLElement | null>(null);
  let box = $state<HTMLElement | null>(null);
  let runWidth = $state(0);
  let boxWidth = $state(0);
  $effect(() => {
    if (!line || !box || !entries?.length) return;
    const first = line.firstElementChild as HTMLElement, frame = box;
    const measure = () => { runWidth = first.offsetWidth; boxWidth = frame.clientWidth; };
    const watched = new ResizeObserver(measure);
    watched.observe(first);
    watched.observe(frame);
    measure();
    return () => watched.disconnect();
  });
  const copies = $derived(runWidth > 0 ? Math.ceil(boxWidth / runWidth) + 1 : 1);

  /** LineGraph over the week, 36 wide and 14 high. */
  function weekLine(week: readonly number[]): string {
    const least = Math.min(...week), span = Math.max(...week) - least;
    return week.map((price, at) => `${at ? "L" : "M"}${(at * 6).toFixed(1)},${(span > 0 ? 13 - (price - least) / span * 12 : 13).toFixed(1)}`).join("");
  }
  const changeText = (change: number): string => `${(change * 100).toFixed(2)}%`;
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ticker" bind:this={box} oncontextmenu={(event) => { event.preventDefault(); menu.open(event.clientX, event.clientY, [{ label: word("UI/Market/TickerReset"), run: onReset }]); }}>
  {#if entries !== null && entries.length === 0}
    <span class="none">{word("UI/Market/TickerNoItems")}</span>
  {:else if entries}
    <div class="line" bind:this={line} style:--run={`${-runWidth}px`} style:animation-duration={`${runWidth / SPEED}s`} class:moving={runWidth > 0}>
      {#each { length: copies } as _, copy (copy)}
        <div class="run" aria-hidden={copy > 0}>
          {#each entries as entry, at (entry.typeID)}
            {@const name = resolvedName($names.resolved, "type", entry.typeID, "")}
            <button type="button" tabindex={copy > 0 ? -1 : 0} style:animation-delay={`${at * 0.1}s`} onclick={() => onSelect(entry.typeID)}>
              <TypeIcon typeID={entry.typeID} {name} size="sm" />
              <span>{name} {entry.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ISK
                <b class:down={entry.change < 0}>{changeText(entry.change)}</b></span>
              <svg width="36" height="14" viewBox="0 0 36 14" aria-hidden="true"><path d={weekLine(entry.week)} /></svg>
            </button>
          {/each}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ticker { position: relative; flex: none; height: 28px; overflow: hidden; background: rgba(0, 0, 0, 0.25); }
  .line { display: flex; width: max-content; height: 100%; }
  .line.moving { animation: ticker-run linear infinite; }
  .ticker:hover .line { animation-play-state: paused; }
  @keyframes ticker-run { to { transform: translateX(var(--run)); } }
  .run { display: flex; flex: none; }
  .run button { display: flex; align-items: center; gap: 4px; height: 28px; min-height: 0; padding: 0 0 0 8px; border: 0; background: none; box-shadow: none; color: rgba(255, 255, 255, 0.75); font: inherit; font-size: 13px; letter-spacing: 0; text-transform: uppercase; white-space: nowrap; cursor: pointer; animation: ticker-in 0.3s both; }
  .run button:hover { color: #fff; background: none; }
  @keyframes ticker-in { from { opacity: 0; } }
  .run b { font-weight: 400; color: #8bc34a; }
  .run b.down { color: #ff5050; }
  .run svg { margin: 0 4px; }
  .run path { fill: none; stroke: rgba(255, 255, 255, 0.6); }
  .none { position: absolute; inset: 0; display: grid; place-items: center; opacity: 0.6; text-transform: uppercase; }
  @media (prefers-reduced-motion: reduce) { .line.moving { animation: none; } }
</style>

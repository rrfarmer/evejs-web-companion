<script module lang="ts">
  /** The days in view, kept while the page is open (marketGraph.py _cachedRange): the first and last place in the year. */
  let keptRange: readonly [number, number] | null = null;
</script>

<script lang="ts">
  // The market's Price History tab as the client draws it (pricehistorychart.py PriceHistory, marketGraph.py MarketGraph):
  // the graph at first, and a button under it that turns it into a table and back.
  //
  // The graph has the last 365 days with 30 in view. The months are at the top, the price at the left and the volume at the
  // right, its bars in the lower third. Dragging the graph or the window in the map under it moves the days in view, and
  // the edges of that window change how many there are. The wheel brings the price axis nearer or further, and Reset Axis
  // puts it back. The gear says which series are drawn.
  import { onDestroy } from "svelte";
  import type { MarketPriceHistoryRow } from "../store/types.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { keepMarketSetting, marketSetting, marketSettingsChanged } from "./marketSettings.ts";

  let { rows, word, isk, accountID }: {
    rows: readonly MarketPriceHistoryRow[];
    word: (label: string, args?: Record<string, string | number>) => string;
    isk: (value: string | number | null) => string;
    accountID: number | null | undefined;
  } = $props();

  const TIME_OPTIONS = [5, 10, 30, 90, 180, 365] as const;
  const COLORS = ["rgb(0, 63, 79)", "rgb(25, 102, 122)", "rgb(21, 169, 207)", "rgb(145, 70, 0)", "rgb(207, 111, 21)"] as const;
  const TOP = 30, LEFT = 70, RIGHT = 50, MAP = 56;
  let showTable = $state(false);
  let days = $state(90);

  const changed = marketSettingsChanged;
  const setting = (name: string): boolean => (void $changed, marketSetting(accountID, `market_setting_${name}`, true));
  const dayMs = (day: bigint | null): number => (day === null ? NaN : Number(day / 10000n - 11644473600000n));
  const dateText = (day: bigint | null): string => {
    const ms = dayMs(day);
    return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10).replaceAll("-", ".") : "-";
  };
  const short = (amount: number): string => {
    const size = Math.abs(amount);
    if (size < 100) return amount.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const [by, unit] = size >= 1e11 ? [1e12, "T"] : size >= 1e8 ? [1e9, "B"] : size >= 1e5 ? [1e6, "M"] : size >= 1e4 ? [1e3, "K"] : [1, ""];
    return `${(Math.trunc(amount) / by).toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit}`;
  };
  /** How far the rows went under the heading row, which has no fill: they are cut off there. */
  let scrolled = $state(0);
  /** As the market service joined them: the server's newest part is last, whatever its day. */
  const ordered = $derived(rows);
  const tableRows = $derived(ordered.length > days ? ordered.slice(-(days + 1)) : ordered);
  const timeLabel = (count: number): string => count === 30 ? word("UI/Common/DateWords/Month") : count === 365 ? word("UI/Common/DateWords/Year")
    : count >= 90 ? `${count / 30} ${word("UI/Common/DateWords/Months")}` : `${count} ${word("UI/Common/DateWords/Days")}`;

  // --- The graph ---------------------------------------------------------------------------------------------------
  const moving = (values: readonly number[], of: (part: readonly number[]) => number, count: number) => values.map((_, at) => of(values.slice(Math.max(at - count, 0), at + 1)));
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const data = $derived.by(() => {
    const year = ordered.slice(-365);
    const average = year.map((day) => Number(day.average)), low = year.map((day) => Number(day.low)), high = year.map((day) => Number(day.high));
    const starts = year.flatMap((day, at) => {
      const date = new Date(dayMs(day.day));
      return date.getUTCDate() === 1 ? [{ at, label: date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) }] : [];
    });
    return { year, average, low, high, starts, volume: year.map((day) => day.volume), short: moving(average, mean, 5), long: moving(average, mean, 20),
      channelLow: moving(low, (part) => Math.min(...part), 5), channelHigh: moving(high, (part) => Math.max(...part), 5) };
  });
  const count = $derived(data.year.length);

  let width = $state(0);
  let height = $state(0);
  // svelte-ignore state_referenced_locally
  let range = $state.raw(keptRange);
  let axis = $state.raw<readonly [number, number] | null>(null);
  /** The days in view, as the axis has them: half a day before the first and after the last. */
  const view = $derived.by((): readonly [number, number] => {
    if (range && range[1] <= count && range[0] >= -0.5) return range;
    const shown = Math.min(range ? range[1] - range[0] : 30, count);
    return [count - shown - 0.5, count - 0.5];
  });
  function look(from: number, to: number): void {
    const size = Math.min(Math.max(to - from, 2), count);
    const start = Math.max(-0.5, Math.min(from, count - 0.5 - size));
    range = [start, start + size];
    keptRange = range;
  }

  const graph = $derived.by(() => {
    if (count === 0 || width < LEFT + RIGHT + 40 || height < 60) return null;
    const scaled = setting("scale_to_data");
    const first = Math.max(0, Math.trunc(view[0])), last = Math.min(count, Math.trunc(view[1]) + 1);
    const within = (values: readonly number[]) => (scaled ? values.slice(first, last) : values);
    const prices = [
      ...(setting("mediandayprice") ? within(data.average) : []), ...(setting("minmax") || setting("donchian") ? [...within(data.low), ...within(data.high)] : []),
      ...(setting("movingavg5") ? within(data.short) : []), ...(setting("movingavg20") ? within(data.long) : []),
    ].filter(Number.isFinite);
    const lowest = prices.length ? Math.min(...prices) : 0, highest = prices.length ? Math.max(...prices) : 1;
    const span = highest - lowest || Math.abs(highest) * 0.02 || 1;
    const [min, max] = axis ?? [lowest - span * 0.4, highest + span * 0.15];
    const most = Math.max(1, ...within(data.volume));
    const wide = width - LEFT - RIGHT;
    const x = (at: number): number => LEFT + (at - view[0]) / (view[1] - view[0]) * wide;
    const y = (price: number): number => (max - price) / (max - min) * height;
    const volumeY = (amount: number): number => height - amount / most * height * 0.3;
    const ticks = (from: number, to: number, wanted: number): number[] => {
      const rough = (to - from) / wanted, power = 10 ** Math.floor(Math.log10(rough));
      const step = [1, 2, 5, 10].map((times) => times * power).find((each) => each >= rough) ?? rough;
      const found: number[] = [];
      for (let tick = Math.ceil(from / step) * step; tick <= to + step / 1e6; tick += step) found.push(tick);
      return found;
    };
    const from = Math.max(0, first - 1), to = Math.min(count, last + 1);
    const line = (values: readonly number[]): string => values.slice(from, to).map((value, at) => `${at ? "L" : "M"}${x(from + at).toFixed(1)},${y(value).toFixed(1)}`).join("");
    const back = data.channelLow.slice(from, to).map((value, at) => `L${x(from + at).toFixed(1)},${y(value).toFixed(1)}`).reverse().join("");
    const places = Array.from({ length: to - from }, (_, at) => from + at);
    const day = wide / (view[1] - view[0]);
    return {
      min, max, x, y, places, bar: Math.max(2, Math.min(20, day * 0.9)), point: Math.max(2.5, Math.min(5, day * 0.25)), volumeY,
      prices: ticks(min, max, 10).filter((tick) => tick >= 0 && y(tick) > 4 && y(tick) < height - 6).map((tick) => ({ y: y(tick), label: short(tick) })),
      volumes: ticks(0, most, 3).filter((tick) => tick > 0).map((tick) => ({ y: volumeY(tick), label: short(tick) })),
      months: data.starts.filter(({ at }) => at >= view[0] && at <= view[1]).map(({ at, label }) => ({ x: x(at), label })),
      channel: `${line(data.channelHigh)}${back}Z`, short: line(data.short), long: line(data.long),
    };
  });
  const map = $derived.by(() => {
    if (count === 0 || width < 40) return null;
    const most = Math.max(...data.average, 1e-9), x = (at: number): number => (at + 0.5) / count * width;
    return {
      area: `M0,${MAP}${data.average.map((price, at) => `L${x(at).toFixed(1)},${(MAP - price / most * (MAP - 4)).toFixed(1)}`).join("")}L${width},${MAP}Z`,
      months: data.starts.map(({ at }) => x(at)), from: x(view[0]), to: x(view[1]),
    };
  });

  type Drag = { readonly kind: "graph" | "window" | "left" | "right"; readonly x: number; readonly y: number; readonly view: readonly [number, number]; readonly axis: readonly [number, number] | null };
  let drag: Drag | null = null;
  function grab(event: PointerEvent, kind: Drag["kind"]): void {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    drag = { kind, x: event.clientX, y: event.clientY, view, axis };
  }
  function move(event: PointerEvent): void {
    if (!drag || !graph) return;
    const moved = event.clientX - drag.x, [from, to] = drag.view;
    if (drag.kind === "graph") {
      const by = moved / (width - LEFT - RIGHT) * (to - from);
      look(from - by, to - by);
      if (drag.axis) {
        const up = (event.clientY - drag.y) / height * (drag.axis[1] - drag.axis[0]);
        axis = [drag.axis[0] + up, drag.axis[1] + up];
      }
      return;
    }
    const by = moved / width * count;
    if (drag.kind === "window") look(from + by, to + by);
    else if (drag.kind === "left") look(Math.max(-0.5, Math.min(from + by, to - 2)), to);
    else look(from, Math.min(count - 0.5, Math.max(to + by, from + 2)));
  }
  const release = (): void => { drag = null; };
  function wheel(event: WheelEvent): void {
    if (!graph) return;
    event.preventDefault();
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const at = graph.max - (event.clientY - box.top) / height * (graph.max - graph.min), by = event.deltaY > 0 ? 1.15 : 1 / 1.15;
    axis = [at - (at - graph.min) * by, at + (graph.max - at) * by];
  }

  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  const dayWord = (value: number): string => word("/Carbon/UI/Common/WrittenDateTimeQuantityShort/Day", { value });
  const SERIES: readonly (readonly [string, string, number?])[] = [["movingavg5", "ShowMovingAvg", 5], ["movingavg20", "ShowMovingAvg", 20], ["donchian", "ShowDonchianChannel"],
    ["mediandayprice", "ShowMedianDayPrice"], ["minmax", "ShowMinMax"], ["volume", "ShowVolume"], ["legend", "ShowLegend"]];
  function settings(event: MouseEvent): void {
    const button = event.currentTarget as HTMLButtonElement, box = button.getBoundingClientRect();
    const entry = (name: string, label: string, numDays?: number) => ({ label: word(`UI/Market/PriceHistory/${label}`, numDays ? { numDays: dayWord(numDays) } : {}),
      checked: setting(name), checkbox: true, run: () => keepMarketSetting(accountID, `market_setting_${name}`, !setting(name)) });
    menu.open(box.left, box.bottom, [entry("scale_to_data", "ScaleToData"), null, ...SERIES.map(([name, label, numDays]) => entry(name, label, numDays))], button);
  }
  const pointHint = (at: number): string => `${dateText(data.year[at]!.day)}\n${short(data.average[at]!)}`;
  const volumeHint = (at: number): string => word("UI/PriceHistory/VolumeHint", { date: dateText(data.year[at]!.day), orders: short(data.year[at]!.orders), quantity: short(data.volume[at]!) });
  const plain = (value: string | number | null): string => isk(value).replace(/\s*ISK$/, "");
</script>

<div class="price-history">
  {#if showTable}
    <div class="daily" onscroll={(event) => (scrolled = event.currentTarget.scrollTop)}>
      <table>
        <thead><tr>
          <th>{word("UI/Common/Date")}</th><th class="number">{word("UI/Market/PriceHistory")}</th>
          {#each ["Quantity", "LowestPrice", "HighestPrice", "AveragePrice"] as column (column)}<th class="number">{word(`UI/Market/PriceHistory/${column}`)}</th>{/each}
        </tr></thead>
        <tbody style:clip-path={`inset(${scrolled}px 0 0 0)`}>
          {#each tableRows as day, place (place)}
            <tr><td>{dateText(day.day)}</td><td class="number">{day.orders.toLocaleString("en-US")}</td><td class="number">{day.volume.toLocaleString("en-US")}</td>
              <td class="number">{plain(day.low)}</td><td class="number">{plain(day.high)}</td><td class="number">{plain(day.average)}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <div class="graph" bind:clientWidth={width}>
      {#if count > 0}
        {#if axis}<button type="button" class="client-btn compact ghost reset" onclick={() => (axis = null)}>{word("UI/Market/PriceHistory/ResetAxis")}</button>{/if}
        <button type="button" class="gear" aria-haspopup="menu" aria-label={word("UI/Market/Marketbase/PriceHistory")} onclick={settings}></button>
        <div class="months" style:height={`${TOP}px`}>{#each graph?.months ?? [] as month, at (at)}<span style:left={`${month.x}px`}>{month.label}</span>{/each}</div>
        {#if setting("legend")}
          <div class="legend">
            {#if setting("mediandayprice")}<span><i class="dot" style:background={COLORS[3]}></i>{word("UI/PriceHistory/MedianDayPrice")}</span>{/if}
            {#if setting("minmax")}<span><i class="bar"></i>{word("UI/PriceHistory/MinMax")}</span>{/if}
            {#if setting("movingavg5")}<span><i class="line" style:background={COLORS[2]}></i>{word("UI/PriceHistory/MovingAvg", { numDays: dayWord(5) })}</span>{/if}
            {#if setting("movingavg20")}<span><i class="line" style:background={COLORS[4]}></i>{word("UI/PriceHistory/MovingAvg", { numDays: dayWord(20) })}</span>{/if}
            {#if setting("donchian")}<span><i style:background="rgba(204, 204, 255, 0.25)"></i>{word("UI/PriceHistory/DonchianChannel")}</span>{/if}
            {#if setting("volume")}<span><i style:background={COLORS[0]}></i>{word("UI/PriceHistory/Volume")}</span>{/if}
          </div>
        {/if}
      {/if}
      <div class="area" bind:clientHeight={height}>
        {#if graph}
          <svg {width} {height} role="img" aria-label={word("UI/Market/Marketbase/PriceHistory")} onpointerdown={(event) => grab(event, "graph")} onpointermove={move} onpointerup={release} onpointercancel={release} onwheel={wheel}>
            <defs><clipPath id="price-history-days"><rect x={LEFT} y="0" width={Math.max(0, width - LEFT - RIGHT)} {height} /></clipPath></defs>
            {#each graph.prices as tick (tick.y)}<line class="rule" x1={LEFT} x2={width - RIGHT} y1={tick.y} y2={tick.y} /><text x={LEFT - 4} y={tick.y + 4} text-anchor="end">{tick.label}</text>{/each}
            {#each graph.months as month, at (at)}<line class="rule" x1={month.x} x2={month.x} y1="0" y2={height} />{/each}
            <g clip-path="url(#price-history-days)">
              {#if setting("volume")}{#each graph.places as at (at)}<rect class="volume" x={graph.x(at) - graph.bar / 2} y={graph.volumeY(data.volume[at]!)} width={graph.bar} height={height - graph.volumeY(data.volume[at]!)}><title>{volumeHint(at)}</title></rect>{/each}{/if}
              {#if setting("donchian")}<path class="channel" d={graph.channel} />{/if}
              {#if setting("movingavg20")}<path class="average" d={graph.long} stroke={COLORS[4]} />{/if}
              {#if setting("movingavg5")}<path class="average" d={graph.short} stroke={COLORS[2]} />{/if}
              {#if setting("minmax")}{#each graph.places as at (at)}<line class="spread" x1={graph.x(at)} x2={graph.x(at)} y1={graph.y(data.low[at]!)} y2={graph.y(data.high[at]!)} />{/each}{/if}
              {#if setting("mediandayprice")}{#each graph.places as at (at)}<circle cx={graph.x(at)} cy={graph.y(data.average[at]!)} r={graph.point} fill={COLORS[3]}><title>{pointHint(at)}</title></circle>{/each}{/if}
            </g>
            {#if setting("volume")}{#each graph.volumes as tick (tick.y)}<text x={width - RIGHT + 4} y={tick.y + 4}>{tick.label}</text>{/each}{/if}
          </svg>
        {/if}
      </div>
      {#if map}
        <svg class="map" {width} height={MAP} onpointermove={move} onpointerup={release} onpointercancel={release}>
          {#each map.months as at (at)}<line class="rule" x1={at} x2={at} y1="0" y2={MAP} />{/each}
          <path d={map.area} />
          <rect role="presentation" class="window" x={map.from + 0.5} y="0.5" width={Math.max(4, map.to - map.from - 1)} height={MAP - 1} onpointerdown={(event) => grab(event, "window")} />
          <rect role="presentation" class="edge" x={map.from - 2} y="0" width="7" height={MAP} onpointerdown={(event) => grab(event, "left")} />
          <rect role="presentation" class="edge" x={map.to - 5} y="0" width="7" height={MAP} onpointerdown={(event) => grab(event, "right")} />
          <text x={map.from + 10} y={MAP - 4}>{Math.round(view[1] - view[0])}</text>
        </svg>
      {/if}
    </div>
  {/if}
  <footer>
    <button type="button" class="client-btn" onclick={() => (showTable = !showTable)}>{word(showTable ? "UI/PriceHistory/ShowGraph" : "UI/PriceHistory/ShowTable")}</button>
    {#if showTable}
      <label>{word("/Carbon/UI/Common/Time")}<select class="client-combo" bind:value={days}>{#each TIME_OPTIONS as option (option)}<option value={option}>{timeLabel(option)}</option>{/each}</select></label>
    {/if}
  </footer>
</div>

<style>
  .price-history { display: flex; flex-direction: column; flex: 1; min-height: 0; font-size: 12px; color: rgba(255, 255, 255, 0.75); }
  .graph { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .months { position: relative; flex: none; }
  .months span { position: absolute; bottom: 0; transform: translateX(-50%); }
  .legend { position: absolute; top: 24px; left: 0; right: 0; z-index: 1; pointer-events: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 8px; flex: none; padding: 4px 100px; color: rgba(255, 255, 255, 0.5); }
  .legend span { display: flex; align-items: center; gap: 4px; }
  .legend i { width: 10px; height: 10px; }
  .legend i.dot { width: 7px; height: 7px; border-radius: 50%; }
  .legend i.bar { width: 3px; background: rgba(255, 255, 255, 0.4); }
  .legend i.line { height: 2px; }
  .gear { position: absolute; top: 4px; right: 4px; z-index: 1; width: 18px; height: 18px; min-width: 0; min-height: 0; padding: 0; border: 0; background: url(/client-res/ui/texture/settingscogwheel.png) center / 18px no-repeat; box-shadow: none; opacity: 0.8; cursor: pointer; }
  .gear:hover { opacity: 1; }
  .reset { position: absolute; top: 0; left: 50%; z-index: 1; transform: translateX(-50%); }
  .area { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  svg { position: absolute; inset: 0; display: block; touch-action: none; cursor: grab; }
  svg:active { cursor: grabbing; }
  text { fill: rgba(255, 255, 255, 0.6); font-size: 12px; pointer-events: none; }
  .rule { stroke: rgba(255, 255, 255, 0.1); }
  .volume { fill: rgb(0, 63, 79); }
  .volume:hover { fill: rgb(0, 95, 118); }
  .channel { fill: rgba(204, 204, 255, 0.1225); }
  .average { fill: none; stroke-width: 1.5; }
  .spread { stroke: rgba(255, 255, 255, 0.2); stroke-width: 2; }
  .map { position: relative; flex: none; margin-top: 4px; background: rgba(255, 255, 255, 0.04); cursor: default; }
  .map path { fill: rgba(255, 255, 255, 0.09); }
  .window { fill: rgba(255, 255, 255, 0.08); stroke: rgba(255, 255, 255, 0.35); cursor: grab; }
  .edge { fill: transparent; cursor: ew-resize; }
  .daily { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent; }
  table { width: 100%; border-collapse: separate; border-spacing: 0 1px; font-size: 14px; line-height: 21px; }
  th { position: sticky; top: 0; padding: 0 8px; border: 0; background: none; text-align: left; font-size: 13px; font-weight: 400; letter-spacing: 0; text-transform: none; color: rgba(255, 255, 255, 0.5); }
  td { padding: 0 8px; border: 0; white-space: nowrap; color: rgba(255, 255, 255, 0.75); }
  tbody tr:hover { background: rgba(255, 255, 255, 0.06); }
  .number { text-align: right; font-variant-numeric: tabular-nums; }
  footer { display: flex; align-items: center; gap: 16px; flex: none; padding-top: 16px; }
  footer label { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 14px; }
</style>

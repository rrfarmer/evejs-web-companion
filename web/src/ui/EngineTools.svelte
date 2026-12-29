<script lang="ts">
  import { onMount } from "svelte";
  import { monitorFrames, monitorRenderer, type FrameStats, type RenderCounters } from "../play/frameStats.ts";

  let { showFps, showLog, capture, reset, capturing }: {
    showFps: () => void; showLog: () => void; capture: () => void; reset: () => void; capturing: boolean;
  } = $props();
  let sample = $state.raw<FrameStats | null>(null);
  let counters = $state.raw<RenderCounters | null>(null);
  const number = (value: number | undefined) => value === undefined ? "—" : value.toLocaleString("en-US");
  onMount(() => {
    let latest: RenderCounters | null = null;
    const stopRenderer = monitorRenderer(reading => { latest = reading; });
    const stopFrames = monitorFrames(reading => {
      sample = reading;
      counters = reading ? latest : null;
    });
    return () => { stopFrames(); stopRenderer(); };
  });
</script>

<section class="engine-tools" aria-label="Engine Tools">
  <header>
    <strong>{sample?.scene ?? "Waiting for a frame"}</strong>
    <span>{sample ? `${sample.width} × ${sample.height}` : ""}</span>
    <span class="api">Three.js / WebGL</span>
  </header>
  <dl>
    <div><dt>Frame rate</dt><dd>{sample ? sample.fps.toFixed(1) : "—"} <small>fps</small></dd></div>
    <div><dt>Frame time</dt><dd>{sample ? sample.ms.toFixed(1) : "—"} <small>ms</small></dd></div>
    <div><dt>Draw calls</dt><dd>{number(counters?.calls)}</dd></div>
    <div><dt>Triangles</dt><dd>{number(counters?.triangles)}</dd></div>
    <div><dt>Textures</dt><dd>{number(counters?.textures)}</dd></div>
    <div><dt>Geometries</dt><dd>{number(counters?.geometries)}</dd></div>
  </dl>
  <div class="tools">
    <button type="button" onclick={showFps}>FPS Monitor</button>
    <button type="button" onclick={showLog}>Log</button>
    <button type="button" onclick={capture} disabled={capturing || !sample}
      title="Save a PNG of the rendered scene without interface windows">{capturing ? "Saving…" : "Save scene PNG"}</button>
    <button type="button" onclick={reset} title="Exit full screen and resize the game to the browser viewport">Reset display</button>
  </div>
</section>

<style>
  .engine-tools { box-sizing: border-box; height: 100%; overflow: auto; padding: 10px 14px; color: #dbe8ee; font-size: 13px; }
  header, .tools { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  header { padding-bottom: 12px; color: #a7bcc7; font-variant-numeric: tabular-nums; }
  strong { font-size: 15px; color: #e7f9ff; }
  .api { margin-left: auto; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(103px, 1fr)); gap: 1px; margin: 0 0 14px; }
  dl > div { padding: 11px 9px; background: #6599a817; }
  dt, small { color: #a7bcc7; font-size: 12px; white-space: nowrap; }
  dd { font-size: 17px; font-variant-numeric: tabular-nums; margin: 5px 0 0; white-space: nowrap; }
  dl > div:first-child dd { color: #72e2cd; }
  button { padding: 5px 11px; font: inherit; border: 1px solid #92adbc50; background: #638da923; color: inherit; cursor: pointer; }
  button:hover:not(:disabled), button:focus-visible { background: #528aaa55; border-color: #92adbcbd; }
  button:disabled { opacity: .55; cursor: default; }
</style>

<script lang="ts">
  import { onMount } from "svelte";
  import { monitorFrames, type FrameStats } from "../play/frameStats.ts";

  const samples = 60;
  let current = $state<FrameStats | null>(null);
  let history = $state<number[]>([]);
  const scale = $derived(Math.max(30, Math.ceil(Math.max(...history, 0) / 30) * 30));
  const line = $derived(history.map((value, i) =>
    `${(samples - history.length + i) * 300 / (samples - 1)},${100 - 100 * value / scale}`).join(" "));

  onMount(() => monitorFrames(reading => {
    if (reading?.scene !== current?.scene) history = [];
    if (reading) history = [...history.slice(1 - samples), reading.fps];
    current = reading;
  }));
</script>

<div class="flight-fps" aria-label="Frame rate monitor">
  <div class="chart">
    <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 0H300 M0 25H300 M0 50H300 M0 75H300 M0 100H300 M75 0V100 M150 0V100 M225 0V100"
        fill="none" stroke="#869faa" stroke-opacity=".25" vector-effect="non-scaling-stroke" />
      {#if history.length}
        <polygon points={`${(samples - history.length) * 300 / (samples - 1)},100 ${line} 300,100`} fill="#56ddd0" opacity=".09" />
        <polyline points={line} stroke="#72e2cd" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke" />
      {/if}
    </svg>
    <div class="legend"><span>{scale}</span><span>{scale / 2}</span><span>0</span></div>
  </div>
  <div class="reading">
    {#if current}
      <strong>{current.fps.toFixed(1)} FPS</strong>
      <span title="Mean interval between rendered frames">{current.ms.toFixed(1)} ms</span>
      <small>{current.scene} · {current.width} × {current.height}</small>
    {:else}
      <span>Waiting for frames…</span>
    {/if}
  </div>
</div>

<style>
  .flight-fps { display: flex; flex-direction: column; height: 100%; min-height: 72px; gap: 6px; font-variant-numeric: tabular-nums; }
  .chart { display: flex; flex: 1; min-height: 44px; gap: 6px; }
  svg { flex: 1; min-width: 0; height: 100%; background: #060f1870; overflow: visible; }
  .legend { display: flex; flex-direction: column; justify-content: space-between; text-align: right; font-size: 10px; color: #a1bac7; }
  .reading { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; color: #b8cad5; font-size: 12px; }
  strong { color: #72e2cd; font-size: 14px; }
  small { margin-left: auto; white-space: nowrap; }
</style>

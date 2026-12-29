<script lang="ts">
  import type { LightSettings, PortraitScenes } from "../app/creationPortrait.ts";

  let { scenes, compact = false, disabled = false, lightID = $bindable(), lightColorID = $bindable(),
    lightIntensity = $bindable() }: LightSettings & { scenes: PortraitScenes; compact?: boolean; disabled?: boolean } = $props();
</script>

<div class:compact>
  <label>Light position
    <select {disabled} bind:value={lightID}>
      {#each scenes.lights as entry (entry.id)}<option value={entry.id}>{entry.name}</option>{/each}
    </select>
  </label>
  <label>Light color
    <select {disabled} bind:value={lightColorID}>
      {#each scenes.lightColors as entry (entry.id)}<option value={entry.id}>{entry.name}</option>{/each}
    </select>
  </label>
  <label>Light intensity
    <output>{Math.round(lightIntensity * 100)}%</output>
    <input type="range" aria-label="Light intensity" min="0" max="1" step="0.01" {disabled} bind:value={lightIntensity} />
  </label>
</div>

<style>
  div { display: grid; gap: .95rem; }
  label { display: block; min-width: 0; font-size: .85rem; color: #a7c2d3; }
  output { float: right; font-variant-numeric: tabular-nums; color: white; }
  input, select { min-width: 0; width: 100%; margin-top: 6px; color-scheme: dark; display: block; box-sizing: border-box; }
  div:not(.compact) select { font: inherit; font-size: .9rem; padding: .56rem .8rem; background: #0c151d; border: 1px solid #3f5260; color: #ebf3f7; cursor: pointer; }
  div:not(.compact) select:hover { background: #293e4d; border-color: var(--empire-color); }
  div:not(.compact) input { accent-color: var(--empire-color); }
  .compact { gap: 10px; }
  .compact label { display: flex; align-items: center; gap: 8px; font-size: 13px; color: inherit; }
  .compact input, .compact select { flex: 1; margin: 0; }
  .compact output { order: 1; min-width: 4ch; text-align: right; }
</style>

<script module lang="ts">
  import { HUD_COLOR_MODES, HUD_HUES, hudHueMask, hudPalette, toggleHudHue, type HudColorSettings } from "../play/hudColors.ts";
  const prefix = "UI/SystemMenu/GeneralSettings/ColorBlind";
  const title = prefix + "Mode", original = prefix + "OriginalPalette", result = prefix + "ResultingPalette";
  const options = HUD_COLOR_MODES.map(([key, fallback]) => ({ label: "UI/SystemMenu/GeneralSettings/" + key, fallback }));
  export const HUD_COLOR_WORDS = [title, original, result, ...options.map(o => o.label)];
  const spectrum = hudPalette(0);
</script>

<script lang="ts">
  import { setGfx } from "../play/gfxSettings.ts";
  const { settings, word }: { settings: HudColorSettings; word: (key: string, fallback: string) => string } = $props();
  const mask = $derived(hudHueMask(settings));
  const previews = $derived([
    { title: word(original, "Original palette"), colors: spectrum },
    { title: word(result, "Resulting palette"), colors: hudPalette(mask) },
  ]);
</script>

<div role="group" class="hud-colors" aria-labelledby="hud-color-heading">
  <h3 id="hud-color-heading">{word(title, "Color Blind Mode")}</h3>
  <div class="setting">
    <span>Legacy ship HUD</span>
    <select aria-labelledby="hud-color-heading" name="colorBlindModeSetting" value={settings.colorBlindMode}
      onchange={event => setGfx({ colorBlindMode: Number(event.currentTarget.value) })}>
      {#each options as option, i (option.label)}
        <option value={i}>{word(option.label, option.fallback)}</option>
      {/each}
    </select>
  </div>
  {#if mask}
    <div class="hues">
      {#each HUD_HUES as hue, i (hue)}
        {@const bit = 1 << i}
        <button type="button" data-hue={hue} aria-pressed={!!(mask & bit)} disabled={mask === bit}
          style:--hue={"hsl(" + i * 60 + " 100% 50%)"} onclick={() => setGfx(toggleHudHue(settings, i))}>
          <i aria-hidden="true">{mask & bit ? "✓" : ""}</i>{hue}
        </button>
      {/each}
    </div>
    {#each previews as row}
      <div class="preview" title={row.title} role="img" aria-label={row.title}>
        {#each row.colors as color}<i style:background={color}></i>{/each}
      </div>
    {/each}
  {/if}
</div>

<style>
  .hud-colors { max-width: 600px; margin: 48px 0 8px; }
  h3 { font-size: 16px; font-weight: normal; color: #fff; margin: 0 0 8px; }
  .setting { display: grid; grid-template-columns: 1fr 1fr; align-items: center; }
  select { box-sizing: border-box; width: 100%; min-width: 0; height: 28px; }
  .hues { display: grid; grid-template-columns: repeat(auto-fit, minmax(70px, 1fr)); gap: 3px; margin: 6px 0 10px; }
  .hues button { display: flex; justify-content: center; align-items: center; gap: 4px; padding: 4px 1px;
    min-height: 28px; color: inherit; border: 1px solid transparent; background: #fff1; font: inherit; cursor: pointer; }
  .hues button:hover, .hues button:focus-visible { border-color: #fff9; background: #fff2; }
  .hues button:disabled { opacity: 1; cursor: default; }
  .hues i { width: 14px; height: 14px; background: var(--hue); opacity: .3; font: bold 12px/14px sans-serif;
    color: #fff; text-shadow: 0 0 2px #000, 0 1px 2px #000; }
  .hues [aria-pressed="true"] i { opacity: 1; }
  .preview { display: grid; gap: 1px; grid-template-columns: repeat(32, 1fr); height: 8px; margin-top: 2px; }
</style>

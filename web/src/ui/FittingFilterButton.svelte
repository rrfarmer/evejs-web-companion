<script lang="ts">
  // fittingScreen/filterBtn.FilterBtn: 32 x 32, its icon at 0.75; set, a 1 px frame and its icon in the accent colour, and a
  // check mark 12 x 12 in the bottom right corner on the dark accent.
  import { clientTexture } from "./skillGroupIcons.ts";

  let { icon, label, checked, disabled = false, onclick }: {
    icon: string;
    label: string;
    checked: boolean;
    disabled?: boolean;
    onclick: () => void;
  } = $props();
</script>

<button type="button" class:checked {disabled} aria-pressed={checked} aria-label={label} title={label} {onclick}>
  <span class="icon" style:--icon={`url("${clientTexture(icon)}")`}></span>
  {#if checked}<span class="mark"><img src={clientTexture("res:/UI/Texture/classes/Fitting/checkSmall.png")} alt="" /></span>{/if}
</button>

<style>
  button { all: unset; box-sizing: border-box; position: relative; flex: none; width: 32px; height: 32px; cursor: pointer; }
  button:focus-visible { outline: 1px solid var(--theme-focus, #58a7bf); }
  button:disabled { opacity: 0.3; cursor: default; }
  .icon { position: absolute; inset: 0; background: var(--icon) center / 32px 32px no-repeat; opacity: 0.75; }
  button:hover:not(:disabled) .icon { opacity: 1; }
  .checked { box-shadow: inset 0 0 0 1px var(--theme-focus, #58a7bf); background: color-mix(in srgb, var(--theme-focus, #58a7bf) 15%, transparent); }
  .checked .icon { background: var(--theme-focus, #58a7bf); opacity: 1; -webkit-mask: var(--icon) center / 32px 32px no-repeat; mask: var(--icon) center / 32px 32px no-repeat; }
  .mark { position: absolute; right: 1px; bottom: 1px; width: 12px; height: 12px; background: var(--theme-focus-dark, #305665); }
  .mark img { display: block; width: 12px; height: 12px; }
</style>

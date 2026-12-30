<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { NUMBERED_EFFECT, PLAIN_EFFECT, systemEffectHint } from "../play/systemEffectHint.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { portal } from "./portal.ts";
  import { placeBuffHint } from "./buffHint.ts";

  const textures = "res:/UI/Texture/classes/ShipUI/EwarBar/";
  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  // svelte-ignore state_referenced_locally
  const { names, words } = store;
  // svelte-ignore state_referenced_locally
  const { buffBar, shipTraits } = flow;

  onMount(() => { flow.requestWords([NUMBERED_EFFECT, PLAIN_EFFECT]); });

  let tip = $state.raw<{ id: number; anchor: HTMLElement } | null>(null);
  const source = $derived($buffBar.systemEffects.find(effect => effect.itemID === tip?.id));
  const details = $derived(source && $shipTraits.traits.get(source.typeID));
  const lines = $derived(details ? systemEffectHint(details, $shipTraits, $words.templates) : []);
  const typeName = (typeID: number) => resolvedName($names.resolved, "type", typeID, "System effect");

  function show(event: Event, id: number) {
    tip = { id, anchor: event.currentTarget as HTMLElement };
  }
  function hide(id: number) {
    if (tip?.id === id) tip = null;
  }
</script>

<div class="system-effects" data-ui-pointer="unique_UI_systemEffects">
  {#each $buffBar.systemEffects as effect (effect.itemID)}
    {@const iconID = $shipTraits.traits.get(effect.typeID)?.iconID}
    {@const icon = iconID && $buffBar.iconFiles.get(iconID)}
    <button type="button" class="buff-slot system-effect" data-source-id={effect.itemID}
      aria-label={typeName(effect.typeID)} aria-describedby={tip?.id === effect.itemID && lines.length ? "system-effect-hint" : undefined}
      onmouseenter={event => show(event, effect.itemID)} onmouseleave={() => hide(effect.itemID)}
      onfocus={event => show(event, effect.itemID)} onblur={() => hide(effect.itemID)}
      onkeydown={event => { if (event.key === "Escape" && tip?.id === effect.itemID) { event.stopPropagation(); hide(effect.itemID); } }}>
      <img class="layer shadow" src={clientTexture(textures + "ewarBarShadow.png")} alt="" />
      <img class="layer base" src={clientTexture(textures + "ewarBarUnderlayClean.png")} alt="" />
      <img class="layer gradient" src={clientTexture(textures + "ewarBarUnderlayGrad.png")} alt="" />
      {#if icon}
        <img class="effect-icon" src={clientTexture(icon)} width="40" height="40" alt="" />
      {:else}
        <span class="unknown" aria-hidden="true">?</span>
      {/if}
    </button>
  {/each}
</div>

{#if tip && source && lines.length}
  <div class="system-hint" id="system-effect-hint" role="tooltip" use:portal use:placeBuffHint={tip.anchor}>
    <strong>{typeName(source.typeID)}</strong>
    {#each lines as line}
      <span>{line.prefix}<b class={line.tone}>{line.value}</b>{line.suffix}</span>
    {/each}
  </div>
{/if}

<style>
  .system-effects { display: flex; }
  .system-effect {
    flex: none;
    cursor: default;
    width: 48px;
    height: 40px;
    animation: effect-in 250ms ease-out;
  }
  @keyframes effect-in { from { width: 0; opacity: 0; } to { width: 48px; opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .system-effect { animation: none; } }
  .layer, .effect-icon {
    position: absolute; left: 50%; top: 0; transform: translateX(-50%);
    width: 40px; height: 40px; pointer-events: none;
  }
  .shadow { opacity: 0.25; }
  .base { opacity: 0.2; mix-blend-mode: plus-lighter; }
  .gradient { opacity: 0.25; mix-blend-mode: plus-lighter; }
  .system-effect:is(:hover, :focus-visible) .effect-icon { filter: brightness(1.5); }
  .unknown { position: relative; color: #fff; }
  .system-hint {
    position: fixed; z-index: 60; pointer-events: none;
    display: grid; row-gap: 4px; padding: 8px 10px;
    max-width: calc(100vw - 12px); box-sizing: border-box;
    background: var(--color-panel); border: 1px solid var(--color-line);
    color: white; font-size: 0.8rem;
  }
  .system-hint strong { font-size: 0.9rem; }
  .bonus { color: #00cc00; }
  .penalty { color: #df1a23; }
</style>

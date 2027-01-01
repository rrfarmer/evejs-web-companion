<script lang="ts">
  import { onMount } from "svelte";
  import type { UiHighlight } from "../app/guidedConversation.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { ShipHud } from "../play/shipHud.ts";
  import { dialCaption, guidedGauges } from "../play/legacyGaugeHighlight.ts";
  import { visiblePointerTarget } from "../play/uiPointer.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { portal } from "./portal.ts";
  import PointerCaption from "./PointerCaption.svelte";

  let { store, mark, legacyHud }: {
    store: ClientStore; mark: UiHighlight; legacyHud: ShipHud | null;
  } = $props();
  const words = $derived(store.words);
  let width = $state(0), height = $state(0);
  const dial = $derived(!!legacyHud && guidedGauges(mark.effects).length > 0);
  const label = $derived([mark.titleID, mark.messageID].map(id =>
    id ? plainText($words.templates["#" + id] ?? "") : "").filter(Boolean).join(" "));
  let rect = $state.raw<DOMRect | null>(null);
  let expired = $state(false);

  onMount(() => {
    const update = () => {
      const target = visiblePointerTarget(mark.element);
      rect = target?.getBoundingClientRect() ?? null;
    };
    update();
    const follow = setInterval(update, 100);
    const timer = mark.seconds ? setTimeout(() => {
      expired = true;
      clearInterval(follow);
    }, mark.seconds * 1000) : undefined;
    return () => { clearInterval(follow); clearTimeout(timer); };
  });

  // Gauge requests come from the current line's additionalEffects. The pointer
  // name alone (often the center dial) says nothing about which ring to light.
  $effect(() => {
    if (!expired && mark.effects.length) return legacyHud?.guideGauges(mark.effects);
  });
</script>

{#if !expired && rect && label}
  <div class="guide" data-conversation-highlight={mark.element} use:portal>
    {#if dial}
      {@const position = dialCaption(rect, width, height, window.innerWidth, window.innerHeight)}
      <span class="dial" class:above={position.above} bind:offsetWidth={width} bind:offsetHeight={height}
        style:left={position.left + "px"} style:top={position.top + "px"} style:--arrow={position.arrow + "px"}>{label}</span>
    {:else}
      <PointerCaption {rect} {label} />
    {/if}
  </div>
{/if}

<style>
  .guide { position: fixed; z-index: 950; pointer-events: none; }
  .guide :global(span) {
    max-width: min(242px, calc(100vw - 4px)); padding: 7px 10px; color: #edf7ff;
    background: #0c2437f2; border: 1px solid #6998bd; box-shadow: 0 2px 10px #0008;
    line-height: 1.25; font-size: 13px;
  }
  .dial { position: fixed; width: max-content; box-sizing: border-box; overflow-wrap: anywhere; }
  .dial::after {
    content: ""; position: absolute; left: var(--arrow); top: 0; width: 9px; height: 9px;
    transform: translate(-50%, -50%) rotate(45deg); background: #0c2437;
    border-left: 1px solid #6998bd; border-top: 1px solid #6998bd;
  }
  .dial.above::after { top: 100%; transform: translate(-50%, -50%) rotate(225deg); }
</style>

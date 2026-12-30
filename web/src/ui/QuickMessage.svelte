<script lang="ts">
  import { onDestroy } from "svelte";
  import { CombatMessage } from "../play/combatMessage.ts";
  import { defaultMessagePosition, dragMessage, messageRect, type MessagePosition } from "../play/messagePosition.ts";
  import { hudSetting } from "../store/hudSettings.ts";
  import { combatMovingMode, messageBoxes } from "./combatSettings.ts";
  import LabelText from "./LabelText.svelte";

  let { pilotID, combat, moving, strip, example, exitHint }: {
    pilotID: number; combat: CombatMessage | null; moving: boolean;
    strip: { said: { n: number; dialog: string }; markup: string } | null;
    example: string; exitHint: string;
  } = $props();

  const saved = $derived(messageBoxes(pilotID).general);
  const hudTop = hudSetting("shipuialigntop");
  let width = $state(window.innerWidth), height = $state(window.innerHeight);
  let boxHeight = $state(0);
  let preview = $state.raw<MessagePosition | null>(null);
  let cancelDrag: (() => void) | null = null;
  const position = $derived(preview ?? $saved ?? defaultMessagePosition("general", height, $hudTop, moving ? boxHeight : 0));
  const box = $derived(messageRect(position, { width, height }, { width: 300, height: boxHeight }));

  let layer = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (!moving || !layer) return;
    const flight = combat;
    const messages = flight ?? new CombatMessage(layer, pilotID);
    messages.enterDragMode(layer, example, exitHint);
    return () => {
      if (flight) messages.exitDragMode();
      else messages.dispose();
    };
  });

  function start(e: PointerEvent & { currentTarget: HTMLDivElement }): void {
    if (!moving || e.button !== 0 || !e.isPrimary) return;
    cancelDrag?.();
    cancelDrag = dragMessage(e, e.currentTarget, "auto", next => {
      preview = next;
      if (!next) cancelDrag = null;
    }, saved.set);
  }
  $effect(() => { if (!moving) cancelDrag?.(); });
  onDestroy(() => cancelDrag?.());
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />
{#if moving}
  <div class="message-moving-layer" bind:this={layer}></div>
{/if}
<div class="client-strip" role="group" class:moving class:sample={!strip} data-dialog={strip?.said.dialog} data-in-front="true"
     data-text-align={position.textAlign} bind:offsetHeight={boxHeight} onpointerdown={start}
     style:left={box.left + "px"} style:top={box.top + "px"} style:width={box.width + "px"}>
  {#if strip}
    {#key strip.said.n}<span class="flash"></span>{/key}
    <div role="status" class="strip-text"><LabelText markup={"<" + position.textAlign + ">" + strip.markup} /></div>
  {:else}
    <div class="strip-example" style:text-align={position.textAlign}>{example}</div>
  {/if}
  {#if moving}
    <div class="general-msg-frame">
      <button type="button" class="general-msg-close" title={exitHint} aria-label={exitHint}
        onpointerdown={e => e.stopPropagation()} onclick={() => combatMovingMode.set(false)}></button>
    </div>
  {/if}
</div>

<style>
  .message-moving-layer { position: fixed; inset: 0; z-index: 44; pointer-events: none; }
  .client-strip { position: fixed; z-index: 44; pointer-events: none; box-sizing: border-box; padding: 8px;
    color: #f2f7ff; font: 13px/16px var(--font); background: rgba(10, 18, 28, 0.85);
    box-shadow: inset 0 0 0 1px rgba(116, 174, 204, 0.35); }
  .client-strip.moving { cursor: move; pointer-events: auto; user-select: none; touch-action: none; }
  .client-strip.sample { padding: 21px 6px 5px; }
  .strip-example, .strip-text { position: relative; z-index: 1; pointer-events: none; overflow-wrap: anywhere; }
  .moving .strip-text { padding-inline: 16px; }
  .flash { position: absolute; inset: 0; pointer-events: none; background: #cceaff; animation: notify 300ms ease-out forwards; }
  @keyframes notify { from { opacity: 0.3; } to { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .flash { display: none; } }
</style>

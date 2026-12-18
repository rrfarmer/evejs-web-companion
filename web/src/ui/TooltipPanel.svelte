<script lang="ts">
  // carbonui's TooltipPanel over one element: black glass 8 in (LoadGeneric1ColumnTemplate's margin), beside the element
  // it is of and within the page. In the browser's top layer, so no window cuts it.
  import type { Snippet } from "svelte";

  let { anchor, children }: { anchor: Element; children: Snippet } = $props();
  let box = $state<HTMLElement | null>(null);
  let left = $state(0);
  let top = $state(0);

  $effect(() => {
    if (!box) return;
    box.showPopover?.();
    const of = anchor.getBoundingClientRect(), own = box.getBoundingClientRect();
    left = Math.max(4, Math.min(of.left + of.width / 2 - own.width / 2, innerWidth - own.width - 4));
    const above = of.top - own.height - 6;
    top = above >= 4 ? above : Math.min(of.bottom + 6, innerHeight - own.height - 4);
  });
</script>

<div bind:this={box} class="tooltip-panel" popover="manual" role="tooltip" style:left="{left}px" style:top="{top}px">{@render children()}</div>

<style>
  .tooltip-panel {
    position: fixed; inset: auto; margin: 0; padding: 8px; max-width: 320px; box-sizing: border-box; border: 0;
    background: rgba(6, 9, 11, 0.95); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1), 0 2px 12px rgba(0, 0, 0, 0.6);
    color: rgba(255, 255, 255, 0.75); font: 13px/17px "EVE Sans Neue", "Barlow Semi Condensed", "Segoe UI", sans-serif; pointer-events: none;
  }
</style>

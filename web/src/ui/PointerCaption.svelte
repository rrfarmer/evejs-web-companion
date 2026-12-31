<script lang="ts">
  import { pointerCaption } from "../play/pointerCaption.ts";

  let { rect, label }: { rect: DOMRect; label: string } = $props();
  let width = $state(0), height = $state(0);
  const position = $derived(pointerCaption(rect, width, height, window.innerWidth, window.innerHeight));
</script>

<span bind:offsetWidth={width} bind:offsetHeight={height}
  style:left={`${position.left}px`} style:top={`${position.top}px`}>{label}</span>

<style>
  span { position: fixed; width: max-content; max-width: calc(100vw - 4px); box-sizing: border-box;
    padding: 0.2rem 0.45rem; color: white; background: #182832; overflow-wrap: anywhere; }
</style>

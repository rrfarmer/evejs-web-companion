<script lang="ts">
  // ProbeScannerWindow's menu in space: its window actions only (read through gridcheck: Lock window size and position,
  // compact mode, Disable Light Background, Collapse).
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { probeScannerCompact, setProbeScannerCompact } from "./scannerWindowSettings.ts";
  import { onMount } from "svelte";
  import WindowActionItems from "./WindowActionItems.svelte";
  import { applyWindowFlags, WINDOW_ACTION_WORDS } from "./windowFlags.ts";

  let { store, flow, dock }: { store: ClientStore; flow: AppFlow; dock?: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  const compact = probeScannerCompact;
  $effect(() => { flow.requestWords(["UI/Common/More", "UI/Inflight/Scanner/DockInSolarSystemMap", "/Carbon/UI/Controls/Window/EnableCompactMode", "/Carbon/UI/Controls/Window/DisableCompactMode", ...WINDOW_ACTION_WORDS]); });
  onMount(() => applyWindowFlags("scanner"));

  let open = $state(false);
  let root: HTMLElement;

  function word(label: string, fallback: string): string {
    const template = $words?.templates[label];
    return typeof template === "string" && template ? plainText(formatTemplate(template, {}, { nameOf: () => "" })) : fallback;
  }
</script>

<svelte:window onpointerdown={(event) => { if (open && !root.contains(event.target as Node)) open = false; }}
  onkeydown={(event) => { if (open && event.key === "Escape") { event.stopPropagation(); open = false; } }} />

{#if dock}
  {@const dockLabel = word("UI/Inflight/Scanner/DockInSolarSystemMap", "Dock in Solar System Map")}
  <button class="win-btn ps-dock" type="button" title={dockLabel} aria-label={dockLabel}
    onpointerdown={event => event.stopPropagation()} onclick={dock}>
    <img src="/client-res/ui/texture/classes/dockpanel/fullscreenbutton.png" width="16" height="16" alt="" />
  </button>
{/if}
<div class="scanner-actions" bind:this={root}>
  <button type="button" class="win-btn win-more" title={word("UI/Common/More", "More")} aria-label={word("UI/Common/More", "More")} aria-expanded={open}
    onpointerdown={(event) => event.stopPropagation()} onclick={() => (open = !open)}>⋯</button>
  {#if open}
    <div class="log-menu" role="menu" aria-label="Options">
      <WindowActionItems id="scanner" lightByDefault={true} {word} compact={{ on: $compact, toggle: () => setProbeScannerCompact(!$compact) }} onDone={() => (open = false)} />
    </div>
  {/if}
</div>

<style>
  .scanner-actions { position: relative; }
  .scanner-actions > .log-menu { left: auto; right: 0; }
</style>

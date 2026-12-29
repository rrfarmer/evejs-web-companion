<script lang="ts">
  import { tick } from "svelte";
  import { tabLabel, type TabID } from "./tabs.ts";
  import { STACK_BAR_HEIGHT, stepStack, type StackView } from "../play/windowStacks.ts";

  let { view, select, detach }: {
    view: StackView;
    select: (id: TabID) => void;
    detach: () => void;
  } = $props();

  let strip = $state<HTMLElement>();
  $effect(() => {
    const active = view.active;
    const tab = strip?.querySelector<HTMLElement>(`[data-stack-tab="${active}"]`);
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  async function navigate(e: KeyboardEvent) {
    const id = e.key === "Home" ? view.tabs[0] : e.key === "End" ? view.tabs.at(-1)
      : e.key === "ArrowLeft" ? stepStack(view, -1) : e.key === "ArrowRight" ? stepStack(view, 1) : undefined;
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    select(id);
    await tick();
    document.querySelector<HTMLElement>(`section.win[data-win="${id}"] [data-stack-tab="${id}"]`)?.focus({ preventScroll: true });
  }
</script>

<div class="win-stack-tabs" style:height={`${STACK_BAR_HEIGHT}px`}>
  <div class="strip" role="tablist" tabindex="-1" aria-label="Stacked windows" bind:this={strip} onkeydown={navigate}>
    {#each view.tabs as id (id)}
      <button type="button" role="tab" data-stack-tab={id} title={tabLabel(id)}
        aria-selected={view.active === id} tabindex={view.active === id ? 0 : -1} onclick={() => select(id)}>{tabLabel(id)}</button>
    {/each}
  </div>
  <button type="button" class="detach" title="Move this tab into its own window" onclick={detach}>Unstack</button>
</div>

<style>
  .win-stack-tabs { flex: none; display: flex; align-items: stretch; gap: 4px; padding: 0 6px;
    border-bottom: 1px solid #a2c8d829; box-sizing: border-box; background: #090f16a8; }
  :global(.win-collapsed) > .win-stack-tabs { display: none; }
  .strip { display: flex; min-width: 0; flex: 1; overflow-x: auto; scrollbar-width: thin; }
  .win-stack-tabs button { flex: none; min-width: 0; border: 0; background: none; color: #b8ced6; font: inherit;
    padding: 0 10px; white-space: nowrap; text-overflow: ellipsis; max-width: 180px; overflow: hidden; cursor: pointer; }
  .win-stack-tabs button:hover, .win-stack-tabs button:focus-visible { color: white; background: #7193b026; }
  .win-stack-tabs button[aria-selected="true"] { background: #74b4cb29; box-shadow: inset 0 -2px #85def3; color: #fff; }
  .win-stack-tabs .detach { color: #90c6d8; font-size: 11px; padding-inline: 6px; border-left: 1px solid #aac6d423; }
</style>

<script lang="ts">
  // invWindow.Inventory in space: in compact mode its search field in the header (_get_search_field_parent:
  // _search_field_header_parent, centred), then the window's menu (CompactModeWindowAction, then GetMenuMoreOptions):
  // Show sidebar, Always open in separate window, Keep filter value between inventories, Always show full tree, Show
  // training details (an omega clone only), and in compact mode a separator, the caption View Mode and the view modes' radio buttons.
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { onMount, untrack } from "svelte";
  import WindowActionItems from "./WindowActionItems.svelte";
  import { applyWindowFlags, WINDOW_ACTION_WORDS } from "./windowFlags.ts";
  import { invAlwaysSeparate, invFullTree, invKeepFilter, invTrainingDetails, primaryControls, setInvAlwaysSeparate, setInvFullTree, setInvKeepFilter, setInvTrainingDetails } from "./inventoryWindowSettings.ts";

  let { store, flow, controls = primaryControls, windowID = "inventory" }: {
    store: ClientStore; flow: AppFlow; controls?: typeof primaryControls; windowID?: string;
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  const { compact, sidebar, filter, viewMode } = untrack(() => controls);
  const keepFilter = invKeepFilter;
  const alwaysSeparate = invAlwaysSeparate;
  const fullTree = invFullTree;
  const trainingDetails = invTrainingDetails;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const MODES = [["icons", "UI/Inventory/Icons", "Icons"], ["details", "UI/Inventory/Details", "Details"], ["list", "UI/Inventory/List", "List"]] as const;
  onMount(() => applyWindowFlags(windowID));
  $effect(() => { flow.requestWords(["UI/Common/More", ...WINDOW_ACTION_WORDS, "UI/Inventory/ShowSidebar", "UI/Inventory/AlwaysOpenSeparate", "UI/Inventory/KeepQuickFilterValue", "UI/Inventory/AlwaysShowFullTree", "UI/Inventory/ShowTrainingDetails", "UI/Inventory/ViewMode", "UI/Inventory/Icons", "UI/Inventory/Details", "UI/Inventory/List",
    "/Carbon/UI/Controls/Window/EnableCompactMode", "/Carbon/UI/Controls/Window/DisableCompactMode", "UI/Common/Search"]); });

  let open = $state(false);
  let root: HTMLElement;

  function word(label: string, fallback: string): string {
    const template = $words?.templates[label];
    return typeof template === "string" && template ? plainText(formatTemplate(template, {}, { nameOf: () => "" })) : fallback;
  }
</script>

<svelte:window onpointerdown={(event) => { if (open && !root.contains(event.target as Node)) open = false; }}
  onkeydown={(event) => { if (open && event.key === "Escape") { event.stopPropagation(); open = false; } }} />

<div class="inv-actions" bind:this={root}>
  {#if $compact}
    <input class="inv-head-search" placeholder={word("UI/Common/Search", "Search")} value={$filter}
      oninput={(event) => filter.set((event.target as HTMLInputElement).value)} onpointerdown={(event) => event.stopPropagation()} />
  {/if}
  <button type="button" class="win-btn win-more" title={word("UI/Common/More", "More")} aria-label={word("UI/Common/More", "More")} aria-expanded={open}
    onpointerdown={(event) => event.stopPropagation()} onclick={() => (open = !open)}>⋯</button>
  {#if open}
    <div class="log-menu" role="menu" aria-label="Options">
      <WindowActionItems id={windowID} lightByDefault={false} {word} compact={{ on: $compact, toggle: () => controls.setCompact(!$compact) }} onDone={() => (open = false)} />
      <button type="button" role="menuitemcheckbox" aria-checked={$sidebar} onpointerdown={(event) => event.stopPropagation()}
        onclick={() => controls.setSidebar(!$sidebar)}>{word("UI/Inventory/ShowSidebar", "Show sidebar")}</button>
      <button type="button" role="menuitemcheckbox" aria-checked={$alwaysSeparate} onpointerdown={(event) => event.stopPropagation()}
        onclick={() => setInvAlwaysSeparate(!$alwaysSeparate)}>{word("UI/Inventory/AlwaysOpenSeparate", "Always open in separate window")}</button>
      <button type="button" role="menuitemcheckbox" aria-checked={$keepFilter} onpointerdown={(event) => event.stopPropagation()}
        onclick={() => setInvKeepFilter(!$keepFilter)}>{word("UI/Inventory/KeepQuickFilterValue", "Keep filter value between inventories")}</button>
      <button type="button" role="menuitemcheckbox" aria-checked={$fullTree} onpointerdown={(event) => event.stopPropagation()}
        onclick={() => setInvFullTree(!$fullTree)}>{word("UI/Inventory/AlwaysShowFullTree", "Always show full tree")}</button>
      {#if $station.cloneGrade === 1}
        <button type="button" role="menuitemcheckbox" aria-checked={$trainingDetails} onpointerdown={(event) => event.stopPropagation()}
          onclick={() => setInvTrainingDetails(!$trainingDetails)}>{word("UI/Inventory/ShowTrainingDetails", "Show training details")}</button>
      {/if}
      {#if $compact}
        <hr class="sep" />
        <span class="caption">{word("UI/Inventory/ViewMode", "View Mode")}</span>
        {#each MODES as [id, label, own] (id)}
          <button type="button" role="menuitemradio" aria-checked={$viewMode === id} onpointerdown={(event) => event.stopPropagation()}
            onclick={() => { viewMode.set(id); open = false; }}>{word(label, own)}</button>
        {/each}
      {/if}
    </div>
  {/if}
</div>

<style>
  .inv-actions { position: relative; display: flex; align-items: center; gap: 6px; }
  .inv-actions > .log-menu { left: auto; right: 0; }
  /* InvContQuickFilter in the header (compact): 120 wide, 24 high (read natively, 14649) */
  /* (its right edge 2 nearer the window controls than the actions' gap: natively 398 - 518, 14649) */
  .inv-head-search { width: 120px; height: 24px; margin-right: -2px; box-sizing: border-box; background: rgba(0, 0, 0, 0.3); color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.15); font: inherit; font-size: 12px; padding: 0 4px; }
  /* the client's menu Line: white 0.1, 1 high, 6 above and below (the .log-menu .sep rule; g379) */
  .sep { border: 0; }
</style>

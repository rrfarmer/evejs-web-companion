<script lang="ts">
  // The window around the market's buy and modify form (buyThisTypeWindow.py MarketActionWindow and its header): 470 wide,
  // as high as its rows, the type's icon at the left of the caption and two buttons after it, the type's market details and
  // Show Info. While this is mounted, openBuyWindow and openModifyWindow (buyWindow.ts) open it.
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { closeMarketActionWindow, hostMarketActionWindow, marketActionAsked } from "./buyWindow.ts";
  import BuyItemWindow from "./BuyItemWindow.svelte";
  import DesktopWindow from "./DesktopWindow.svelte";
  import { showMarketDetails } from "./marketDetails.ts";
  import { marketWord } from "./marketWords.ts";
  import { showInfo } from "./showInfo.ts";
  import { typeIconUrl } from "./typeIcons.ts";
  import WindowMenuButton from "./WindowMenuButton.svelte";

  let { store, flow, focused, z, desktop, place, onFocus, onPlaced, onMinimize }: {
    store: ClientStore; flow: AppFlow;
    focused: boolean;
    z: number;
    desktop: () => { readonly w: number; readonly h: number };
    /** Where the window was last left; null before it was. */
    place: () => { readonly x: number; readonly y: number } | null;
    onFocus: () => void;
    onPlaced: (place: { x: number; y: number; w: number; h: number }) => void;
    onMinimize: () => void;
  } = $props();

  const WIDTH = 470;
  const asked = marketActionAsked;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  let x = $state(0);
  let y = $state(0);
  let height = $state(320);
  let minimized = $state(false);
  let caption = $state("");
  let body = $state<HTMLElement | null>(null);
  const typeID = $derived($asked?.kind === "modify" ? $asked.order.typeID : $asked?.typeID ?? null);
  onMount(hostMarketActionWindow);

  let shown = false;
  $effect(() => {
    if (!$asked) { shown = false; return; }
    minimized = false;
    if (!shown) {
      const room = desktop(), kept = place();
      x = Math.max(0, Math.min(kept?.x ?? (room.w - WIDTH) / 2, room.w - WIDTH));
      y = Math.max(0, Math.min(kept?.y ?? (room.h - height) / 2, room.h - 40));
      shown = true;
    }
    onFocus();
  });
  // As high as what is in it.
  $effect(() => {
    const content = body, frame = content?.closest<HTMLElement>(".win"), around = content?.parentElement;
    if (!content || !frame || !around) return;
    const fit = () => {
      const style = getComputedStyle(around);
      height = frame.offsetHeight - around.clientHeight + content.offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    };
    const watched = new ResizeObserver(fit);
    watched.observe(content);
    return () => watched.disconnect();
  });
  const word = (label: string): string => marketWord($words.templates, label);
</script>

{#if $asked && typeID !== null}
  <DesktopWindow win={{ id: "marketbuyaction", x, y, w: WIDTH, h: height, z, minimized }} title={caption} icon={typeIconUrl(typeID)} {focused} resizable={false}
    {onFocus} onClose={closeMarketActionWindow} onToggleMinimize={() => { minimized = true; onMinimize(); }}
    onMove={(left, top) => { x = left; y = top; }} onGeometryCommit={() => onPlaced({ x, y, w: WIDTH, h: height })}>
    {#snippet titleActions()}
      <button type="button" class="details" title={word("UI/Inventory/ItemActions/ViewTypesMarketDetails")} aria-label={word("UI/Inventory/ItemActions/ViewTypesMarketDetails")}
        onpointerdown={(event) => event.stopPropagation()} onclick={() => showMarketDetails(typeID)}></button>
      <button type="button" class="info" title={word("UI/Commands/ShowInfo")} aria-label={word("UI/Commands/ShowInfo")}
        onpointerdown={(event) => event.stopPropagation()} onclick={() => showInfo({ kind: "type", typeID })}></button>
    {/snippet}
    {#snippet headerActions()}
      <WindowMenuButton id="marketbuyaction" {store} {flow} offers={{ lock: true, light: true, collapse: false }} />
    {/snippet}
    <div bind:this={body}><BuyItemWindow {store} {flow} ask={$asked} onCaption={(text) => (caption = text)} /></div>
  </DesktopWindow>
{/if}

<style>
  .details, .info { flex: none; width: 16px; height: 16px; min-width: 0; min-height: 0; margin: 0 4px 0 0; padding: 0; border: 0; box-shadow: none; opacity: 0.8; cursor: pointer; }
  .details, .details:hover { background: url(/client-res/ui/texture/icons/show_in_market_20.png) center / 16px no-repeat; }
  .info, .info:hover { background: url(/client-res/ui/texture/icons/38_16_208.png) center / 16px no-repeat; }
  .details:hover, .info:hover { opacity: 1; }
</style>

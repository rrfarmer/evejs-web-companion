<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import type { BookmarkPlace } from "../bridge/locationsList.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import { mapLocationMenu, mapLocationMenuWords } from "./mapLocationMenu.ts";
  import OpportunitySystemChip from "./OpportunitySystemChip.svelte";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, systemID, class: className, onShowSystem, onShowMapBrowser, textLink = false }: {
    store: ClientStore;
    flow: AppFlow;
    systemID: number;
    class?: string;
    onShowSystem?: (id: number) => void;
    onShowMapBrowser?: (id: number) => void;
    textLink?: boolean;
  } = $props();

  const menu = new ContextMenu();
  const names = $derived(store.names);
  const name = $derived(resolvedName($names.resolved, "system", systemID, ""));
  const localized = $derived($names.resolved[`localizedSystem:${systemID}`]);
  let bookmark = $state.raw<BookmarkPlace | null>(null);

  $effect(() => {
    flow.requestWords(mapLocationMenuWords);
    if (textLink) flow.requestNames([{ kind: "system", id: systemID }, { kind: "localizedSystem", id: systemID }]);
  });
  $effect(() => {
    void systemID;
    bookmark = null;
    return () => menu.close();
  });

  function openMenu(event: MouseEvent | KeyboardEvent, id: number): void {
    event.preventDefault();
    event.stopPropagation();
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    menu.open(pointer ? event.clientX : bounds.left, pointer ? event.clientY : bounds.bottom,
      mapLocationMenu(store, flow, id, () => localized || name || String(id), place => { bookmark = place; },
        onShowSystem, onShowMapBrowser, 5, localized || undefined));
  }
</script>

{#if bookmark}
  {#key bookmark.itemID}<BookmarkWindow {store} {flow} place={bookmark} onDone={() => bookmark = null} />{/key}
{/if}

{#if textLink}
  {#if name}
    <button type="button" class={className} aria-haspopup="menu" title={localized ? name : undefined}
      onclick={() => showInfo({ kind: "mapLocation", typeID: 5, itemID: systemID })}
      oncontextmenu={event => openMenu(event, systemID)}
      onkeydown={event => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMenu(event, systemID);
      }}>{localized ? `${localized}*` : name}</button>
  {/if}
{:else}
  <OpportunitySystemChip {store} {flow} {systemID} class={className} onMenu={openMenu} />
{/if}

<style>
  button { border: 0; background: none; color: inherit; text-decoration: underline; padding: 0; }
</style>

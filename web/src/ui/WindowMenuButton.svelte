<script lang="ts">
  // A window's More button (carbonui WindowControls' MenuButtonIcon, eveicon.more_vertical): the window actions, for the
  // windows without entries of their own. The ones with their own (the logger, the fleet, the inventory, ...) draw theirs.
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { onMount } from "svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { applyWindowFlags, windowActionEntries, WINDOW_ACTION_WORDS } from "./windowFlags.ts";

  let { id, store, flow, offers, own }: {
    id: string; store: ClientStore; flow: AppFlow; offers: { lock: boolean; light: boolean; collapse: boolean };
    /** The window's own entries (Window.GetMenuMoreOptions), under the window actions. */
    own?: () => readonly ContextEntry[];
  } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  $effect(() => { flow.requestWords(["UI/Common/More", ...WINDOW_ACTION_WORDS]); });
  const menu = new ContextMenu();
  onMount(() => { applyWindowFlags(id); return () => menu.close(); });

  function word(label: string, own: string): string {
    const t = $words?.templates[label];
    return typeof t === "string" && t ? plainText(formatTemplate(t, {}, { nameOf: () => "" })) : own;
  }
  const entries = $derived(offers.lock || offers.light || offers.collapse);

  function open(event: MouseEvent): void {
    const button = event.currentTarget as HTMLButtonElement;
    if (menu.isOpen) { menu.close(); return; }
    const box = button.getBoundingClientRect();
    menu.open(box.left, box.bottom, [...windowActionEntries(id, word, offers), ...(own ? [null, ...own()] : [])], button);
  }
</script>

{#if entries}
  <button type="button" class="win-btn win-more" title={word("UI/Common/More", "More")} aria-label={word("UI/Common/More", "More")}
    aria-haspopup="menu" aria-expanded="false" onpointerdown={(event) => event.stopPropagation()} onclick={open}></button>
{/if}

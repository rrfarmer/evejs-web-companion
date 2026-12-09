<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatInterval, plainText } from "../bridge/clientWords.ts";
  import type { MercenaryDenActivity } from "../bridge/mercenaryDens.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { OPPORTUNITY_LINK_LABEL } from "../bridge/opportunityLink.ts";
  import { dragOpportunityLink } from "./opportunityLinkDrag.ts";
  import { MERCENARY_CATEGORY_LABEL, mercenaryOpportunityKey } from "./mercenaryOpportunities.ts";
  import MercenaryOperationContextMenu from "./MercenaryOperationContextMenu.svelte";
  import { resolvedName } from "../store/names.ts";

  let { store, flow, operation, name, onOpen, onShowSystem, onShowMapBrowser }: {
    store: ClientStore;
    flow: AppFlow;
    operation: MercenaryDenActivity;
    name: string;
    onOpen: (separate: boolean) => void;
    onShowSystem?: (id: number) => void;
    onShowMapBrowser?: (id: number) => void;
  } = $props();

  const category = MERCENARY_CATEGORY_LABEL;
  const ready = "UI/Agency/MercDen/ReadyToStart";
  const started = "UI/Agency/MercDen/InProgress";
  const expires = "UI/Common/Expires";
  const words = $derived(store.words);
  const names = $derived(store.names);
  let now = $state(Date.now());
  const label = (key: string, fallback: string) => plainText($words.templates[key] ?? "") || fallback;
  $effect(() => {
    flow.requestWords([category, ready, started, expires, OPPORTUNITY_LINK_LABEL]);
    flow.requestNames([{ kind: "system", id: operation.solarSystemID }]);
  });
  $effect(() => {
    const timer = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(timer);
  });
</script>

<MercenaryOperationContextMenu {store} {flow} {operation} {onOpen} {onShowSystem} {onShowMapBrowser}>
  {#snippet children(menu)}
<button type="button" class="mto-related-card" draggable="true" aria-haspopup="menu" oncontextmenu={menu.open}
  ondragstart={event => dragOpportunityLink(event, mercenaryOpportunityKey(operation.id), name, $words.templates[OPPORTUNITY_LINK_LABEL])}
  onclick={event => onOpen(event.shiftKey)} onkeydown={event => {
  if (!event.shiftKey || (event.key !== "Enter" && event.key !== " ")) { menu.key(event); return; }
  event.preventDefault();
  onOpen(true);
}}>
  <span class="feature">{label(category, "Mercenary Tactical Operations")}</span>
  <span>{resolvedName($names.resolved, "system", operation.solarSystemID, "")}</span>
  <strong>{name}</strong>
  <span class="status">{operation.started ? label(started, "In Progress") : label(ready, "Ready to Start")}</span>
  {#if operation.expiresAt > now}
    <time datetime={new Date(operation.expiresAt).toISOString()}>{label(expires, "Expires")} {formatInterval((operation.expiresAt - now) * 10_000)}</time>
  {/if}
</button>
  {/snippet}
</MercenaryOperationContextMenu>

<style>
  button { display: flex; flex-direction: column; gap: 6px; width: 100%; height: 150px; padding: 12px; text-align: left;
    border: 0; border-left: 2px solid var(--theme-focus, #58a6dc); border-radius: 0 8px 8px 0; background: #0009; color: inherit; }
  button:hover { background: #ffffff18; }
  strong { flex: 1; }
  span, time { font-size: 12px; }
  .feature, .status, time { opacity: .75; }
</style>

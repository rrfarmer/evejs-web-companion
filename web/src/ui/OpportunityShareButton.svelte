<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { OPPORTUNITY_DRAG_HINT, OPPORTUNITY_LINK_LABEL } from "../bridge/opportunityLink.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { dragOpportunityLink } from "./opportunityLinkDrag.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { store, flow, jobKey, title }: {
    store: ClientStore;
    flow: AppFlow;
    jobKey: string;
    title: string;
  } = $props();

  const words = $derived(store.words);
  const hint = $derived(plainText($words.templates[OPPORTUNITY_DRAG_HINT] ?? "") || "Drag to share this opportunity");
  $effect(() => flow.requestWords([OPPORTUNITY_DRAG_HINT, OPPORTUNITY_LINK_LABEL]));
</script>

{#if title}
  <button type="button" class="opportunity-share" aria-label={hint} title={hint} draggable="true"
    ondragstart={event => dragOpportunityLink(event, jobKey, title, $words.templates[OPPORTUNITY_LINK_LABEL])}>
    <img alt="" draggable="false" src={clientTexture("res:/UI/Texture/eveicon/system_icons/link_16px.png")} />
  </button>
{/if}

<style>
  button { display: grid; place-items: center; padding: 2px; background: none; border: 1px solid rgba(255, 255, 255, 0.2); }
  img { width: 16px; height: 16px; }
</style>

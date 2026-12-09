<script lang="ts">
  import type { Snippet } from "svelte";
  import { loadContentTags, type ContentTagFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { sortContentTags } from "../bridge/jobBoardTags.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { openJobBoardBrowse } from "./jobBoardRequests.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { SITE_FEATURE_VISIBILITY } from "./siteOpportunityFeatures.ts";

  let { store, flow, tags, children }: {
    store: ClientStore;
    flow: AppFlow;
    tags: readonly string[];
    children: Snippet;
  } = $props();

  const words = $derived(store.words);
  const tagIDs = $derived([...new Set(tags)].join(","));
  let metadata = $state.raw<Readonly<Record<string, ContentTagFacts | null>>>({});
  const unclassified = "UI/Generic/Unclassified";
  const message = (id: number | null | undefined) => id ? plainText($words.templates[`#${id}`] ?? "") : "";

  $effect(() => {
    let active = true;
    const ids = tagIDs ? tagIDs.split(",") : [];
    flow.requestWords([unclassified]);
    void loadContentTags(ids).then(records => {
      if (!active) return;
      metadata = records;
      flow.requestWords(Object.values(records).flatMap(tag => [tag?.title, tag?.description]
        .filter((id): id is number => typeof id === "number").map(id => `#${id}`)));
    }, () => {});
    return () => { active = false; };
  });

  const entries = $derived([...new Set(tags)].flatMap(id => {
    const record = metadata[id];
    const title = message(record?.title);
    return record && title ? [{ id, title, type: record.type, icon: record.icon, description: message(record.description) }] : [];
  }));
  const career = $derived(entries.find(tag => tag.type === "career_path"));
  const feature = $derived(entries.find(tag => tag.type === "feature"));
  const chips = $derived(sortContentTags(entries, new Set([career?.id ?? "", feature?.id ?? ""])));
</script>

<div class="op-site-career" data-career-tag={career?.id}>
  {#if career?.icon}<img alt="" src={clientTexture(career.icon)} />{/if}
  {career?.title || plainText($words.templates[unclassified] ?? "") || "Unclassified"}
</div>
{@render children()}
{#if chips.length}
  <div class="op-site-tags">
    {#each chips as tag (tag.id)}
      <button type="button" class="op-site-tag" data-content-tag={tag.id} title={tag.description || undefined}
        onclick={() => openJobBoardBrowse(tag.id)}>
        {#if tag.icon && SITE_FEATURE_VISIBILITY.has(tag.id)}<img alt="" src={clientTexture(tag.icon)} />{/if}
        {tag.title}
      </button>
    {/each}
  </div>
{/if}

<style>
  .op-site-career { display: flex; align-items: center; gap: 8px; min-height: 20px; opacity: .8; }
  .op-site-tags { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .op-site-tag { display: inline-flex; align-items: center; gap: 4px; min-height: 28px; padding: 2px 8px; border-radius: 6px; }
  img { width: 16px; height: 16px; }
</style>

<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { clientTexture } from "../play/window.ts";
  import { ENGAGEMENT_DURATION_MS, type Engagement } from "../play/engagementTimers.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { dragCharacter } from "./characterDrag.ts";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { untrack } from "svelte";

  let { rows, title, store, flow, time, showPilot, pilotMenu }: {
    rows: readonly Engagement[];
    title: string;
    store: ClientStore;
    flow: AppFlow;
    time: (ms: number) => string;
    showPilot: (id: number) => void;
    pilotMenu: (e: MouseEvent, id: number) => void;
  } = $props();

  const { names, space } = $derived(store);
  const server = $derived(flow.imageServer);
  const defaultPortrait = clientTexture(portraitDefaultPath(32));
  const affiliations = $derived.by(() => {
    const map = new Map<number, number>();
    for (const entity of $space.snapshot?.entities ?? []) {
      if (entity.characterID && entity.corporationID) map.set(entity.characterID, entity.corporationID);
    }
    return map;
  });

  // Only request owners when the roster or an affiliation changes. The
  // countdown itself updates at the speed of the dial.
  const requested = new Set<number>();
  $effect(() => {
    const ids: number[] = [];
    for (const { characterID } of rows) {
      for (const id of [characterID, affiliations.get(characterID)]) {
        if (!id || requested.has(id)) continue;
        requested.add(id);
        ids.push(id);
      }
    }
    if (ids.length) untrack(() => flow.requestNames(ids.map(id => ({ kind: "owner", id }))));
  });
</script>

<div class="engagements">
  <div class="heading">{title}</div>
  <div class="entries">
    {#each rows as row (row.characterID)}
      {@const id = row.characterID}
      {@const corp = affiliations.get(id)}
      {@const name = resolvedName($names.resolved, "owner", id, resolvedName($names.resolved, "character", id, String(id)))}
      <button type="button" data-engagement={id} draggable="true"
        ondragstart={(e) => dragCharacter(e, id, name)}
        onclick={() => showPilot(id)}
        oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); pilotMenu(e, id); }}>
        <span class="time" class:ongoing={row.remainingMs === null}>{time(row.remainingMs ?? ENGAGEMENT_DURATION_MS)}</span>
        <img src={portraitUrl($server, id, 32) ?? defaultPortrait} alt="" width="32" height="32" draggable="false"
          onerror={(e) => { if (e.currentTarget.getAttribute("src") !== defaultPortrait) e.currentTarget.src = defaultPortrait; }} />
        <span class="identity">
          <span>{name}</span>
          {#if corp}<span class="corp">{resolvedName($names.resolved, "owner", corp, "")}</span>{/if}
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  .engagements { width: 100%; font: 14px/17px 'EVE Sans Neue', 'Segoe UI', sans-serif; color: rgba(255,255,255,.92); }
  .heading { padding: 8px; white-space: pre-line; }
  .heading::first-line { color: white; font-weight: bold; }
  .entries { max-height: min(320px, 62vh); overflow: auto; scrollbar-width: thin; }
  .entries button { display: grid; align-items: center; grid-template-columns: 50px 32px minmax(0, 1fr);
    width: 100%; min-height: 36px; padding: 2px 6px 2px 0; text-align: left; color: inherit; font: inherit;
    background: transparent; border: 0; border-radius: 0; cursor: pointer; }
  .entries button:is(:hover,:focus-visible) { background: rgba(255,255,255,.1); }
  .time { text-align: center; font-size: 16px; font-variant-numeric: tabular-nums; color: var(--cw); }
  .time.ongoing { animation: ongoing 1s infinite; }
  @keyframes ongoing { 50% { opacity: .2; } }
  .identity { font-size: 12px; line-height: 16px; padding-left: 12px; min-width: 0; }
  .identity span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .corp { color: rgba(255,255,255,.65); }
</style>

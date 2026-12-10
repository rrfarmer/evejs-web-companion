<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import StationLpStore from "./StationLpStore.svelte";

  let { store, flow, placeID, stationID, issuers }: {
    store: ClientStore;
    flow: AppFlow;
    placeID: number;
    stationID: number | null;
    issuers: readonly number[];
  } = $props();
  const names = $derived(store.names);
  let selected = $state<number | null>(null);
  let visited = $state<readonly number[]>([]);
  let resolved = $state<readonly number[] | null>(null);
  const available = $derived(resolved ?? issuers);
  const active = $derived(selected !== null && available.includes(selected) ? selected : available[0]);

  $effect(() => {
    const here = stationID;
    if (here === null) return;
    let mounted = true;
    void flow.resolveNpcStationLpIssuers(here).then(rows => {
      if (mounted && rows.length) resolved = rows;
    }).catch(() => {});
    return () => { mounted = false; };
  });

  $effect(() => flow.requestNames(available.map(id => ({ kind: "corporation", id }))));
  function select(issuer: number): void {
    if (active !== undefined && !visited.includes(active)) visited = [...visited, active];
    selected = issuer;
  }
</script>

<div class="stores">
  {#if available.length > 1}
    <nav aria-label="Loyalty Point Store issuers">
      {#each available as issuer (issuer)}
        <button type="button" data-lp-store-tab={issuer} aria-pressed={issuer === active} onclick={() => select(issuer)}>
          {resolvedName($names.resolved, "corporation", issuer, String(issuer))}
        </button>
      {/each}
    </nav>
  {/if}
  {#each available as issuer (issuer)}
    {#if issuer === active || visited.includes(issuer)}
      <div class="catalogue" hidden={issuer !== active}>
        <StationLpStore {store} {flow} {placeID} {stationID} issuerID={issuer} />
      </div>
    {/if}
  {/each}
</div>
<style>
  .stores { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  nav { display: flex; gap: 4px; padding: 0 6px; border-bottom: 1px solid var(--line); }
  nav button {
    background: transparent;
    color: inherit;
    border: 0;
    border-bottom: 2px solid transparent;
    padding: 6px 12px;
    cursor: pointer;
    font: inherit;
  }
  nav button:hover { background: #ffffff14; }
  nav button[aria-pressed="true"] { border-bottom-color: var(--accent, #88adad); }
  .catalogue { flex: 1; min-height: 0; }
  .catalogue[hidden] { display: none; }
</style>

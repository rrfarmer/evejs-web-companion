<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { TubeTask } from "../bridge/fighterControls.ts";
  import { fetchTypeDogma } from "../app/api.ts";
  import { ATTRIBUTE_FIGHTER_SQUADRON_MAX_SIZE as MAX_SIZE } from "../bridge/dogma/fighters.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { flow, store, onBay }: { flow: AppFlow; store: ClientStore; onBay: () => void } = $props();
  const controls = $derived(flow.fighters);
  const panel = $derived(controls.state);
  const names = $derived(store.names);
  let stockID = $state<number | null>(null);
  const stock = $derived($panel.stock ?? []);
  const chosen = $derived(stock.find(row => row.itemID === stockID) ?? stock[0]);
  const locked = $derived($panel.busy || $panel.loading || !!$panel.error);
  const selected = $derived($panel.tubes.filter(t => t.squadron && $panel.selected.has(t.squadron.itemID)));
  const active = $derived(selected.some(t => t.task === "INSPACE"));
  const ready = $derived(selected.some(t => t.task === "READY"));
  const taskText: Record<TubeTask, string> = {
    EMPTY: "Empty", READY: "Ready", INSPACE: "In space", RECALLING: "Returning", LANDING: "Landing", REFUELLING: "Refuelling",
  };
  const typeName = (id: number) => resolvedName($names.resolved, "type", id, "Fighter " + id);

  let sizes = $state.raw<Readonly<Record<number, Readonly<Record<number, number>>>>>({});
  const types = $derived([...new Set([...stock.map(s => s.typeID), ...$panel.tubes.flatMap(t => t.squadron ? [t.squadron.typeID] : [])])].sort().join(","));
  $effect(() => {
    if (!types) return;
    let current = true;
    const ids = types.split(",").map(Number);
    flow.requestNames(ids.map(id => ({ kind: "type", id })));
    void fetchTypeDogma(ids, [MAX_SIZE], flow.requestOptions()).then(attrs => {
      if (current) sizes = attrs;
    }).catch(() => {});
    return () => { current = false; };
  });
</script>

<section class="fighter-controls" aria-label="Fighter squadrons" aria-busy={$panel.loading || $panel.busy}>
  <div class="stock-row">
    <button type="button" class="open-bay" onclick={onBay} title="Open fighter bay">Bay</button>
    <select aria-label="Stack to load" value={chosen?.itemID ?? ""} disabled={!stock.length || locked}
      onchange={e => stockID = Number(e.currentTarget.value)}>
      {#each stock as row (row.itemID)}
        <option value={row.itemID}>{typeName(row.typeID)} × {Math.max(1, row.quantity)}</option>
      {:else}
        <option value="">{$panel.stock ? "Empty bay" : $panel.loading ? "Reading bay…" : "Bay unavailable"}</option>
      {/each}
    </select>
    <button type="button" disabled={$panel.loading || $panel.busy} onclick={() => void controls.refresh()}>Refresh</button>
  </div>
  <div class="selection">
    <span>{selected.length} selected</span>
    <button type="button" onclick={() => controls.command("CmdSelectAllFighters")}>Select all</button>
    <button type="button" disabled={!selected.length} onclick={() => controls.command("CmdDeselectAllFighters")}>Clear</button>
    {#if $panel.inSpace}
      <button type="button" aria-pressed={$panel.shipSelected} class:chosen={$panel.shipSelected}
        title="Include the carrier in movement orders for selected squadrons"
        onclick={() => controls.command("CmdToggleShipSelection")}>Include ship</button>
    {/if}
  </div>
  {#each $panel.tubes as t, i (t.flag)}
    {@const squad = t.squadron}
    {@const maxSize = squad ? sizes[squad.typeID]?.[MAX_SIZE] : null}
    {@const picked = squad && $panel.selected.has(squad.itemID)}
    <div class="tube" class:picked={!!picked} data-tube={t.flag} data-task={t.task}>
      <button class="name" type="button" title={squad ? "Toggle squadron selection" : "Choose a stack above to load this tube"}
        aria-label={"Tube " + (i + 1) + (squad ? ", " + typeName(squad.typeID) : "")} aria-pressed={!!picked}
        disabled={!squad || !!$panel.error} onclick={() => controls.toggle(t.flag)}>
        <span class="number">{i + 1}</span>
        {#if squad}
          <TypeIcon typeID={squad.typeID} name={typeName(squad.typeID)} size="sm" />
          <span class="label">{typeName(squad.typeID)}</span><b>{squad.squadronSize}{maxSize ? "/" + maxSize : ""}</b>
        {:else}
          <span class="label">{$panel.error ? "Unknown" : "No squadron"}</span>
        {/if}
      </button>
      <span class="task" class:live={t.task === "INSPACE"}>{$panel.error ? "—" : taskText[t.task]}</span>
      <div class="actions">
        {#if t.task === "EMPTY" || t.task === "READY" && !squad}
          <button type="button" disabled={locked || !chosen || t.task !== "EMPTY"}
            onclick={() => chosen && void controls.load(t.flag, chosen.itemID)}>Load</button>
        {:else if t.task === "READY"}
          {#if chosen && squad && chosen.typeID === squad.typeID && maxSize && squad.squadronSize < maxSize}
            <button type="button" class="top-up" title="Add fighters from the selected bay stack" aria-label={"Top up tube " + (i + 1)}
              disabled={locked} onclick={() => chosen && void controls.load(t.flag, chosen.itemID)}>+</button>
          {/if}
          <button type="button" disabled={locked} onclick={() => void controls.unload(t.flag)}>Unload</button>
          {#if $panel.inSpace}
            <button type="button" class="primary" disabled={locked} onclick={() => void controls.launch(false, t.flag)}>Launch</button>
          {/if}
        {:else if t.task === "INSPACE"}
          <button type="button" class="primary" disabled={locked || !$panel.inSpace} onclick={() => void controls.recall(false, t.flag)}>Recall</button>
        {/if}
      </div>
    </div>
  {/each}
  {#if $panel.inSpace}
    <div class="orders">
      <button type="button" title="Launch selected ready tubes" disabled={locked || !ready} onclick={() => void controls.launch(true)}>Launch</button>
      <button type="button" title="Recall selected squadrons" disabled={locked || !active} onclick={() => void controls.recall(true)}>Recall</button>
      <button type="button" title="Orbit this carrier at 1,500 m" disabled={locked || !active} onclick={() => void controls.orbitShip()}>Orbit ship</button>
      <button type="button" title="Stop the selected squadrons" disabled={locked || !active} onclick={() => void controls.move(["STOP"])}>Stop</button>
    </div>
    <p class="hint">Movement orders apply to {active ? $panel.shipSelected ? "the ship and selected squadrons" : "selected squadrons only" : "the ship"}.</p>
  {:else}
    <p class="hint">Load squadrons here. Launch and recall are available in space.</p>
  {/if}
  {#if $panel.error || $panel.warning}
    <p class="warning" role="status">{$panel.error ?? $panel.warning}</p>
  {/if}
</section>

<style>
  .fighter-controls { box-sizing: border-box; min-height: 100%; padding: 5px 7px; font-size: 13px; color: #d5dbdd; }
  .stock-row, .selection, .tube, .orders, .actions, .name { display: flex; align-items: center; gap: 4px; }
  .stock-row, .selection { margin-bottom: 5px; }
  button, select { padding: 2px 7px; border: 1px solid #97c2cb36; background: #9eb5be17; color: inherit; font: inherit; min-height: 22px; white-space: nowrap; }
  select { flex: 1; min-width: 0; }
  option { background: #151d21; }
  button:enabled:hover, select:enabled:hover { cursor: pointer; background: #74c3db37; border-color: #a2e3ed9e; }
  button:focus-visible, select:focus-visible { outline: 1px solid #92d5e3; }
  button:disabled, select:disabled { opacity: .5; }
  .primary, .chosen, .picked { background: #3c9db54a; border-color: #67cfde70; }
  .selection span { flex: 1; color: #b3c8cf; }
  .tube { min-height: 33px; border-top: 1px solid #dae8f21a; }
  .tube:last-child { border-bottom: 1px solid #dae8f21a; }
  .name { flex: 1; min-width: 0; text-align: left; background: none; padding: 2px 3px; border-color: transparent; }
  .name :global(img) { max-width: 24px; max-height: 24px; }
  .number { width: 14px; text-align: center; color: #b6d5df; }
  .label { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  b { font-weight: normal; color: #badde8; }
  .task { width: 59px; color: #b9c4c7; font-size: 12px; }
  .live { color: #8fe6bf; }
  .actions { justify-content: flex-end; min-width: 55px; }
  .actions button { padding: 2px 5px; }
  .orders { margin-top: 7px; }
  .orders button { flex: 1; }
  .hint, .warning { margin: 6px 0 2px; font-size: 12px; color: #aabcc2; }
  .warning { color: #ffcf99; }
</style>

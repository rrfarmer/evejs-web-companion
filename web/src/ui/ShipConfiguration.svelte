<script lang="ts">
  import { untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { ShipClone } from "../bridge/jumpClones.ts";
  import { CLONE_VAT_BAY, cloneFacility, cloneInvitees } from "../bridge/shipClones.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { resolvedName } from "../store/names.ts";
  import { typeIconUrl } from "./typeIcons.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const names = $derived(store.names);
  const flight = $derived(store.flight);
  const space = $derived(store.space);
  const station = $derived(store.station);
  const fitting = $derived(store.fitting);
  const changed = $derived(flow.shipClones.changed);
  const pending = $derived(flow.shipClones.outgoing);
  const pilot = $derived($station.online?.characterID);
  const ship = $derived($flight.status?.shipID);
  const inSpace = $derived($flight.status?.inSpace === true);
  const type = $derived($flight.status?.shipTypeID);
  const facility = $derived($fitting.activeShipID === ship ? cloneFacility($fitting.shipAttributes) : null);
  const hasVat = $derived($fitting.slots.some(slot => slot.module?.typeID === CLONE_VAT_BAY));
  const hullName = $derived(type ? resolvedName($names.resolved, "type", type, "Type " + type) : "");
  const shipName = $derived(ship ? resolvedName($names.resolved, "evelocation", ship, hullName) : "");
  const ownerName = (id: number) => resolvedName($names.resolved, "owner", id, "Pilot " + id);
  const eligible = $derived.by(() => {
    const snapshot = $space.snapshot;
    if (!pilot || !ship || !facility || !inSpace || !hasVat || !snapshot?.inSpace || snapshot.stateValid === false ||
        snapshot.shipID !== ship || snapshot.solarSystemID !== $flight.status?.solarSystemID) return [];
    return cloneInvitees(snapshot.entities, pilot, facility.range);
  });

  let rows = $state.raw<readonly ShipClone[] | null>(null);
  let selected = $state<number | null>(null);
  let removing = $state.raw<ShipClone | null>(null);
  let inviting = $state(false);
  let guest = $state<number | null>(null);
  let error = $state("");
  let loading = $state(false);
  let working = $state(false);
  let refresh = $state(0);
  let configured: number | null = null;

  $effect(() => {
    const id = ship;
    const hull = type;
    if (id && hull) flow.requestNames([{ kind: "evelocation", id }, { kind: "type", id: hull }]);
  });
  $effect(() => {
    if (inviting) flow.requestNames(eligible.map(id => ({ kind: "owner", id })));
  });
  $effect(() => {
    const id = ship;
    const controller = flow.shipClones;
    $changed;
    refresh;
    if (!id) return;
    let current = true;
    loading = true;
    error = "";
    untrack(() => {
      void controller.load(id, id !== configured).then(list => {
        if (!current) return;
        rows = list;
        configured = id;
        if (!list.some(row => row.id === selected)) selected = null;
        if (!list.some(row => row.id === removing?.id)) removing = null;
        flow.requestNames(list.map(row => ({ kind: "owner", id: row.ownerID })));
      }).catch(cause => {
        if (current) { error = panelErrorWords(cause); rows = null; }
      }).finally(() => { if (current) loading = false; });
    });
    return () => { current = false; };
  });

  async function run(action: () => Promise<void>) {
    if (working) return;
    working = true;
    error = "";
    try { await action(); inviting = false; removing = null; }
    catch (cause) { error = panelErrorWords(cause); }
    finally { working = false; }
  }
  const invite = () => {
    if (!inSpace) return;
    if (!hasVat) { flow.sayDialog("InviteClone1", null, "Fit a Clone Vat Bay to invite pilots."); return; }
    if (!eligible.length) { flow.sayDialog("InviteClone2", null, "There are no other pilots within range."); return; }
    guest = null;
    inviting = true;
  };
  function send() {
    const id = ship, target = guest;
    if (id && target && eligible.includes(target)) void run(() => flow.shipClones.offer(id, target));
  }
  function destroy() {
    const id = ship, clone = removing;
    if (id && clone) void run(() => flow.shipClones.remove(id, clone));
  }
</script>

<section class="configuration" data-window="shipConfig" aria-busy={loading || working}>
  <header>
    {#if type && typeIconUrl(type)}<img src={typeIconUrl(type) ?? undefined} width="48" height="48" alt="" />{/if}
    <div><strong>{shipName}</strong>{#if hullName !== shipName}<small>{hullName}</small>{/if}</div>
    <button type="button" disabled={loading || working} onclick={() => refresh++}>Refresh</button>
  </header>
  <div class="heading">
    <h3>Clone Facility</h3>
    <span>{rows?.length ?? "–"} / {facility?.capacity ?? "–"} clones</span>
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if $pending}
    {@const offer = $pending}
    <p role="status">Waiting for {ownerName(offer.guest)}.</p>
    <button type="button" disabled={working} onclick={() => run(() => flow.shipClones.cancel(offer))}>Cancel invitation</button>
  {:else if inviting}
    <label for="clone-guest">Select a pilot</label>
    <select id="clone-guest" size="5" bind:value={guest}>
      {#each [...eligible].sort((a,b) => ownerName(a).localeCompare(ownerName(b))) as id (id)}
        <option value={id}>{ownerName(id)}</option>
      {/each}
    </select>
    <footer>
      <button type="button" onclick={send} disabled={working || !guest || !eligible.includes(guest)}>Send invitation</button>
      <button type="button" onclick={() => inviting = false} disabled={working}>Cancel</button>
    </footer>
  {:else if removing}
    <p>Destroy the jump clone belonging to {ownerName(removing.ownerID)} and all its implants?</p>
    <footer>
      <button type="button" onclick={destroy} disabled={working || loading}>Confirm destruction</button>
      <button type="button" onclick={() => removing = null} disabled={working}>Cancel</button>
    </footer>
  {:else}
    <div class="roster">
      {#if rows?.length}
        {#each [...rows].sort((a,b) => ownerName(a.ownerID).localeCompare(ownerName(b.ownerID))) as row (row.id)}
          <button type="button" aria-pressed={selected === row.id} onclick={() => selected = row.id}>{ownerName(row.ownerID)}</button>
        {/each}
      {:else if rows}<p>No jump clones installed on this ship.</p>
      {:else if loading}<p>Reading installed clones…</p>{/if}
    </div>
    <small>{!inSpace ? "Invitations are available in space." : !hasVat ? "No Clone Vat Bay fitted." :
      facility?.range != null ? "Invitation range " + facility.range.toLocaleString() + " m" : "Range unavailable"}</small>
    <footer>
      <button type="button" disabled={!inSpace || working || loading || !facility} onclick={invite}>Invite</button>
      <button type="button" disabled={!rows || !selected || working || loading}
        onclick={() => removing = rows?.find(row => row.id === selected) ?? null}>Destroy</button>
    </footer>
  {/if}
</section>

<style>
  .configuration { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 9px;
    padding: 8px 10px 10px; font-size: 12px; overflow: auto; }
  header, .heading, footer { display: flex; align-items: center; gap: 8px; }
  header div { min-width: 0; flex: 1; }
  strong, small { display: block; overflow-wrap: anywhere; }
  strong { font-size: 14px; color: #e1f5ff; }
  small, p, .heading span { color: #b3c7d5; font-size: 12px; }
  .heading { justify-content: space-between; border-bottom: 1px solid #85bed446; font-variant-numeric: tabular-nums; }
  h3 { border-bottom: 2px solid #9fd8e5; padding: 4px 1px; margin: 0; font-size: 12px; }
  .roster, select { flex: 1; min-height: 48px; overflow: auto; background: #050e158c; border: 1px solid #a5d3f31b; }
  p { margin: auto; padding: 9px; }
  p[role="alert"] { color: #ffc49e; margin: 0; }
  button, select { color: inherit; font: inherit; }
  button { padding: 5px 10px; background: #789eb625; border: 1px solid #aec8db36; cursor: pointer; }
  .roster button { display: block; text-align: left; width: 100%; border: none; background: transparent; }
  button:hover:enabled, .roster button[aria-pressed="true"] { background: #78c3eb3b; color: white; }
  button:disabled { opacity: .45; cursor: default; }
  footer { justify-content: center; }
  footer button { min-width: 80px; }
</style>

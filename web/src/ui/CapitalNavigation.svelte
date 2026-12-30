<script lang="ts">
  import { untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { StarMapData } from "../app/api.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import type { CynoBeaconStructure } from "../bridge/structures.ts";
  import { jumpDrive, jumpTargets, TITAN_GROUP, type JumpTarget } from "../bridge/capitalNavigation.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";

  let { store, flow, onMap }: { store: ClientStore; flow: AppFlow; onMap: (id: number) => void } = $props();
  const flight = $derived(store.flight);
  const fitting = $derived(store.fitting);
  const names = $derived(store.names);
  const ship = $derived($flight.status?.shipID ?? null);
  const source = $derived($flight.status?.solarSystemID ?? null);
  const titan = $derived($flight.status?.shipGroupID === TITAN_GROUP);
  const inSpace = $derived(!!$flight.status?.inSpace);
  const drive = $derived(ship && $fitting.activeShipID === ship ? jumpDrive($fitting.shipAttributes) : null);
  const sourceName = $derived(resolvedName($names.resolved, "system", source, source ? String(source) : "Unknown system"));
  const typeName = (id: number) => resolvedName($names.resolved, "type", id, "Type " + id);

  type Page = "jump" | "bridge" | "range";
  let page = $state<Page>("jump");
  let stars = $state.raw<StarMapData | null>(null);
  let directory = $state.raw<readonly CynoBeaconStructure[] | null>(null);
  let volume = $state<number | null>(null);
  let failure = $state("");
  let directoryError = $state("");
  let busy = $state(false);
  let refresh = $state(0);
  let query = $state("");
  let order = $state<"name" | "security" | "fuel" | "distance">("distance");
  let descending = $state(false);
  const columns = [["name", "System"], ["security", "Sec"], ["fuel", "Fuel"], ["distance", "Distance"]] as const;
  const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const rows = $derived.by(() => {
    if (!stars || !drive || !source || (page !== "range" && !directory)) return [];
    const filter = query.toLowerCase().trim();
    return jumpTargets(stars, source, drive, page === "range" ? null : directory)
      .filter(row => !filter || row.name.toLowerCase().includes(filter) || row.beacon?.itemName.toLowerCase().includes(filter))
      .sort((a, b) => {
        const diff = order === "name" ? a.name.localeCompare(b.name) : a[order] - b[order];
        return (diff || a.name.localeCompare(b.name)) * (descending ? -1 : 1);
      });
  });

  $effect(() => {
    if (!titan && page === "bridge") page = "jump";
  });
  let consumedRefresh = 0;
  $effect(() => {
    const origin = source, hull = ship;
    const force = refresh !== consumedRefresh;
    consumedRefresh = refresh;
    void inSpace;
    let retired = false;
    failure = "";
    directoryError = "";
    stars = null;
    directory = null;
    if (!hull || !origin) return;
    flow.requestNames([{ kind: "system", id: origin }]);
    const fit = untrack(() => $fitting);
    const fitted = fit.activeShipID === hull && fit.shipAttributes ? Promise.resolve() : flow.loadFitting();
    void Promise.all([flow.loadStarMap(), fitted]).then(([map]) => {
      if (!retired) stars = map;
    }).catch(e => { if (!retired) failure = e.message || "Could not read the ship or star map."; });
    void flow.readCynoBeacons(force).then(beacons => {
      if (retired) return;
      directory = beacons;
      const ids = new Set(beacons.map(b => b.typeID));
      if (ids.size) flow.requestNames([...ids].map(id => ({ kind: "type", id })));
    }).catch(e => { if (!retired) directoryError = e.message || "Could not read the beacon directory."; });
    return () => { retired = true; };
  });
  const fuelID = $derived(drive?.fuelID ?? null);
  $effect(() => {
    const id = fuelID;
    let retired = false;
    volume = null;
    if (!id) return;
    flow.requestNames([{ kind: "type", id }]);
    void flow.typeVolumes([id]).then(v => { if (!retired) volume = v[id] ?? null; })
      .catch(() => { if (!retired) volume = null; });
    return () => { retired = true; };
  });

  function sort(column: typeof order) {
    descending = order === column ? !descending : false;
    order = column;
  }
  async function travel(row: JumpTarget) {
    if (busy || !ship || !source || !inSpace || !row.withinRange || !row.beacon || page === "range" || (page === "bridge" && !titan)) return;
    busy = true;
    try { await flow.travelToCyno({ shipID: ship, source, how: page, destination: { kind: "structure", beacon: row.beacon } }); }
    catch (error) { failure = error instanceof Error ? error.message : "Travel was refused."; }
    finally { busy = false; }
  }
</script>

<section class="capital-nav" aria-label="Capital navigation">
  <nav aria-label="Capital navigation views">
    <button type="button" aria-pressed={page === "jump"} onclick={() => page = "jump"}>Jump to</button>
    {#if titan}<button type="button" aria-pressed={page === "bridge"} onclick={() => page = "bridge"}>Bridge to</button>{/if}
    <button type="button" aria-pressed={page === "range"} onclick={() => page = "range"}>Within range</button>
    <button type="button" class="refresh" disabled={busy} onclick={() => refresh++}>Refresh</button>
  </nav>
  <div class="origin">
    <strong>{sourceName}</strong>
    {#if drive}
      <span>{format.format(drive.range)} ly</span>
      <span>{format.format(drive.unitsPerLY)} {typeName(drive.fuelID)} / ly</span>
    {/if}
    <input type="search" aria-label="Filter solar systems" placeholder="Filter systems" bind:value={query} />
  </div>
  {#if failure}
    <p role="alert">{failure}</p>
  {:else if !source || !ship}
    <p>Waiting for the active ship and system…</p>
  {:else if !stars}
    <p>Reading the ship and star map…</p>
  {:else if !drive}
    <p>The active ship has no jump drive.</p>
  {:else if page !== "range" && directoryError}
    <p role="alert">{directoryError}</p>
  {:else if page !== "range" && !directory}
    <p>Reading online beacons…</p>
  {:else if !stars.systems.some(s => s[0] === source)}
    <p>Jump distances are unavailable outside known space.</p>
  {:else if !rows.length}
    <p>{query.trim() ? "No destinations match this filter." : page === "range" ? "No eligible systems in range." : "No accessible online beacons in other systems."}</p>
    {#if page !== "range" && !query.trim()}<p>Use Within range to plan fuel for a destination.</p>{/if}
  {:else}
    <div class="results">
      <table>
        <thead><tr>
          {#if page !== "range"}<th>Beacon</th>{/if}
          {#each columns as [key, label] (key)}
            <th aria-sort={order === key ? descending ? "descending" : "ascending" : "none"}>
              <button type="button" onclick={() => sort(key)}>{label}{order === key ? descending ? " ↓" : " ↑" : ""}</button>
            </th>
            {#if key === "fuel"}<th>Volume</th>{/if}
          {/each}
          {#if page !== "range"}<th>{page === "jump" ? "Jump" : "Bridge"}</th>{/if}
        </tr></thead>
        <tbody>
          {#each rows as row (row.beacon?.structureID ?? row.id)}
            <tr data-system={row.id} class:outside={!row.withinRange}>
              {#if row.beacon}<td title={typeName(row.beacon.typeID)}>{row.beacon.itemName || typeName(row.beacon.typeID)}</td>{/if}
              <td><button type="button" class="system" title="Show on map" onclick={() => onMap(row.id)}>{row.name}</button></td>
              <td style:color={securityStatusColor(shownSecurity(row.security))}>{shownSecurity(row.security).toFixed(1)}</td>
              <td>{format.format(row.fuel)}</td>
              <td>{volume === null ? "—" : format.format(volume * row.fuel) + " m³"}</td>
              <td>{row.distance.toFixed(2)} ly</td>
              {#if row.beacon}
                <td>{#if row.withinRange}
                  <button type="button" disabled={!inSpace || busy} onclick={() => void travel(row)}>{page === "jump" ? "Jump" : "Bridge"}</button>
                {:else}Out of range{/if}</td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <footer>{rows.length} {page === "range" ? "systems · Direct jump fuel estimates" : inSpace ? "beacons" : "beacons · Undock to travel"}</footer>
  {/if}
</section>

<style>
  .capital-nav { height: 100%; display: flex; flex-direction: column; gap: 9px; color: #cbd6dd; font-size: 13px; }
  nav, .origin { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
  nav { border-bottom: 1px solid #bfd9e236; gap: 2px; }
  nav button, th button, .system { background: transparent; border: 0; padding: 4px; color: inherit; font: inherit; cursor: pointer; }
  nav button { padding: 6px 10px; border-bottom: 2px solid transparent; }
  nav button[aria-pressed="true"] { box-shadow: inset 0 -2px #7fdceb; color: #f2fbff; }
  button:hover:enabled { color: white; background: #9ac8da22; }
  .origin span { border-left: 1px solid #53646c; padding-left: 7px; }
  strong, .system { color: #b3e3f5; }
  .refresh, input { margin-left: auto; }
  input { width: 130px; padding: 4px 7px; }
  .results { overflow: auto; min-height: 56px; flex: 1; }
  table { border-collapse: separate; border-spacing: 0; width: 100%; white-space: nowrap; font-variant-numeric: tabular-nums; }
  thead { position: sticky; top: 0; background: #15222b; }
  th, td { text-align: right; padding: 4px 8px; border-bottom: 1px solid #99b9d017; }
  th { color: #a0bac8; font-weight: 500; }
  th:first-child, td:first-child, td:has(.system) { text-align: left; }
  th button, .system { padding: 1px 0; }
  tbody tr:hover { background: #74c5e215; }
  footer, p, .outside { margin: 0; color: #a0b2bc; }
  p[role="alert"] { color: #ffad92; }
</style>

<script lang="ts">
  import { onMount } from "svelte";
  import type { AccountPass } from "../../compat/accounts.ts";
  import {
    findRelocationBot,
    isRelocationBot,
    loadRelocationAccount,
    readRelocationBots,
    relocationProgress,
    sameRelocationRun,
    startRelocationBatch,
    stopRelocationBot,
    waitingForRelocation,
    type RelocationProgress,
  } from "../../relocation/batch.ts";
  import { groupRelocationPilots, type RelocationPilot } from "../../relocation/model.ts";
  import { searchRelocationDestinations, type RelocationMatch } from "../../relocation/search.ts";
  import { openPageAccount } from "../app/api.ts";
  import { workspaceAccounts } from "../app/context.ts";
  import { pollWhileVisible } from "../app/pageVisibility.ts";
  import CenterHeading from "./CenterHeading.svelte";

  let { accountPass, operatorAccount }: {
    accountPass?: AccountPass;
    operatorAccount?: string;
  } = $props();

  const page = new AbortController();
  let pilots = $state.raw<RelocationPilot[]>([]), selected = $state.raw(new Set<number>());
  let results = $state.raw<Record<number, RelocationProgress>>({});
  let hosted = $state.raw<RelocationProgress[]>([]);
  let pilotSearch = $state(""), destinationSearch = $state("");
  let matches = $state.raw<RelocationMatch[]>([]);
  let destination = $state.raw<RelocationMatch | null>(null);
  let searchPilotID = $state<number | null>(null);
  let loading = $state(true), searching = $state(false), stopping = $state(false);
  let batch = $state.raw<ReturnType<typeof startRelocationBatch>>();
  let issue = $state(""), rosterIssues = $state.raw<string[]>([]), mapIssue = $state("");
  const groups = $derived(groupRelocationPilots(pilots, pilotSearch));
  const accounts = $derived(new Map(groupRelocationPilots(pilots).map((group) => [group.name, group.members])));
  const picked = $derived(pilots.filter((pilot) => selected.has(pilot.characterID)));
  const searchPilot = $derived(
    pilots.find((pilot) => pilot.characterID === searchPilotID) ?? picked[0] ?? pilots[0],
  );
  const resultRows = $derived([
    ...Object.values(results),
    ...hosted.filter((row) => !sameRelocationRun(row, results[row.pilot.characterID])),
  ].sort((a, b) => a.pilot.name.localeCompare(b.pilot.name)));
  const words = (error: unknown) => error instanceof Error ? error.message : String(error);

  function optionsFor(account: string) {
    if (!accountPass) throw Error("Open Fleet Relocation from the UOC page.");
    return accountPass.optionsFor(account);
  }

  async function refreshRoster() {
    loading = true;
    const known = hosted.filter((row) => row.botID);
    const all: RelocationPilot[] = [], active: RelocationProgress[] = [], failed: string[] = [];
    try {
      const names = new Map(workspaceAccounts().map((name) => [name.toLowerCase(), name]));
      for (const account of names.values()) {
        if (page.signal.aborted) return;
        const previous = known.filter((row) => row.pilot.accountName === account);
        try {
          const options = { ...await optionsFor(account), signal: page.signal };
          const roster = await loadRelocationAccount(account, options);
          all.push(...roster);
          const { bots } = await readRelocationBots(options);
          for (const bot of bots.filter((bot) => !bot.endedAt && isRelocationBot(bot))) {
            const pilot = roster.find((row) => row.characterID === bot.characterID);
            if (pilot) active.push(relocationProgress(pilot, bot));
          }
          for (const row of previous) {
            if (active.some((entry) => entry.pilot.characterID === row.pilot.characterID && sameRelocationRun(entry, row)))
              continue;
            const bot = findRelocationBot(bots, row.pilot.characterID, row);
            active.push(bot ? relocationProgress(row.pilot, bot) : waitingForRelocation(row));
          }
        } catch (error) {
          if (page.signal.aborted) return;
          failed.push(account + " · " + words(error));
          active.push(...previous.map(waitingForRelocation));
        }
        pilots = [...all];
        hosted = [...active];
      }
      pilots = all;
      selected = new Set(all.filter((pilot) => selected.has(pilot.characterID)).map((pilot) => pilot.characterID));
      rosterIssues = failed;
    } finally {
      if (!page.signal.aborted) loading = false;
    }
  }

  async function observeHosted(signal: AbortSignal) {
    if (loading || stopping) return;
    const current = hosted.filter((row) => row.botID);
    for (const account of new Set(current.map((row) => row.pilot.accountName))) {
      if (signal.aborted) return;
      try {
        const { bots } = await readRelocationBots({ ...await optionsFor(account), signal, priority: "poll" });
        if (signal.aborted) return;
        hosted = hosted.map((row) => {
          if (row.pilot.accountName !== account || !row.botID) return row;
          const bot = findRelocationBot(bots, row.pilot.characterID, row);
          return bot ? relocationProgress(row.pilot, bot) : waitingForRelocation(row);
        });
      } catch (error) {
        if (!signal.aborted) issue = words(error);
      }
    }
  }

  onMount(() => {
    void refreshRoster();
    const stopPolling = pollWhileVisible(2_500, observeHosted);
    return () => {
      page.abort();
      batch?.detach();
      stopPolling();
    };
  });

  function selectMembers(members: readonly RelocationPilot[], checked: boolean) {
    const next = new Set(selected);
    for (const pilot of members) {
      if (checked) next.add(pilot.characterID);
      else next.delete(pilot.characterID);
    }
    selected = next;
  }

  async function searchMap(event: SubmitEvent) {
    event.preventDefault();
    const query = destinationSearch.trim();
    if (query.length < 2 || searching) return;
    searching = true;
    mapIssue = "";
    matches = [];
    const pilot = searchPilot;
    try {
      const access = await openPageAccount(operatorAccount, undefined, page.signal);
      if (!access) throw Error("No saved WC account could search the map.");
      const found = await searchRelocationDestinations(
        query,
        { ...access.options, signal: page.signal },
        pilot && { characterID: pilot.characterID, options: async () => optionsFor(pilot.accountName) },
      );
      matches = found.matches;
      mapIssue = found.issue || (matches.length ? "" : "No matching destinations.");
    } catch (error) {
      if (!page.signal.aborted) mapIssue = words(error);
    } finally {
      searching = false;
    }
  }

  function choose(match: RelocationMatch) {
    destination = match;
    matches = [];
  }

  function start() {
    if (!destination || !picked.length || batch || loading || stopping) return;
    issue = "";
    results = {};
    const current = startRelocationBatch(picked, destination, optionsFor, (row) => {
      results = { ...results, [row.pilot.characterID]: row };
    });
    batch = current;
    void current.done.catch((error) => { issue = words(error); }).finally(() => {
      if (batch === current) batch = undefined;
    });
  }

  async function stop(row?: RelocationProgress) {
    if (stopping) return;
    stopping = true;
    issue = "";
    try {
      if (!row) await batch?.stop();
      else if (row.botID) {
        const options = await optionsFor(row.pilot.accountName);
        const { bots } = await readRelocationBots({ ...options, signal: page.signal });
        const current = findRelocationBot(bots, row.pilot.characterID, row);
        if (!current) throw Error("The current relocation session has not appeared in the roster.");
        const bot = await stopRelocationBot(current, options);
        hosted = hosted.map((entry) => entry.pilot.characterID === row.pilot.characterID && sameRelocationRun(entry, row)
          ? relocationProgress(entry.pilot, bot) : entry);
      }
    } catch (error) {
      issue = words(error);
    } finally {
      stopping = false;
    }
  }
</script>

<svelte:head><title>Fleet Relocation · EveJS Web Companion</title></svelte:head>

<main class="uoc-center">
  <CenterHeading title="Fleet Relocation" description="Send pilots to one station, Upwell structure or solar system using their own Travel routes." />

  <section class="panel" aria-labelledby="relocation-destination">
    <h2 id="relocation-destination">Destination</h2>
    {#if destination}
      <div class="actions">
        <strong>{destination.name}</strong>
        <span>{destination.kind === "system" ? "Finish in this solar system" : "Dock on arrival"}</span>
        <button type="button" disabled={!!batch} onclick={() => (destination = null)}>Change</button>
      </div>
    {:else}
      <form class="actions" onsubmit={searchMap}>
        <label>Station, structure or solar system
          <input type="search" bind:value={destinationSearch} />
        </label>
        {#if searchPilot}
          <label>Search Upwell as
            <select value={searchPilot.characterID} disabled={searching} onchange={(event) => {
              searchPilotID = Number(event.currentTarget.value);
              matches = [];
              mapIssue = "";
            }}>
              {#each pilots as pilot (pilot.characterID)}
                <option value={pilot.characterID}>{pilot.name}</option>
              {/each}
            </select>
          </label>
        {/if}
        <button disabled={searching || destinationSearch.trim().length < 2}>
          {searching ? "Searching…" : "Search map"}
        </button>
      </form>
      {#if mapIssue}<p role="status">{mapIssue}</p>{/if}
      {#if matches.length}
        <ul class="matches">
          {#each matches as match (match.id)}
            <li><button type="button" onclick={() => choose(match)}>
              {match.name}
              {#if match.kind !== "system" && match.systemName} · {match.systemName}{/if}
              <span> · {match.kind === "structure" ? "Upwell" : match.kind === "station" ? "Station" : "System"}</span>
            </button></li>
          {/each}
        </ul>
      {/if}
    {/if}
  </section>

  <section class="panel" aria-labelledby="relocation-pilots">
    <h2 id="relocation-pilots">Pilots</h2>
    <div class="actions">
      <label>Search pilots or accounts <input type="search" bind:value={pilotSearch} /></label>
      <button type="button" disabled={!!batch || loading || !groups.length}
        onclick={() => selectMembers(groups.flatMap((group) => group.members), true)}>Select all</button>
      <button type="button" disabled={!!batch || !picked.length}
        onclick={() => (selected = new Set())}>Clear selection</button>
      <button type="button" disabled={!!batch || loading} onclick={refreshRoster}>Refresh pilots</button>
      <span>{picked.length} selected</span>
    </div>
    {#if loading}<p role="status">Reading saved accounts…</p>{/if}
    {#each rosterIssues as failure}<p role="status">{failure}</p>{/each}
    {#if !loading && !pilots.length}<p>Add an account with pilots in Pilot Hangar.</p>{/if}
    {#if pilots.length && pilotSearch.trim() && !groups.length}<p>No matching pilots or accounts.</p>{/if}
    <div class="accounts">
      {#each groups as group (group.name)}
        {@const members = accounts.get(group.name) ?? group.members}
        <fieldset>
          <legend>{group.name}</legend>
          <label class="pilot"><input type="checkbox" disabled={!!batch}
            checked={members.every((pilot) => selected.has(pilot.characterID))}
            indeterminate={members.some((pilot) => selected.has(pilot.characterID)) &&
              !members.every((pilot) => selected.has(pilot.characterID))}
            onchange={(event) => selectMembers(members, event.currentTarget.checked)} />
            Select account
          </label>
          {#each group.members as pilot (pilot.characterID)}
            <label class="pilot"><input type="checkbox" disabled={!!batch}
              checked={selected.has(pilot.characterID)}
              onchange={(event) => selectMembers([pilot], event.currentTarget.checked)} />
              {pilot.name}
            </label>
          {/each}
        </fieldset>
      {/each}
    </div>
    <div class="actions">
      <button class="primary" type="button" disabled={!destination || !picked.length || !!batch || loading || stopping} onclick={start}>Start relocation</button>
      {#if batch}<button type="button" disabled={stopping} onclick={() => stop()}>Stop relocation</button>{/if}
    </div>
    {#if batch}<p class="hint">Keep this page open until the waiting pilots have started.</p>{/if}
  </section>

  {#if issue}<p role="alert">{issue}</p>{/if}
  {#if resultRows.length}
    <section class="panel" aria-labelledby="relocation-progress">
      <h2 id="relocation-progress">Progress</h2>
      <table class="reflow">
        <thead><tr><th scope="col">Pilot</th><th scope="col">Status</th><th scope="col">Jumps left</th><th scope="col">Detail</th></tr></thead>
        <tbody>
          {#each resultRows as row}
            <tr>
              <th scope="row">{row.pilot.name}</th>
              <td data-label="Status">{row.phase}</td>
              <td data-label="Jumps left">{row.remainingJumps ?? "—"}</td>
              <td data-label="Detail">
                {row.detail ?? ""}
                {#if row.botID && hosted.includes(row)}
                  <button type="button" disabled={stopping} onclick={() => stop(row)}>Stop {row.pilot.name}</button>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}
</main>

<style>
  .panel { margin-block: 1rem; padding: 1rem; border: 1px solid var(--center-border); }
  .actions { display: flex; flex-wrap: wrap; gap: .65rem; align-items: end; }
  .actions label { display: grid; gap: .2rem; }
  .accounts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: .65rem;
    margin-block: 1rem;
    max-block-size: 25rem;
    overflow: auto;
  }
  .pilot { display: flex; align-items: center; gap: .55rem; min-height: 2.5rem; cursor: pointer; }
  .matches { list-style: none; padding: 0; max-block-size: 14rem; overflow: auto; }
  .matches button { width: 100%; text-align: start; }
  .matches span, .hint { color: var(--center-muted); }
  td { overflow-wrap: anywhere; }
</style>

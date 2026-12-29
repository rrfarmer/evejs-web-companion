<script lang="ts">
  import { onMount } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { sessionPlace } from "../bridge/sessionPlace.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const fleet = $derived(store.fleet);
  const station = $derived(store.station);
  const flight = $derived(store.flight);
  const names = $derived(store.names);
  const words = $derived(store.words);
  const booster = 56733;
  const labels = {
    summary: "UI/Fleet/Respawn/Summary",
    character: "UI/Common/Character",
    system: "UI/Common/LocationTypes/SolarSystem",
    jumps: "UI/Common/Jumps",
    empty: "UI/Fleet/Respawn/NoRespawnPointsAvailable",
  };
  const points = $derived($fleet.respawnPoints ?? []);
  const from = $derived(sessionPlace($flight.status, $station.online).solarSystemID);

  onMount(() => {
    flow.requestWords(Object.values(labels));
    flow.requestNames([{ kind: "type", id: booster }]);
  });
  $effect(() => {
    if (!points.length) return;
    flow.requestNames(points.flatMap(p => [
      { kind: "system" as const, id: p.solarSystemID },
      { kind: "character" as const, id: p.characterID },
    ]));
    if (from !== null) flow.requestAutopilotJumps(from, [...new Set(points.map(p => p.solarSystemID))]);
  });

  function word(key: string, fallback: string) {
    return plainText($words.templates[key] || fallback);
  }
  const summary = $derived(plainText(formatTemplate($words.templates[labels.summary] || "",
    { requiresBoosterTypeID: booster }, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "…") })));
</script>

<div class="fleet-respawn">
  {#if summary}<p>{summary}</p>{/if}
  <table>
    <thead><tr>
      <th>{word(labels.character, "Character")}</th>
      <th>{word(labels.system, "Solar System")}</th>
      <th>{word(labels.jumps, "Jumps")}</th>
    </tr></thead>
    <tbody>
      {#each points as point}
        <tr>
          <td>{resolvedName($names.resolved, "character", point.characterID, "…")}</td>
          <td>{resolvedName($names.resolved, "system", point.solarSystemID, "…")}</td>
          <td>{from === point.solarSystemID ? 0 : from === null ? "—" : $names.autopilotJumps[`${from}:${point.solarSystemID}`] ?? "—"}</td>
        </tr>
      {:else}
        <tr><td colspan="3" class="empty">{word(labels.empty, "No respawn points available")}</td></tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .fleet-respawn { font-size: 13px; }
  p { margin: 4px 6px 12px; line-height: 1.4; color: #b8cbd4; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--color-row-line); }
  th { background: #769bbb18; color: #cedbe1; }
  th:last-child, td:last-child { text-align: right; }
  td.empty { text-align: center; color: #a7b4bf; padding: 1em; }
</style>

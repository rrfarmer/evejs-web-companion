<script lang="ts">
  import type { AppFlow, DungeonJob } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { isObjectiveDungeonJob } from "./dungeonOpportunities.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { setDungeonTracked, trackedJobsChanged, trackedDungeonJobs } from "./jobTracking.ts";

  let { store, flow, job, compact = false }: { store: ClientStore; flow: AppFlow; job: DungeonJob; compact?: boolean } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const untrackedObjectiveDungeonInstanceID = flow.untrackedObjectiveDungeonInstanceID;
  const characterID = $derived($station.online?.characterID ?? null);
  const tracked = $derived.by(() => {
    void $trackedJobsChanged;
    const saved = trackedDungeonJobs(characterID).some(row => row.kind === job.kind && row.instanceID === job.instanceID);
    return saved || isObjectiveDungeonJob(job) && $untrackedObjectiveDungeonInstanceID !== job.instanceID;
  });
  $effect(() => { flow.requestWords(["UI/Common/Track", "UI/Common/Untrack"]); });
  const label = $derived(plainText($words.templates[tracked ? "UI/Common/Untrack" : "UI/Common/Track"] ?? "")
    || (tracked ? "Untrack" : "Track"));
  function toggleTracking(): void {
    const { kind, instanceID } = job;
    const next = !tracked;
    if (isObjectiveDungeonJob(job)) {
      flow.setObjectiveDungeonTracked(instanceID, next);
      if (kind === "combat" && !next) setDungeonTracked(characterID, { kind, instanceID }, false);
    } else if (kind !== "signature") setDungeonTracked(characterID, { kind, instanceID }, next);
  }
</script>

<button type="button" class="dungeon-track" class:tracked class:compact aria-pressed={tracked} aria-label={label} title={compact ? label : undefined} disabled={!characterID} onclick={toggleTracking}>
  <img alt="" src={clientTexture(tracked
    ? "res:/UI/Texture/eveicon/control_icons/camera_untrack_16px.png"
    : "res:/UI/Texture/eveicon/system_icons/visibility_16px.png")} />
  {#if !compact}{label}{/if}
</button>

<style>
  button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
  button:not(.tracked):not(:hover) { background: transparent; }
  button.compact { width: 24px; height: 24px; padding: 0; }
  img { width: 16px; height: 16px; }
</style>

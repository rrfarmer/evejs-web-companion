<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { DungeonJob } from "../app/flow.ts";
  import { isDungeonTracked, toggleDungeonTracking } from "./dungeonOpportunities.ts";
  import { openDungeonJob } from "./jobBoardRequests.ts";
  import OpportunityContextMenu from "./OpportunityContextMenu.svelte";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { notify } from "./notices.ts";

  let { store, flow, job, onOpen, ...rest }: Omit<ComponentProps<typeof OpportunityContextMenu>, "systemID" | "tracking" | "onOpen"> & {
    job: DungeonJob;
    onOpen?: (separate: boolean) => void;
  } = $props();
  const flight = $derived(store.flight);
  const canWarp = $derived(job.kind === "escalation" && $flight.status?.docked === false &&
    $flight.status.solarSystemID === job.solarSystemID && $flight.status.shipMode !== "WARP");
  function warp() {
    void flow.warpToExpedition(job.instanceID, job.solarSystemID).catch(cause => {
      notify({ kind: "danger", title: panelErrorWords(cause) });
    });
  }

  function tracking() {
    const pilot = store.station.get().online?.characterID;
    if (!pilot) return null;
    return {
      tracked: isDungeonTracked(pilot, job, flow.untrackedObjectiveDungeonInstanceID.get()),
      toggle: () => toggleDungeonTracking(flow, pilot, job),
    };
  }
</script>

<OpportunityContextMenu {store} {flow} {...rest} systemID={job.solarSystemID} {tracking}
  warp={canWarp ? warp : undefined}
  onOpen={separate => onOpen ? onOpen(separate) : openDungeonJob(job, "browse", separate)} />

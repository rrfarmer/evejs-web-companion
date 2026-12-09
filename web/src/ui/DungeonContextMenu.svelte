<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { DungeonJob } from "../app/flow.ts";
  import { isDungeonTracked, toggleDungeonTracking } from "./dungeonOpportunities.ts";
  import { openDungeonJob } from "./jobBoardRequests.ts";
  import OpportunityContextMenu from "./OpportunityContextMenu.svelte";

  let { store, flow, job, onOpen, ...rest }: Omit<ComponentProps<typeof OpportunityContextMenu>, "systemID" | "tracking" | "onOpen"> & {
    job: DungeonJob;
    onOpen?: (separate: boolean) => void;
  } = $props();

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
  onOpen={separate => onOpen ? onOpen(separate) : openDungeonJob(job, "browse", separate)} />

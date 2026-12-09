<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { MercenaryDenActivity } from "../bridge/mercenaryDens.ts";
  import { openMercenaryOperation } from "./jobBoardRequests.ts";
  import { setMercenaryOperationTracked, trackedMercenaryOperations } from "./jobTracking.ts";
  import OpportunityContextMenu from "./OpportunityContextMenu.svelte";

  let { store, operation, completed = false, onOpen, ...rest }: Omit<ComponentProps<typeof OpportunityContextMenu>, "systemID" | "tracking" | "onOpen"> & {
    operation: MercenaryDenActivity;
    completed?: boolean;
    onOpen?: (separate: boolean) => void;
  } = $props();

  function tracking() {
    const pilot = store.station.get().online?.characterID;
    if (!pilot) return null;
    const id = operation.id;
    const tracked = Object.hasOwn(trackedMercenaryOperations(pilot), id);
    const expired = operation.expiresAt > 0 && operation.expiresAt < Date.now();
    if (!tracked && completed && expired) return null;
    return { tracked, toggle: () => setMercenaryOperationTracked(pilot, id, !tracked) };
  }
</script>

<OpportunityContextMenu {store} {...rest} systemID={operation.solarSystemID} {tracking}
  onOpen={separate => onOpen ? onOpen(separate) : openMercenaryOperation(operation.id, separate)} />

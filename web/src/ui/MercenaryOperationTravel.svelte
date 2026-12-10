<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { dungeonTravelAction } from "../bridge/dungeonJobs.ts";
  import type { MercenaryDenActivity } from "../bridge/mercenaryDens.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { isWaypointPlace } from "../nav/waypoints.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import DungeonObjectives from "./DungeonObjectives.svelte";

  let { store, flow, operation, started, objectiveChainID }: {
    store: ClientStore; flow: AppFlow; operation: MercenaryDenActivity; started: boolean; objectiveChainID?: number | null;
  } = $props();
  const flight = $derived(store.flight);
  const space = $derived(store.space);
  const station = $derived(store.station);
  const waypoints = $derived(flow.waypoints);
  const names = $derived(store.names);
  const words = $derived(store.words);
  const activeDungeon = $derived(flow.activeDungeon);
  const solarSystemID = $derived(operation.solarSystemID);
  const inside = $derived($activeDungeon?.activityID === operation.id);
  let loadedChain = $state.raw<{ dungeonID: number; chainID: number | null } | null>(null);
  const chainID = $derived(objectiveChainID === undefined
    ? (loadedChain?.dungeonID === operation.dungeonID ? loadedChain.chainID : null)
    : objectiveChainID);
  $effect(() => {
    const dungeonID = operation.dungeonID;
    if (objectiveChainID !== undefined || !inside || !dungeonID) return;
    let current = true;
    void flow.loadMercenaryOperationIntel(dungeonID).then(intel => {
      if (current) loadedChain = { dungeonID, chainID: intel?.objectiveChainID ?? null };
    }, () => {});
    return () => { current = false; };
  });
  let expired = $state(false);
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  const docked = $derived($flight.status?.docked ?? Boolean($station.online?.stationID || $station.online?.structureID));
  const local = $derived(here === solarSystemID);
  const jumps = $derived(local ? 0 : ($names.autopilotJumps?.[`${here}:${solarSystemID}`] ?? null));
  const destinationSet = $derived($waypoints.at(-1) === solarSystemID);
  const action = $derived(isWaypointPlace(solarSystemID) ? dungeonTravelAction({
    local, inside, docked, destinationSet, jumps, targetID: null,
    canWarpByInstance: started && !expired && $flight.status?.inSpace === true,
  }) : null);
  const warping = $derived(!!$space.snapshot?.ship?.warp ||
    /warp/i.test($space.snapshot?.ship?.mode ?? $flight.status?.shipMode ?? ""));
  const labels = {
    destination: ["UI/Inflight/SetDestination", "Set Destination"],
    undock: ["UI/Neocom/UndockBtn", "Undock"],
    jump: ["UI/Inflight/Jump", "Jump"],
    warp: ["UI/Objectives/Titles/WarpToSite", "Warp to Site"],
    jumps: ["UI/Common/numberOfJumps", "{numJumps} jumps"],
  } as const;
  const word = (key: keyof typeof labels, args: Record<string, number> = {}) =>
    plainText(formatTemplate($words.templates[labels[key][0]] ?? labels[key][1], args, { nameOf: () => "" }));
  let busy = $state(false);
  let failure = $state<{ activityID: string; message: string } | null>(null);
  $effect(() => {
    const expiresAt = operation.expiresAt;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function refreshExpiry() {
      const delay = expiresAt - Date.now();
      expired = expiresAt > 0 && delay <= 0;
      if (delay > 0) timer = setTimeout(refreshExpiry, Math.min(delay, 2_147_483_647));
    }
    refreshExpiry();
    return () => clearTimeout(timer);
  });
  $effect(() => {
    if (here !== null && isWaypointPlace(solarSystemID) && !local) flow.requestAutopilotJumps(here, [solarSystemID]);
  });
  $effect(() => { flow.requestWords(Object.values(labels).map(([path]) => path)); });

  async function travel() {
    const current = action;
    if (!current || busy || warping) return;
    const target = solarSystemID;
    const activityID = operation.id;
    busy = true;
    failure = null;
    try {
      if (current === "destination") await flow.setDestination(target);
      else if (current === "undock") await flow.undock();
      else if (current === "warp") await flow.warpToMercenaryOperation(activityID, target);
      else await flow.jumpAlongWaypoints(target);
    } catch (cause) {
      failure = { activityID, message: panelErrorWords(cause) };
    } finally { busy = false; }
  }
</script>

{#if inside && chainID && !expired}
  <div class="mto-room-objectives">
    <DungeonObjectives {store} {flow}
      job={{ kind: "mercenary", activityID: operation.id, solarSystemID, objectiveChainID: chainID }} />
  </div>
{:else if action}
  <div class="mto-travel">
    {#if jumps && jumps > 0}<small>{word("jumps", { numJumps: jumps })}</small>{/if}
    <button class="mto-travel-action" type="button" disabled={busy || warping} onclick={() => void travel()}>{word(action)}</button>
  </div>
{/if}
{#if !inside && failure?.activityID === operation.id}<small role="alert">{failure.message}</small>{/if}

<style>
  .mto-travel { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .mto-room-objectives { flex-basis: 100%; }
  small { color: #b8c3cc; }
</style>

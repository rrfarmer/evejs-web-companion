<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { GateStatus } from "../store/types.ts";
  import { gateHazard, gateIconRows } from "../play/gateInformation.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { flow, status, sourceID, destinationID, owner, word }: {
    flow: AppFlow;
    status: GateStatus;
    sourceID: number | null;
    destinationID: number | null;
    owner: Snippet<[number, boolean]>;
    word: (key: string) => string;
  } = $props();

  let levels = $state.raw<ReadonlyMap<number, number>>(new Map());
  onMount(() => {
    let active = true;
    void flow.loadStarMap().then(map => {
      if (!active) return;
      const ratings = new Map<number, number>();
      for (const row of map.systems) if (typeof row[8] === "number") ratings.set(row[0], row[8]);
      levels = ratings;
    }).catch(() => {});
    return () => { active = false; };
  });
  const crossing = $derived(gateHazard(levels.get(sourceID ?? 0) ?? null, levels.get(destinationID ?? 0) ?? null));
  const rows = $derived(gateIconRows(status.icons, crossing));
  const warnings = $derived(crossing || rows.some(row => row.hazard));
</script>

<div class="gate-icons" class:warnings aria-live="polite">
  {#if status.originOwnerID}{@render owner(status.originOwnerID, true)}{/if}
  {#if status.destinationOwnerID}{@render owner(status.destinationOwnerID, false)}{/if}
  {#each rows as row}
    <div class="gate-icon" data-gate-status={row.code}>
      {#if row.hazard}
        {@const caution = word("UI/GateIcons/Hazardous") || "Caution is advised"}
        <img class="gate-warning" alt={caution} title={caution} src={clientTexture("res:/UI/Texture/classes/gatenotifications/Stargate_TravelWarning3_tri.png")} />
      {/if}
      <span class="crop"><img alt="" src={clientTexture(row.path)} /></span>
      <span>{word(row.label) || row.code.replaceAll("_", " ").toLowerCase()}</span>
    </div>
  {/each}
  {#if !rows.length && !status.originOwnerID && !status.destinationOwnerID}
    <p class="note">No gate notices reported.</p>
  {/if}
</div>

<style>
  .gate-icons { --gate-offset: 0px; padding: 4px; }
  .gate-icons.warnings { --gate-offset: 36px; }
  .gate-icon {
    position: relative; display: flex; align-items: center; gap: 10px; min-height: 50px;
    padding: 3px 6px 3px calc(10px + var(--gate-offset)); box-sizing: border-box;
    border-bottom: 1px solid #ffffff12; font: 14px/18px "EVE Sans Neue", sans-serif;
  }
  .gate-icon:hover { background: #ffffff0b; }
  .gate-warning { position: absolute; left: 10px; width: 32px; height: 32px; opacity: .75; }
  .crop { flex: none; display: grid; place-content: center; width: 38px; height: 38px; overflow: hidden; }
  .crop img { width: 48px; height: 48px; max-width: none; opacity: .75; }
</style>

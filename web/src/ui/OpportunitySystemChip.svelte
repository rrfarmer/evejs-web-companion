<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { showInfo } from "./showInfo.ts";

  let { store, flow, systemID, class: className, onMenu }: {
    store: ClientStore; flow: AppFlow; systemID: number; class?: string;
    onMenu: (event: MouseEvent | KeyboardEvent, systemID: number) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  const name = $derived(resolvedName($names.resolved, "system", systemID, ""));
  const localized = $derived($names.resolved[`localizedSystem:${systemID}`]);
  const security = $derived($names.systemSecurity[systemID] ?? null);
  const jumps = $derived(here === systemID ? 0 : $names.autopilotJumps[`${here}:${systemID}`]);
  const labels = {
    here: ["UI/Generic/CurrentSystem", "Current System"],
    unreachable: ["UI/Generic/NoGateToGateRouteShort", "No Route"],
    jumps: ["UI/Common/NumJumps", "{numJumps} Jumps"],
  } as const;
  const distance = $derived.by(() => {
    if (jumps === undefined) return "";
    const [path, fallback] = jumps === 0 ? labels.here : jumps === null ? labels.unreachable : labels.jumps;
    return plainText(formatTemplate($words.templates[path] ?? fallback, { numJumps: jumps ?? 0 }, { nameOf: () => "" }));
  });

  $effect(() => {
    flow.requestWords(Object.values(labels).map(([path]) => path));
    flow.requestNames([{ kind: "system", id: systemID }, { kind: "localizedSystem", id: systemID }]);
    flow.requestSystemSecurity([systemID]);
  });
  $effect(() => {
    if (here !== null && here !== systemID && jumps === undefined) flow.requestAutopilotJumps(here, [systemID]);
  });
</script>

{#if name}
  <button type="button" class={className} aria-haspopup="menu"
    onclick={() => showInfo({ kind: "mapLocation", typeID: 5, itemID: systemID })}
    oncontextmenu={event => onMenu(event, systemID)}
    onkeydown={event => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) onMenu(event, systemID);
    }}>
    {#if distance}<span class="system-distance">{distance}</span>{/if}
    <span class="system-name" title={localized ? name : undefined}>{localized ? `${localized}*` : name}</span>
    {#if security !== null}<span class="system-security" style:color={securityStatusColor(security)}>{shownSecurity(security).toFixed(1)}</span>{/if}
  </button>
{/if}

<style>
  button { display: inline-flex; align-items: center; gap: .45rem; width: fit-content; }
  .system-distance { opacity: .75; }
  .system-security { font-variant-numeric: tabular-nums; }
</style>

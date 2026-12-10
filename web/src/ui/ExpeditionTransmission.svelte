<script lang="ts">
  import type { EscalationDungeonJob } from "../app/flow.ts";
  import type { Session } from "../app/sessions.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import ConversationTransmission from "./ConversationTransmission.svelte";

  let { session, expedition }: { session: Session; expedition: EscalationDungeonJob & { readonly characterID: number } } = $props();
  const words = $derived(session.store.words);
  const station = $derived(session.store.station);
  const flight = $derived(session.store.flight);
  const labels = { caption: "UI/Common/Expeditions", close: "UI/Generic/Close", route: "UI/Inflight/SetDestination",
    undock: "UI/Neocom/UndockBtn", warp: "UI/Commands/WarpTo" } as const;
  const nameID = $derived(expedition.nameID ?? expedition.data?.nameID ?? null);
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const speaker = $derived(nameID === null ? "" : word(`#${nameID}`, ""));
  const line = $derived(expedition.transmissionID === null ? "" : $words.templates[`#${expedition.transmissionID}`] ?? "");
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID);
  const docked = $derived($flight.status?.docked ?? ($station.online?.stationID != null || $station.online?.structureID != null));
  const action = $derived(here == null ? null : here !== expedition.solarSystemID ? "route" : docked ? "undock" : "warp");
  const fallback = { route: "Set Destination", undock: "Undock", warp: "Warp To" };
  let busy = $state(false);
  let error = $state<string | null>(null);
  $effect(() => {
    session.flow.requestWords([...Object.values(labels), ...[nameID, expedition.transmissionID].flatMap(id => id === null ? [] : [`#${id}`])]);
  });
  async function travel(): Promise<void> {
    if (busy || action === null) return;
    busy = true;
    error = null;
    try {
      if (action === "undock") {
        await session.flow.undock();
        return;
      }
      if (action === "route") session.flow.setDestination(expedition.solarSystemID);
      else await session.flow.warpToExpedition(expedition.instanceID, expedition.solarSystemID);
      session.flow.closeExpeditionTransmission();
    } catch (cause) {
      error = panelErrorWords(cause);
    } finally {
      busy = false;
    }
  }
</script>

{#if speaker && line && $station.online?.characterID === expedition.characterID}
  <ConversationTransmission {speaker} {line} portrait={null}
    caption={word(labels.caption, "Expeditions")} closeLabel={word(labels.close, "Close")} {error}
    close={session.flow.closeExpeditionTransmission}
    action={action !== null ? {
      label: word(labels[action], fallback[action]), run: () => void travel(),
      disabled: busy || (action === "warp" && $flight.status?.shipMode === "WARP"),
    } : undefined} />
{/if}

<script lang="ts">
  import type { EscalationDungeonJob } from "../app/flow.ts";
  import type { Session } from "../app/sessions.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import ConversationTransmission from "./ConversationTransmission.svelte";

  let { session, expedition }: { session: Session; expedition: EscalationDungeonJob & { readonly characterID: number } } = $props();
  const words = $derived(session.store.words);
  const station = $derived(session.store.station);
  const flight = $derived(session.store.flight);
  const labels = ["UI/Common/Expeditions", "UI/Generic/Close", "UI/Inflight/SetDestination"];
  const nameID = $derived(expedition.nameID ?? expedition.data?.nameID ?? null);
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const speaker = $derived(nameID === null ? "" : word(`#${nameID}`, ""));
  const line = $derived(expedition.transmissionID === null ? "" : $words.templates[`#${expedition.transmissionID}`] ?? "");
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID);
  $effect(() => {
    session.flow.requestWords([...labels, ...[nameID, expedition.transmissionID].flatMap(id => id === null ? [] : [`#${id}`])]);
  });
</script>

{#if speaker && line && $station.online?.characterID === expedition.characterID}
  <ConversationTransmission {speaker} {line} portrait={null}
    caption={word(labels[0], "Expeditions")} closeLabel={word(labels[1], "Close")}
    close={session.flow.closeExpeditionTransmission}
    action={here != null && here !== expedition.solarSystemID ? {
      label: word(labels[2], "Set Destination"),
      run: () => {
        session.flow.setDestination(expedition.solarSystemID);
        session.flow.closeExpeditionTransmission();
      },
    } : undefined} />
{/if}

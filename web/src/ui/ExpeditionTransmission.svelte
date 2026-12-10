<script lang="ts">
  import type { ExpeditionNotice } from "../app/flow.ts";
  import type { Session } from "../app/sessions.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import ConversationTransmission from "./ConversationTransmission.svelte";

  let { session, expedition }: { session: Session; expedition: ExpeditionNotice } = $props();
  const words = $derived(session.store.words), names = $derived(session.store.names);
  const station = $derived(session.store.station);
  const flight = $derived(session.store.flight);
  const labels = { caption: "UI/Common/Expeditions", close: "UI/Generic/Close", route: "UI/Inflight/SetDestination",
    undock: "UI/Neocom/UndockBtn", warp: "UI/Commands/WarpTo", suppress: "UI/Common/SuppressionShowAgain",
    fleetTitle: "UI/Journal/JournalWindow/Dungeons/DungeonName",
    fleetUnknown: "UI/Journal/JournalWindow/Dungeons/DungeonNameUnknown",
    fleetBody: "UI/Journal/JournalWindow/Dungeons/UpdatedJournalEntry" } as const;
  const owned = $derived(expedition.kind === "escalation" ? expedition : null);
  const fleet = $derived(expedition.kind === "fleet" ? expedition : null);
  const nameID = $derived(owned?.nameID ?? owned?.data?.nameID ?? null);
  const sender = $derived(fleet ? resolvedName($names.resolved, "owner", fleet.senderID, "") : "");
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const body = $derived(expedition.transmissionID === null ? "" : $words.templates[`#${expedition.transmissionID}`] ?? "");
  const speaker = $derived(fleet ? fleet.senderKnown && sender ? plainText(formatTemplate($words.templates[labels.fleetTitle] || "{character} speaks",
    { character: fleet.senderID }, { nameOf: () => sender })) : word(labels.fleetUnknown, "Unknown speaks")
    : nameID === null ? "" : word(`#${nameID}`, ""));
  const line = $derived(fleet && body ? formatTemplate($words.templates[labels.fleetBody] || "{character} just received an updated mission objective in relationship to this particular location.\n\n{journalEntry}",
    { character: fleet.senderID, journalEntry: body }, { nameOf: () => sender || "Unknown pilot" }) : body);
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID);
  const docked = $derived($flight.status?.docked ?? ($station.online?.stationID != null || $station.online?.structureID != null));
  const action = $derived(!owned || here == null ? null : here !== owned.solarSystemID ? "route" : docked ? "undock" : "warp");
  const fallback = { route: "Set Destination", undock: "Undock", warp: "Warp To" };
  let busy = $state(false);
  let suppress = $state(false);
  let error = $state<string | null>(null);
  $effect(() => {
    session.flow.requestWords([...Object.values(labels), ...[nameID, expedition.transmissionID].flatMap(id => id === null ? [] : [`#${id}`])]);
    if (fleet) session.flow.requestNames([{ kind: "owner", id: fleet.senderID }]);
  });
  async function travel(): Promise<void> {
    if (busy || action === null || !owned) return;
    busy = true;
    error = null;
    try {
      if (action === "undock") {
        await session.flow.undock();
        return;
      }
      if (action === "route") session.flow.setDestination(owned.solarSystemID);
      else await session.flow.warpToExpedition(owned.instanceID, owned.solarSystemID);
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
    close={() => session.flow.closeExpeditionTransmission(suppress)} footerControls={fleet ? suppression : undefined}
    action={action !== null ? {
      label: word(labels[action], fallback[action]), run: () => void travel(),
      disabled: busy || (action === "warp" && $flight.status?.shipMode === "WARP"),
    } : undefined} />
{/if}

{#snippet suppression()}
  <label class="transmission-suppress"><input type="checkbox" bind:checked={suppress} />
    {word(labels.suppress, "Do not show this message again")}</label>
{/snippet}

<style>
  .transmission-suppress { margin-inline-end: auto; align-self: center; font-size: 13px; }
</style>

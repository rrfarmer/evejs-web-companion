<script lang="ts">
  import type { ExpeditionNotice } from "../app/flow.ts";
  import type { Session } from "../app/sessions.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import ConversationTransmission from "./ConversationTransmission.svelte";
  import { ESCALATIONS_GROUP_ID, openAgencyGroup } from "./agencyRequests.ts";

  let { session, expedition }: { session: Session; expedition: ExpeditionNotice } = $props();
  const words = $derived(session.store.words), names = $derived(session.store.names);
  const station = $derived(session.store.station);
  const flight = $derived(session.store.flight);
  const fleetState = $derived(session.store.fleet);
  const labels = { agency: "UI/Agency/OpenAgencyForDetails", caption: "UI/Common/Expeditions", close: "UI/Generic/Close", route: "UI/Inflight/SetDestination",
    broadcast: "UI/Fleet/FleetBroadcast/Commands/BroadcastTravelTo",
    undock: "UI/Neocom/UndockBtn", warp: "UI/Commands/WarpTo", suppress: "UI/Common/SuppressionShowAgain",
    fleetTitle: "UI/Journal/JournalWindow/Dungeons/DungeonName",
    fleetUnknown: "UI/Journal/JournalWindow/Dungeons/DungeonNameUnknown",
    fleetBody: "UI/Journal/JournalWindow/Dungeons/UpdatedJournalEntry" } as const;
  const owned = $derived(expedition.kind === "escalation" ? expedition : null);
  const fleet = $derived(expedition.kind === "fleet" ? expedition : null);
  const source = $derived(expedition.kind === "source" ? expedition : null);
  const nameID = $derived(source?.nameID ?? owned?.nameID ?? owned?.data?.nameID ?? null);
  const showAgency = $derived(owned?.hasPathStep || source?.hasPathStep);
  const sender = $derived(fleet ? resolvedName($names.resolved, "owner", fleet.senderID, "") : "");
  const word = (label: string, fallback: string) => plainText($words.templates[label] ?? "") || fallback;
  const body = $derived(expedition.transmissionID === null ? "" : $words.templates[`#${expedition.transmissionID}`] ?? "");
  const speaker = $derived(fleet ? fleet.senderKnown && sender ? plainText(formatTemplate($words.templates[labels.fleetTitle] || "{character} speaks",
    { character: fleet.senderID }, { nameOf: () => sender })) : word(labels.fleetUnknown, "Unknown speaks")
    : nameID === null ? "" : word(`#${nameID}`, ""));
  const line = $derived(fleet && body ? formatTemplate($words.templates[labels.fleetBody] || "{character} just received an updated mission objective in relationship to this particular location.\n\n{journalEntry}",
    { character: fleet.senderID, journalEntry: body }, { nameOf: () => sender || "Unknown pilot" }) : body);
  let previousText = $state<{ speaker: string; line: string } | null>(null);
  $effect(() => {
    if (speaker && line) previousText = { speaker, line };
  });
  const text = $derived(speaker && line ? { speaker, line } : previousText);
  const here = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID);
  const docked = $derived($flight.status?.docked ?? ($station.online?.stationID != null || $station.online?.structureID != null));
  const me = $derived($fleetState.availability === "ready"
    ? $fleetState.fleet?.initState.value.members.find(member => Number(member.charID) === expedition.characterID) : undefined);
  const canBroadcast = $derived(Boolean(me && ((me.job & 2) !== 0 || me.role === 1 || me.role === 2 || me.role === 3)));
  const action = $derived(!owned || here == null ? null
    : here !== owned.solarSystemID ? (canBroadcast ? "broadcast" : "route") : docked ? "undock" : "warp");
  const fallback = { route: "Set Destination", broadcast: "Broadcast: Travel To", undock: "Undock", warp: "Warp To" };
  let busy = $state(false);
  let suppress = $state(false);
  let error = $state<string | null>(null);
  $effect(() => {
    session.flow.requestWords([...Object.values(labels), ...[nameID, expedition.transmissionID].flatMap(id => id === null ? [] : [`#${id}`])]);
    if (fleet) session.flow.requestNames([{ kind: "owner", id: fleet.senderID }]);
  });
  async function travel(): Promise<void> {
    const job = owned, command = action;
    if (busy || command === null || !job) return;
    const started = expedition;
    const isCurrent = () => session.flow.expeditionTransmission.get() === started;
    busy = true;
    error = null;
    try {
      if (command === "undock") {
        await session.flow.undock();
        return;
      }
      if (command === "warp") await session.flow.warpToExpedition(job.instanceID, job.solarSystemID);
      else {
        if (command === "broadcast" && !await session.flow.broadcastExpeditionDestination(job.solarSystemID)) return;
        if (!isCurrent()) return;
        session.flow.setDestination(job.solarSystemID);
      }
      if (isCurrent()) session.flow.closeExpeditionTransmission();
    } catch (cause) {
      if (isCurrent()) error = panelErrorWords(cause);
    } finally {
      busy = false;
    }
  }
</script>

{#if text && $station.online?.characterID === expedition.characterID}
  <ConversationTransmission speaker={text.speaker} line={text.line} portrait={null}
    caption={word(labels.caption, "Expeditions")} closeLabel={word(labels.close, "Close")} {error}
    bodyFooter={showAgency ? agencyLink : undefined}
    close={() => session.flow.closeExpeditionTransmission(suppress)} footerControls={fleet || source ? suppression : undefined}
    action={action !== null ? {
      label: word(labels[action], fallback[action]), run: () => void travel(),
      disabled: busy || !speaker || !line || (action === "warp" && $flight.status?.shipMode === "WARP"),
    } : undefined} />
{/if}

{#snippet agencyLink()}
  <button type="button" class="evelink" onclick={() => openAgencyGroup(ESCALATIONS_GROUP_ID)}>
    {word(labels.agency, "Open The Agency For Details")}
  </button>
{/snippet}

{#snippet suppression()}
  <label class="transmission-suppress"><input type="checkbox" bind:checked={suppress} />
    {word(labels.suppress, "Do not show this message again")}</label>
{/snippet}

<style>
  .transmission-suppress { margin-inline-end: auto; align-self: center; font-size: 13px; }
</style>

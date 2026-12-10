<script lang="ts">
  import { getContext, onMount } from "svelte";
  import { bridgeAsk } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { activePvpEvents, type PvPEvent } from "../bridge/pvpFilamentEvents.ts";
  import { INTERVAL_WORD_LABELS, writtenInterval } from "../bridge/timeInterval.ts";
  import { clientTexture } from "../play/window.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import LabelText from "./LabelText.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow, typeID, onClose }: {
    store: ClientStore; flow: AppFlow; typeID: number; onClose: () => void;
  } = $props();
  const openDetails = getContext<((id: number) => void) | undefined>("openProvingGroundsForFilament");
  const labels = {
    inactive: "UI/PVPFilament/provingGroundsInActive",
    docked: "UI/RandomJump/Error/ShipIsDocked",
    activate: "UI/Abyss/Activate",
    info: "UI/PVPFilament/provingGroundsHint",
    rules: "UI/RandomJump/ShipRestriction",
    trace: "UI/PVPFilament/traceRestrictionTitle",
    traceBody: "UI/PVPFilament/traceRestrictionDescription",
    timer: "UI/Abyss/TimerDescription",
    close: "UI/Common/Buttons/Close",
  } as const;
  const icon = clientTexture("res:/ui/texture/WindowIcons/provingGrounds.png");
  const timerIcon = clientTexture("res:/ui/texture/crimewatch/deadspace.png");
  const provingGroundsDuration = 9_000_000_000n;
  const words = $derived(store.words);
  const names = $derived(store.names);
  const station = $derived(store.station);
  const filament = $derived(resolvedName($names.resolved, "type", typeID, "Proving Grounds filament"));
  const word = (key: keyof typeof labels, fallback = "") => plainText($words.templates[labels[key]] || fallback);
  const body = (id: number) => $words.templates[`#${id}`] ?? "";
  const timerDescription = $derived(formatTemplate(
    $words.templates[labels.timer] || "You will have <b><color={color}>{time}</color></b> before the warp field collapses and <b><color={color}>destroys your ship and capsule</color></b>.",
    { color: "0xFFDD0000", time: writtenInterval(provingGroundsDuration, "second", $words.templates, "day") ?? "15 minutes" },
    { nameOf: () => "" },
  ));
  let event = $state.raw<PvPEvent | null | undefined>(undefined);
  let error = $state("");
  let dialog: HTMLDivElement;
  const dockedMessage = $derived(plainText(formatTemplate(
    $words.templates[labels.docked] || "Your ship is docked.",
    { charID: $station.online?.characterID },
    { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, $station.online?.characterName ?? "") },
  )));

  onMount(() => {
    dialog.focus();
    let mounted = true;
    flow.requestWords([...Object.values(labels), ...INTERVAL_WORD_LABELS]);
    flow.requestNames([{ kind: "type", id: typeID }]);
    void bridgeAsk(flow.requestOptions())("pvpFilamentMgr", "GetActiveEvents", []).then(result => {
      if (!mounted) return;
      event = activePvpEvents(result, true).find(candidate => candidate.filamentTypeID === typeID) ?? null;
      if (event) flow.requestWords([event.filamentDescriptionID || event.descriptionID,
        event.restrictionsDescriptionID || event.restrictionsID].filter(Boolean).map(id => `#${id}`));
    }).catch(cause => {
      if (mounted) error = cause instanceof Error ? cause.message : "The event could not be read.";
    });
    return () => { mounted = false; };
  });
</script>

<div class="pvp-activation" role="dialog" tabindex="-1" bind:this={dialog} aria-label={filament} data-pvp-filament={typeID}
  onkeydown={event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onClose();
  }}>
  <header>
    <h3>{filament}</h3>
    <button type="button" aria-label={word("close", "Close")} onclick={onClose}>×</button>
  </header>
  {#if error}
    <p role="alert">{error}</p>
  {:else if event === undefined}
    <p role="status">Loading…</p>
  {:else if event === null}
    <div class="inactive">
      <img src={icon} width="64" height="64" alt="" />
      <p>{word("inactive", "The Proving Grounds event is inactive.")}</p>
    </div>
  {:else}
    <div class="event">
      <TypeIcon {typeID} name={filament} size="lg" />
      <div><LabelText markup={body(event.filamentDescriptionID || event.descriptionID)} inline /></div>
    </div>
    <div>
      <h4>{word("rules", "Ship Restrictions")}</h4>
      <LabelText markup={body(event.restrictionsDescriptionID || event.restrictionsID)} inline />
    </div>
    {#if word("traceBody")}
      <div><h4>{word("trace")}</h4><p>{word("traceBody")}</p></div>
    {/if}
    <p class="pvp-timer">
      <img src={timerIcon} width="24" height="24" alt="" />
      <LabelText markup={timerDescription} inline />
    </p>
    <p class="docked">{dockedMessage}</p>
    <footer>
      <button type="button" disabled>{word("activate", "Activate")}</button>
      {#if openDetails}
        <button type="button" onclick={() => openDetails(typeID)}>{word("info", "The Proving Grounds")}</button>
      {/if}
    </footer>
  {/if}
</div>

<style>
  .pvp-activation { position: absolute; z-index: 30; top: 12px; left: 50%; transform: translateX(-50%);
    width: min(450px, calc(100% - 16px)); background: var(--panel-bg, #11161c); border: 1px solid var(--line, #2b3540);
    padding: 12px; display: grid; gap: 12px; }
  header, footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  h3, h4, p { margin: 0; }
  .inactive { display: grid; align-content: center; justify-items: center; gap: 14px; min-height: 250px; text-align: center; }
  .event, .pvp-timer { display: flex; align-items: center; gap: 10px; }
  .pvp-timer img { flex: none; }
  .docked { color: #f3a6a6; }
</style>

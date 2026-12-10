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
  const traceIcon = clientTexture("res:/ui/texture/WindowIcons/abyssalFilament.png");
  const errorIcon = clientTexture("res:/UI/Texture/classes/Agency/iconExclamation.png");
  const tooltipID = $props.id();
  const shipRestrictionTypeID = 44213;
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
    <div class="event pvp-filament-summary">
      <TypeIcon {typeID} name={filament} size="lg" />
      <div><LabelText markup={body(event.filamentDescriptionID || event.descriptionID)} inline /></div>
    </div>
    <div class="event pvp-ship-rules">
      <TypeIcon typeID={shipRestrictionTypeID} name={word("rules", "Ship Restrictions")} size="lg" />
      <div>
        <h4>{word("rules", "Ship Restrictions")}</h4>
        <LabelText markup={body(event.restrictionsDescriptionID || event.restrictionsID)} inline />
      </div>
    </div>
    {#if word("traceBody")}
      <div class="event pvp-trace-rules">
        <img src={traceIcon} width="56" height="56" alt="" />
        <div><h4>{word("trace")}</h4><p>{word("traceBody")}</p></div>
      </div>
    {/if}
    <p class="pvp-timer">
      <img src={timerIcon} width="24" height="24" alt="" />
      <LabelText markup={timerDescription} inline />
    </p>
    <footer>
      <div class="pvp-check">
        <button class="pvp-activate" type="button" aria-disabled="true" aria-describedby={tooltipID}>
          <img src={errorIcon} width="20" height="20" alt="" />
          {word("activate", "Activate")}
        </button>
        <div class="docked" role="tooltip" id={tooltipID}>{dockedMessage}</div>
      </div>
      {#if openDetails}
        <button class="pvp-info" type="button" aria-label={word("info", "The Proving Grounds")} title={word("info", "The Proving Grounds")}
          onclick={() => openDetails(typeID)}>
          <img src={icon} width="24" height="24" alt="" />
        </button>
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
  .event img, .pvp-timer img { flex: none; }
  .pvp-filament-summary :global(.type-icon) { flex: none; width: 64px; height: 64px; }
  .pvp-ship-rules :global(.type-icon) { flex: none; width: 56px; height: 56px; }
  .pvp-check { position: relative; margin-inline: auto; }
  .pvp-activate { position: relative; min-width: 120px; min-height: 28px; padding-inline: 26px; color: #f3a6a6; cursor: default; }
  .pvp-activate img { position: absolute; top: 50%; inset-inline-start: 4px; transform: translateY(-50%); }
  .docked { position: absolute; z-index: 1; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); width: max-content;
    max-width: min(320px, calc(100vw - 40px)); padding: 6px 8px; color: #f3a6a6; background: #21171b;
    border: 1px solid #79464d; visibility: hidden; pointer-events: none; }
  .pvp-check:hover .docked, .pvp-activate:focus-visible + .docked { visibility: visible; }
  .pvp-info { position: absolute; inset-inline-end: 12px; display: grid; place-items: center; width: 32px; height: 32px; padding: 0; }
</style>

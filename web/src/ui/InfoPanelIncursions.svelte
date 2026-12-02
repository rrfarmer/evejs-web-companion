<script lang="ts">
  // infoPanels/infoPanelIncursions.InfoPanelIncursions (PANEL_INCURSIONS, after the route's in PANELTYPES;
  // taleDefaultIcon.png). IsAvailable: incursionSvc.IsIncursionActive - an incursion's tale is held (flow.incursion).
  // - The header: UI/Incursion/HUD/IncursionProfileTitle, after it the subtitle (SCENETYPE_DATA[severity].subTitle);
  //   in compact mode a SystemInfluenceBar in the header's place.
  // - SystemInfluenceBar (12 high): the influence's share (CalculateDecayedInfluence) in cyan (0, 1, 1, 0.25), the rest
  //   in red (1, 0, 0, 0.25), a knob between; its hint UI/Incursion/HUD/InfluenceBarHint {influence: round((1 -
  //   influence) * 100)}.
  // - Under it (33 high): the severity icon (32, its hint SCENETYPE_DATA's), the system effects (TaleSystemEffect, 22
  //   square, 6 apart; at 0.25 opacity where scalable and the influence is full, else 0.75; each its hint's words), and
  //   at the right the final encounter's mothership icon (COLOR_ENABLED where it has spawned, else COLOR_DISABLED; its
  //   hint IncursionFinalEncounterReportHint / NoIncursionFinalEncounterHint).
  // The influence is read again every minute (INCURSION_UPDATE_RATE 60000). SystemInfluenceBar.SetInfluence with animate
  // (Animation_Thread): five 2 s passes, the shown influence eased toward the new one at 0.25 a second, and the bar's
  // arrows (BarFill: influenceBarPositive / influenceBarNegative over the whole bar, cyan (0, 1, 1, 0.75) over the blue
  // part and red (1, 0, 0, 0.75) over the red, left = W - round(W x d) across the bar) moving right where the influence
  // rose (MoveRight, d = 2 - delta) and left where it fell (MoveLeft, d = delta); the first value is set without it
  // (ConstructNormal). The client's minute thread passes False and OnInfluenceUpdate old < new; here the direction is
  // the change's own. incursionSvc.SetIncursion (OnTaleData, the incursion's data for the system entered) sends
  // GetSoundUrlByKey('enterSystem'): sound 10005, soundIDs' wwiseEvent worldobject_sansha_system_enter_play, once per
  // tale and system here. Not here: the incursion chat, the hangar, station and asteroid belt sounds (10004, 10007,
  // 10003: sound locators in the scenes) and the system environment.
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { SCENETYPE_DATA, decayedInfluence } from "../bridge/incursion.ts";
  import { clientTexture } from "../play/window.ts";
  import { openIncursionReport } from "./journalRequests.ts";
  import { untrack } from "svelte";
  import { playUiEvent } from "../play/uiAudio.ts";
  let { store, flow, compact, onToggle, onAvailable }: { store: ClientStore; flow: AppFlow; compact: boolean; onToggle: () => void; onAvailable?: (available: boolean) => void } = $props();
  // whether the panel is available (its IsAvailable), for the container's icon bar
  $effect(() => { onAvailable?.(!!data); });
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const incursion = flow.incursion;
  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  const H = "UI/Incursion/HUD/";
  const systemID = $derived($flight.status?.solarSystemID ?? $station.online?.solarSystemID ?? null);
  $effect(() => { flow.requestTaleData(systemID); });
  const data = $derived($incursion);
  const scene = $derived(data ? SCENETYPE_DATA[data.severity] ?? null : null);
  $effect(() => {
    flow.requestWords([H + "IncursionProfileTitle", H + "InfluenceBarHint", H + "IncursionFinalEncounterReportHint", H + "NoIncursionFinalEncounterHint",
      ...(scene ? [scene.subTitle, scene.hint] : []), ...(data?.effects ?? []).map((e) => e.hint).filter(Boolean)]);
  });
  const word = (label: string, values: Record<string, unknown> = {}) => plainText(formatTemplate($words.templates[label] ?? "", values as never, { nameOf: (k, id) => resolvedName($names.resolved, k, id, "") }));
  let now = $state(Date.now());
  $effect(() => { const t = setInterval(() => { now = Date.now(); }, 60_000); return () => clearInterval(t); });
  const influence = $derived(data ? decayedInfluence(data.influence, now) : 0);
  const barHint = $derived(word(H + "InfluenceBarHint", { influence: Math.round((1 - influence) * 100) }));
  let shown = $state(0);
  let barWidth = $state(0);
  let arrows = $state<{ readonly right: boolean; readonly d: number } | null>(null);
  let animation: ReturnType<typeof setInterval> | null = null;
  let lastValue: number | null = null;
  function setInfluence(value: number, rising: boolean | null, animate: boolean): void {
    if (animation) { clearInterval(animation); animation = null; }
    if (!animate) { shown = value; arrows = null; return; }
    const begin = performance.now();
    let lastAt = begin;
    animation = setInterval(() => {
      const at = performance.now(), elapsed = (at - begin) / 1000, dt = (at - lastAt) / 1000;
      lastAt = at;
      shown = value > shown ? Math.min(shown + 0.25 * dt, value) : Math.max(shown - 0.25 * dt, value);
      if (elapsed >= 10) { if (animation) clearInterval(animation); animation = null; arrows = null; return; }
      const delta = elapsed % 2;
      arrows = rising === null ? null : { right: rising, d: rising ? 2 - delta : delta };
    }, 33);
  }
  $effect(() => {
    const value = influence;
    // only with an incursion's data: the panel is constructed with its first value (ConstructNormal, no animation)
    const held = data !== null;
    untrack(() => {
      if (!held) { lastValue = null; return; }
      if (lastValue === null) setInfluence(value, null, false);
      else if (value !== lastValue) setInfluence(value, value > lastValue, true);
      lastValue = value;
    });
  });
  $effect(() => () => { if (animation) clearInterval(animation); });
  let soundFor: string | null = null;
  let lastSound: { taleID: number; at: number } | null = null;
  $effect(() => {
    const key = data ? `${data.taleID}:${systemID}` : null;
    const taleID = data?.taleID ?? null;
    untrack(() => {
      // the place flips for a moment while a jump lands (the flight status not yet read, the station's system): one
      // entry, one sound - the same tale is not sounded again within 10 s
      if (key && key !== soundFor && taleID !== null && !(lastSound && lastSound.taleID === taleID && Date.now() - lastSound.at < 10_000)) {
        void playUiEvent("worldobject_sansha_system_enter_play");
        lastSound = { taleID, at: Date.now() };
      }
      soundFor = key;
    });
  });
  const arrowLeft = (offset: number) => (arrows ? -offset + barWidth - Math.round(barWidth * arrows.d) : 0);
  const arrowTexture = $derived(clientTexture(`res:/ui/texture/classes/InfluenceBar/${arrows?.right ? "influenceBarPositive" : "influenceBarNegative"}.png`));
</script>

{#snippet bar()}
  <div class="ic-bar" title={barHint} bind:clientWidth={barWidth} data-influence-shown={shown.toFixed(3)} data-influence-arrows={arrows ? (arrows.right ? "right" : "left") : ""}>
    <span class="ic-blue" style:width={`${shown * 100}%`}>{#if arrows}<span class="ic-arrows blue" style:left={`${arrowLeft(0)}px`} style:width={`${barWidth}px`} style:--tex={`url(${arrowTexture})`}></span>{/if}</span>
    <span class="ic-knob"></span>
    <span class="ic-red">{#if arrows}<span class="ic-arrows red" style:left={`${arrowLeft(shown * (barWidth - 1) + 1)}px`} style:width={`${barWidth}px`} style:--tex={`url(${arrowTexture})`}></span>{/if}</span>
  </div>
{/snippet}

{#if data}
  <section class="ip-panel">
    <div class="ip-top">
      <div class="ip-gutter">
        <button type="button" class="ip-expand" class:expanded={!compact} aria-label={compact ? "Expand" : "Collapse"} onclick={onToggle}>
          <img alt="" src={clientTexture("res:/UI/Texture/classes/Neocom/arrowDown.png")} /></button>
        <span class="ip-icon"><img alt="" src={clientTexture("res:/UI/Texture/Classes/InfoPanels/taleDefaultIcon.png")} /></span>
      </div>
      {#if compact}<div class="ic-head-bar">{@render bar()}</div>
      <!-- The title is a link (url=localsvc:method=ShowIncursionTab&constellationID=...&open=1): the Journal opened on the
           incursions' global report. -->
      {:else}<button type="button" class="ic-title" data-incursion-report-link onclick={() => openIncursionReport()}>{word(H + "IncursionProfileTitle")}</button>{#if scene}<span class="ic-sub">{word(scene.subTitle)}</span>{/if}{/if}
    </div>
    {#if !compact}
      <div class="ip-main">
        {@render bar()}
        <div class="ic-bottom">
          {#if scene?.severityIcon}<img class="ic-severity" alt="" title={word(scene.hint)} src={clientTexture(scene.severityIcon)} />{/if}
          <div class="ic-effects">
            {#each data.effects as e (e.name)}<img alt="" title={word(e.hint)} style:opacity={e.isScalable && influence >= 1 ? 0.25 : 0.75} src={clientTexture(e.texturePath)} />{/each}
          </div>
          <img class="ic-final" alt="" style:opacity={data.hasFinalEncounter ? 0.75 : 0.25}
            title={word(H + (data.hasFinalEncounter ? "IncursionFinalEncounterReportHint" : "NoIncursionFinalEncounterHint"))} src={clientTexture("res:/UI/Texture/classes/Incursions/iconMothership.png")} />
        </div>
      </div>
    {/if}
  </section>
{/if}

<style>
  .ip-panel { pointer-events: auto; margin-bottom: 6px; }
  .ip-top { display: flex; align-items: center; min-height: 28px; gap: 4px; }
  .ip-gutter { display: flex; width: 56px; flex: none; }
  .ip-expand, .ip-icon { all: unset; cursor: pointer; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; opacity: 0.8; }
  .ip-expand img { width: 7px; height: 7px; transform: rotate(-90deg); }
  .ip-expand.expanded img { transform: none; }
  .ip-icon img { width: 18px; height: 18px; }
  .ic-title { all: unset; cursor: pointer; font-size: 14px; letter-spacing: 0.04em; color: rgb(255 255 255 / 0.85); }
  .ic-title:hover { text-decoration: underline; }
  .ic-sub { font-size: 13px; color: rgb(255 255 255 / 0.7); margin-top: 3px; }
  .ic-head-bar { flex: 1; padding: 6px 24px 6px 0; }
  .ip-main { padding-left: 56px; }
  .ic-bar { display: flex; height: 12px; margin: 4px 0; }
  .ic-blue { position: relative; overflow: hidden; background: rgb(0 255 255 / 0.25); }
  .ic-arrows { position: absolute; top: 0; height: 100%; -webkit-mask: var(--tex) 0 0 / 100% 100% no-repeat; mask: var(--tex) 0 0 / 100% 100% no-repeat; }
  .ic-arrows.blue { background: rgb(0 255 255 / 0.75); }
  .ic-arrows.red { background: rgb(255 0 0 / 0.75); }
  .ic-knob { width: 1px; background: rgb(128 128 128); }
  .ic-red { position: relative; overflow: hidden; flex: 1; background: rgb(255 0 0 / 0.25); }
  .ic-bottom { position: relative; display: flex; align-items: center; height: 33px; gap: 8px; }
  .ic-severity { width: 32px; height: 32px; }
  .ic-effects { display: flex; gap: 6px; }
  .ic-effects img { width: 22px; height: 22px; }
  .ic-final { margin-left: auto; width: 32px; height: 32px; }
</style>

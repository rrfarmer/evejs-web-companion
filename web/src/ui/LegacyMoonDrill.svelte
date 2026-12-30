<script lang="ts">
  import { onMount } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { MoonSchedule } from "../bridge/moonMining.ts";
  import { notePanelClosed, panelDelay, placePointerPanel } from "../play/labelShortcutTooltip.ts";
  import { drillTimeLeft, MOON_DRILL_TYPE, moonDrillState } from "../play/moonDrill.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { hudSetting } from "../store/hudSettings.ts";
  import { resolvedName } from "../store/names.ts";
  import { portal } from "./portal.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { legacyRoot, flow, store, structureID, openSchedule, onError }: {
    legacyRoot: HTMLElement;
    flow: AppFlow;
    store: ClientStore;
    structureID: number;
    openSchedule: (id: number) => Promise<void>;
    onError: (message: string) => void;
  } = $props();

  const words = $derived(store.words);
  const names = $derived(store.names);
  const cycle = $derived(flow.moonFracturing);
  const inStasis = $derived(flow.moonDrillInStasis);
  const hudTop = hudSetting("shipuialigntop");
  const labels = {
    idle: ["ExtrationStoppedStatus", "Stopped"], pulling: ["ExtractionInProgress", "Extraction in progress"],
    ready: ["ExtractionReadyStatus", "Ready to fracture"], fracturing: ["ExtractionFracturingStatus", "Fracturing"],
    scheduler: ["MoonMiningSchedulingHeader", "Moon Mining Scheduler"], countdown: ["RemainingTime", "Remaining time {countdownText}"],
  } as const;
  const key = (label: string) => "UI/Moonmining/" + label;
  function say(name: keyof typeof labels, time = ""): string {
    const [label, fallback] = labels[name];
    return plainText(($words.templates[key(label)] || fallback).replaceAll("{countdownText}", time));
  }
  const title = $derived(resolvedName($names.resolved, "type", MOON_DRILL_TYPE, "Standup Moon Drill I"));
  let schedule = $state.raw<MoonSchedule | null>(null);
  let error = $state("");
  let now = $state(Date.now());
  let offset = 0;
  let busy = $state(false);
  let mounted = false;
  const drill = $derived(moonDrillState(structureID, schedule, now, $cycle, $inStasis));
  const status = $derived(error || (drill.checking ? "Checking extraction" : say(drill.stage)));
  const ready = $derived(!busy && drill.action !== null);
  const fast = $derived(drill.stage === "fracturing");
  $effect(() => {
    const timer = setInterval(() => { now = Date.now() + offset; }, fast ? 50 : 500);
    return () => clearInterval(timer);
  });

  let hovering = $state.raw<{ button: HTMLElement; planner: boolean } | null>(null);
  let tip = $state<HTMLDivElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function leave(): void {
    clearTimeout(timer);
    if (hovering) notePanelClosed();
    hovering = null;
  }
  function enter(event: MouseEvent, planner = false): void {
    const button = event.currentTarget as HTMLElement;
    void playUiEvent("ui_button_soft1_play");
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (button.isConnected && button.matches(":hover")) hovering = { button, planner };
    }, panelDelay(hovering !== null));
  }
  $effect(() => {
    const button = hovering?.button, el = tip;
    if (!button || !el) return;
    const side = $hudTop ? "TOP_2" : "BOTTOM_2";
    const place = () => placePointerPanel(el, button.getBoundingClientRect(), side);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  });

  async function activate(planner: boolean): Promise<void> {
    if (busy || (!planner && !ready)) return;
    leave();
    busy = true;
    try {
      if (planner || drill.action === "schedule") {
        void playUiEvent("ui_button_soft4_play");
        await openSchedule(structureID);
      } else if (drill.action === "fracture" && schedule?.pull) {
        await flow.controlMoonPull(structureID, schedule.pull, "fracture");
      }
    } catch (reason) {
      if (mounted) onError((reason as Error).message);
    } finally {
      if (mounted) busy = false;
    }
  }

  onMount(() => {
    mounted = true;
    flow.requestWords(Object.values(labels).map(([label]) => key(label)));
    flow.requestNames([{ kind: "type", id: MOON_DRILL_TYPE }]);
    const stop = flow.watchMoonSchedule(structureID, update => {
      schedule = update.schedule;
      error = update.error ?? "";
      if (schedule) {
        offset = schedule.nowMs - Date.now();
        now = schedule.nowMs;
      }
    });
    let previous = flow.moonFracturing.get();
    const unlisten = flow.moonFracturing.subscribe(next => {
      if (next?.structureID === structureID && !next.recovered && next !== previous) void playUiEvent("moon_mining_fire_at_moon_button_play");
      previous = next;
    });
    return () => { mounted = false; stop(); unlisten(); leave(); };
  });
</script>

<div use:portal={legacyRoot} class="legacy-moon-drill" role="group" aria-label={title}>
  <button type="button" class="drill" data-stage={drill.stage} aria-disabled={!ready}
    aria-label={drill.action === "fracture" ? "Fire moon drill" : title + " — " + status}
    onmouseenter={e => enter(e)} onmouseleave={leave} onclick={() => activate(false)}>
    <span class="face" style:--ramp={drill.progress + "turn"}>
      {#if drill.stage === "pulling" || fast}<span class="glow"></span>{/if}
      <img src={drill.icon} alt="" width="42" height="42" draggable="false" />
      {#if drill.progress > 0}<span class="ramp"></span>{/if}
    </span>
  </button>
  <button type="button" class="legacy-button scheduler" aria-label={say("scheduler")} disabled={busy}
    onmouseenter={e => enter(e, true)} onmouseleave={leave} onclick={() => activate(true)}>
    <img src="/client-res/ui/texture/classes/moonmining/iconschedulersmall.png" alt="" draggable="false" />
  </button>
</div>
{#if hovering}
  <div use:portal class="drill-tip" bind:this={tip} role="tooltip">
    {#if hovering.planner}
      {say("scheduler")}
    {:else}
      <TypeIcon typeID={MOON_DRILL_TYPE} name={title} />
      <div data-stage={drill.stage}>
        <b>{title}</b>
        <div class="status">{status}</div>
        {#if drill.stage === "pulling" && schedule?.pull}
          <div>{say("countdown", drillTimeLeft(schedule.pull.readyAtMs - now))}</div>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .legacy-moon-drill { position: absolute; left: 666px; top: 26px; width: 60px; height: 120px; pointer-events: none; }
  :global(.ship-hud-root.with-compass) .legacy-moon-drill { margin-left: 16px; }
  .scheduler { left: 4px; top: 86px; }
  .drill { position: absolute; left: 8px; top: 36px; width: 48px; height: 48px; background: none; padding: 0; border: none;
    border-radius: 50%; box-shadow: none; pointer-events: auto; cursor: pointer; }
  .drill[aria-disabled="true"] { cursor: default; }
  .face { position: absolute; inset: -8px; pointer-events: none; display: grid; place-items: center;
    background: url(/client-res/ui/texture/classes/shipui/slotmainfull.png) center / contain no-repeat,
      radial-gradient(circle closest-side, #050a0fe8 0 58%, transparent 76%); }
  .drill:is(:hover,:focus-visible) .face::after { content: ""; position: absolute; inset: 10px;
    background: url(/client-res/ui/texture/classes/shipui/slothilite.png) center / contain no-repeat; mix-blend-mode: plus-lighter; }
  .drill[aria-disabled="false"]:hover:active .face { translate: 0 2px; }
  .face img { position: relative; }
  .glow { position: absolute; inset: 2px; background: #ff2100; mask: url(/client-res/ui/texture/classes/shipui/slotglow.png) center / contain;
    animation: glow 1s ease-in-out infinite; }
  [data-stage="fracturing"] .glow { background: #3dab29; }
  @keyframes glow { 0%,100% { opacity: 0; } 50% { opacity: .75; } }
  .ramp { position: absolute; inset: 0; background: conic-gradient(#fff var(--ramp), transparent 0);
    mask: radial-gradient(circle closest-side, transparent 65%, #000 68% 74%, transparent 77%); }
  .drill-tip { position: fixed; z-index: 100000; pointer-events: none; padding: 8px; max-width: 290px; display: flex; align-items: center;
    gap: 6px; color: #ecf2f8; font: 14px/1.3 var(--font); border-image: url(/client-res/ui/texture/classes/framewithpointer/background_04.png) 19 fill / 19px / 15px; }
  .drill-tip b { color: #ecf2f8; font-weight: 500; }
  .status { text-transform: uppercase; }
  .drill-tip [data-stage="pulling"] { color: #ffb8b8; }
  .drill-tip [data-stage="ready"] { color: #b9e9ff; }
  .drill-tip [data-stage="fracturing"] { color: #bcffb8; }
</style>

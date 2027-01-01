<script lang="ts">
  import { getContext, onMount } from "svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { SHORT_INTERVAL_WORD_LABELS } from "../bridge/timeInterval.ts";
  import { probeSecondsLeft, probeTimeText, probeWarning, PROBE_ICON_FALLBACK, PROBE_TIME_LEFT, PROBE_EXPIRED } from "../play/probePalette.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { ScannerOperationsSnapshot } from "../scanner/scannerCenter.ts";
  import TooltipPanel from "./TooltipPanel.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  let { ops, flow, store, typeNames }: {
    ops: ScannerOperationsSnapshot | null;
    flow: AppFlow;
    store: ClientStore;
    typeNames: Readonly<Record<number, string>>;
  } = $props();

  const clock = getContext<(() => number | null) | undefined>("flightSimNow");
  const words = $derived(store.words);
  const prefix = "UI/Inflight/Scanner/";
  const word = (key: string, fallback: string) => plainText($words.templates[prefix + key] ?? fallback);
  const count = $derived(ops?.probes.length ?? 0);
  const first = $derived(ops?.probes[0]);
  const typeID = $derived(first?.typeID ?? PROBE_ICON_FALLBACK);
  const label = $derived(count ? `X ${count}` : !ops?.launcher?.online
    ? word("NoLauncherFitted", "No probe launcher fitted")
    : ops.launcher.loadedCount > 0 ? word("NoProbesLaunched", "No probes launched") : word("NoProbesInLauncher", "No probes in launcher"));
  const expiry = $derived(first?.expiry);
  let now = $state<number | null>(null);
  const seconds = $derived(probeSecondsLeft(expiry, now));
  const warning = $derived(probeWarning(seconds));
  const remaining = $derived(probeTimeText(seconds, $words.templates));
  let hovered = $state<HTMLElement | null>(null);
  const hint = $derived.by(() => {
    if (!first) {
      const template = $words.templates[prefix + "NoProbesTooltip"];
      if (!template) return label;
      return plainText(formatTemplate(template, {
        core_probe_link: word("CoreProbes", "Core Scanner Probes"),
        combat_probe_link: word("CombatProbes", "Combat Scanner Probes"),
        probe_launcher_link: word("ProbeLauncher", "Probe Launcher"),
      }, { nameOf: () => "" }));
    }
    return [typeNames[typeID], remaining].filter(Boolean).join(": ");
  });

  onMount(() => flow.requestWords([PROBE_TIME_LEFT, PROBE_EXPIRED, ...SHORT_INTERVAL_WORD_LABELS,
    ...["NoProbesTooltip", "CoreProbes", "CombatProbes", "ProbeLauncher"].map(key => prefix + key)]));
  $effect(() => {
    if (!expiry || !clock) return;
    const tick = () => { now = clock(); };
    tick();
    const handle = setInterval(tick, 1000);
    return () => clearInterval(handle);
  });
  $effect(() => {
    if (warning) void playUiEvent("msg_newscan_probe_expire_play");
  });
</script>

<span class="probe-info" role="group" aria-label={hint || label}
  onpointerenter={event => hovered = event.currentTarget} onpointerleave={() => hovered = null}>
  <span class="ps-probe" class:dim={!count} class:warning>
    <TypeIcon {typeID} name={typeNames[typeID] ?? ""} />
  </span>
  <span class="ps-count" class:warn={!count}>{label}</span>
</span>
{#if hovered && hint}
  <TooltipPanel anchor={hovered}><span class="probe-hint" class:empty={!count}>{hint}</span></TooltipPanel>
{/if}

<style>
  .probe-info { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .ps-probe { flex: 0 0 28px; }
  .ps-count { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .probe-hint.empty { display: block; max-width: 200px; white-space: normal; }
  .warning { animation: probe-expiry 1s linear infinite; }
  @keyframes probe-expiry { 0%, 100% { opacity: 0.1; } 50% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) {
    .warning { animation: none; outline: 1px solid #f39b2c; }
  }
</style>

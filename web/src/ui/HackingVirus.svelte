<script lang="ts">
  import type { HackBoard } from "../bridge/hacking.ts";
  import { hackVirusGauges } from "../play/hackingHud.ts";
  import { playUiEvent, stopUiSound } from "../play/uiAudio.ts";
  import HackingStat from "./HackingStat.svelte";

  let { board, coherenceHint, strengthHint }: {
    board: HackBoard; coherenceHint: string; strengthHint: string;
  } = $props();

  const gauges = $derived(hackVirusGauges(board));
  const low = $derived(gauges.warning && !board.outcome);
  $effect(() => {
    if (!low) return;
    const sound = "minigame_coherence_low_start";
    const pending = new AbortController();
    void playUiEvent(sound, pending.signal);
    return () => { pending.abort(); stopUiSound(sound, 120); };
  });
</script>

<div class="virus-stats" class:low style:--hack-stat-inset="4px">
  <div class="halo"></div>
  <img class="base" alt="" src="/client-res/ui/texture/classes/hacking/hudbg.png" />
  <div class="meter health" title={coherenceHint}>
    <div class="fill" style:height={gauges.coherence * 100 + "%"}></div>
  </div>
  <div class="meter power" title={strengthHint}>
    <div class="fill" style:height={gauges.strength * 100 + "%"}></div>
  </div>
  {#key board.coherence}
    <img class="virus" alt="" src="/client-res/ui/texture/classes/hacking/hudicon.png" />
  {/key}
  <HackingStat kind="coherence" value={board.coherence} hint={coherenceHint} />
  <HackingStat kind="strength" value={board.strength} hint={strengthHint} />
</div>

<style>
  .virus-stats { position: relative; width: 123px; height: 95px; isolation: isolate; }
  .halo, .base, .virus { position: absolute; inset: 0; margin: auto; pointer-events: none; }
  .halo { inset: -14px 0; width: 118px; height: 118px; background: #ffcc4d; opacity: 0.5;
    mask: url(/client-res/ui/texture/classes/hacking/hudiconbg.png) center / contain no-repeat; animation: pulse 5s ease-in-out infinite; }
  .base { width: 123px; height: 95px; }
  .virus { width: 59px; height: 44px; animation: flicker 150ms ease; }
  .meter { position: absolute; width: 24px; height: 71px; top: 12px; background: rgb(31 31 31 / 40%);
    mask: var(--fill) center / 100% 100%, var(--stripes) center / 100% 100%; mask-composite: intersect; }
  .health { left: 4px; color: #963f0a; --fill: url(/client-res/ui/texture/classes/hacking/hudbarfill.png);
    --stripes: url(/client-res/ui/texture/classes/hacking/hudbarstripes.png); }
  .power { right: 4px; color: #971a1a; --fill: url(/client-res/ui/texture/classes/hacking/hudbarfillmirrored.png);
    --stripes: url(/client-res/ui/texture/classes/hacking/hudbarstripesmirrored.png); }
  .fill { position: absolute; bottom: 0; width: 100%; background: currentColor; transition: height 600ms ease; }
  .low .health { color: #fa4d24; }
  .low .halo { background: #ff5634; animation-duration: 1200ms; }
  .low :global(.coherence .reading) { color: #ff9273; }
  @keyframes pulse { 50% { opacity: 0.85; } }
  @keyframes flicker { 50% { opacity: 0.28; } }
  @media (prefers-reduced-motion: reduce) {
    .halo, .virus { animation: none; }
    .fill { transition: none; }
  }
</style>

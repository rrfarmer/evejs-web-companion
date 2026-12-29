<script lang="ts">
  import { sessionTimeLeft, type SessionChangeSample } from "../bridge/sessionTimer.ts";
  let { sample }: { sample: SessionChangeSample } = $props();
  let left = $state(0);
  const seconds = $derived(Math.ceil(left / 1000));
  const label = $derived(`Session change in progress. ${seconds} second${seconds === 1 ? "" : "s"} remaining.`);
  const progress = $derived(1 - left / sample.durationMs);

  $effect(() => {
    const current = sample;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const draw = () => {
      const ms = sessionTimeLeft(current, Date.now());
      left = ms;
      if (ms > 0 && current.rate > 0) timer = setTimeout(draw, Math.min(100, Math.ceil(ms / current.rate)));
    };
    draw();
    return () => clearTimeout(timer);
  });
</script>

{#if left > 0}
  <div class="session-timer" role="timer" title={label} aria-label={label}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" stroke="rgba(255,255,255,.3)" />
      <circle cx="12" cy="12" r="10.5" pathLength="1" stroke="currentColor" stroke-dasharray={`${progress} 1`} transform="rotate(-90 12 12)" />
    </svg>
    {#if seconds < 100}<span>{seconds}</span>{/if}
  </div>
{/if}

<style>
  .session-timer {
    position: absolute;
    left: 16px;
    top: -5px;
    width: 24px;
    height: 24px;
    pointer-events: auto;
    display: grid;
    place-items: center;
    color: #a4e0f8;
    background: rgba(6, 15, 21, .82);
    border-radius: 50%;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  svg { position: absolute; inset: 0; fill: none; stroke-width: 2; }
  span { color: #eefaff; }
</style>

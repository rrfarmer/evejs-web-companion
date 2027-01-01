<script lang="ts">
  import { onDestroy } from "svelte";

  let { kind, value, hint }: { kind: "coherence" | "strength"; value: number; hint: string } = $props();
  let previous: number | null = null;
  const pending: number[] = [];
  let change = $state.raw<{ amount: number } | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  // StatContainer shows successive changes in order, even for rapid attacks.
  function next() {
    const amount = pending.shift();
    if (amount === undefined) { timer = undefined; change = null; return; }
    change = { amount };
    timer = setTimeout(next, 1000);
  }
  $effect(() => {
    if (previous !== null && value !== previous) {
      pending.push(value - previous);
      if (!timer) next();
    }
    previous = value;
  });
  onDestroy(() => clearTimeout(timer));
</script>

<span class="hack-stat" class:coherence={kind === "coherence"} class:strength={kind === "strength"}
  title={hint} aria-label={`${hint.split("\n", 1)[0]} ${value}`}>
  {#if kind === "coherence"}
    <img alt="" src="/client-res/ui/texture/classes/hacking/coherence.png" />
  {:else}
    <img alt="" src="/client-res/ui/texture/classes/hacking/strength.png" />
  {/if}
  <span class="reading">{value}</span>
  {#if change}
    {#key change}
      <span class="difference" class:gain={change.amount > 0} aria-hidden="true">{change.amount > 0 ? "+" : ""}{change.amount}</span>
    {/key}
  {/if}
</span>

<style>
  .hack-stat { position: absolute; z-index: 4; display: flex; gap: 2px; justify-content: center; align-items: center;
    font-size: 12px; line-height: 12px; height: 12px; width: 48px; left: 50%; transform: translateX(-50%);
    color: white; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap;
    text-shadow: 0 1px 2px #000, 1px -1px 2px #000, -1px 0 2px #000; }
  .hack-stat img { width: 10px; height: 10px; opacity: 0.78; }
  .coherence { top: var(--hack-stat-inset, -3px); --direction: -1; }
  .strength { bottom: var(--hack-stat-inset, -3px); --direction: 1; }
  .difference { position: absolute; left: 45%; color: #ffad99; pointer-events: none;
    transform: translateY(calc(var(--direction) * 14px)); animation: drift 1s linear; }
  .gain { color: #9bffe3; }
  @keyframes drift {
    from { opacity: 0; transform: translateY(0); }
    10%, 90% { opacity: 1; transform: translateY(calc(var(--direction) * 14px)); }
    to { opacity: 0; transform: translateY(calc(var(--direction) * 25px)); }
  }
  @media (prefers-reduced-motion: reduce) { .difference { animation: none; } }
</style>

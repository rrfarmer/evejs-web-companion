<script lang="ts">
  // safeLogoffTimer.SafeLogoffTimer2 (eve/client/script/ui/inflight/shipHud/safeLogoffTimer.py 90 to 180), the timer
  // gameui.OnSafeLogoffTimerStarted puts up: 300 wide, CENTERTOP 250 down, on a MenuUnderlay; the caption
  // (EveCaptionMedium 20, UI/Inflight/SafeLogoffTimerCaption, or SafeExitTimerCaption with Quit Game chosen), the time
  // left (EveCaptionLarge 24, WARNING_ORANGE, '%.1f' of the time to the end plus a second, every 50 ms; green 0.0 when
  // it runs out), the Log Out / Quit Game radio buttons, and Abort (UI/Commands/Abort: ship.AbortSafeLogoff). Taken
  // down by an abort or a failure (AbortLogoff: 0.85 for a second, then a 0.5 s fade).
  import { getContext } from "svelte";
  import { logoffSeconds, type SafeLogoffState } from "../app/safeLogoff.ts";
  import { hideTooltipWithin } from "../play/labelShortcutTooltip.ts";

  let { state: timer, word, onAbort, onQuitChange }: {
    state: SafeLogoffState | null;
    word: (label: string, own: string) => string;
    onAbort: () => void;
    onQuitChange: (quitting: boolean) => void;
  } = $props();

  const clock = getContext<(() => number | null) | undefined>("flightSimNow");
  let now = $state(Date.now());
  $effect(() => {
    if (!timer || timer.completed) return;
    const tick = () => { now = clock?.() ?? Date.now(); };
    tick();
    const interval = setInterval(tick, 50);
    return () => clearInterval(interval);
  });
  const quitting = $derived(!!timer?.quitting);
  const locked = $derived(!!timer?.aborting || !!timer?.completed);
  const caption = $derived(quitting ? word("UI/Inflight/SafeExitTimerCaption", "Safe exit in progress") : word("UI/Inflight/SafeLogoffTimerCaption", "Safe logoff in progress"));
  const hint = $derived(quitting ? word("UI/Inflight/SafeExitTimerHint", "") : word("UI/Inflight/SafeLogoffTimerHint", ""));
  function retire(panel: HTMLElement) {
    hideTooltipWithin(panel);
    if (panel.dataset.done === "true") return { duration: 0 };
    return {
      duration: 1500,
      css: (_t: number, elapsed: number) => {
        const ms = elapsed * 1500;
        const opacity = ms < 100 ? 1 - ms * 0.0015 : 0.85 * Math.min(1, (1500 - ms) / 500);
        return `opacity: ${opacity}; pointer-events: none;`;
      },
    };
  }
</script>

{#if timer}
  <div class="safe-logoff" data-client-hint={hint || undefined} data-safe-logoff data-done={timer.completed}
    role="group" aria-label={caption} out:retire>
    <div class="sl-caption">{caption}</div>
    <div class="sl-timer" role="timer" class:done={timer.completed}>{logoffSeconds(timer, now)}</div>
    <div class="sl-choices">
      <label><input type="radio" name="safe-logoff-choice" checked={!quitting} disabled={locked} onchange={() => onQuitChange(false)} />{word("UI/Inflight/SafeLogoffLogOutCb", "Log Off")}</label>
      <label><input type="radio" name="safe-logoff-choice" checked={quitting} disabled={locked} onchange={() => onQuitChange(true)} />{word("UI/Inflight/SafeLogoffQuitGameCb", "Quit")}</label>
    </div>
    <div class="sl-buttons"><button type="button" class="client-btn" disabled={locked} onclick={onAbort}>{word("UI/Commands/Abort", "Abort")}</button></div>
  </div>
{/if}

<style>
  .safe-logoff { position: absolute; left: 50%; --offset: clamp(4px, 100% - 240px, 250px); top: var(--offset); transform: translateX(-50%); z-index: 40;
    box-sizing: border-box; width: min(300px, 100% - 8px); max-height: calc(100% - var(--offset) - 4px); overflow: auto;
    background: rgba(20, 22, 24, 0.92); border: 1px solid rgba(255, 255, 255, 0.15); padding-top: 16px; text-align: center; pointer-events: auto; }
  .sl-caption { font-size: 20px; color: rgba(255, 255, 255, 0.9); padding: 0 25px; }
  .sl-timer { font-size: 24px; margin-top: 16px; color: rgb(243, 144, 88); }
  .sl-timer.done { color: rgb(0, 255, 0); }
  .sl-choices { margin-top: 16px; display: inline-flex; flex-direction: column; gap: 12px; text-align: left; font-size: 14px; color: rgba(255, 255, 255, 0.75); }
  .sl-choices label { display: flex; gap: 6px; align-items: center; }
  .sl-buttons { padding: 16px 0; }
</style>

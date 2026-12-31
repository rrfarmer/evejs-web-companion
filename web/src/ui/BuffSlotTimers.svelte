<script lang="ts">
  import { slotTimerRings, type BuffRing, type BuffTimer, type JamTimer } from "../bridge/buffBar.ts";

  let { jams, buff, clockOffsetMs, effectSimNow }: {
    jams: readonly JamTimer[] | undefined;
    buff: BuffTimer | undefined;
    clockOffsetMs: number;
    effectSimNow?: () => number | undefined;
  } = $props();
  let rings = $state.raw<BuffRing[]>([]);

  // Animate the rings independently of the 250 ms tooltip and layout refresh.
  // With no live timers there is no frame callback to keep alive.
  $effect(() => {
    let frame: number | undefined;
    function draw(): void {
      const next = slotTimerRings(jams, buff, Date.now(), clockOffsetMs, effectSimNow?.());
      rings = next;
      if (next.length) frame = requestAnimationFrame(draw);
    }
    draw();
    return () => { if (frame !== undefined) cancelAnimationFrame(frame); };
  });
</script>

{#each rings as ring (ring.key)}
  <span class="buff-slot-timer" data-timer={ring.key} style:--left={`${ring.left * 360}deg`} aria-hidden="true"></span>
{/each}

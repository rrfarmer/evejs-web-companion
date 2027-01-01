<script lang="ts">
  import type { Snippet } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import type { AppFlow } from "../app/flow.ts";
  import { analysisSwipe, QUICK_SWIPE, type ProbeSwipe } from "../scanner/probeSweep.ts";

  let { flow, system, children }: {
    flow: AppFlow; system: number | null; children: Snippet<[SvelteSet<string>]>;
  } = $props();

  const highlighted = new SvelteSet<string>();
  let stripe: HTMLDivElement;
  let analyzing = $state(false);
  let quick = $state(false);
  let times = $state.raw<ProbeSwipe>(QUICK_SWIPE);
  let motion: Animation | undefined;

  // SwipeAnimator moves a 200 px gradient. Keep the overlay outside the
  // scrolling list so a tall list, the sticky column and the controls stay usable.
  function play(sw: ProbeSwipe, elapsed = 0) {
    motion?.cancel();
    times = sw;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !stripe.offsetWidth) return;
    const total = sw.travel + sw.flash + sw.out;
    motion = stripe.animate([
      { transform: "translateX(-100%)", opacity: 0, offset: 0 },
      { transform: `translateX(${100 * (sw.fade / sw.travel - 1)}%)`, opacity: 1, offset: sw.fade / total },
      { transform: "translateX(0%)", opacity: 1, filter: "brightness(1)", offset: sw.travel / total },
      { transform: "translateX(0%)", opacity: 1, filter: "brightness(1.5)", offset: (sw.travel + sw.flash) / total },
      { transform: "translateX(0%)", opacity: 0, filter: "brightness(1.5)" },
    ], { duration: total, delay: -elapsed });
  }

  $effect(() => {
    const at = system;
    let release: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const scan = flow.probeAnalysis.subscribe(event => {
      analyzing = false;
      if (!event || event.solarSystemID !== at) return;
      const elapsed = Math.max(0, Date.now() - event.began);
      if (elapsed >= event.duration) return;
      clearTimeout(release);
      quick = false;
      analyzing = true;
      play(analysisSwipe(event), elapsed);
    });
    const arrivals = flow.probeSiteArrival.subscribe(event => {
      if (first || !event || event.solarSystemID !== at) return;
      for (const id of event.ids) highlighted.add(id);
      if (analyzing || !stripe.offsetWidth) return;
      quick = true;
      clearTimeout(release);
      play(QUICK_SWIPE);
      release = setTimeout(() => { quick = false; }, 800);
    });
    first = false;
    return () => {
      scan();
      arrivals();
      highlighted.clear();
      motion?.cancel();
      clearTimeout(release);
      quick = false;
      analyzing = false;
    };
  });
</script>

<div class="ps-sweep-frame">
  <div class="ps-results" class:scanning={analyzing || quick}
    style:transition-duration={`${analyzing || quick ? times.fade : times.restore}ms`}>
    {@render children(highlighted)}
  </div>
  <div class="ps-stripe" bind:this={stripe} aria-hidden="true"></div>
</div>

<style>
  .ps-sweep-frame { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; }
  .ps-results { transition-property: opacity; }
  .scanning { opacity: 0.5; }
  .ps-stripe { position: absolute; inset: 0; opacity: 0; pointer-events: none; z-index: 2; mix-blend-mode: screen;
    background: linear-gradient(90deg, rgb(75 202 255 / 0), rgb(75 202 255 / 30%) 95%, rgb(75 202 255 / 50%) 99%, #4bcaff)
      right / 200px 100% no-repeat; }
  @media (prefers-reduced-motion: reduce) {
    .ps-results { transition-property: none; }
    .ps-stripe { display: none; }
    .scanning { opacity: 1; box-shadow: inset 2px 0 #4bcaff; }
  }
</style>

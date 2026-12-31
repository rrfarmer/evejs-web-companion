<script lang="ts">
  // The crimewatch timers (eve/client/script/ui/crimewatch/crimewatchTimers.py TimerContainer, on the side panels at
  // (104, 12), 32 high - the live client, gridcheck g264 / g280): each Timer a 46 wide slot (TOLEFT, in the order its
  // timer first came; the rest shift left as one goes) holding a 32 x 32 dial:
  //  - GaugeCircular radius 16, lineWidth 2.5, anticlockwise from the top, its empty ring the colour at ALPHA_EMPTY 0.2;
  //  - the icon 16 x 16 in the timer's colour, scaled in from 0.8 over 0.75 s (ANIM_OVERSHOT);
  //  - the pointer (Crimewatch_TimerPoint_WithShadow.png 15 x 19, clipped to 15 x 13 at (9, -10)) turned with the gauge.
  // SetRatio: the time left over the timer's maxTimeout (CRIMEWATCH_TIMER_DATA, read live in g281: weapons 60 s, NPC
  // 300 s, PvP / suspect / criminal 900 s, retribution 300 s). A timer whose cause goes on (no expiry) is full and
  // PlayActiveAnimation pulses the pointer and gauge 1 / 0.75 each second; in its last BLINK_BEFORE_DONE_TIME 5 s the
  // icon blinks (FlipFlop, 1 s, 5 loops) with its endingAudioEvent; a new or renewed timer plays its resetAudioEvent.
  import { crimewatchTimers, filetimeToMs } from "../space/crimewatch.ts";
  import { jumpInterval, jumpTimerViews, nextActivation } from "../play/jumpTimers.ts";
  import { engagementTimer, timerCounter, ENGAGEMENT_DURATION_MS } from "../play/engagementTimers.ts";
  import EngagementDetails from "./EngagementDetails.svelte";
  import { boosterTimer } from "../bridge/boosters.ts";
  import BoosterDetails from "./BoosterDetails.svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "../play/window.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { unwrapLong } from "../bridge/wire.ts";
  import { placeTimerHint } from "./buffHint.ts";
  import { onMount, untrack } from "svelte";

  let { store, flow, showPilot, pilotMenu, top = 12, left = 104, compact = false, onVisible }: {
    top?: number; left?: number; compact?: boolean; onVisible?: (visible: boolean) => void;
    store: ClientStore;
    flow: AppFlow;
    showPilot: (id: number) => void;
    pilotMenu: (event: MouseEvent, id: number) => void;
  } = $props();
  const { flight, fitting, words } = $derived(store);
  const jumpTimers = $derived(flow.jumpTimers);
  const boosters = $derived(flow.activeBoosters);
  const LABEL = "UI/Crimewatch/Timers/";
  const timerLabels = ["EngagementTooltipHintHeader", "JumpActivationTooltip", "JumpFatigueTooltip", "JumpFatigueNextActivation", "JumpFatigueNextActivationRange"];
  onMount(() => {
    flow.requestWords(timerLabels.map(k => LABEL + k));
    void flow.loadJumpTimers().catch(() => {});
    void flow.loadActiveBoosters().catch(() => {});
    return () => {
      if (hintTimer) clearTimeout(hintTimer);
      if (hintWatch) clearInterval(hintWatch);
      if (dismissHint) clearTimeout(dismissHint);
    };
  });

  interface DisplayTimer { kind: string; remainingMs: number | null; maxMs?: number; word?: string; count?: number }

  function label(key: string, fallback: string, args: Record<string, string | number> = {}) {
    const text = $words.templates[LABEL + key];
    return text ? plainText(formatTemplate(text, args, { nameOf: () => "" })).trim() : fallback;
  }

  interface TimerLook { icon: string; rgb: string; maxMs: number; start: string; end: string; tip?: string }
  const RED = "221, 0, 0", YELLOW = "251, 179, 56";
  const LOOKS: Record<string, TimerLook> = {
    weapons: { icon: "Crimewatch_Locked", rgb: RED, maxMs: 60000, start: "crimewatch_weapons_timer_play", end: "crimewatch_weapons_timer_end_play", tip: "<b>Weapons Timer</b>\n<b>Cause:</b> Aggression against another capsuleer or activation of some module groups\n<b>Consequence:</b> Unable to dock or use stargates or fitting services" },
    npc: { icon: "Crimewatch_Combat", rgb: YELLOW, maxMs: 300000, start: "crimewatch_log_off_timer_new_play", end: "crimewatch_log_off_timer_end_play", tip: "<b>Non-Capsuleer Log-Off Timer</b>\n<b>Cause:</b> Combat with a non-capsuleer\n<b>Consequence:</b> Ship will remain in space on log-off until timer expires" },
    pvp: { icon: "Crimewatch_Combat", rgb: RED, maxMs: 900000, start: "crimewatch_log_off_timer_new_play", end: "crimewatch_log_off_timer_end_play", tip: "<b>Capsuleer Log-Off Timer</b>\n<b>Cause:</b> Combat with another capsuleer\n<b>Consequence:</b> Ship will remain in space on log-off until timer expires" },
    suspect: { icon: "Crimewatch_SuspectCriminal", rgb: YELLOW, maxMs: 900000, start: "crimewatch_criminal_timer_play", end: "crimewatch_criminal_timer_end_play", tip: "<b>Suspect Timer</b>\n<b>Cause:</b> Committed a \"suspect\"-level offense\n<b>Consequence:</b> Capsuleers may freely engage" },
    criminal: { icon: "Crimewatch_SuspectCriminal", rgb: RED, maxMs: 900000, start: "crimewatch_criminal_timer_play", end: "crimewatch_criminal_timer_end_play", tip: "<b>Criminal Timer</b>\n<b>Cause:</b> Committed a \"criminal\"-level offense\n<b>Consequence:</b> Capsuleers may freely engage. CONCORD will engage in high-sec space" },
    // TimerType.JumpCloak / Invulnerable (CRIMEWATCH_TIMER_DATA, g281): cyan (0, 1, 1), no sounds, their maxTimeout the
    // duration the notice gives (SetExpiryTime maxDuration)
    jumpcloak: { icon: "jump_cloak", rgb: "0, 255, 255", maxMs: 30000, start: "", end: "", tip: "<b>Jump Cloak Timer</b>\n<b>Cause:</b> Residual effects from your most recent gate jump.\n<b>Consequence:</b> Ship is cloaked and invulnerable. Effect dissipates immediately if ship moves." },
    invulnerable: { icon: "invulnerable", rgb: "0, 255, 255", maxMs: 30000, start: "", end: "", tip: "<b>Location Change Timer</b> \n<b>Cause:</b> A recent change in location.\n<b>Consequence:</b> Ship is invulnerable. Invulnerability period will end early if a target is locked, an offensive module is activated, or ship is moved." },
    engagement: { icon: "Crimewatch_LimitedEngagement", rgb: "0, 161, 145", maxMs: ENGAGEMENT_DURATION_MS, start: "crimewatch_engagement_timer_play", end: "crimewatch_engagement_timer_end_play" },
    booster: { icon: "booster", rgb: "255, 255, 255", maxMs: 1, start: "boostertimer_timerstart_play", end: "boostertimer_timerend_play" },
    jumpActivation: { icon: "Crimewatch_JumpActivation", rgb: "241, 90, 36", maxMs: 1, start: "", end: "jump_activation_timer_end_play" },
    jumpFatigue: { icon: "Crimewatch_JumpFatigue", rgb: "0, 255, 255", maxMs: 1, start: "", end: "jump_fatigue_timer_end_play" },
    disapproval: { icon: "Crimewatch_Disapproval", rgb: YELLOW, maxMs: 300000, start: "crimewatch_weapons_timer_play", end: "crimewatch_weapons_timer_end_play", tip: "<b>Retribution Timer</b>\n<b>Cause:</b> Committed a retribution-level offense.\n<b>Consequence:</b> Capsuleers may freely engage in Zarzakh. Pirate groups will engage in Zarzakh." },
  };
  const keyOf = (t: DisplayTimer): string => (t.kind === "criminal" && t.word === "Suspect" ? "suspect" : t.kind);

  let now = $state(Date.now());
  $effect(() => { const t = setInterval(() => { now = Date.now(); }, 50); return () => clearInterval(t); });
  const reading = $derived($flight.crimewatch);
  // The park supplies cloak and invulnerability deadlines independently of the jump drive.
  let extra = $state<Record<string, { endMs: number; maxMs: number }>>({});
  // subscribed untracked: the callback runs at once and reads / writes extra, which must not make the effect depend on it
  // (it looped - effect_update_depth - and wedged the strip in h2439 - h2443)
  $effect(() => {
    const live = store.live;
    // every notice, the held ones too (their ends are absolute: a past one shows nothing, a later cancel still wins), so an
    // undock notice that came as the strip mounts is not lost
    const seen = new WeakSet<object>();
    return untrack(() => live.subscribe((l) => {
      for (const n of l.notifications) {
        if (seen.has(n)) continue;
        seen.add(n);
        const a = Array.isArray(n.args) ? n.args : [];
        const big = (v: unknown) => { const x = unwrapLong(v); return x === null ? (typeof v === "number" ? BigInt(Math.trunc(v)) : null) : BigInt(x); };
        const set = (k: string) => {
          const end = big(a[1]), dur = big(a[2]);
          const endMs = end === null ? null : filetimeToMs(String(end));
          if (endMs === null) return;
          extra = { ...extra, [k]: { endMs, maxMs: dur === null ? 30000 : Number(dur / 10000n) } };
        };
        const drop = (k: string) => { if (extra[k]) { const { [k]: _, ...rest } = extra; extra = rest; } };
        if (n.method === "OnJumpCloakUpdated") set("jumpcloak");
        else if (n.method === "OnInvulunOnUndockingUpdated" || n.method === "OnRestoringInvulnUpdated") set("invulnerable");
        else if (n.method === "OnJumpCloakCancelled") drop("jumpcloak");
        else if (n.method === "OnInvulnCancelled") drop("invulnerable");
      }
    }));
  });
  const wallNow = $derived(now + (reading?.clockOffsetMs ?? 0));
  const engagement = $derived(engagementTimer(reading?.states.engagements ?? [], wallNow));
  const booster = $derived(boosterTimer($boosters, wallNow));
  const views = $derived<DisplayTimer[]>([
    ...(reading ? crimewatchTimers(reading.states, wallNow) : []),
    ...(engagement ? [engagement] : []),
    ...(booster ? [booster] : []),
    ...jumpTimerViews($jumpTimers, wallNow),
    ...Object.entries(extra).flatMap(([kind, t]) => {
      const remainingMs = t.endMs - wallNow;
      return remainingMs > 0 ? [{ kind, remainingMs, maxMs: t.maxMs }] : [];
    }),
  ]);

  // the slots in the order each timer first came
  let order = $state<string[]>([]);
  let lastEnd = new Map<string, number | null>();
  let ending = new Set<string>();
  /** Rewind_Thread: the dial filling from where it was to its new ratio, (distance) x (1 - start) x 500 ms. */
  let rewinds = new Map<string, { from: number; at: number; dur: number }>();
  /** EndAnimation: a timer gone keeps its slot 0.4 s, emptied, its pointer dropping 9 over 0.3 s, scaled to 0.8. */
  let leaving: { k: string; at: number }[] = [];
  /** The timer sliding in from the right as the one before it went (its n restarts the animation). */
  let slideIn = $state<{ k: string; n: number }>({ k: "", n: 0 });
  const realRatio = (k: string, v: DisplayTimer) => (v.remainingMs === null ? 1 : Math.min(1, Math.max(0, v.remainingMs / Math.max(1, v.maxMs ?? LOOKS[k]!.maxMs))));
  function shownRatio(k: string, v: DisplayTimer): number {
    const target = realRatio(k, v);
    const r = rewinds.get(k);
    if (!r) return target;
    const t = r.dur <= 0 ? 1 : (now - r.at) / r.dur;
    if (t >= 1) return target;
    return Math.min(target, r.from + (target - r.from) * t);
  }
  $effect(() => {
    const present = new Set(views.map(keyOf));
    const next = order.filter((k) => present.has(k));
    for (const v of views) {
      const k = keyOf(v);
      if (!next.includes(k)) next.push(k);
      // SetExpiryTime -> Reset -> Rewind_Thread: the reset sound for a new timer or a later end
      const end = v.remainingMs === null ? null : Math.round((now + v.remainingMs) / 1000);
      const was = lastEnd.get(k);
      if (!lastEnd.has(k) || (end !== null && was !== null && was !== undefined && end > was + 1) || (end === null && was !== null)) {
        if (LOOKS[k]!.start) void playUiEvent(LOOKS[k]!.start);
        const from = lastEnd.has(k) ? shownRatio(k, v) : 0;
        const target = realRatio(k, v);
        rewinds.set(k, { from, at: now, dur: Math.max(0, (target - from) * (1 - from) * 500) });
      }
      lastEnd.set(k, end);
      if (v.remainingMs !== null && v.remainingMs < 5000 && !ending.has(k)) { ending.add(k); if (LOOKS[k]!.end) void playUiEvent(LOOKS[k]!.end); }
      if (v.remainingMs === null || v.remainingMs >= 5000) ending.delete(k);
    }
    for (const k of [...lastEnd.keys()]) if (!present.has(k)) {
      lastEnd.delete(k); ending.delete(k); rewinds.delete(k);
      leaving = [...leaving.filter((x) => x.k !== k), { k, at: now }];
    }
    leaving = leaving.filter((x) => now - x.at < 400 && !present.has(x.k));
    // a leaving timer keeps its place in the order until it goes
    const kept = order.filter((k) => present.has(k) || leaving.some((x) => x.k === k));
    for (const k of next) if (!kept.includes(k)) kept.push(k);
    // DeleteTimer: the timer that came after the closed one (only that one: children[idx:idx + 1]) ShiftLeft -
    // MoveInFromRight by its width 46 over 0.5 s, ANIM_SMOOTH
    for (const k of order) if (!kept.includes(k)) { const after = order[order.indexOf(k) + 1]; if (after && kept.includes(after)) slideIn = { k: after, n: untrack(() => slideIn.n) + 1 }; }
    if (kept.join() !== order.join()) order = kept;
  });
  const lastViews = new Map<string, DisplayTimer>();
  const shown = $derived(order.map((k) => {
    const v = views.find((x) => keyOf(x) === k);
    if (v) lastViews.set(k, v);
    return { k, v: v ?? lastViews.get(k)!, gone: !v };
  }).filter((x) => x.v));
  $effect(() => onVisible?.(shown.length > 0));

  // TimerHint (crimewatchHints.py): after 0.25 s with the pointer on the dial, a 300 wide panel at the dial's
  // (+16, +16) on uicore.layer.abovemain, HINT_BACKGROUND_COLOR (0, 0, 0, 0.85) in a HINT_FRAME_COLOR (1, 1, 1, 0.25)
  // frame, fading in over 0.5 s: the time left (FmtTime, MM:SS) in a 20 Label in the timer's colour at 8 of a 58 wide
  // left part, centred, blinking (BlinkOut, 1 s) with the timer's maxTimeout while its cause goes on; the timer's
  // tooltip in EveLabelSmall at 62, 234 wide; as high as the text and 2 x defaultPadding 4. It goes (FadeOut) once,
  // a second after it came, the pointer is neither on it nor on its timer (the live client, gridcheck g282: 300 x 72,
  // the time '00:57' at (8, 24), the text (62, 4) 234 x 64).
  let hint = $state<{ k: string; dial: HTMLElement; fading: boolean } | null>(null);
  let hintTimer: ReturnType<typeof setTimeout> | null = null;
  let hintWatch: ReturnType<typeof setInterval> | null = null;
  let dismissHint: ReturnType<typeof setTimeout> | null = null;
  let overDial: string | null = null;
  let overHint = false;
  function dialEnter(k: string, el: HTMLElement): void {
    overDial = k;
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      if (!el.isConnected || overDial !== k || (hint?.k === k && !hint.fading)) return;
      if (dismissHint) clearTimeout(dismissHint);
      hint = { k, dial: el, fading: false };
      const shownAt = Date.now();
      if (hintWatch) clearInterval(hintWatch);
      hintWatch = setInterval(() => {
        if (!hint) return;
        if (Date.now() - shownAt > 1000 && overDial !== hint.k && !overHint) {
          clearInterval(hintWatch!); hintWatch = null;
          hint = { ...hint, fading: true };
          dismissHint = setTimeout(() => { hint = null; }, 250);
        }
      }, 200);
    }, 250);
  }
  function dialLeave(k: string): void { if (overDial === k) overDial = null; }
  const mmss = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
  const hintView = $derived(hint ? views.find((v) => keyOf(v) === hint!.k) ?? null : null);
  // A dial can expire under a stationary pointer. Its element is removed
  // without a mouseleave, so close the hint and release its timers here.
  $effect(() => {
    if (!hint || hintView) return;
    if (hintWatch) clearInterval(hintWatch);
    if (dismissHint) clearTimeout(dismissHint);
    overHint = false;
    if (overDial === hint.k) overDial = null;
    hint = null;
  });
  const nextJump = $derived.by(() => {
    if (hintView?.kind !== "jumpFatigue" || hintView.remainingMs === null ||
        $fitting.activeShipID == null || $fitting.activeShipID !== $flight.status?.shipID) return "";
    const range = nextActivation(hintView.remainingMs, $fitting.shipAttributes);
    if (!range) return "";
    const time = jumpInterval(range.minimum);
    const maxTime = jumpInterval(range.maximum);
    return range.minimum >= range.maximum
      ? label("JumpFatigueNextActivation", "Next jump cooldown " + time, { time })
      : label("JumpFatigueNextActivationRange", "Next jump cooldown " + time + " to " + maxTime, { minTime: time, maxTime });
  });

  const R = 16 - 2.5 / 2;
  const C = 2 * Math.PI * R;
</script>

<div class="cw-timers" class:compact={compact && shown.length > 2} style:top={top + "px"} style:left={left + "px"}>
  {#each shown as { k, v, gone } (k)}
    {@const look = LOOKS[k]!}
    {@const ratio = gone ? 0 : shownRatio(k, v)}
    {#key slideIn.k === k ? slideIn.n : 0}
    <div class="cw-timer" data-timer={k} class:slide={slideIn.k === k && slideIn.n > 0} class:gone class:active={v.remainingMs === null} class:blink={v.remainingMs !== null && v.remainingMs < 5000} style={`--cw: rgb(${look.rgb})`}>
      <div class="cw-dial" role="timer" aria-label={k === "jumpActivation" ? "Jump activation" : k === "jumpFatigue" ? "Jump fatigue" : v.word ?? k} onmouseenter={(e) => dialEnter(k, e.currentTarget)} onmouseleave={() => dialLeave(k)}>
        <svg class="cw-gauge" viewBox="0 0 32 32" width="32" height="32">
          <circle cx="16" cy="16" r={R} fill="none" stroke-width="2.5" stroke={`rgba(${look.rgb}, 0.2)`} />
          <circle cx="16" cy="16" r={R} fill="none" stroke-width="2.5" stroke={`rgb(${look.rgb})`}
            stroke-dasharray={`${ratio * C} ${C}`} transform="rotate(-90 16 16) scale(1 -1) translate(0 -32)" />
        </svg>
        <div class="cw-pointer" style={`transform: rotate(${-ratio * 360}deg)`}>
          <span class="cw-clip"><span class="cw-ptr" style={`-webkit-mask-image: url("${clientTexture("res:/UI/Texture/Crimewatch/Crimewatch_TimerPoint_WithShadow.png")}"); mask-image: url("${clientTexture("res:/UI/Texture/Crimewatch/Crimewatch_TimerPoint_WithShadow.png")}")`}></span></span>
        </div>
        <span class="cw-icon" style={`-webkit-mask-image: url("${clientTexture(`res:/UI/Texture/Crimewatch/${look.icon}.png`)}"); mask-image: url("${clientTexture(`res:/UI/Texture/Crimewatch/${look.icon}.png`)}")`}></span>
        {#if v.count && v.count > 1}<span class="cw-counter">{timerCounter(v.count)}</span>{/if}
      </div>
    </div>
    {/key}
  {/each}
</div>
{#if hint}
  {@const look = LOOKS[hint.k]!}
  <div class="cw-hint" class:fading={hint.fading} class:details={hint.k === "engagement"} role="tooltip" use:placeTimerHint={hint.dial} style={`--cw: rgb(${look.rgb})`}
    onmouseenter={() => { overHint = true; }} onmouseleave={() => { overHint = false; }}>
    {#if hint.k === "engagement" && engagement}
      <EngagementDetails rows={engagement.rows} {store} {flow} {showPilot} {pilotMenu} time={mmss}
        title={label("EngagementTooltipHintHeader", engagement.count === 1 ? "1 limited engagement" : engagement.count + " limited engagements", { count: engagement.count })} />
    {:else if hint.k === "booster" && booster}
      <BoosterDetails {store} {flow} timed={booster.rows} />
    {:else if hint.k === "jumpActivation" || hint.k === "jumpFatigue"}
      <div class="cw-jump" style={`--cw: rgb(${look.rgb})`}>
        <div class="cw-jump-time">{jumpInterval((hintView?.remainingMs ?? 0) / 1000)}</div>
        {hint.k === "jumpActivation"
          ? label("JumpActivationTooltip", "Jump Activation Timer\nWait until this timer expires before jumping again.")
          : label("JumpFatigueTooltip", "Jump Fatigue\nJumping again before fatigue clears can increase your next cooldown.")}
        {#if nextJump}<div class="cw-next">{nextJump}</div>{/if}
      </div>
    {:else}
      <div class="cw-hint-time" class:blinking={hintView !== null && hintView.remainingMs === null} style={`color: rgb(${look.rgb})`}>
        {hintView === null ? "00:00" : hintView.remainingMs === null ? mmss(look.maxMs) : mmss(hintView.remainingMs)}</div>
      <div class="cw-hint-text">{@html (look.tip ?? "").replace(/\n/g, "<br>")}</div>
    {/if}
  </div>
{/if}

<style>
  .cw-timers { position: fixed; left: 104px; top: 12px; height: 32px; display: flex; z-index: 6; pointer-events: none; }
  .cw-timers.compact { max-width: 92px; height: 52px; margin-top: -10px; padding-block: 10px; box-sizing: border-box;
    overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; pointer-events: auto; }
  .cw-hint { position: fixed; width: 300px; max-width: 100vw; max-height: 100vh; overflow: auto; z-index: 26; display: flex; align-items: safe center; background: rgba(0, 0, 0, 0.85);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25); animation: cw-hint-in 0.5s; transition: opacity 0.25s; }
  .cw-counter { position: absolute; left: 34px; top: -2px; font: bold 15px/18px 'EVE Sans Neue', 'Segoe UI', sans-serif; color: var(--cw); pointer-events: none; }
  .cw-hint.details { width: 240px; }
  .cw-jump { width: 100%; padding: 10px 12px; color: rgba(255,255,255,0.92); font: 12px/16px 'EVE Sans Neue', 'Segoe UI', sans-serif; white-space: pre-line; }
  .cw-jump-time { margin-bottom: 4px; color: var(--cw); font-size: 20px; line-height: 24px; font-variant-numeric: tabular-nums; }
  .cw-next { color: var(--cw); margin-top: 8px; font-variant-numeric: tabular-nums; }
  .cw-hint.fading { opacity: 0; }
  @keyframes cw-hint-in { from { opacity: 0; } to { opacity: 1; } }
  .cw-hint-time { width: 58px; box-sizing: border-box; flex: none; padding-left: 8px; font: 20px 'EVE Sans Neue', 'Segoe UI', sans-serif; line-height: 25px; }
  .cw-hint-time.blinking { animation: cw-hint-blink 1s infinite; }
  @keyframes cw-hint-blink { 0% { opacity: 1; } 50% { opacity: 0; } 100% { opacity: 1; } }
  .cw-hint-text { width: 238px; box-sizing: border-box; padding: 4px 0 4px 4px; font: 12px/16px 'EVE Sans Neue', 'Segoe UI', sans-serif; color: rgba(255, 255, 255, 0.75); }
  .cw-timer.gone .cw-dial { transform: scale(0.8); transition: transform 0.4s; }
  .cw-timer.gone .cw-ptr { transform: translateY(9px); transition: transform 0.3s; }
  .cw-timer { width: 46px; height: 32px; flex: none; }
  .cw-timer.slide { animation: cw-slide 0.5s cubic-bezier(0.3333, 0, 0.6667, 1); }
  @keyframes cw-slide { from { transform: translateX(46px); } to { transform: none; } }
  .cw-dial { position: relative; width: 32px; height: 32px; pointer-events: auto; }
  .cw-gauge { position: absolute; inset: 0; }
  .cw-pointer { position: absolute; inset: 0; }
  .cw-clip { position: absolute; left: 9px; top: -10px; width: 15px; height: 13px; overflow: hidden; }
  .cw-ptr { position: absolute; left: 0; top: 0; width: 15px; height: 19px; background: var(--cw); -webkit-mask-size: 15px 19px; mask-size: 15px 19px; }
  .cw-icon { position: absolute; left: 8px; top: 8px; width: 16px; height: 16px; background: var(--cw); -webkit-mask-size: 16px 16px; mask-size: 16px 16px;
    animation: cw-in 0.75s cubic-bezier(0.34, 1.56, 0.64, 1); }
  @keyframes cw-in { from { transform: scale(0.8); } to { transform: scale(1); } }
  .cw-timer.active .cw-gauge, .cw-timer.active .cw-pointer { animation: cw-pulse 1s step-end infinite; }
  @keyframes cw-pulse { 0% { opacity: 1; } 1% { opacity: 0.75; } 51% { opacity: 1; } }
  .cw-timer.blink .cw-icon { animation: cw-blink 1s step-end 5; }
  @keyframes cw-blink { 0% { opacity: 1; } 1% { opacity: 0; } 51% { opacity: 1; } }
</style>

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
  import { flightTimers, type DisplayTimer } from "../play/flightTimers.ts";
  import { POCKET_DIALS } from "../play/pocketWarning.ts";
  import { protectionNoticed, type ProtectionTimers } from "../play/protectionTimers.ts";
  import { jumpInterval, nextActivation } from "../play/jumpTimers.ts";
  import { timerCounter, ENGAGEMENT_DURATION_MS } from "../play/engagementTimers.ts";
  import EngagementDetails from "./EngagementDetails.svelte";
  import BoosterDetails from "./BoosterDetails.svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "../play/window.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import LabelText from "./LabelText.svelte";
  import { placeGateHighlight, placeTimerHint } from "./buffHint.ts";
  import { resolvedName } from "../store/names.ts";
  import { GATE_LOCK_DURATION_MS } from "../app/gateLockFlow.ts";
  import { onMount, untrack } from "svelte";

  let { store, flow, effectSimNow, showPilot, pilotMenu, top = 12, left = 104, compact = false, onVisible }: {
    top?: number; left?: number; compact?: boolean; onVisible?: (visible: boolean) => void;
    effectSimNow?: () => number | undefined;
    store: ClientStore;
    flow: AppFlow;
    showPilot: (id: number) => void;
    pilotMenu: (event: MouseEvent, id: number) => void;
  } = $props();
  const { flight, fitting, words, names, station } = $derived(store);
  const jumpTimers = $derived(flow.jumpTimers);
  const pocket = $derived(flow.abyssalTimer);
  const boosters = $derived(flow.activeBoosters);
  const LABEL = "UI/Crimewatch/Timers/";
  const timerLabels = ["EmanationLockHighlight", "EngagementTooltipHintHeader", "JumpActivationTooltip", "JumpFatigueTooltip", "JumpFatigueNextActivation", "JumpFatigueNextActivationRange"];
  const gateLock = $derived(flow.gateLock);
  $effect(() => {
    const lock = $gateLock;
    if (!lock) return;
    untrack(() => flow.requestNames([{ kind: "evelocation", id: lock.gateID }, { kind: "evelocation", id: lock.systemID }]));
  });

  const gateHint = $derived.by(() => {
    const lock = $gateLock;
    if (!lock) return "";
    const gate = resolvedName($names.resolved, "evelocation", lock.gateID, String(lock.gateID));
    const system = resolvedName($names.resolved, "evelocation", lock.systemID, String(lock.systemID));
    const text = $words.templates[LABEL + "EmanationLockTimerTooltip"];
    return text ? formatTemplate(text, { system, gate }, { nameOf: () => "" })
      : `<b>Emanation Lock Timer</b>\nLeave ${system} through ${gate} until the timer expires.`;
  });

  let gateDial = $state<HTMLElement | null>(null);
  let highlight = $state(false);
  function trackGate(node: HTMLElement, kind: string) {
    if (kind !== "emanation") return;
    gateDial = node;
    return { destroy() { if (gateDial === node) gateDial = null; } };
  }
  $effect(() => {
    const pilot = $station.online?.characterID;
    if (!pilot || !gateDial || !$gateLock) return;
    const key = `companion-play:${pilot}:emanation_lock_first_highlight_shown`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch { /* The hint still works with browser storage disabled. */ }
    gateDial.scrollIntoView({ block: "nearest", inline: "nearest" });
    highlight = true;
    const until = setTimeout(() => { highlight = false; }, 10000);
    return () => { clearTimeout(until); highlight = false; };
  });
  onMount(() => {
    const tips = Object.values(LOOKS).flatMap(look => look.tipKey ? [look.tipKey] : []);
    flow.requestWords([...timerLabels, ...tips].map(k => LABEL + k));
    void flow.loadJumpTimers().catch(() => {});
    void flow.loadActiveBoosters().catch(() => {});
    return () => {
      if (hintTimer) clearTimeout(hintTimer);
      if (hintWatch) clearInterval(hintWatch);
      if (dismissHint) clearTimeout(dismissHint);
    };
  });


  function label(key: string, fallback: string, args: Record<string, string | number> = {}) {
    const text = $words.templates[LABEL + key];
    return text ? plainText(formatTemplate(text, args, { nameOf: () => "" })).trim() : fallback;
  }

  interface TimerLook { icon: string; rgb: string; maxMs: number; start: string; end: string; tipKey?: string; tip?: string }
  const RED = "221, 0, 0", YELLOW = "251, 179, 56";
  const LOOKS: Record<string, TimerLook> = {
    weapons: { icon: "Crimewatch_Locked", rgb: RED, maxMs: 60000, start: "crimewatch_weapons_timer_play", end: "crimewatch_weapons_timer_end_play", tipKey: "WeaponsTimerTooltip", tip: "<b>Weapons Timer</b>\n<b>Cause:</b> Aggression against another capsuleer or activation of some module groups\n<b>Consequence:</b> Unable to dock or use stargates or fitting services" },
    npc: { icon: "Crimewatch_Combat", rgb: YELLOW, maxMs: 300000, start: "crimewatch_log_off_timer_new_play", end: "crimewatch_log_off_timer_end_play", tipKey: "PveTimerTooltip", tip: "<b>Non-Capsuleer Log-Off Timer</b>\n<b>Cause:</b> Combat with a non-capsuleer\n<b>Consequence:</b> Ship will remain in space on log-off until timer expires" },
    pvp: { icon: "Crimewatch_Combat", rgb: RED, maxMs: 900000, start: "crimewatch_log_off_timer_new_play", end: "crimewatch_log_off_timer_end_play", tipKey: "PvpTimerTooltiip", tip: "<b>Capsuleer Log-Off Timer</b>\n<b>Cause:</b> Combat with another capsuleer\n<b>Consequence:</b> Ship will remain in space on log-off until timer expires" },
    suspect: { icon: "Crimewatch_SuspectCriminal", rgb: YELLOW, maxMs: 900000, start: "crimewatch_criminal_timer_play", end: "crimewatch_criminal_timer_end_play", tipKey: "SuspectTimerTooltip", tip: "<b>Suspect Timer</b>\n<b>Cause:</b> Committed a \"suspect\"-level offense\n<b>Consequence:</b> Capsuleers may freely engage" },
    criminal: { icon: "Crimewatch_SuspectCriminal", rgb: RED, maxMs: 900000, start: "crimewatch_criminal_timer_play", end: "crimewatch_criminal_timer_end_play", tipKey: "CriminalTimerTooltip", tip: "<b>Criminal Timer</b>\n<b>Cause:</b> Committed a \"criminal\"-level offense\n<b>Consequence:</b> Capsuleers may freely engage. CONCORD will engage in high-sec space" },
    // TimerType.JumpCloak / Invulnerable (CRIMEWATCH_TIMER_DATA, g281): cyan (0, 1, 1), no sounds, their maxTimeout the
    // duration the notice gives (SetExpiryTime maxDuration)
    jumpcloak: { icon: "jump_cloak", rgb: "0, 255, 255", maxMs: 30000, start: "", end: "", tipKey: "JumpCloakTooltip", tip: "<b>Jump Cloak Timer</b>\n<b>Cause:</b> Residual effects from your most recent gate jump.\n<b>Consequence:</b> Ship is cloaked and invulnerable. Effect dissipates immediately if ship moves." },
    invulnerable: { icon: "invulnerable", rgb: "0, 255, 255", maxMs: 30000, start: "", end: "", tipKey: "InvulTooltip", tip: "<b>Location Change Timer</b> \n<b>Cause:</b> A recent change in location.\n<b>Consequence:</b> Ship is invulnerable. Invulnerability period will end early if a target is locked, an offensive module is activated, or ship is moved." },
    engagement: { icon: "Crimewatch_LimitedEngagement", rgb: "0, 161, 145", maxMs: ENGAGEMENT_DURATION_MS, start: "crimewatch_engagement_timer_play", end: "crimewatch_engagement_timer_end_play" },
    booster: { icon: "booster", rgb: "255, 255, 255", maxMs: 1, start: "boostertimer_timerstart_play", end: "boostertimer_timerend_play" },
    jumpActivation: { icon: "Crimewatch_JumpActivation", rgb: "241, 90, 36", maxMs: 1, start: "", end: "jump_activation_timer_end_play" },
    jumpFatigue: { icon: "Crimewatch_JumpFatigue", rgb: "0, 255, 255", maxMs: 1, start: "", end: "jump_fatigue_timer_end_play" },
    disapproval: { icon: "Crimewatch_Disapproval", rgb: YELLOW, maxMs: 300000, start: "crimewatch_weapons_timer_play", end: "crimewatch_weapons_timer_end_play", tipKey: "DisapprovalTimerTooltip", tip: "<b>Retribution Timer</b>\n<b>Cause:</b> Committed a retribution-level offense.\n<b>Consequence:</b> Capsuleers may freely engage in Zarzakh. Pirate groups will engage in Zarzakh." },
    abyssal: { icon: "deadspace", rgb: RED, maxMs: POCKET_DIALS[11].maxMs, start: "", end: "", tipKey: "AbyssalContentExpiryTooltip", tip: "Abyssal Deadspace collapse" },
    abyssalPvp: { icon: "deadspace", rgb: "138, 43, 226", maxMs: POCKET_DIALS[14].maxMs, start: "", end: "", tipKey: "AbyssalContentExpiryTooltip", tip: "Abyssal Deadspace collapse" },
    voidSpace: { icon: "deadspace", rgb: RED, maxMs: POCKET_DIALS[16].maxMs, start: "", end: "", tipKey: "voidSpaceContentExpiryTooltip", tip: "Void Space collapse" },
    emanation: { icon: "res:/UI/Texture/eveicon/system_icons/link_16px.png", rgb: YELLOW, maxMs: GATE_LOCK_DURATION_MS, start: "", end: "", tipKey: "EmanationLockTimerTooltip" },
  };
  const keyOf = (t: DisplayTimer): string => (t.kind === "criminal" && t.word === "Suspect" ? "suspect" : t.kind);

  let now = $state(Date.now());
  $effect(() => { const t = setInterval(() => { now = Date.now(); }, 50); return () => clearInterval(t); });
  let protection = $state.raw<ProtectionTimers>({});
  // Reading existing timers during the immediate subscription must not resubscribe this effect.
  $effect(() => {
    const live = store.live;
    // every notice, the held ones too (their ends are absolute: a past one shows nothing, a later cancel still wins), so an
    // undock notice that came as the strip mounts is not lost
    const seen = new WeakSet<object>();
    protection = {};
    return untrack(() => live.subscribe((l) => {
      for (const n of l.notifications) {
        if (seen.has(n)) continue;
        seen.add(n);
        protection = protectionNoticed(protection, n);
      }
    }));
  });
  const { engagement, booster, views } = $derived(flightTimers({
    reading: $flight.crimewatch, boosters: $boosters, jumps: $jumpTimers, protection, pocket: $pocket, gateLock: $gateLock, shipID: $flight.status?.shipID,
  }, now, effectSimNow?.()));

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
      const end = v.endMs === null ? null : Math.round(v.endMs / 1000);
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
      if (k === "emanation") highlight = false;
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
    {@const mask = clientTexture(look.icon.startsWith("res:/") ? look.icon : `res:/UI/Texture/Crimewatch/${look.icon}.png`)}
    {@const ratio = gone ? 0 : shownRatio(k, v)}
    {#key slideIn.k === k ? slideIn.n : 0}
    <div class="cw-timer" data-timer={k} class:slide={slideIn.k === k && slideIn.n > 0} class:gone class:active={v.remainingMs === null} class:blink={v.remainingMs !== null && v.remainingMs < 5000} style={`--cw: rgb(${look.rgb})`}>
      <div class="cw-dial" role="timer" use:trackGate={k} aria-label={k === "jumpActivation" ? "Jump activation" : k === "jumpFatigue" ? "Jump fatigue" : v.word ?? k} onmouseenter={(e) => dialEnter(k, e.currentTarget)} onmouseleave={() => dialLeave(k)}>
        <svg class="cw-gauge" viewBox="0 0 32 32" width="32" height="32">
          <circle cx="16" cy="16" r={R} fill="none" stroke-width="2.5" stroke={`rgba(${look.rgb}, 0.2)`} />
          <circle cx="16" cy="16" r={R} fill="none" stroke-width="2.5" stroke={`rgb(${look.rgb})`}
            stroke-dasharray={`${ratio * C} ${C}`} transform="rotate(-90 16 16) scale(1 -1) translate(0 -32)" />
        </svg>
        <div class="cw-pointer" style={`transform: rotate(${-ratio * 360}deg)`}>
          <span class="cw-clip"><span class="cw-ptr" style={`-webkit-mask-image: url("${clientTexture("res:/UI/Texture/Crimewatch/Crimewatch_TimerPoint_WithShadow.png")}"); mask-image: url("${clientTexture("res:/UI/Texture/Crimewatch/Crimewatch_TimerPoint_WithShadow.png")}")`}></span></span>
        </div>
        <span class="cw-icon" style={`-webkit-mask-image: url("${mask}"); mask-image: url("${mask}")`}></span>
        {#if v.count && v.count > 1}<span class="cw-counter">{timerCounter(v.count)}</span>{/if}
      </div>
    </div>
    {/key}
  {/each}
</div>
{#if highlight && gateDial}
  <div class="cw-highlight" class:stacked={shown.at(-1)?.k !== "emanation"} role="status" use:placeGateHighlight={gateDial}>
    {label("EmanationLockHighlight", "Stargate Emanation Lock Applied")}
  </div>
{/if}
{#if hint}
  {@const look = LOOKS[hint.k]!}
  <div class="cw-hint" class:gate={hint.k === "emanation"} class:fading={hint.fading} class:details={hint.k === "engagement"} role="tooltip" use:placeTimerHint={hint.dial} style={`--cw: rgb(${look.rgb})`}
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
    {:else if hint.k === "emanation"}
      <div class="cw-hint-time">{jumpInterval((hintView?.remainingMs ?? 0) / 1000)}</div>
      <div class="cw-hint-text"><LabelText markup={gateHint} /></div>
    {:else}
      <div class="cw-hint-time" class:blinking={hintView !== null && hintView.remainingMs === null} style={`color: rgb(${look.rgb})`}>
        {hintView === null ? "00:00" : hintView.remainingMs === null ? mmss(look.maxMs) : mmss(hintView.remainingMs)}</div>
      <div class="cw-hint-text"><LabelText markup={(look.tipKey && $words.templates[LABEL + look.tipKey]) || look.tip || ""} /></div>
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
  .cw-hint.gate { width: 500px; }
  .cw-hint.gate .cw-hint-time { width: 85px; color: var(--cw); font-variant-numeric: tabular-nums; }
  .cw-hint.gate .cw-hint-text { width: 415px; padding-right: 4px; overflow-wrap: anywhere; }
  .cw-highlight { position: fixed; z-index: 25; pointer-events: none; box-sizing: border-box; max-width: 100vw;
    padding: 6px 10px; font: 13px/16px 'EVE Sans Neue', 'Segoe UI', sans-serif; background: rgba(6, 12, 18, .96);
    border: 1px solid rgba(251, 179, 56, .78); color: white; animation: gate-highlight 10s both; }
  .cw-highlight::before { content: ""; position: absolute; top: calc(50% - 6px); left: -7px;
    border-block: 6px solid transparent; border-right: 7px solid rgb(251, 179, 56); }
  .cw-highlight:global([data-side="below"])::before, .cw-highlight:global([data-side="above"])::before {
    left: calc(var(--tip) - 7px); border: 6px solid transparent; }
  .cw-highlight:global([data-side="below"])::before { top: -13px; border-bottom-color: rgb(251, 179, 56); }
  .cw-highlight:global([data-side="above"])::before { top: 100%; border-top-color: rgb(251, 179, 56); }
  @keyframes gate-highlight { 0%, 100% { opacity: 0; } 3%, 95% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .cw-highlight { animation: none; } }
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

<script lang="ts">
  import { notePanelClosed, panelDelay } from "../play/labelShortcutTooltip.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { miningScannerTier, miningScanInWarp } from "../bridge/miningScanResults.ts";
  import type { FlightMiningSurvey } from "../play/miningSurveyWave.ts";
  import { hudSetting, hudSettingNow } from "../store/hudSettings.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { onDestroy } from "svelte";
  import { placePointerPanel } from "../play/labelShortcutTooltip.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { portal } from "./portal.ts";
  import { shortcutOf } from "../play/shortcutKeys.ts";
  let { store, survey, legacyRoot, openResults, openLedger, disable, requestWords }: {
    store: ClientStore;
    legacyRoot?: HTMLElement;
    survey: FlightMiningSurvey;
    openResults: () => void;
    openLedger: () => void;
    disable: () => void;
    requestWords?: (labels: readonly string[]) => void;
  } = $props();
  // the client's words (MiningScannerButton.GetMenu and LoadTooltipPanel)
  const WORDS = ["Tooltips/Hud/MiningScan", "Tooltips/Hud/MiningScan_description", "UI/Mining/OreValue", "UI/Mining/LowValue", "UI/Mining/HighValue", "UI/Mining/OpenScanResultsWindow",
    "UI/Mining/OpenMiningLedger", "UI/Mining/DisableMiningOverlay", "UI/Mining/MiningScannerUpgradeRequired"];
  $effect(() => { requestWords?.(WORDS); });
  const words = $derived(store.words);
  const say = (label: string, own: string): string => {
    const t = $words.templates[label];
    return typeof t === "string" && t !== "" ? plainText(t) : own;
  };
  /** UI/Mining/MiningScannerUpgradeRequired with its module_name (typeSurveyScannerI 444's link): the text without its markup. */
  const upgradeNote = $derived.by(() => {
    const t = $words.templates["UI/Mining/MiningScannerUpgradeRequired"];
    return typeof t === "string" && t !== "" ? plainText(t.replace(/\{module_name\}/g, "Mining Survey Chipset")) : null;
  });
  // Keep the anchor live when changing the HUD edge or fitting in a new system.
  let tip = $state.raw<{ button: HTMLElement; shortcut: string } | null>(null);
  let tipEl = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const el = tipEl, button = tip?.button;
    if (!el || !button) return;
    const edge = $hudTop && !newHud ? "TOP_2" : "BOTTOM_2";
    const place = () => placePointerPanel(el, button.getBoundingClientRect(), edge);
    place();
    const seen = new ResizeObserver(place);
    seen.observe(el);
    return () => seen.disconnect();
  });
  let tipTimer: ReturnType<typeof setTimeout> | null = null;
  function tipOn(e: MouseEvent): void {
    // UtilityButton.OnMouseEnter: SOUND_BUTTON_HOVER
    if (!(e.currentTarget as HTMLButtonElement).disabled) void playUiEvent("ui_button_soft1_play");
    const el = e.currentTarget as HTMLElement;
    if (tipTimer) clearTimeout(tipTimer);
    // no GetTooltipDelay: the generic delay, the renew time while a panel shows or just closed
    tipTimer = setTimeout(() => {
      tipTimer = null;
      if (el.isConnected && el.matches(":hover")) tip = { button: el, shortcut: shortcutOf("CmdMiningScan") };
    }, panelDelay(tip !== null));
  }
  function tipOff(): void { if (tipTimer) clearTimeout(tipTimer); tipTimer = null; if (tip !== null) notePanelClosed(); tip = null; }
  const flight = $derived(store.flight);
  const fitting = $derived(store.fitting);
  const space = $derived(store.space);
  const mining = $derived(store.mining);
  const busy = $derived(survey.busy);
  /**
   * MiningScannerButton's scanPulse: OnScanEffectStarted FadeTo(0 -> PULSE_PEAK 0.2, PULSE_PERIOD_SEC 1.6, ANIM_REPEAT,
   * ANIM_WAVE) - each half a smoothstep; OnScanEffectCompleted FadeOut(PULSE_FADE_OUT_SEC 0.6) from wherever the wave is, on
   * FadeOut's default ANIM_SMOOTH (the page had dropped it to 0 at once).
   */
  function scanPulse(node: HTMLElement, on: boolean) {
    let wave: Animation | null = null;
    const set = (next: boolean) => {
      if (next) {
        if (wave) return;
        wave = node.animate([{ opacity: 0, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }, { opacity: newHud ? 0.2 : 0.9, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }, { opacity: 0 }], { duration: 1600, iterations: Infinity });
      } else if (wave) {
        const from = Number(getComputedStyle(node).opacity);
        wave.cancel();
        wave = null;
        node.animate([{ opacity: from }, { opacity: 0 }], { duration: 600, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" });
      }
    };
    set(on);
    return { update: set, destroy: () => wave?.cancel() };
  }
  const tier = $derived(miningScannerTier($flight.status?.shipID, $space.snapshot, $fitting));
  const active = $derived($mining.surveyAtMs !== null);
  const hudTop = hudSetting("shipuialigntop");
  const newHud = hudSettingNow("shipHudNew_preview");
  const glyph = $derived(`/client-res/ui/texture/eveicon/control_icons/mining_overlay_toggle_${tier === 2 ? "fleet_shared" : tier === 1 ? "local" : "default"}_${newHud ? 16 : 32}px.png`);

  // ShipUI owns the legacy control. It travels with the dial through dragging,
  // viewport changes and switching to the map. The preview keeps its own column.
  function attach(node: HTMLElement, parent: HTMLElement | undefined) {
    if (!newHud && parent) return portal(node, parent);
  }

  function run() {
    // UtilityButton.OnClick: SOUND_BUTTON_CLICK
    tipOff();
    void playUiEvent("ui_button_soft4_play");
    void survey.scan().catch(() => {});
  }

  /**
   * MiningScannerButton.GetMenu as a MenuData: Open Scan Results Window (eveicon.open_window), Open Mining Ledger
   * (eveicon.mining) and, with the overlay on, a separator and Disable (eveicon.close) - the client's context menu.
   */
  const optionsMenu = new ContextMenu();
  onDestroy(() => { tipOff(); optionsMenu.close(); });
  $effect(() => {
    if (tier === null || (!newHud && !legacyRoot)) {
      tipOff();
      optionsMenu.close();
    }
  });
  function showOptions(event: MouseEvent) {
    event.preventDefault();
    const icon = (n: string) => `res:/UI/Texture/eveicon/system_icons/${n}_16px.png`;
    optionsMenu.open(event.clientX, event.clientY, [
      { label: say("UI/Mining/OpenScanResultsWindow", "Open Scan Results Window"), icon: icon("open_window"), run: openResults },
      { label: say("UI/Mining/OpenMiningLedger", "Open Mining Ledger"), icon: icon("mining"), run: openLedger },
      ...(active || $busy ? [null, { label: say("UI/Mining/DisableMiningOverlay", "Disable Mining Survey Overlay"), icon: icon("close"), run: disable }] : []),
    ]);
  }
</script>

{#if tier !== null && (newHud || legacyRoot)}
  <div class={newHud ? "new-hud-mining" : "flight-mining-control"} class:busy={$busy} class:active
    use:attach={legacyRoot} class:hud-top={$hudTop} role="group" aria-label="Mining overlay controls">
    <button type="button" class="util mining-overlay-scan" class:legacy-button={!newHud}
      onclick={run} oncontextmenu={(e) => { tipOff(); showOptions(e); }}
      aria-label={tier > 0 ? "Detailed mining scan" : "Basic mining scan"} aria-pressed={active} aria-busy={$busy}
      onmouseenter={tipOn} onmouseleave={tipOff} disabled={newHud ? miningScanInWarp($space.snapshot) : $busy}>
      {#if !newHud && (active || $busy)}<span class="load"></span>{/if}
      <span class="pulse" use:scanPulse={$busy}></span><img src={glyph} alt="" width="16" height="16" />
    </button>
    {#if tip}
      <!-- MiningScannerButton.LoadTooltipPanel: the command's tooltip (CmdMiningScan, Tooltips/Hud/MiningScan, no
           shortcut by default), "Ore Value" over a 200 x 8 gradient (ULTRAMARINE_BLUE, AIR_TURQUOISE, SAND_YELLOW) with
           Low and High under it; below MiningScan.TIER_2 (the attribute under 1), the upgrade note in the secondary colour, 200 wide -->
      <div class="mining-tip" bind:this={tipEl}>
        <div class="mt-frame"></div>
        <div class="mt-body">
          <b>{say("Tooltips/Hud/MiningScan", "Mining Surveyor")}{#if tip.shortcut}<span class="mt-shortcut">{tip.shortcut}</span>{/if}</b>
          <span class="mt-desc">{say("Tooltips/Hud/MiningScan_description", "Survey nearby minable asteroids")}</span>
          <span class="mt-label">{say("UI/Mining/OreValue", "Ore Value")}</span>
          <span class="mt-bar"></span>
          <span class="mt-ends"><span>{say("UI/Mining/LowValue", "Low")}</span><span>{say("UI/Mining/HighValue", "High")}</span></span>
          {#if tier < 1 && upgradeNote}<span class="mt-note">{upgradeNote}</span>{/if}
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  /* MiningScanButtons aligns with the stance column plus 8 + 2 px padding. */
  .flight-mining-control { position: absolute; left: 676px; top: 82px; width: 36px; height: 36px; }
  :global(.ship-hud-root.with-compass) .flight-mining-control { margin-left: 16px; }
  .flight-mining-control .util { inset: 0; }
  .flight-mining-control .legacy-button .load { opacity: .6; }
  .flight-mining-control .legacy-button .pulse { background-size: 36px 36px; }
  .new-hud-mining.hud-top { bottom: auto; top: 82px; }
  .mt-shortcut { margin-left: 8px; padding: 0 4px; background: #ffffff24; font-weight: normal; }
  .mining-tip { position: fixed; z-index: 100000; pointer-events: none; padding: 16px; font: 14px var(--font); color: rgba(255, 255, 255, 0.75); }
  .mt-frame { position: absolute; inset: 0; opacity: 0.75; border-style: solid; border-width: 0; border-image-source: url(/client-res/ui/texture/classes/framewithpointer/background_04.png); border-image-slice: 19 fill; border-image-width: 19px; border-image-outset: 15px; }
  /* LoadGeneric2ColumnTemplate: cells 8 apart, EveLabelMedium / TextBody lines 18 high (the live client, gridcheck g232:
     title 16, description 42, Ore Value 94 after its padTop 8, gradient 120, Low / High 136) */
  .mt-body { position: relative; display: grid; gap: 8px; width: 200px; line-height: 18px; }
  .mt-body b { color: rgba(255, 255, 255, 0.75); white-space: nowrap; }
  .mt-label { padding-top: 8px; }
  .mt-desc { color: rgba(255, 255, 255, 0.5); }
  .mt-bar { height: 8px; background: linear-gradient(to right, #2e4ebe, #70f0e3, #ffb845); }
  .mt-ends { display: flex; justify-content: space-between; }
  .mt-note { padding-top: 8px; color: rgba(255, 255, 255, 0.5); }
  /* UtilityButtonBase: ring r 15 w 2 (white 0.2, FOCUS_BLUE on hover), disc r 14 (black 0.1, SMOKE_BLUE on hover),
     a 30 px underlay black 0.4; the glyph 0.5 at rest, 1 on hover; a press dips it 2 px. */
  .new-hud-mining { position: absolute; left: calc(50% - 591px + 300px + 25px - 16px); bottom: 82px; z-index: 4; }
  .new-hud-mining .util {
    position: relative; width: 32px; height: 32px; min-height: 0; padding: 0; border-radius: 50%; display: grid; place-items: center;
    background: radial-gradient(circle, rgba(0,0,0,0.1) 0 14px, transparent 14.5px), radial-gradient(circle, rgba(0,0,0,0.4) 0 15px, transparent 15.5px);
    box-shadow: inset 0 0 0 2px rgba(255,255,255,0.2);
  }
  /* UtilityButtonBase.SetVisualState: the disc (r 14) black 0.1, SMOKE_BLUE hovered or pressed; the ring (r 15, 2 wide) white
     0.2, FOCUS_BLUE active; the press ring (r 16, 4 wide, FOCUS_BLUE) while pressed; the underlay (30 px, black 0.4) always;
     a press dips PRESS_DIP_PX 2 */
  .new-hud-mining .util:hover:not(:disabled) { background: radial-gradient(circle, #305665 0 14px, transparent 14.5px), radial-gradient(circle, rgba(0,0,0,0.4) 0 15px, transparent 15.5px); box-shadow: inset 0 0 0 2px #58a7bf; }
  .new-hud-mining .util:active:not(:disabled) { transform: translateY(2px); background: radial-gradient(circle, #305665 0 14px, transparent 14.5px), radial-gradient(circle, rgba(0,0,0,0.4) 0 15px, transparent 15.5px); box-shadow: inset 0 0 0 2px #58a7bf, 0 0 0 2px #58a7bf; }
  .new-hud-mining .util:active:not(:disabled) img { opacity: 1; }
  .new-hud-mining .util img { opacity: .5; mix-blend-mode: plus-lighter; }
  .new-hud-mining .util:hover img { opacity: 1; }
  .new-hud-mining .pulse, .flight-mining-control .pulse { position: absolute; inset: 0; border-radius: 50%; background: url("/client-res/ui/texture/classes/shipui/utilbtnglow.png") center / 32px 32px; opacity: 0; mix-blend-mode: plus-lighter; }
</style>

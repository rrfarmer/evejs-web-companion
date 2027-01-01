<script lang="ts">
  // Store/flow adapter for the pure ScannerCenter view. What each order would
  // send, and why the client would not offer it now, come from the scanner as
  // the transport keeps it, by the client's own rules (bridge/scannerWrites.ts).
  // The flow reads the scanner again as an order is made, and makes the
  // client's call itself.
  import { centerOnShip, probeControls, resizeFormation } from "../scanner/probeControls.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { SCANNER_POINTERS } from "../play/legacyHudPointers.ts";
  import { probeScannerCompact } from "./scannerWindowSettings.ts";
  import { getContext, onMount } from "svelte";
  import ProbePaletteStatus from "./ProbePaletteStatus.svelte";
  import ProbeBonuses from "./ProbeBonuses.svelte";
  import { PINPOINT_FORMATION, SPREAD_FORMATION } from "../bridge/probeFormations.ts";
  import ScannerCenter from "./ScannerCenter.svelte";
  import ProbeScanResults from "./ProbeScanResults.svelte";
  import ProbeResultsSweep from "./ProbeResultsSweep.svelte";
  import ScannerProbes from "./ScannerProbes.svelte";
  import {
    ABYSSAL_SCAN_QUESTION,
    SCAN_IN_PROGRESS,
    SHIP_SCANS_ALONE,
    isAbyssalSystem,
    launchOf,
    recallOf,
    scanOf,
  } from "../bridge/scannerWrites.ts";
  import { ASKED_KEEPING_YES, DO_NOT_ASK_AGAIN_LABEL, suppressableKey } from "../bridge/dialogSuppression.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { nameKey } from "../store/names.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { ScannerActionBindings } from "../scanner/scannerCenter.ts";

  const psCompact = probeScannerCompact;
  let { store, flow, embedded = false }: { store: ClientStore; flow: AppFlow; embedded?: boolean } = $props();
  /**
   * On the play page the window as ProbeScannerWindow lays it out (400 x 400, caption UI/Inflight/Scanner/ProbeScanner;
   * probeScannerPalette.py): the results (their filter row and scroll, ProbeScanResults) over the bottom container 64
   * high on its segment underlay - the probe state row 24 high (the probe's icon 28, "X n" or NoLauncherFitted /
   * NoProbesLaunched / NoProbesInLauncher in warning orange, the recover and reconnect buttons at the right), then the
   * formation buttons 32 (pinpoint, spread, center on self), the size slider (1 to 8, its label the average range) and
   * the Analyze button 100 wide at the right. The companion's own center and probe table are not drawn there.
   */
  const retail = getContext("retailChrome") === true;

  // svelte-ignore state_referenced_locally
  const scanner = store.scanner;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;

  // The client's question before a scan in an Abyssal pocket (scanSvc.RequestScans_Check, 183 to 187):
  // prompt_player_fsd_dialog('ProbeScannerAbyssalSpaceWarning', buttons=YESNO, suppress=ID_YES). The dialog has no
  // title, so the box takes its type's (a warning: dialog_handler.py TITLE_BY_DIALOG_TYPE, 24 to 29, 107 to 109);
  // Yes is kept where the box is ticked and the install lets it (_persist_prompt_suppress_choice), and a kept Yes
  // asks nothing. No, and nothing is asked of the server. The page's own words stand while the install's are not
  // to hand.
  const QUESTION_WORDS = {
    title: "UI/Generic/Warning",
    yes: "UI/Common/Buttons/Yes",
    no: "UI/Common/Buttons/No",
  } as const;
  const OWN_QUESTION = ["Warning", "Probes launched here are likely to be lost to this pocket's environment. Scan anyway?"] as const;
  let abyssalQuestion = $state<{ readonly answer: (yes: boolean) => void } | null>(null);
  let dontAskAgain = $state(false);

  function word(label: string, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(template) : own;
  }

  /** The scan, asked first in an Abyssal pocket as the client asks. */
  async function analyze(): Promise<void> {
    const read = $scanner.operations.status === "ready" ? $scanner.operations.value : null;
    if (read !== null && isAbyssalSystem(read.solarSystemID) &&
        !(ASKED_KEEPING_YES.has(ABYSSAL_SCAN_QUESTION) && flow.dialogYesKept(ABYSSAL_SCAN_QUESTION))) {
      dontAskAgain = false;
      const yes = await new Promise<boolean>((resolve) => {
        abyssalQuestion = { answer: resolve };
      });
      if (!yes) return;
    }
    await flow.analyzeScannerSignatures();
  }

  const ops = $derived($scanner.operations.status === "ready" ? $scanner.operations.value : null);
  const controls = $derived(probeControls(ops));
  let busy = $state(false);
  let actionError = $state("");
  let preview = $state<number | null>(null);

  async function run(action: () => Promise<void>) {
    if (busy || abyssalQuestion !== null) return;
    busy = true;
    actionError = "";
    try {
      await action();
    } catch (error) {
      actionError = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
    }
  }

  function primary() {
    if (busy || abyssalQuestion !== null || controls.unavailable !== null) return;
    void playUiEvent("msg_newscan_probe_analyze_button_play");
    void run(controls.launch ? () => flow.launchScannerProbes() : analyze);
  }

  const analyzing = $derived(ops?.scanning === true);
  let finished = $state(false);
  $effect(() => {
    if (!retail) return;
    let active = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = flow.notificationCue.subscribe(cue => {
      if (cue === "msg_newscan_probe_analyze_play") {
        active = true;
        finished = false;
      } else if (cue === "msg_newscan_probe_analyze_stop" && active) {
        active = false;
        finished = true;
        clearTimeout(timeout);
        timeout = setTimeout(() => { finished = false; }, 900);
      }
    });
    return () => { unsubscribe(); clearTimeout(timeout); };
  });

  function center() {
    if (!ops || !controls.canCenter) return;
    const shipID = ops.shipID;
    const probes = ops.probes;
    void run(async () => {
      const ship = store.space.get().snapshot?.entities.find(entity => entity.isSelf && entity.itemID === shipID);
      if (!ship) throw new Error("Your ship's position is still loading.");
      const { x, y, z } = ship.position;
      const moves = centerOnShip(probes, [x, y, z]);
      if (moves.length) await flow.moveScannerProbes(moves);
    });
  }

  function resize(step: number) {
    preview = null;
    if (busy || !ops || !controls.canResize) return;
    const moves = resizeFormation(ops.probes, step);
    if (!moves.length) return;
    void run(async () => {
      await flow.moveScannerProbes(moves);
      void playUiEvent("msg_newscan_probe_scale_play");
    });
  }

  // ProbeScannerWindow.Confirm clicks the same Launch/Analyze button as the mouse.
  $effect(() => {
    if (!retail) return;
    const scale = (event: Event) => resize(controls.step + (event as CustomEvent<number>).detail);
    window.addEventListener("companion:probe-scan-confirm", primary);
    window.addEventListener("companion:probe-scale", scale);
    return () => {
      window.removeEventListener("companion:probe-scan-confirm", primary);
      window.removeEventListener("companion:probe-scale", scale);
    };
  });

  function answerAbyssal(yes: boolean): void {
    const waiting = abyssalQuestion;
    abyssalQuestion = null;
    if (waiting === null) return;
    // _persist_prompt_suppress_choice: Yes kept where the box was ticked.
    if (yes && dontAskAgain) flow.keepDialogYes(ABYSSAL_SCAN_QUESTION);
    waiting.answer(yes);
  }

  const typeNames = $derived.by(() => {
    const catalog: Record<number, string> = {};
    if ($scanner.scan.status === "ready") {
      for (const site of [
        ...$scanner.scan.value.anomalies,
        ...$scanner.scan.value.signatures,
        ...$scanner.scan.value.staticSites,
        ...$scanner.scan.value.structures,
      ]) {
        for (const value of [site.fields.typeID, site.fields.entryObjectTypeID]) {
          if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
            continue;
          }
          const name = $names.resolved[nameKey("type", value)];
          if (typeof name === "string" && name.trim() !== "") {
            catalog[value] = name;
          }
        }
      }
    }
    if ($scanner.operations.status === "ready") {
      const typeIDs = [
        $scanner.operations.value.launcher?.typeID,
        ...$scanner.operations.value.probes.map((probe) => probe.typeID),
      ];
      for (const value of typeIDs) {
        if (typeof value !== "number" || value <= 0) continue;
        const name = $names.resolved[nameKey("type", value)];
        if (typeof name === "string" && name.trim() !== "") catalog[value] = name;
      }
    }
    return catalog;
  });

  // The sites' names by their name message, read as the site-warp blocks read them (flow.scannerSiteNames): the
  // client's words, else the server's own site packs. Asked again whenever the scan is read again; the ask waits for
  // a name another caller is already reading, so none is left out for that.
  let dungeonNames = $state<Record<number, string>>({});
  $effect(() => {
    const scan = $scanner.scan;
    if (scan.status !== "ready") return;
    const ids: number[] = [];
    for (const site of [...scan.value.anomalies, ...scan.value.staticSites]) {
      const value = site.fields.dungeonNameID;
      if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) ids.push(value);
    }
    if (ids.length === 0) return;
    let current = true;
    void flow.scannerSiteNames(ids).then((read) => {
      if (!current) return;
      const catalog: Record<number, string> = {};
      for (const [id, name] of read) {
        if (name !== null) catalog[id] = name;
      }
      dungeonNames = catalog;
    });
    return () => {
      current = false;
    };
  });

  const actions = $derived.by((): ScannerActionBindings => {
    const operations = $scanner.operations;
    if (operations.status !== "ready" || !operations.value.inSpace) {
      return {};
    }
    // What each order would send, or why the client would not offer it now (bridge/scannerWrites.ts). The flow
    // reads the scanner again as an order is made, and goes by that.
    const read = operations.value;
    const launch = launchOf(read);
    const scan = scanOf(read);
    const recall = recallOf(read);
    const launcher = read.launcher;
    return {
      launch: {
        moduleID: "refusal" in launch ? 0 : launch.moduleID,
        count: "refusal" in launch ? 0 : launch.count,
        launcherName: launcher === null || launcher.typeID === null
          ? null
          : typeNames[launcher.typeID] ?? null,
        blocked: "refusal" in launch ? launch.refusal : undefined,
        run: () => flow.launchScannerProbes(),
      },
      recover: {
        probeIDs: "refusal" in recall ? [] : recall.probeIDs,
        blocked: "refusal" in recall ? recall.refusal : undefined,
        run: () => flow.recoverScannerProbes(),
      },
      analyze: {
        probeMap: "refusal" in scan || scan.probes === null ? {} : scan.probes,
        shipAlone: !("refusal" in scan) && scan.probes === null ? SHIP_SCANS_ALONE : undefined,
        blocked: "refusal" in scan ? scan.refusal : undefined,
        run: () => analyze(),
      },
      reconnect: {
        blocked: read.scanning === true ? SCAN_IN_PROGRESS : undefined,
        run: () => flow.reconnectScannerProbes(),
      },
    };
  });

  onMount(() => {
    // Session-loss handling lives in the flow; suppress only the otherwise
    // unhandled onMount promise after it has taken the character offline.
    void flow.loadScanner().catch(() => undefined);
    flow.requestWords([
      ...Object.values(QUESTION_WORDS),
      DO_NOT_ASK_AGAIN_LABEL,
      `dialog:${ABYSSAL_SCAN_QUESTION}/title`,
      `dialog:${ABYSSAL_SCAN_QUESTION}/body`,
      suppressableKey(ABYSSAL_SCAN_QUESTION),
      ...(retail ? ["UI/Inflight/Scanner/Analyzing", "UI/Inflight/Scanner/NoLauncherFitted", "UI/Inflight/Scanner/NoProbesLaunched", "UI/Inflight/Scanner/NoProbesInLauncher",
        "UI/Inflight/Scanner/ReconnectActiveProbes", "UI/Inflight/Scanner/RecoverActiveProbes", "UI/Inflight/Scanner/LaunchPinpointFormation",
        "UI/Inflight/Scanner/LaunchSpreadFormation", "UI/Inflight/Scanner/CenterOnSelf", "UI/Inflight/Scanner/ProbeSize", "UI/Inflight/Scanner/Launch", "UI/Inflight/Scanner/Analyze", "UI/Inflight/Scanner/ScanResults", "UI/Inflight/Scanner/NoScanResults"] : []),
    ]);
  });
</script>

{#if !retail}
<ScannerCenter
  scan={$scanner.scan}
  names={{ typeNames, dungeonNames }}
  {actions}
  onRefresh={() => flow.loadScanner()}
/>
{/if}
{#if abyssalQuestion !== null}
  <!-- The client's warning before a scan in an Abyssal pocket: its title (the warning's own), body, the box that keeps
       Yes where the install lets it, Yes and No. -->
  {@const title = word(`dialog:${ABYSSAL_SCAN_QUESTION}/title`, word(QUESTION_WORDS.title, OWN_QUESTION[0]))}
  <div class="scan-question" role="alertdialog" aria-label={title}>
    <strong>{title}</strong>
    <p>{word(`dialog:${ABYSSAL_SCAN_QUESTION}/body`, OWN_QUESTION[1])}</p>
    {#if $words.templates[suppressableKey(ABYSSAL_SCAN_QUESTION)] === "1"}
      <label><input type="checkbox" bind:checked={dontAskAgain} /> {word(DO_NOT_ASK_AGAIN_LABEL, "Skip this question from now on")}</label>
    {/if}
    <p class="controls">
      <button type="button" onclick={() => answerAbyssal(true)}>{word(QUESTION_WORDS.yes, "Yes")}</button>
      <button type="button" class="minor" onclick={() => answerAbyssal(false)}>{word(QUESTION_WORDS.no, "No")}</button>
    </p>
  </div>
{/if}
{#if retail}
  <div class="ps-window" data-ui-pointer={SCANNER_POINTERS.probe} class:compact={$psCompact && !embedded}>
    <ProbeResultsSweep {flow} system={$scanner.solarSystemID}>
      {#snippet children(highlights)}
        {#if actionError}<div role="alert" class="ps-error">{actionError}</div>{/if}
        {#if $scanner.probeResults === null}
          <!-- Before a scan: the filter row's caption (ScanResults) and the scroll's hint (NoScanResults) -->
          <div class="ps-filter">{word("UI/Inflight/Scanner/ScanResults", "Scan Results")}</div>
          <p class="ps-none">{word("UI/Inflight/Scanner/NoScanResults", "No scan results")}</p>
        {/if}
        <ProbeScanResults {store} {flow} {highlights} />
      {/snippet}
    </ProbeResultsSweep>
    <div class="ps-bottom">
      <div class="ps-state">
        <ProbePaletteStatus {ops} {flow} {store} {typeNames} override={() => void run(() => flow.setProbeLifetime())} />
        <span class="ps-gap"></span>
        {#if ops?.probes.length && ops.performance}
          <ProbeBonuses performance={ops.performance} {flow} {store} />
        {/if}
        {#if ops?.launcher?.online && !ops.probes.length}
          <button type="button" class="ps-icon" title={word("UI/Inflight/Scanner/ReconnectActiveProbes", "Reconnect to lost probes")}
            disabled={busy || !actions.reconnect || actions.reconnect.blocked !== undefined} onclick={() => void run(() => flow.reconnectScannerProbes())}><img alt="" src="/client-res/ui/texture/classes/probescanner/16/reconnectprobesicon.png" /></button>
        {/if}
        <button type="button" class="ps-icon" title={word("UI/Inflight/Scanner/RecoverActiveProbes", "Recover active probes")}
          disabled={busy || actions.recover?.blocked !== undefined || !actions.recover?.probeIDs.length} onclick={() => void run(() => flow.recoverScannerProbes())}><img alt="" src="/client-res/ui/texture/classes/probescanner/16/recoverprobesicon.png" /></button>
      </div>
      <div class="ps-footer">
        <button type="button" class="ps-form" title={word("UI/Inflight/Scanner/LaunchPinpointFormation", "Launch pinpoint formation")} disabled={busy || !controls.canForm}
          onclick={() => void run(() => flow.launchProbeFormation(PINPOINT_FORMATION))}><img alt="" src="/client-res/ui/texture/classes/probescanner/32/pinpointformation.png" /></button>
        <button type="button" class="ps-form" title={word("UI/Inflight/Scanner/LaunchSpreadFormation", "Launch spread formation")} disabled={busy || !controls.canForm}
          onclick={() => void run(() => flow.launchProbeFormation(SPREAD_FORMATION))}><img alt="" src="/client-res/ui/texture/classes/probescanner/32/spreadformation.png" /></button>
        <button type="button" class="ps-form" title={word("UI/Inflight/Scanner/CenterOnSelf", "Center on self")} disabled={busy || !controls.canCenter} onclick={center}>
          <img alt="" src="/client-res/ui/texture/classes/probescanner/32/centerprobes.png" /></button>
        <label class="ps-slider" title={word("UI/Inflight/Scanner/ProbeSize", "Probe size")}>
          <span>{preview === null ? controls.label : `Step ${preview}`}</span>
          <input type="range" min="1" max="8" step="1" value={preview ?? (controls.step || 1)}
            aria-label={word("UI/Inflight/Scanner/ProbeSize", "Probe size")} aria-valuetext={preview === null ? controls.label : String(preview)}
            disabled={busy || !controls.canResize}
            oninput={(event) => { preview = event.currentTarget.valueAsNumber; }}
            onchange={(event) => resize(event.currentTarget.valueAsNumber)}
            onpointercancel={() => { preview = null; }} />
        </label>
        <button type="button" class="ps-analyze" class:analyzing class:finished data-own-sound
          data-ui-pointer={SCANNER_POINTERS.primary} disabled={busy || controls.unavailable !== null}
          aria-busy={analyzing} title={analyzing ? word("UI/Inflight/Scanner/Analyzing", "Analyzing") : controls.unavailable ?? ""}
          onclick={primary}><span>{controls.launch ? word("UI/Inflight/Scanner/Launch", "Launch") : word("UI/Inflight/Scanner/Analyze", "Analyze")}</span></button>
      </div>
    </div>
  </div>
{:else}
<ScannerProbes {store} {flow} />
<ProbeScanResults {store} {flow} />
{/if}

<style>
  .ps-analyze { position: relative; overflow: hidden; }
  .ps-analyze span { position: relative; }
  .ps-analyze.analyzing::before, .ps-analyze.finished::before {
    content: ""; position: absolute; inset: 0; opacity: 0.45;
    background: url("/client-res/ui/texture/classes/industry/centerbar/arrows.png") left center / 375px 100% repeat-x;
    mask-image: linear-gradient(90deg, #000, transparent 40%, transparent 60%, #000);
  }
  .ps-analyze.analyzing::before { animation: scanning-arrows 4s linear infinite; }
  .ps-analyze.finished::before { animation: scan-complete 300ms linear 3; }
  @keyframes scanning-arrows { to { background-position-x: 375px; } }
  @keyframes scan-complete { 50% { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) {
    .ps-analyze.analyzing::before, .ps-analyze.finished::before { animation: none; }
  }
  .scan-question {
    border: 1px solid currentColor;
    padding: 0.5rem;
    margin: 0.5rem 0;
  }
  /* compact (ConstructFilterCont into the header's extra_content): no Scan Results label, the filter row in the
     header to the left of its buttons (absolute to the window: the body and the panes static) */
  :global(.win:has(.ps-window.compact) > .win-body) { position: static; }
  .ps-window.compact :global(.probe-results) { position: static; }
  .ps-window.compact :global(.ps-caption) { display: none; }
  /* and the map button at the header's left (TOLEFT when compact) */
  .ps-window.compact :global(.ps-map) { position: absolute; top: 3px; left: 8px; z-index: 2; }
  .ps-window.compact :global(.ignored-box) { position: absolute; top: 2px; right: 96px; margin: 0; z-index: 2; display: flex; gap: 4px; }
</style>

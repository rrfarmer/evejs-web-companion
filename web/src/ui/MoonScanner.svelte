<script lang="ts">
  import { getContext, onDestroy, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import type { MoonScan } from "../app/moonSurvey.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { SHORT_INTERVAL_WORD_LABELS, shortWrittenInterval } from "../bridge/timeInterval.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { clientTexture } from "../play/window.ts";
  import { cancelGenericHint } from "../play/labelShortcutTooltip.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { showMarketDetails, dragMarketType } from "./marketDetails.ts";
  import { EXPORT_HEADINGS, probeProgress, productColor, sortedProbes, surveyExport, surveyHeader,
    SURVEY_LAUNCHER_I, SURVEY_PROBES, type ProbeOrder } from "./moonScanner.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { flow, store, onClose }: { flow: AppFlow; store: ClientStore; onClose?: () => void } = $props();
  const now = getContext<(() => number | null) | undefined>("flightSimNow");
  const survey = $derived(flow.moonSurvey);
  const probes = $derived(survey.probes);
  const scans = $derived(survey.scans);
  const fit = $derived(store.fitting);
  const words = $derived(store.words);
  const names = $derived(store.names);
  const header = $derived(surveyHeader($fit.slots, $probes));
  const scanner = "UI/Inflight/Scanner/";
  const copyLabel = "UI/Fitting/FittingWindow/FittingManagement/ExportToClipboard";
  const marketLabel = "UI/Inventory/ItemActions/ViewTypesMarketDetails";
  const infoLabel = "UI/Commands/ShowInfo";
  const columns = [
    ["number", "Probe", "Probe"], ["expiryMs", "ProbeTimeLeftHeader", "Time Left"],
    ["destination", "ProbeDestination", "Destination"],
  ] as const;
  $effect(() => {
    flow.requestWords([
      ...SHORT_INTERVAL_WORD_LABELS, ...EXPORT_HEADINGS.map(([key]) => key), copyLabel, infoLabel, marketLabel,
      "UI/Common/Delete", "UI/Generic/Close", "UI/Common/Quantity",
      ...["NoLauncherFitted", "NoProbesLaunched", "NoProbesInLauncher", "NumSurveyProbesInSpace", "MoonScanHint",
        "ProbeLabel", "ProbeDestinationUnknown", "NoScanResult", "NoProbesInSpace", ...columns.map(([, key]) => key)]
        .map(key => scanner + key),
    ]);
  });
  function word(key: string, fallback: string, args: Record<string, number | string> = {}) {
    const template = $words.templates[key];
    return template ? plainText(formatTemplate(template, args, { nameOf: () => "" })) : fallback;
  }
  const label = (key: string, fallback: string, args?: Record<string, number | string>) => word(scanner + key, fallback, args);
  const typeName = (id: number) => resolvedName($names.resolved, "type", id, "");
  const moonName = (id: number) => resolvedName($names.resolved, "evelocation", id, "");
  const showMoon = (itemID: number) => showInfo({ kind: "spaceObject", typeID: 14, itemID });
  const showType = (typeID: number) => showInfo({ kind: "type", typeID });
  const headerText = $derived(header.hint ? label(header.hint, {
    NoLauncherFitted: "No launcher fitted", NoProbesInLauncher: "No probes in launcher", NoProbesLaunched: "No probes launched.",
  }[header.hint]) : "X " + $probes.length);
  const help = $derived(label("MoonScanHint", "Point your ship at a nearby moon and activate a loaded survey probe launcher. Keep flying in this system while it scans."));
  const probeHint = $derived(header.active
    ? label("NumSurveyProbesInSpace", $probes.length + " survey probes in space", { numProbes: $probes.length })
    : [typeName(SURVEY_LAUNCHER_I), ...SURVEY_PROBES.map(typeName).sort()].filter(Boolean).join("\n"));

  let showHelp = $state(false);
  $effect(() => survey.openRequests.subscribe(() => { showHelp = false; }));
  let tick = $state<number | null>(null);
  $effect(() => {
    if (!$probes.length) return;
    const read = () => { tick = now?.() ?? null; };
    read();
    const timer = setInterval(read, 500);
    return () => clearInterval(timer);
  });
  function timeLeft(ms: number | null) {
    if (ms === null) return "—";
    const seconds = Math.floor(ms / 1000);
    return shortWrittenInterval(BigInt(Math.floor(ms)) * 10000n, $words.templates, "day", "second")
      ?? Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s";
  }
  let sort = $state<ProbeOrder>("number");
  let descending = $state(false);
  function order(key: ProbeOrder) {
    descending = sort === key && !descending;
    sort = key;
  }
  const rows = $derived(sortedProbes($probes, sort, descending, moonName));
  const items = $derived([...new Set($scans.flatMap(row => row.products.map(p => p.typeID)))]);
  $effect(() => {
    const types = new Set([SURVEY_LAUNCHER_I, ...SURVEY_PROBES, header.typeID, ...$probes.map(row => row.typeID), ...items]);
    const moons = new Set([...$scans.map(s => s.moonID), ...$probes.flatMap(p => p.destination ? [p.destination] : [])]);
    flow.requestNames([...Array.from(types, id => ({ kind: "type" as const, id })),
      ...Array.from(moons, id => ({ kind: "evelocation" as const, id }))]);
  });

  let parents = $state.raw(new Map<number, number>());
  let oreGroups = $state.raw(new Map<number, number | null>());
  let retry = $state(0);
  let copyStatus = $state("");
  let metadataMissing = $state(false);
  $effect(() => {
    const owner = flow;
    const typeIDs = items;
    const scansNow = $scans;
    const systems = [...new Set(scansNow.filter(s => s.products.length).map(s => s.solarSystemID))];
    retry;
    copyStatus = "";
    metadataMissing = false;
    let active = true;
    if (typeIDs.length) void owner.typeFacts(typeIDs).then(facts => {
      if (active && facts) oreGroups = new Map(typeIDs.map(id => [id, facts.get(id)?.groupID ?? null]));
    }).catch(() => {});
    const missing = untrack(() => systems.filter(system =>
      scansNow.some(row => row.solarSystemID === system && row.products.length && !parents.has(row.moonID))));
    if (missing.length) void Promise.all(missing.map(id => owner.mapSystemObjects(id).catch(() => null))).then(reads => {
      if (!active) return;
      const found = new Map(parents);
      for (const read of reads) for (const object of read?.objects ?? []) {
        if (object.groupID === 8 && object.orbitID) found.set(object.itemID, object.orbitID);
      }
      parents = found;
      metadataMissing = scansNow.some(s => s.products.length && !found.has(s.moonID));
    });
    return () => { active = false; };
  });
  const clipboard = $derived(surveyExport($scans, parents, moonName, typeName, word));
  async function copy() {
    if (clipboard === null) { retry++; return; }
    try {
      await navigator.clipboard.writeText(clipboard);
      copyStatus = "Copied";
    } catch { copyStatus = "Clipboard unavailable"; }
  }

  let collapsed = $state.raw(new Set<number>());
  function toggle(id: number) {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id); else next.add(id);
    collapsed = next;
    void playUiEvent(next.has(id) ? "ui_collapse_play" : "ui_expand_play");
  }
  async function remove(row: MoonScan) {
    if (await flow.askClientDialog("DeleteScanResult", "Delete this scan result?", true) && survey.scans.get().includes(row)) {
      survey.clear(row.moonID);
      collapsed = new Set([...collapsed].filter(id => id !== row.moonID));
    }
  }
  const menu = new ContextMenu();
  onDestroy(() => menu.close());
  function typeMenu(event: MouseEvent, typeID: number) {
    event.preventDefault();
    event.stopPropagation();
    menu.open(event.clientX, event.clientY, [
      { label: word(infoLabel, "Show Info"), info: true, run: () => showType(typeID) },
      { label: word(marketLabel, "View Market Details"), run: () => showMarketDetails(typeID) },
    ]);
  }
  function moonMenu(event: MouseEvent, row: MoonScan) {
    event.preventDefault();
    event.stopPropagation();
    const tail: ContextEntry[] = [{ label: word("UI/Common/Delete", "Delete"), run: () => void remove(row) }];
    if (store.space.get().snapshot?.entities.some(item => item.itemID === row.moonID)) {
      dispatchEvent(new CustomEvent("companion:open-space-menu", {
        detail: { itemID: row.moonID, x: event.clientX, y: event.clientY, tail },
      }));
    } else {
      menu.open(event.clientX, event.clientY, [
        { label: word(infoLabel, "Show Info"), info: true, run: () => showMoon(row.moonID) }, null, ...tail,
      ]);
    }
  }

  const dividerKey = "companion.ui.moonminingDivider";
  const limit = (n: number) => Math.min(70, Math.max(15, n));
  function splitSize() {
    try { const n = Number(localStorage.getItem(dividerKey)); if (n > 0 && Number.isFinite(n)) return limit(n); } catch { /* page only */ }
    return 45;
  }
  let split = $state(splitSize());
  function saveSplit() {
    try { localStorage.setItem(dividerKey, String(split)); } catch { /* page only */ }
  }
  function resize(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bounds = event.currentTarget.parentElement!.getBoundingClientRect();
    split = limit(Math.round((event.clientY - bounds.top) / bounds.height * 100));
  }
  function moveDivider(event: KeyboardEvent) {
    const keys: Record<string, number> = { ArrowUp: split - 5, ArrowDown: split + 5, Home: 15, End: 70 };
    if (keys[event.key] === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    split = limit(keys[event.key]!);
    saveSplit();
  }
</script>

<section class="moon-survey" data-moon-survey>
  <header>
    <button class="probe-icon" class:idle={!header.active} class:warning={!!header.hint} type="button" title={probeHint}
      onclick={() => showType(header.typeID)} oncontextmenu={event => typeMenu(event, header.typeID)}>
      <TypeIcon typeID={header.typeID} name={typeName(header.typeID)} size="md" />
      <img src={clientTexture("res:/UI/Texture/classes/ProbeScanner/probeFrame.png")} alt="" />
    </button>
    <span class:warning={!!header.hint}>{headerText}</span>
    <button type="button" class="help" title={showHelp ? "" : help} aria-label="About moon surveys" aria-expanded={showHelp}
      onclick={() => { cancelGenericHint(); showHelp = !showHelp; }}>
      <img src={clientTexture("res:/UI/Texture/Icons/generic/more_info_16.png")} alt="" />
    </button>
  </header>
  {#if showHelp}
    <aside>
      <p>{help}</p>
      {#each [SURVEY_LAUNCHER_I, ...SURVEY_PROBES] as id}
        <button type="button" class="link" onclick={() => showType(id)} oncontextmenu={e => typeMenu(e, id)}>
          {typeName(id)}
        </button>
      {/each}
    </aside>
  {/if}
  <div class="lists" hidden={showHelp} style:grid-template-rows={split + "% 7px minmax(0, 1fr)"}>
    <div class="list" data-probes>
      <div class="probe-grid headings">
        {#each columns as [key, caption, own]}
          <button type="button" class:sorted={sort === key} onclick={() => order(key)}>
            {label(caption, own)}{sort === key ? descending ? " ▾" : " ▴" : ""}
          </button>
        {/each}
      </div>
      {#each rows as probe (probe.probeID)}
        {@const progress = probeProgress(probe, tick)}
        {@const destination = probe.destination}
        <div class="probe-grid probe" data-probe={probe.number}>
          <button type="button" class="probe-name" aria-label={word(infoLabel, "Show Info") + " · " + typeName(probe.typeID)} title={typeName(probe.typeID)} onclick={() => showType(probe.typeID)}
            oncontextmenu={event => typeMenu(event, probe.typeID)} draggable="true" ondragstart={event => dragMarketType(event, probe.typeID)}>
            <span class="info">i</span>
            <TypeIcon typeID={probe.typeID} name={typeName(probe.typeID)} />
            <span>{label("ProbeLabel", "Probe " + probe.number, { probeIndex: probe.number })}</span>
          </button>
          <div class="gauge" role="progressbar" aria-label={label("ProbeTimeLeftHeader", "Time Left")}
            aria-valuenow={progress.percent} aria-valuetext={timeLeft(progress.left)}>
            <i style:width={progress.percent + "%"}></i><span>{timeLeft(progress.left)}</span>
          </div>
          {#if destination}
            <button type="button" class="destination link" title={moonName(destination)}
              onclick={() => showMoon(destination)}>{moonName(destination) || "…"}</button>
          {:else}
            <span class="destination">{label("ProbeDestinationUnknown", "Unknown")}</span>
          {/if}
        </div>
      {:else}
        <p class="scan-empty">{label("NoProbesInSpace", "No probes in space")}</p>
      {/each}
    </div>
    <button type="button" class="divider" title="Resize probes and results" aria-label="Resize probes and results"
      onpointerdown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
      onpointermove={resize} onlostpointercapture={saveSplit} onkeydown={moveDivider}
      ondblclick={() => { split = 45; saveSplit(); }}></button>
    <div class="list" data-results>
      <div class="product-grid headings"><span>{label("MoonProduct", "Moon Product")}</span><span>{word("UI/Common/Quantity", "Quantity")}</span></div>
      {#each $scans as result (result)}
        {@const name = moonName(result.moonID) || result.name || "…"}
        <div class="group" data-moon={result.moonID}>
          <button type="button" class="expand" aria-expanded={!collapsed.has(result.moonID)} onclick={() => toggle(result.moonID)}
            oncontextmenu={event => moonMenu(event, result)} title={name}>
            <span>{collapsed.has(result.moonID) ? "▸" : "▾"}</span>
            <span class="name">{name}</span> <span>({result.products.length})</span>
          </button>
          <button class="action" type="button" title={word(infoLabel, "Show Info")} aria-label={"Show info for " + name}
            onclick={() => showMoon(result.moonID)}><span class="info">i</span></button>
          <button class="action delete" type="button" title={word("UI/Common/Delete", "Delete")} aria-label={"Delete scan of " + name}
            onclick={() => void remove(result)}>×</button>
        </div>
        {#if !collapsed.has(result.moonID)}
          {#each result.products as product (product.typeID)}
            {@const value = Math.round(product.fraction * 100) / 100}
            <button class="product-grid product" type="button" draggable="true" data-ore={product.typeID}
              onclick={() => showType(product.typeID)} oncontextmenu={event => typeMenu(event, product.typeID)}
              ondragstart={event => dragMarketType(event, product.typeID)}>
              <span class="ore">
                <span class="info">i</span>
                <TypeIcon typeID={product.typeID} name={typeName(product.typeID)} size="md" />
                <span class="name">{typeName(product.typeID) || "…"}</span>
              </span>
              <span class="gauge" class:full={value >= 1}>
                <i style:width={value * 100 + "%"} style:background={productColor(oreGroups.get(product.typeID))}></i>
                <span>{value === 1 ? "1.0" : value}</span>
              </span>
            </button>
          {:else}
            <p class="barren">No materials detected</p>
          {/each}
        {/if}
      {:else}
        <p class="scan-empty">{label("NoScanResult", "No Scan Result")}</p>
      {/each}
    </div>
  </div>
  <footer>
    <span role="status">{metadataMissing ? "Map unavailable" : copyStatus}</span>
    <button type="button" onclick={() => onClose?.()}>{word("UI/Generic/Close", "Close")}</button>
    <button type="button" disabled={!metadataMissing && clipboard === null} data-copy-survey
      onclick={() => void copy()}>{metadataMissing ? "Retry map" : word(copyLabel, "Copy to Clipboard")}</button>
  </footer>
</section>
<style>
  .moon-survey {
    height: 100%; min-height: 0; display: flex; flex-direction: column; color: #e9eff2;
    font-size: 13px; line-height: 1.25; container-type: inline-size;
  }
  header, footer, .group, .ore, .probe-name { display: flex; align-items: center; }
  header { height: 32px; flex: none; gap: 8px; padding: 0 4px; background: #93b5c117; }
  .moon-survey :is(header,aside,.lists) button {
    padding: 0; margin: 0; border: 0; background: none; font: inherit; color: inherit; text-align: left;
    min-width: 0; min-height: 0; border-radius: 0; box-shadow: none;
  }
  .moon-survey button:focus-visible { outline: 1px solid #a2e7fe; outline-offset: -1px; }
  .moon-survey :is(header,aside,.lists) button:hover, .probe:hover { background-color: #b4e5ff19; }
  .probe-icon { position: relative; height: 32px; width: 32px; }
  .probe-icon.idle :global(.type-icon) { opacity: .34; }
  .probe-icon img { position: absolute; inset: 0; width: 32px; height: 32px; }
  .probe-icon :global(.type-icon), .ore :global(.type-icon) { width: 32px; height: 32px; }
  .probe-icon.warning img { filter: sepia(1) saturate(3) hue-rotate(344deg); }
  .warning { color: #f8a953; }
  .moon-survey header button.help { margin-left: auto; display: grid; place-items: center; width: 24px; height: 28px; }
  .help img { width: 16px; height: 16px; }
  aside { flex: 1; min-height: 0; overflow: auto; padding: 10px; background: #05090959; }
  aside p { white-space: pre-line; margin: 0 0 8px; }
  .moon-survey aside button.link { margin: 0 10px 4px 0; }
  .lists[hidden] { display: none; }
  .lists { display: grid; min-height: 0; flex: 1; margin-top: 4px; }
  .list { min-height: 0; overflow: auto; border: 1px solid #98b8bf27; background: #05090959; }
  .moon-survey .probe-grid { display: grid; grid-template-columns: minmax(96px, 30%) minmax(90px, 28%) minmax(0, 1fr); }
  .moon-survey .product-grid { display: grid; grid-template-columns: minmax(0, 1fr) 100px; width: 100%; }
  .headings { position: sticky; top: 0; z-index: 1; min-height: 23px; background: #263136f7; color: #c7d4d9; }
  .moon-survey .headings button, .headings > span {
    padding: 3px 5px; border-right: 1px solid #bac9cc33; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .moon-survey .headings button.sorted { color: #fff; }
  .probe { align-items: center; height: 29px; border-bottom: 1px solid #b1c5c715; }
  .probe-name { height: 100%; gap: 3px; }
  .probe-name :global(.type-icon) { width: 24px; height: 24px; }
  .info {
    display: inline-grid; place-items: center; width: 14px; height: 14px; flex: none; box-sizing: border-box;
    color: #97c8de; border: 1px solid; border-radius: 50%; font: 600 11px/1 Georgia, serif; margin-left: 3px;
  }
  .name, .destination { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .destination { margin: 0 5px; color: #afbdc1; }
  .moon-survey button.link { color: #92d3ee; }
  .link:hover { text-decoration: underline; }
  .gauge {
    display: flex; align-items: center; position: relative; height: 16px; margin: 0 5px;
    background: #0008; border: 1px solid #a8bac72b; font-variant-numeric: tabular-nums;
  }
  .gauge i { position: absolute; inset: 0; background: #195e8c; transition: width .4s linear; }
  .gauge i::after { content: ""; position: absolute; inset: 0; background: linear-gradient(#ffffff30,transparent 60%,#0003); }
  .gauge span { position: relative; padding-left: 5px; text-shadow: 0 1px 2px #000; }
  .gauge.full { background: none; border-color: transparent; }
  .full i { display: none; }
  .moon-survey button.divider { cursor: ns-resize; touch-action: none; background: linear-gradient(#7e959d66, #7e959d66) center / 34px 2px no-repeat; }
  .group { height: 26px; background: #7394a330; animation: received .6s ease-out; }
  @keyframes received { from { background-color: #75bcd570; } }
  .moon-survey button.expand { flex: 1; height: 100%; display: flex; align-items: center; gap: 5px; padding: 0 5px; }
  .moon-survey button.action { color: #b6cacf; width: 24px; height: 100%; text-align: center; }
  .moon-survey button.delete { font-size: 17px; }
  .moon-survey button.delete:hover { color: #ffa896; }
  .product { height: 32px; align-items: center; }
  .ore { gap: 4px; }
  .product .gauge i { opacity: .7; }
  .scan-empty, .barren { text-align: center; color: #a6b5bb; margin: 10px auto; }
  .barren { margin: 6px auto; }
  footer { flex: none; justify-content: flex-end; gap: 6px; margin-top: 6px; }
  footer button { min-width: 69px; min-height: 26px; padding: 2px 10px; }
  footer span { font-size: 12px; color: #9bc6d5; }
  @media (prefers-reduced-motion: reduce) { .group { animation: none; } .gauge i { transition: none; } }
</style>

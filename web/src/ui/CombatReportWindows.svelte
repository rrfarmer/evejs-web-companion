<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { CharacterPreviewAppearance } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { KILL_REPORT_BREAKDOWN_WORDS } from "../bridge/combatReportBreakdown.ts";
  import { COMBAT_REPORT_LABEL, combatReportHash, combatReportUrl, externalCombatReportUrl, type CombatReportWindow } from "../bridge/combatLog.ts";
  import { COMBAT_REPORT_WORDS, combatReportNameRefs, combatReportText } from "../bridge/combatReportPresentation.ts";
  import type { PreviewSkin } from "../bridge/typePreview.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { resolvedName } from "../store/names.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import CombatReportBreakdown from "./CombatReportBreakdown.svelte";
  import CharacterPortraitWindow from "./CharacterPortraitWindow.svelte";
  import CharacterPreviewWindow from "./CharacterPreviewWindow.svelte";
  import TypePreviewWindow from "./TypePreviewWindow.svelte";
  import DesktopWindow from "./DesktopWindow.svelte";
  import type { InfoWindowHost, PreviewInfoWindow } from "./infoWindowHost.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { portal } from "./portal.ts";
  import { notify } from "./notices.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import type { WindowRect } from "./windowResize.ts";

  let { store, flow, inFront, host, onOpenIndustry }: {
    store: ClientStore; flow: AppFlow; inFront: boolean; host: InfoWindowHost | null; onOpenIndustry: () => void;
  } = $props();
  const windows = $derived(flow.combatReportWindows), words = $derived(store.words), names = $derived(store.names);
  const typePreviewRequest = $derived(flow.typePreviewRequest);
  const word = (key: string, fallback: string) => plainText($words.templates[key] || fallback);
  const caption = $derived(word(COMBAT_REPORT_LABEL, "Kill Report"));
  const dragLabel = "UI/Corporations/Wars/DragToShare";
  const dragHint = $derived(word(dragLabel, "Drag to share"));
  const copyTextLabel = "UI/Control/Entries/CopyKillInfo";
  const copyLinkLabel = "UI/Control/Entries/CopyExternalKillLink";
  const more = new ContextMenu();
  onDestroy(() => more.close());
  let layout = $state.raw<Readonly<Record<string, WindowRect>>>({});
  let registeredPlaces = $state.raw<Readonly<Record<string, WindowRect>>>({});
  let hashes = $state.raw<ReadonlyMap<number, string>>(new Map());
  let layerOrder = $state.raw<Readonly<Record<string, number>>>({});
  let portrait = $state.raw<{ characterID: number; rect: WindowRect; z: number; opening: number; minimized: boolean } | null>(null);
  let characterPreview = $state.raw<{ characterID: number; appearance: CharacterPreviewAppearance; rect: WindowRect; z: number; minimized: boolean } | null>(null);
  let typePreview = $state.raw<{
    typeID: number; skin: PreviewSkin | null; opening: number;
    rect: WindowRect; z: number; minimized: boolean;
  } | null>(null);
  export function closeFullBodyPreview(): void {
    characterPreview = null;
  }
  let portraitOpening = 0;
  let previousHost: InfoWindowHost | null = null;
  let displayed: readonly CombatReportWindow[] = [];
  const portraitID = "PortraitWindow";
  const fullBodyID = "previewCharacterWnd";
  const typePreviewID = "previewWnd";
  const typePreviewCaption = "UI/Preview/PreviewCaption";
  const typePreviewTitle = $derived(word(typePreviewCaption, "Preview"));
  const typePreviewOpen = $derived(typePreview !== null);
  const typePreviewMinimized = $derived(typePreview?.minimized ?? false);
  const portraitCaptionLabel = "UI/InfoWindow/PortraitCaption";
  const characterID = $derived(portrait?.characterID ?? characterPreview?.characterID ?? null);
  const characterWindowID = $derived(portrait ? portraitID : characterPreview ? fullBodyID : null);
  const characterMinimized = $derived(portrait?.minimized ?? characterPreview?.minimized ?? false);
  const characterTitle = $derived.by(() => {
    if (characterID === null) return "";
    const name = resolvedName($names.resolved, "owner", characterID, "");
    const template = $words.templates[portraitCaptionLabel];
    return template ? plainText(formatTemplate(template, { character: characterID }, { nameOf: () => name }))
      : name ? "Character: " + name : characterWindowID === portraitID ? "Portrait" : "Character preview";
  });

  $effect(() => {
    if (characterID === null) return;
    flow.requestNames([{ kind: "owner", id: characterID }]);
    flow.requestWords([portraitCaptionLabel]);
  });
  $effect(() => {
    const publish = host?.setPreviewWindows;
    if (!inFront || !publish) return;
    const previews: PreviewInfoWindow[] = [];
    const id = characterWindowID;
    if (id !== null) previews.push({
      id, label: characterTitle, minimized: characterMinimized,
      minimize: () => setCharacterMinimized(id, true),
      restore: () => setCharacterMinimized(id, false),
      close: id === portraitID ? () => { portrait = null; } : closeFullBodyPreview,
    });
    if (typePreviewOpen) previews.push({
      id: typePreviewID, label: typePreviewTitle, minimized: typePreviewMinimized,
      minimize: () => setTypePreviewMinimized(true), restore: () => setTypePreviewMinimized(false),
      close: () => { typePreview = null; },
    });
    publish(previews);
    return () => publish([]);
  });

  function setCharacterMinimized(id: typeof portraitID | typeof fullBodyID, minimized: boolean): void {
    if (!host) return;
    const z = minimized ? null : host.topZ() + 1;
    if (id === portraitID && portrait) portrait = { ...portrait, minimized, z: z ?? portrait.z };
    if (id === fullBodyID && characterPreview) characterPreview = { ...characterPreview, minimized, z: z ?? characterPreview.z };
  }

  $effect(() => {
    void flow;
    layout = {};
    registeredPlaces = {};
  });
  $effect(() => {
    if (!host || !inFront || !$typePreviewRequest) return;
    untrack(() => {
      const request = flow.takeTypePreview();
      if (request) showTypePreview(request.typeID, request.skin);
    });
  });

  $effect(() => {
    const currentHost = host;
    const reports = $windows;
    if (!currentHost || !inFront) { previousHost = null; more.close(); return; }
    const opened = reports.filter(view => (!currentHost.minimizeCombatReports || !view.minimized) &&
      (currentHost !== previousHost || !displayed.includes(view)));
    const closed = displayed.filter(view => !reports.some(report => report.id === view.id));
    previousHost = currentHost;
    displayed = reports;
    if (closed.length) untrack(() => {
      more.close();
      const nextLayout = { ...layout };
      const nextOrder = { ...layerOrder };
      for (const view of closed) {
        delete nextLayout[view.id];
        delete nextOrder[view.id];
      }
      layout = nextLayout;
      layerOrder = nextOrder;
    });
    if (opened.length) untrack(() => {
      currentHost.reveal();
      let z = currentHost.topZ();
      const next = { ...layerOrder };
      for (const view of opened) next[view.id] = ++z;
      layerOrder = next;
    });
  });

  $effect(() => {
    const reports = $windows.map(window => window.report);
    if (!reports.length) { hashes = new Map(); return; }
    flow.requestWords([COMBAT_REPORT_LABEL, dragLabel, copyTextLabel, copyLinkLabel, ...COMBAT_REPORT_WORDS,
      ...KILL_REPORT_BREAKDOWN_WORDS, "UI/Generic/Copy", "UI/Generic/Original", "UI/Abyss/AbyssalDepths"]);
    flow.requestNames(combatReportNameRefs(reports));
    flow.requestSystemSecurity(reports.flatMap(row => row.solarSystemID ? [row.solarSystemID] : []));
    let current = true;
    void Promise.all(reports.map(async row => [row.killID, await combatReportHash(row)] as const))
      .then(result => { if (current) hashes = new Map(result); }).catch(() => {});
    return () => { current = false; };
  });

  function rectangle(view: CombatReportWindow): WindowRect {
    const areaWidth = host?.element.clientWidth || innerWidth, areaHeight = host?.element.clientHeight || innerHeight;
    const width = Math.min(areaWidth, 650), height = Math.min(areaHeight, 640);
    const spread = view.id === "KillReportWnd" ? 0 : 24 * (view.report.killID % 6 + 1);
    return layout[view.id] ?? registeredPlace(view.id) ?? {
      x: Math.min(areaWidth - width, Math.round((areaWidth - width) / 2) + spread),
      y: Math.min(areaHeight - height, Math.round((areaHeight - height) / 2) + spread),
      w: width, h: height,
    };
  }

  function registeredPlace(id: string): WindowRect | null {
    const saved = host?.readWindowPlace?.(id) ?? registeredPlaces[id];
    if (!saved || !host) return null;
    const width = host.element.clientWidth || innerWidth;
    const height = host.element.clientHeight || innerHeight;
    return {
      x: Math.max(0, Math.min(saved.x, width - 48)),
      y: Math.max(0, Math.min(saved.y, height - 30)),
      w: Math.min(saved.w, width),
      h: Math.min(saved.h, height),
    };
  }

  function registerPlace(id: string, rect: WindowRect | undefined): void {
    if (!rect) return;
    registeredPlaces = { ...registeredPlaces, [id]: rect };
    host?.saveWindowPlace?.(id, rect);
  }

  function minimize(id: string): void {
    more.close();
    flow.minimizeCombatReportWindow(id);
  }

  function focus(id: string): void {
    const top = host?.topZ() ?? 0;
    if ((layerOrder[id] ?? 0) < top) flow.raiseCombatReportWindow(id);
  }

  function drag(event: DragEvent, view: CombatReportWindow): void {
    const hash = hashes.get(view.report.killID);
    if (hash) startLinkDrag(event, combatReportUrl(view.report.killID, hash), caption);
  }

  function showPortrait(characterID: number): void {
    if (!host) return;
    const size = host.element;
    const width = size.clientWidth || innerWidth, height = size.clientHeight || innerHeight;
    const w = Math.min(width, 520), h = Math.min(height, 566);
    const saved = registeredPlace(portraitID);
    const rect = { w, h, x: saved?.x ?? Math.round((width - w) / 2), y: saved?.y ?? Math.round((height - h) / 2) };
    characterPreview = null;
    portrait = { characterID, rect,
      z: host.topZ() + 1, opening: ++portraitOpening, minimized: false };
  }

  function showCharacterPreview(characterID: number, appearance: CharacterPreviewAppearance): void {
    if (!host) return;
    const width = host.element.clientWidth || innerWidth, height = host.element.clientHeight || innerHeight;
    const w = Math.min(width, 540), h = Math.min(height, 560);
    const rect = registeredPlace(fullBodyID) ?? { w, h, x: Math.round((width - w) / 2), y: Math.round((height - h) / 2) };
    characterPreview = { characterID, appearance, rect, z: host.topZ() + 1, minimized: false };
    portrait = null;
    host.closeTab?.("characterSheet");
  }

  function focusCharacterPreview(): void {
    if (!host || !characterPreview) return;
    const top = host.topZ();
    if (top > characterPreview.z) characterPreview = { ...characterPreview, z: top + 1 };
  }

  function focusPortrait(): void {
    if (!host || !portrait) return;
    const top = host.topZ();
    if (top > portrait.z) portrait = { ...portrait, z: top + 1 };
  }

  function showTypePreview(typeID: number, skin: PreviewSkin | null = null): void {
    if (!host) return;
    const width = host.element.clientWidth || innerWidth, height = host.element.clientHeight || innerHeight;
    const w = Math.min(width, 660), h = Math.min(height, 480);
    const rect = typePreview?.rect ?? registeredPlace(typePreviewID) ?? { w, h, x: Math.round((width - w) / 2), y: Math.round((height - h) / 2) };
    flow.requestWords([typePreviewCaption]);
    typePreview = { typeID, skin, opening: (typePreview?.opening ?? 0) + 1, rect, z: host.topZ() + 1, minimized: false };
  }

  function setTypePreviewMinimized(minimized: boolean): void {
    if (!host || !typePreview) return;
    typePreview = { ...typePreview, minimized, z: minimized ? typePreview.z : host.topZ() + 1 };
  }

  function focusTypePreview(): void {
    if (!host || !typePreview) return;
    const top = host.topZ();
    if (top > typePreview.z) typePreview = { ...typePreview, z: top + 1 };
  }

  async function copy(text: string | Promise<string>): Promise<void> {
    try {
      await navigator.clipboard.writeText(await text);
    } catch (error) {
      notify({ kind: "danger", title: caption, detail: panelErrorWords(error) });
    }
  }

  function options(event: MouseEvent, view: CombatReportWindow): void {
    const bounds = (event.currentTarget as HTMLButtonElement).getBoundingClientRect();
    focus(view.id);
    const report = view.report;
    more.open(bounds.left, bounds.bottom, [
      { path: copyTextLabel, label: word(copyTextLabel, "Copy Kill Information"),
        run: () => void copy(combatReportText(report, $names, $words.templates)) },
      { path: copyLinkLabel, label: word(copyLinkLabel, "Copy External Kill Link"),
        run: () => void copy(Promise.resolve(hashes.get(report.killID) ?? combatReportHash(report))
          .then(hash => externalCombatReportUrl(report.killID, hash))) },
    ]);
  }
</script>

{#if inFront && host && ($windows.length || portrait || characterPreview || typePreview)}
  <div class="combat-report-layer" use:portal={host.element}>
    {#each $windows as view (view.id)}
      {@const rect = rectangle(view)}
      <DesktopWindow win={{ id: view.id, ...rect, minimized: Boolean(host.minimizeCombatReports && view.minimized), z: layerOrder[view.id] ?? 1 }} title={caption}
        icon={clientTexture("res:/UI/Texture/WindowIcons/killreport.png")} focused={(layerOrder[view.id] ?? 0) >= host.topZ()}
        minWidth={Math.min(host.element.clientWidth || innerWidth, 650)} minHeight={Math.min(host.element.clientHeight || innerHeight, 640)}
        onFocus={() => focus(view.id)} onClose={() => flow.closeCombatReportWindow(view.id)}
        onToggleMinimize={host.minimizeCombatReports ? () => minimize(view.id) : undefined}
        onMove={(x, y) => { layout = { ...layout, [view.id]: { ...rect, x, y } }; }}
        onResizeRect={next => { layout = { ...layout, [view.id]: next }; }}
        onGeometryCommit={() => registerPlace(view.id, layout[view.id])}>
        {#snippet headerActions()}
          <span class="report-link" role="presentation" draggable={hashes.has(view.report.killID)} ondragstart={event => drag(event, view)}
            onpointerdown={event => event.stopPropagation()} title={dragHint}>{dragHint}</span>
          <button type="button" class="win-btn report-more" aria-label="More options" title="More options"
            onpointerdown={event => event.stopPropagation()} onclick={event => options(event, view)}>⋯</button>
        {/snippet}
        {#key view.report.killID}
          <CombatReportBreakdown report={view.report} {store} {flow} {onOpenIndustry} canShare={hashes.has(view.report.killID)}
            onShare={event => drag(event, view)} shareHint={dragHint} onPortrait={showPortrait} onTypePreview={showTypePreview} />
        {/key}
      </DesktopWindow>
    {/each}
    {#if portrait}
      {#key portrait.opening}
        <CharacterPortraitWindow {store} {flow} characterID={portrait.characterID} rect={portrait.rect} z={portrait.z} title={characterTitle}
          minimized={Boolean(host.setPreviewWindows && portrait.minimized)}
          onToggleMinimize={host.setPreviewWindows ? () => setCharacterMinimized(portraitID, true) : undefined}
          focused={portrait.z >= host.topZ()} onFocus={focusPortrait} onClose={() => portrait = null}
          onFullBody={appearance => { if (portrait) showCharacterPreview(portrait.characterID, appearance); }}
          onGeometryCommit={() => registerPlace(portraitID, portrait?.rect)}
          onMove={(x, y) => { if (portrait) portrait = { ...portrait, rect: { ...portrait.rect, x, y } }; }} />
      {/key}
    {/if}
    {#if characterPreview}
      {#key characterPreview.characterID}
        <CharacterPreviewWindow {store} {flow} characterID={characterPreview.characterID} appearance={characterPreview.appearance}
          rect={characterPreview.rect} z={characterPreview.z} title={characterTitle}
          minimized={Boolean(host.setPreviewWindows && characterPreview.minimized)}
          onToggleMinimize={host.setPreviewWindows ? () => setCharacterMinimized(fullBodyID, true) : undefined}
          minWidth={Math.min(host.element.clientWidth || innerWidth, 420)} minHeight={Math.min(host.element.clientHeight || innerHeight, 320)}
          focused={characterPreview.z >= host.topZ()} onFocus={focusCharacterPreview} onClose={closeFullBodyPreview}
          onPortrait={() => { if (characterPreview) showPortrait(characterPreview.characterID); }}
          onGeometryCommit={() => registerPlace(fullBodyID, characterPreview?.rect)}
          onMove={(x, y) => { if (characterPreview) characterPreview = { ...characterPreview, rect: { ...characterPreview.rect, x, y } }; }}
          onResize={rect => { if (characterPreview) characterPreview = { ...characterPreview, rect }; }} />
      {/key}
    {/if}
    {#if typePreview}
      <TypePreviewWindow {store} {flow} typeID={typePreview.typeID} skin={typePreview.skin} opening={typePreview.opening}
        rect={typePreview.rect} z={typePreview.z} title={typePreviewTitle} onPreviewType={showTypePreview}
        onApparelPreview={() => host?.closeTab?.("characterSheet")}
        openParagonHub={host.openParagonHub}
        minimized={Boolean(host.setPreviewWindows && typePreview.minimized)}
        onToggleMinimize={host.setPreviewWindows ? () => setTypePreviewMinimized(true) : undefined}
        onGeometryCommit={() => registerPlace(typePreviewID, typePreview?.rect)}
        desktopWidth={host.element.clientWidth || innerWidth} desktopHeight={host.element.clientHeight || innerHeight}
        focused={typePreview.z >= host.topZ()} onFocus={focusTypePreview} onClose={() => typePreview = null}
        onMove={(x, y) => { if (typePreview) typePreview = { ...typePreview, rect: { ...typePreview.rect, x, y } }; }}
        onResize={rect => { if (typePreview) typePreview = { ...typePreview, rect }; }} />
    {/if}
  </div>
{/if}

<style>
  .combat-report-layer { position: absolute; inset: 0; pointer-events: none; }
  .combat-report-layer :global(.win) { pointer-events: auto; }
  .report-link { color: var(--color-accent-bright); cursor: grab; padding: 2px 8px; }
</style>

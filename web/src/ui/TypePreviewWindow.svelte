<script lang="ts">
  import { getRaceNameIDs } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { DISTANCE_WORD_LABELS, distanceSay } from "../space/distanceWords.ts";
  import { fmtDist } from "../space/overview.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import DesktopWindow from "./DesktopWindow.svelte";
  import ShipInfoPreview from "./ShipInfoPreview.svelte";
  import type { WindowRect } from "./windowResize.ts";

  let { store, flow, typeID, rect, z, title, minimized, minWidth, minHeight, focused,
    onFocus, onClose, onMove, onResize, onToggleMinimize, onGeometryCommit }: {
    store: ClientStore; flow: AppFlow; typeID: number; rect: WindowRect; z: number;
    title: string; minimized: boolean; minWidth: number; minHeight: number; focused: boolean;
    onFocus: () => void; onClose: () => void; onToggleMinimize?: () => void; onGeometryCommit: () => void;
    onMove: (x: number, y: number) => void; onResize: (rect: WindowRect) => void;
  } = $props();
  const names = $derived(store.names);
  const words = $derived(store.words);
  const withRace = "UI/Preview/ShipSubLabel";
  const withoutRace = "UI/Preview/ShipSubLabelNoRace";
  let model = $state<{ typeID: number; diameter: number | null } | null>(null);
  let race = $state<{ typeID: number; nameID: number | null } | null>(null);
  const name = $derived(resolvedName($names.resolved, "type", typeID, ""));
  const groupName = $derived(resolvedName($names.resolved, "typeGroup", typeID, ""));
  const raceName = $derived(race?.typeID === typeID && race.nameID ? $words.templates[`#${race.nameID}`] : null);
  const subtitle = $derived.by(() => {
    if (model?.typeID !== typeID || model.diameter === null || !groupName || race?.typeID !== typeID) return "";
    const key = raceName ? withRace : withoutRace;
    const fallback = raceName ? "{raceName} - {groupName} ({length} Long Axis)" : "{groupName} ({length} Long Axis)";
    const length = fmtDist(Math.round(model.diameter), 2, distanceSay($words.templates));
    return plainText(formatTemplate($words.templates[key] || fallback, { raceName, groupName, length }, { nameOf: () => "" }));
  });
  $effect(() => {
    const id = typeID;
    const request = new AbortController();
    const { signal } = request;
    flow.requestNames([{ kind: "type", id }, { kind: "typeGroup", id }]);
    flow.requestWords([withRace, withoutRace, ...DISTANCE_WORD_LABELS]);
    void (async () => {
      const facts = await flow.typeFacts([id]).catch(() => null);
      if (signal.aborted) return;
      const raceID = facts?.get(id)?.raceID;
      const raceNames = raceID ? await getRaceNameIDs({ signal }).catch(() => null) : null;
      if (signal.aborted) return;
      const nameID = raceID ? raceNames?.[raceID] ?? null : null;
      if (nameID) flow.requestWords([`#${nameID}`]);
      race = { typeID: id, nameID };
    })();
    return () => request.abort();
  });
</script>

<DesktopWindow win={{ id: "previewWnd", ...rect, z, minimized }} {title} {minWidth} {minHeight} {focused}
  {onFocus} {onClose} {onMove} {onToggleMinimize} {onGeometryCommit} onResizeRect={onResize}>
  <div class="type-preview" data-preview-type={typeID}>
    {#if name}<h2>{name}</h2>{/if}
    {#if subtitle}<p class="type-preview-subtitle">{subtitle}</p>{/if}
    <div class="type-preview-stage">
      <ShipInfoPreview {typeID} factionID={null} active={!minimized} expanded spaceEntity
        onModelDiameter={(id, diameter) => model = { typeID: id, diameter }} />
    </div>
  </div>
</DesktopWindow>

<style>
  .type-preview { display: flex; flex-direction: column; height: 100%; }
  .type-preview h2 { margin: 0; font-size: 17px; font-weight: 500; }
  .type-preview-subtitle { margin: 0; color: #cdd2d7; font-size: 12px; }
  .type-preview-stage { flex: 1; min-height: 0; margin-top: 6px; }
</style>

<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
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
  const name = $derived(resolvedName($names.resolved, "type", typeID, ""));
  $effect(() => {
    flow.requestNames([{ kind: "type", id: typeID }]);
  });
</script>

<DesktopWindow win={{ id: "previewWnd", ...rect, z, minimized }} {title} {minWidth} {minHeight} {focused}
  {onFocus} {onClose} {onMove} {onToggleMinimize} {onGeometryCommit} onResizeRect={onResize}>
  <div class="type-preview" data-preview-type={typeID}>
    {#if name}<h2>{name}</h2>{/if}
    <div class="type-preview-stage">
      <ShipInfoPreview {typeID} factionID={null} active={!minimized} expanded spaceEntity />
    </div>
  </div>
</DesktopWindow>

<style>
  .type-preview { display: flex; flex-direction: column; height: 100%; }
  .type-preview h2 { margin: 0 0 6px; font-size: 17px; font-weight: 500; }
  .type-preview-stage { flex: 1; min-height: 0; }
</style>

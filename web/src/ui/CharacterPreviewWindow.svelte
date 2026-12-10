<script lang="ts">
  import type { CharacterPreviewAppearance } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import DesktopWindow from "./DesktopWindow.svelte";
  import PortraitBaseHead from "./PortraitBaseHead.svelte";
  import type { WindowRect } from "./windowResize.ts";

  let { store, flow, characterID, appearance, rect, z, title, minimized, onToggleMinimize, minWidth, minHeight, focused, onFocus, onMove, onResize, onClose, onPortrait, onGeometryCommit }: {
    store: ClientStore; flow: AppFlow; characterID: number; appearance: CharacterPreviewAppearance;
    rect: WindowRect; z: number; title: string; minimized: boolean; onToggleMinimize?: () => void;
    minWidth: number; minHeight: number; focused: boolean;
    onFocus: () => void; onMove: (x: number, y: number) => void; onResize: (rect: WindowRect) => void;
    onClose: () => void; onPortrait: () => void;
    onGeometryCommit: () => void;
  } = $props();
  const portraitLabel = "UI/Preview/ViewPortrait";
  const words = $derived(store.words);
  const outfit = $derived(appearance.outfit ?? appearance.apparel.topouter ?? appearance.apparel.topmiddle ??
    (appearance.model === "female" ? "/client-assets/portrait-outfit/female/topunderwear/bikinitopaf01/bikinitopaf01_amarr.json"
      : "/client-assets/portrait-outfit/male/topinner/torso_nude/default.json"));

  $effect(() => {
    flow.requestWords([portraitLabel]);
  });
</script>

<DesktopWindow win={{ id: "previewCharacterWnd", ...rect, z, minimized }} {title} {onToggleMinimize} {minWidth} {minHeight} {focused}
  {onFocus} {onClose} {onMove} {onGeometryCommit} onResizeRect={onResize}>
  <div class="character-preview" data-preview-character={characterID}>
    <div class="character-preview-stage">
      {#if appearance.model}
        <!-- The native saved outfit loader applies the footwear's default fit in Full Body. -->
        <PortraitBaseHead model={appearance.model} bloodlineID={appearance.bloodlineID} characterPreview suspended={minimized}
          complexion={appearance.complexion ?? undefined} hasSkinTones={appearance.skinTone !== null} skinColors={appearance.skinTone?.colors}
          {outfit} apparel={appearance.apparel}
          robeHood={appearance.robeHood ?? 0}
          waistTuck={appearance.waistTuck}
          hairstyle={appearance.hairstyle ?? undefined} hairTints={appearance.hairTints} morphs={appearance.morphs}
          piercings={appearance.piercings} iris={appearance.iris ?? undefined} makeup={appearance.makeup} />
      {:else}
        <p role="status">This character’s outfit could not be displayed.</p>
      {/if}
    </div>
    <button class="minor" type="button" onclick={onPortrait}>{plainText($words.templates[portraitLabel] || "View Portrait")}</button>
  </div>
</DesktopWindow>

<style>
  .character-preview { height: 100%; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .character-preview-stage { display: flex; flex: 1; min-height: 0; width: 100%; background: #171e1e; }
  .character-preview-stage p { margin: auto; color: var(--color-muted); }
</style>

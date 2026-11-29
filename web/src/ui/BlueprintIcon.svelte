<script lang="ts">
  /**
   * A blueprint's icon as the client draws one (evePhotosvc.GetIconByType for categoryBlueprint: BP_REACTION for a
   * reaction formula's group, BP_COPY where isCopy, else BP_ORIGINAL; DoBlueprint -> iconrendering2
   * RenderToBitmapFromIcon: the style's background (const.py BACKGROUND_PATHS: Icons/BPO.png, BPC.png, reaction.png),
   * the type's icon file, then the style's overlay (IconOverlay: Icons/bpo_overlay.png, bpc_overlay.png - a reaction
   * formula's is bpc_overlay too), each at the icon's size).
   */
  import TypeIcon from "./TypeIcon.svelte";

  type Props = {
    typeID: number;
    name: string;
    size?: "sm" | "md" | "lg";
    style: "original" | "copy" | "reaction";
  };
  let { typeID, name, size = "sm", style }: Props = $props();
  const LAYERS = {
    original: ["bpo", "bpo_overlay"],
    copy: ["bpc", "bpc_overlay"],
    reaction: ["reaction", "bpc_overlay"],
  } as const;
  const layers = $derived(LAYERS[style]);
</script>

<span class="bp-icon" data-bp-icon={style}>
  <img class="bp-layer" alt="" src={`/client-res/ui/texture/icons/${layers[0]}.png`} />
  <TypeIcon {typeID} {name} {size} />
  <img class="bp-layer over" alt="" src={`/client-res/ui/texture/icons/${layers[1]}.png`} />
</span>

<style>
  .bp-icon { position: relative; display: inline-flex; flex: none; vertical-align: middle; }
  .bp-icon :global(.type-icon) { position: relative; }
  .bp-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .bp-layer.over { z-index: 1; }
</style>

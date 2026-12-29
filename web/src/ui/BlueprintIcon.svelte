<script module lang="ts">
  import { SvelteSet } from "svelte/reactivity";

  // The finished pictures the client has none of, for the page's life: each is asked for once.
  const available = new SvelteSet<string>();
  let reading: Promise<void> | undefined;
  function readRenders() {
    reading ??= fetch("/client-res/blueprint-renders.json").then(async (response) => {
      if (!response.ok) return;
      const renders = await response.json();
      for (const variant of ["bp", "bpc"]) {
        for (const id of renders[variant] ?? []) {
          if (Number.isSafeInteger(id)) available.add(`/client-res/type-picture/${id}/64_${variant}.png`);
        }
      }
    }).catch(() => { reading = undefined; });
  }
</script>

<script lang="ts">
  /**
   * A blueprint's icon as the client draws one (evePhotosvc.GetIconByType for categoryBlueprint: BP_REACTION for a
   * reaction formula's group, BP_COPY where isCopy, else BP_ORIGINAL).
   *
   * A ship's, a drone's or a structure's blueprint has a finished picture among the client's files (GetRenderPath:
   * <graphicID>_64_BP.png, _64_BPC.png). Any other's is made of three (DoBlueprint -> iconrendering2
   * CreateRenderJobFromIconPath): the style's background (const.py BACKGROUND_PATHS: Icons/BPO.png, BPC.png,
   * reaction.png), the type's icon file, then the style's overlay (IconOverlay: Icons/bpo_overlay.png,
   * bpc_overlay.png - a reaction formula's is bpc_overlay too), each at the icon's size. The overlay is light added to
   * what is under it (its sprite's blendMode 2); drawn as a plain picture it hides the item.
   */
  import { onMount } from "svelte";
  import TypeIcon from "./TypeIcon.svelte";
  onMount(readRenders);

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
  const finished = $derived(style === "reaction" ? null : `/client-res/type-picture/${typeID}/64_${layers[0] === "bpo" ? "bp" : "bpc"}.png`);
  /** The finished picture that has come: the three under it are hidden then. */
  let shown = $state<string | null>(null);
</script>

<span class="bp-icon" class:finished={finished !== null && shown === finished} data-bp-icon={style}>
  <img class="bp-layer" alt="" src={`/client-res/ui/texture/icons/${layers[0]}.png`} />
  <TypeIcon {typeID} {name} {size} />
  <img class="bp-layer over" alt="" src={`/client-res/ui/texture/icons/${layers[1]}.png`} />
  {#if finished !== null && available.has(finished)}
    <img class="bp-layer whole" alt="" src={finished} onload={() => { shown = finished; }} onerror={() => available.delete(finished)} />
  {/if}
</span>

<style>
  .bp-icon { position: relative; display: inline-flex; flex: none; vertical-align: middle; isolation: isolate; }
  .bp-icon :global(.type-icon) { position: relative; }
  .bp-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .bp-layer.over { z-index: 1; mix-blend-mode: plus-lighter; }
  .bp-layer.whole { z-index: 2; opacity: 0; }
  .bp-icon.finished > :global(*) { opacity: 0; }
  .bp-icon.finished > .bp-layer.whole { opacity: 1; }
</style>

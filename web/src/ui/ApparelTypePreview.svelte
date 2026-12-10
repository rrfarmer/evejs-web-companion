<script lang="ts">
  import type { ApparelPreview, PortraitApparel, PortraitMakeup } from "../app/api.ts";
  import PortraitBaseHead from "./PortraitBaseHead.svelte";

  let { typeID, garment, suspended }: { typeID: number; garment: ApparelPreview; suspended: boolean } = $props();
  const root = $derived(`/client-assets/portrait-outfit/${garment.model}`);
  const mannequin = $derived(garment.model === "female" ? "f" : "m");
  const upper = $derived(garment.slot === "outer" || garment.slot === "topouter" || garment.slot === "topmiddle");
  const previewHeadwear = $derived(garment.slot === "hair/headwear" ? garment.asset : undefined);
  const surface = $derived(/^(?:tattoo|makeup)\//.test(garment.slot));
  const outfit = $derived(upper ? garment.asset : `${root}/topinner/torso_nude/default.json`);
  const apparel = $derived.by((): PortraitApparel => ({
    bottomouter: `${root}/bottomouter/pantsmil${mannequin}01/mannequin.json`,
    feet: `${root}/feet/bootsmil${mannequin}03/mannequin.json`,
    ...(garment.slot === "bottommiddle" ? { bottomouter: undefined } : {}),
    ...(!upper && !surface && !previewHeadwear ? { [garment.slot]: garment.asset } : {}),
  }));
  const piercings = $derived(garment.slot.startsWith("accessories/") && garment.slot !== "accessories/glasses" &&
    garment.slot !== "accessories/masks" ? [garment.asset] : []);
  const makeup = $derived<readonly PortraitMakeup[] | undefined>(surface
    ? [{ asset: garment.asset, weight: 1, gloss: null,
        ...(garment.slot === "tattoo/head" ? { tattooPalette: "default_a" } : {}) }] : undefined);
</script>

<div class="apparel-model" data-apparel-slot={garment.slot} data-apparel-asset={garment.asset}>
  <PortraitBaseHead model={garment.model} {outfit} {apparel} {piercings} {makeup} {suspended} characterPreview
    apparelFocus={garment.asset} apparelPreviewTypeID={typeID} {previewHeadwear} />
</div>

<style>
  .apparel-model { display: flex; width: 100%; height: 100%; min-height: 0; background: #171e1e; }
</style>

<script lang="ts">
  import type { ApparelPreview, PortraitApparel } from "../app/api.ts";
  import PortraitBaseHead from "./PortraitBaseHead.svelte";

  let { garment, suspended }: { garment: ApparelPreview; suspended: boolean } = $props();
  const root = $derived(`/client-assets/portrait-outfit/${garment.model}`);
  const mannequin = $derived(garment.model === "female" ? "f" : "m");
  const upper = $derived(garment.slot === "outer" || garment.slot === "topouter" || garment.slot === "topmiddle");
  const outfit = $derived(upper ? garment.asset : `${root}/topinner/torso_nude/default.json`);
  const apparel = $derived.by((): PortraitApparel => ({
    bottomouter: `${root}/bottomouter/pantsmil${mannequin}01/pantsmil${mannequin}01_black.json`,
    feet: `${root}/feet/bootsmil${mannequin}03/bootsmil${mannequin}03_black.json`,
    ...(garment.slot === "bottommiddle" ? { bottomouter: undefined } : {}),
    ...(!upper ? { [garment.slot]: garment.asset } : {}),
  }));
  const piercings = $derived(garment.slot.startsWith("accessories/") && garment.slot !== "accessories/glasses" &&
    garment.slot !== "accessories/masks" ? [garment.asset] : []);
</script>

<div class="apparel-model" data-apparel-slot={garment.slot} data-apparel-asset={garment.asset}>
  <PortraitBaseHead model={garment.model} {outfit} {apparel} {piercings} {suspended} characterPreview apparelFocus={garment.asset} />
</div>

<style>
  .apparel-model { display: flex; width: 100%; height: 100%; min-height: 0; background: #171e1e; }
</style>

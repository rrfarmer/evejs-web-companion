<script module lang="ts">
  const texturePath = "/client-assets/shipBannerLayouts/defaultalliance.dds";
  let pending: Promise<ImageData> | undefined;

  function artwork(): Promise<ImageData> {
    pending ??= import("../three/ddsTexture.ts").then(async ({ loadDds, decodeBcVolume }) => {
      const texture = await loadDds(texturePath);
      try {
        const level = texture.mipmaps[0];
        if (!level || !(level.data instanceof Uint8Array)) throw new Error("Missing alliance logo pixels");
        const { width, height } = level;
        const pixels = decodeBcVolume(level.data, width, height, 1, true);
        return new ImageData(new Uint8ClampedArray(pixels), width, height);
      } finally {
        texture.dispose();
      }
    }).catch(error => {
      pending = undefined;
      throw error;
    });
    return pending;
  }
</script>

<script lang="ts">
  import { onMount } from "svelte";

  let { title, opacity, class: className }: { title: string; opacity: number; class?: string } = $props();
  let canvas: HTMLCanvasElement;
  onMount(() => {
    let active = true;
    void artwork().then(image => {
      if (!active) return;
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.putImageData(image, 0, 0);
    }).catch(() => {});
    return () => { active = false; };
  });
</script>

<canvas class={className} bind:this={canvas} {title} data-texture={texturePath} style:opacity></canvas>

<style>
  canvas { flex: none; width: 32px; height: 32px; }
</style>

<script lang="ts">
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { clientTexture } from "../play/window.ts";
  import { MAP_ICON_SIZE as size, areaDrawing, systemDrawing, type MapDrawing } from "./mapLocationDrawing.ts";

  let { store, flow, id, typeID, title }: {
    store: ClientStore; flow: AppFlow; id: number; typeID: number; title: string;
  } = $props();
  let drawing = $state.raw<MapDrawing | null>(null);
  $effect(() => {
    const system = typeID === 5, region = typeID === 3;
    let active = true, abstract = false;
    drawing = null;
    if (system) {
      const owner = store.session.get().accountID ?? "local";
      try { abstract = localStorage.getItem(`companion.user.${owner}.solarsystemmapabstract`) === "1"; }
      catch { /* Physical layout is the default. */ }
    }
    const key = id;
    const read = system
      ? flow.mapSystemObjects(key, true).then(result => systemDrawing(result.objects, abstract))
      : flow.loadStarMap().then(map => areaDrawing(map, key, region));
    void read.then(map => { if (active) drawing = map; }, () => {});
    return () => { active = false; };
  });
</script>

<div class="info-map" role="img" aria-label={title}
  style:--dot={`url(${clientTexture("res:/UI/Texture/classes/graph/point.png")})`}
  style:background-image={typeID === 5 ? `url(${clientTexture("res:/UI/Texture/map_ssunderlay.png")})` : undefined}>
  {#if drawing}
    <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {#each drawing.orbits as radius}
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#878787" />
      {/each}
      {#each drawing.lines as l}
        <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.color} />
      {/each}
    </svg>
    {#each drawing.points as point}
      <i style:left={`${point.x / size * 100}%`} style:top={`${point.y / size * 100}%`}
        style:width={`${point.size / size * 100}%`} style:background-color={point.color}></i>
    {/each}
  {/if}
</div>

<style>
  .info-map { position: relative; flex: none; width: min(128px, 30%); aspect-ratio: 1; overflow: hidden; background-size: cover; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  i { position: absolute; aspect-ratio: 1; transform: translate(-50%, -50%); mask: var(--dot) center/contain no-repeat; }
</style>

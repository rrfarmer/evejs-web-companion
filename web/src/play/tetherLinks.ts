import * as THREE from "three";
import { requestAsset } from "../three/assetRequests.ts";
import { animators } from "../three/childAnimation.ts";
import { hullChildren, sampleEffectSet, type SofChildContainer } from "../three/hullChildren.ts";
import { gfx } from "./gfxSettings.ts";
import { effectAudioScale, playWorldLoop, type WorldLoop } from "./uiAudio.ts";
import type { TetherGraphic } from "./tetherFx.ts";

let definition: Promise<SofChildContainer | null> | undefined;

/** The local resource and GLB are shared. Each link has its own bindings, clock, materials and emitter. */
export async function tetherGraphic(): Promise<TetherGraphic | null> {
  definition ??= requestAsset("/client-assets/fx/effects.Tethering.json")
    .then(response => response.json())
    .then((fx: { linkEffect?: { root: SofChildContainer } }) => fx.linkEffect?.root ?? null)
    .catch(() => { definition = undefined; return null; });
  const root = await definition;
  if (!root) return null;
  const set = root.curveSets?.find(s => s.name === "linkStrength")?.id;
  const object = await hullChildren([{ res: "", root, skipped: {} }]);
  if (!object) return null;
  const materials = new Set<THREE.ShaderMaterial>();
  object.traverse(o => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && o.material.userData.setLinkTime) {
      materials.add(o.material);
    }
  });
  let loading: AbortController | null = null;
  let loop: WorldLoop | null = null;
  let latestStrength = 0;
  function silence() {
    loading?.abort();
    loading = null;
    loop?.stop(200);
    loop = null;
  }
  return {
    object,
    sample(strength, seconds) {
      if (set !== undefined) sampleEffectSet(object, set, strength);
      for (const mat of materials) mat.userData.setLinkTime(seconds);
      const holder = object.parent;
      const audio = gfx();
      if (!holder || !audio.audioEnabled || !audio.worldVolume || !audio.masterVolume) {
        silence();
        return;
      }
      latestStrength = strength;
      if (!loading) {
        loading = new AbortController();
        const { signal } = loading;
        void effectAudioScale("effects.Tethering", holder.scale.x).then(async scale => {
          if (signal.aborted) return;
          const sound = await playWorldLoop("structure_invulnerability_link_play", holder.position, signal, scale);
          if (signal.aborted) sound.stop();
          else {
            // The ship may have crossed most of the range while its sound was loading.
            loop = sound;
            loop.move(holder.position, latestStrength);
          }
        }).catch(() => { /* an uninstalled sound bank leaves the link silent */ });
      }
      loop?.move(holder.position, strength);
    },
    dispose() {
      silence();
      animators.delete(object.userData.animatorKey as string);
      for (const material of materials) material.dispose();
      object.removeFromParent();
    },
  };
}

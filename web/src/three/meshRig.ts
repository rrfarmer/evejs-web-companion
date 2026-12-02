// A skinned hull's bones and their animations, as Trinity's Tr2GrannyAnimation plays them on an EveChildMesh (an Upwell
// dock's Hull: its controllers' Tr2ActionPlayMeshAnimation). The skeleton is the extractor's (extract.mjs
// extractHullSkeleton: bones with their track mask weights, each LOD's per-vertex bone, the animations). The binding is
// rigid, so each matching LOD mesh becomes a SkinnedMesh of one joint per vertex at weight 1; its bones' world matrices
// are set to the pose's skinning matrices (posed world x inverse world, in EVE's space, mirrored into the extracted
// geometry's z).
//
// Layers (Tr2GrannyAnimationLayer): the base layer (no mask) moves every bone; a mask's layer the bones whose
// ExtendedData weight for the mask is set (GrannyExtractTrackMask) - a mask no bone has moves none. A later layer's bones
// take its pose over the base's. PlayLayerAnimationByName with replace: the layer's animation replaced; loops 0 plays
// forever, n plays n times and holds the last frame; it starts after its delay, at its speed.
import * as THREE from "three";
import { sampleGrannyTrack, type GrannyTrack } from "./grannyTrack.ts";

export interface HullSkeleton {
  bones: { name: string; parent: number; position: number[]; orientation: number[]; scaleShear: number[]; inverseWorld: number[] | null; masks: Record<string, number> }[];
  meshes: { name: string | null; count: number; vertexBones: number[] | null }[];
  animations: HullAnimation[];
}
interface HullAnimation { name: string; duration: number; tracks: Record<string, { position: GrannyTrack | null; orientation: GrannyTrack | null; scaleShear: GrannyTrack | null }> }

const skeletons = new Map<string, Promise<HullSkeleton | null>>();
/** The skeleton an asset answer names (its skeleton URL), or null; a failed read is not kept. */
function skeletonAt(infoUrl: string): Promise<HullSkeleton | null> {
  if (!skeletons.has(infoUrl)) {
    let failed = false;
    const read = fetch(infoUrl).then((r) => { if (!r.ok) failed = true; return r.ok ? r.json() : null; })
      .then((info: { skeleton?: string | null } | null) => (info?.skeleton ? fetch(info.skeleton).then((r) => { if (!r.ok) failed = true; return r.ok ? r.json() : null; }) : null))
      .catch(() => { failed = true; return null; })
      .then((sk: HullSkeleton | null) => { if (failed) skeletons.delete(infoUrl); return sk; });
    skeletons.set(infoUrl, read);
  }
  return skeletons.get(infoUrl)!;
}
/** A DNA's skeleton (an Upwell part's: /client-assets/dna), or null. */
export function hullSkeleton(dna: string): Promise<HullSkeleton | null> {
  return skeletonAt(`/client-assets/dna/${encodeURIComponent(dna)}`);
}
/** A type's hull skeleton (a ship's: /client-assets/type - 221 ship gr2s animate, NormalLoop and the like), or null. */
export function typeSkeleton(typeID: number): Promise<HullSkeleton | null> {
  return skeletonAt(`/client-assets/type/${typeID}`);
}
/** A SOF graphic's skeleton (a station hangar's: /client-assets/graphic), or null. */
export function graphicSkeleton(graphicID: number): Promise<HullSkeleton | null> {
  return skeletonAt(`/client-assets/graphic/${graphicID}`);
}

/**
 * A model's mesh rig, its LOD meshes taken as they come in (they follow the model; a while); the model marked as the
 * rig's host at once, so its controllers' plays wait for it. A hull of one bone and no animations gets none - its
 * controllers' mesh animations find nothing to play, natively too - and its plays are not kept.
 */
export async function rigWhenLoaded(skeleton: Promise<HullSkeleton | null>, model: THREE.Object3D): Promise<void> {
  model.userData.meshRigHost = true;
  const sk = await skeleton.catch(() => null);
  for (let tries = 0; sk && tries < 120; tries++) {
    attachMeshRig(sk, model);
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!model.userData.meshRig) {
    delete model.userData.meshRigHost;
    delete model.userData.meshRigQueue;
  }
}

/** A Granny control on a layer: its animation from start, loops (0 forever), speed, and where it is to complete (endAt). */
interface Control { anim: HullAnimation; start: number; loops: number; speed: number; endAt: number | null }
/** A layer (Tr2GrannyAnimationLayer): its bones (null: all) and its controls, the newest last. */
interface Layer { controls: Control[]; bones: Set<number> | null }

/** When a control's current iteration ends (its first, before its start; capped by its loops and its completion). */
function iterationEnd(c: Control, now: number): number {
  const cycle = c.anim.duration / c.speed;
  if (cycle <= 0) return c.start;
  const elapsed = now - c.start;
  let end = c.start + (elapsed < 0 ? 1 : Math.floor(elapsed / cycle) + 1) * cycle;
  if (c.loops > 0) end = Math.min(end, c.start + c.loops * cycle);
  if (c.endAt !== null) end = Math.min(end, c.endAt);
  return end;
}

const MIRROR = new THREE.Matrix4().makeScale(1, 1, -1);

export class MeshRig {
  readonly skeleton: THREE.Skeleton;
  private readonly layers = new Map<string, Layer>();
  private readonly inverse: (THREE.Matrix4 | null)[];
  private frame = -1;
  /** Each layer's animation by mask ("" the base), for probes. */
  get playing(): Record<string, string> {
    const now = performance.now() / 1000;
    return Object.fromEntries([...this.layers].flatMap(([mask, l]) => { const c = this.active(l, now); return c ? [[mask, c.anim.name]] : []; }));
  }

  constructor(private readonly sk: HullSkeleton) {
    const bones = sk.bones.map(() => {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      b.matrixWorldAutoUpdate = false;
      return b;
    });
    this.skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    this.inverse = sk.bones.map((b) => (b.inverseWorld ? new THREE.Matrix4().fromArray(b.inverseWorld) : null));
    this.update(performance.now() / 1000);
  }

  /**
   * Tr2ActionPlayMeshAnimation's PlayLayerAnimationByName (Tr2GrannyAnimationLayer::PlayAnimation): replace (PLAY) clears
   * the layer's controls; else (ENQUEUE_PLAY) each control is made to complete at the end of its current iteration and
   * the new one starts after the longest of them (delay += their remaining). False where the hull has no such animation.
   */
  play(animation: string, mask: string, loops: number, delay: number, speed: number, replace = true): boolean {
    const anim = this.sk.animations.find((a) => a.name === animation);
    if (!anim) return false;
    const now = performance.now() / 1000;
    let layer = this.layers.get(mask);
    if (!layer) {
      layer = { controls: [], bones: mask ? new Set(this.sk.bones.flatMap((b, i) => ((b.masks[mask] ?? 0) > 0 ? [i] : []))) : null };
      this.layers.set(mask, layer);
    }
    this.prune(layer, now);
    let wait = 0;
    if (replace) layer.controls = [];
    else for (const c of layer.controls) { const end = iterationEnd(c, now); c.endAt = end; wait = Math.max(wait, end - now); }
    layer.controls.push({ anim, start: now + Math.max(0, delay) + Math.max(0, wait), loops, speed: speed || 1, endAt: null });
    return true;
  }

  /** The action's Stop: EndAnimation (ENQUEUE_STOP: each control completes with its current iteration) or ClearAnimations. */
  stop(mask: string, clear: boolean): void {
    const layer = this.layers.get(mask);
    if (!layer) return;
    const now = performance.now() / 1000;
    if (clear) layer.controls = [];
    else for (const c of layer.controls) c.endAt = iterationEnd(c, now);
  }

  /** Controls completed (GrannyFreeControlIfComplete): dropped. */
  private prune(layer: Layer, now: number): void {
    layer.controls = layer.controls.filter((c) => c.endAt === null || c.endAt > now);
  }

  /** The control that poses the layer now: the newest started and not completed (a finished one of loops n holds its end). */
  private active(layer: Layer, now: number): Control | null {
    for (let i = layer.controls.length - 1; i >= 0; i--) {
      const c = layer.controls[i]!;
      if (c.start <= now && (c.endAt === null || c.endAt > now)) return c;
    }
    return null;
  }

  /**
   * A layer's animation time left (Tr2GrannyAnimationLayer GetAnimationRemainingTime: each control's loop count set to
   * end with its current iteration, its duration left): to the end of the current cycle (of the last, for loops n); 0 for
   * a layer that plays nothing or has ended.
   */
  remaining(mask: string): number {
    const now = performance.now() / 1000;
    return Math.max(0, this.cycleEnd(mask, now) - now);
  }

  /** When the layer's current cycle ends (now where it plays nothing or has ended; its first, before its delay). */
  cycleEnd(mask: string, now: number): number {
    // (GetAnimationRemainingTime: the longest of the layer's controls, each to the end of its current iteration)
    const layer = this.layers.get(mask);
    if (!layer) return now;
    let end = now;
    for (const c of layer.controls) end = Math.max(end, iterationEnd(c, now));
    return end;
  }

  /** The bones posed for `now` (seconds). */
  update(now: number): void {
    const v: number[] = [];
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const world: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    // (the base layer first, then the masks' layers)
    const layers = [...this.layers].sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : 0)).flatMap(([, l]) => {
      this.prune(l, now);
      const c = this.active(l, now);
      return c ? [{ bones: l.bones, anim: c.anim, start: c.start, loops: c.loops, speed: c.speed }] : [];
    });
    this.sk.bones.forEach((bone, i) => {
      p.fromArray(bone.position); q.fromArray(bone.orientation).normalize(); s.set(bone.scaleShear[0] ?? 1, bone.scaleShear[4] ?? 1, bone.scaleShear[8] ?? 1);
      for (const layer of layers) {
        if (layer.bones && !layer.bones.has(i)) continue;
        const track = layer.anim.tracks[bone.name];
        if (!track) continue;
        const dur = layer.anim.duration;
        let t = Math.max(0, now - layer.start) * layer.speed;
        let loop = 0;
        if (layer.loops <= 0) loop = dur;
        else if (t >= layer.loops * dur) t = dur;
        else t = dur > 0 ? t % dur : 0;
        if (track.position) { sampleGrannyTrack(track.position, t, v, loop); p.set(v[0]!, v[1]!, v[2]!); }
        if (track.orientation) { sampleGrannyTrack(track.orientation, t, v, loop); q.set(v[0]!, v[1]!, v[2]!, v[3]!).normalize(); }
        if (track.scaleShear) { sampleGrannyTrack(track.scaleShear, t, v, loop); s.set(v[0]!, v[4]!, v[8]!); }
      }
      const local = new THREE.Matrix4().compose(p, q, s);
      world[i] = bone.parent >= 0 && world[bone.parent] ? world[bone.parent]!.clone().multiply(local) : local;
      m.copy(world[i]!);
      const inv = this.inverse[i];
      if (inv) m.multiply(inv);
      this.skeleton.bones[i]!.matrixWorld.copy(MIRROR).multiply(m).multiply(MIRROR);
    });
  }

  /** Once a frame, from a mesh's draw. */
  tick(renderer: THREE.WebGLRenderer): void {
    const f = renderer.info.render.frame;
    if (f === this.frame) return;
    this.frame = f;
    if (this.layers.size) this.update(performance.now() / 1000);
  }
}

/** A LOD vertex buffer's rigid skin (joint indices, weights normalized to 1), shared by the meshes drawing from it. */
const skinOf = new WeakMap<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, { index: THREE.BufferAttribute; weight: THREE.BufferAttribute }>();

/**
 * A play asked before the model's rig exists (its skeleton and LOD meshes come in after the model): kept on the model
 * and played when the rig is made (PlayLayerAnimationByName queues it while the resource is not prepared).
 */
export function queueMeshAnimation(model: THREE.Object3D, animation: string, mask: string, loops: number, delay: number, speed: number, replace = true): void {
  const rig = model.userData.meshRig as MeshRig | undefined;
  if (rig) { rig.play(animation, mask, loops, delay, speed, replace); return; }
  ((model.userData.meshRigQueue ??= []) as QueuedRigCall[]).push({ kind: "play", animation, mask, loops, delay, speed, replace });
}
/** A Stop asked of the rig (kept in order with the plays until the rig is made). */
export function queueMeshStop(model: THREE.Object3D, mask: string, clear: boolean): void {
  const rig = model.userData.meshRig as MeshRig | undefined;
  if (rig) { rig.stop(mask, clear); return; }
  ((model.userData.meshRigQueue ??= []) as QueuedRigCall[]).push({ kind: "stop", mask, clear });
}
type QueuedRigCall = { kind: "play"; animation: string; mask: string; loops: number; delay: number; speed: number; replace: boolean } | { kind: "stop"; mask: string; clear: boolean };

/**
 * The model's LOD meshes that match a skeleton mesh (by vertex count) and are not skinned yet made skinned on its rig
 * (made on the first, and the queued plays played): how many were made. The rig is kept on the model
 * (userData.meshRig) for its controllers' meshAnimation; call again as more LOD meshes come in.
 */
export function attachMeshRig(sk: HullSkeleton, model: THREE.Object3D): number {
  const found: THREE.Mesh[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const count = mesh.geometry.attributes.position?.count;
    if (count && sk.meshes.some((m) => m.count === count && m.vertexBones)) found.push(mesh);
  });
  if (!found.length) return 0;
  let rig = model.userData.meshRig as MeshRig | undefined;
  if (!rig) {
    rig = new MeshRig(sk);
    model.userData.meshRig = rig;
    for (const q of (model.userData.meshRigQueue ?? []) as QueuedRigCall[]) {
      if (q.kind === "play") rig.play(q.animation, q.mask, q.loops, q.delay, q.speed, q.replace);
      else rig.stop(q.mask, q.clear);
    }
    delete model.userData.meshRigQueue;
  }
  const rigged = rig;
  const identity = new THREE.Matrix4();
  for (const mesh of found) {
    const g = mesh.geometry;
    if (!g.attributes.skinIndex) {
      // (one pair per LOD vertex buffer: a LOD's area meshes share its positions - a pair each made chjita's 2.7 GB)
      const position = g.attributes.position!;
      let skin = skinOf.get(position);
      if (!skin) {
        const bones = sk.meshes.find((m) => m.count === position.count)!.vertexBones!;
        const wide = sk.bones.length > 255;
        const index = wide ? new Uint16Array(bones.length * 4) : new Uint8Array(bones.length * 4);
        const weight = new Uint8Array(bones.length * 4);
        bones.forEach((b, i) => { index[i * 4] = b; weight[i * 4] = 255; });
        skin = { index: new THREE.BufferAttribute(index, 4), weight: new THREE.BufferAttribute(weight, 4, true) };
        skinOf.set(position, skin);
      }
      g.setAttribute("skinIndex", skin.index);
      g.setAttribute("skinWeight", skin.weight);
    }
    const skinned = new THREE.SkinnedMesh(g, mesh.material);
    skinned.name = mesh.name;
    skinned.userData = mesh.userData;
    skinned.position.copy(mesh.position); skinned.quaternion.copy(mesh.quaternion); skinned.scale.copy(mesh.scale);
    skinned.renderOrder = mesh.renderOrder; skinned.castShadow = mesh.castShadow; skinned.receiveShadow = mesh.receiveShadow;
    skinned.visible = mesh.visible; skinned.layers.mask = mesh.layers.mask;
    skinned.frustumCulled = false;
    // its bounding sphere the geometry's own, unskinned: the renderer reads it only for the sort's depth (culling is
    // off), and a null one makes it skin every vertex on the CPU (SkinnedMesh.computeBoundingSphere) - 3.9 s in the
    // first frame after a board, for the new hull's rigged meshes; a rigid skin's parts move within the hull
    if (!g.boundingSphere) g.computeBoundingSphere();
    skinned.boundingSphere = g.boundingSphere!.clone();
    skinned.bindMode = THREE.DetachedBindMode;
    skinned.bind(rigged.skeleton, identity);
    const before = mesh.onBeforeRender;
    skinned.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      rigged.tick(renderer);
      before.call(this, renderer, scene, camera, geometry, material, group);
    };
    const parent = mesh.parent!;
    const at = parent.children.indexOf(mesh);
    parent.remove(mesh);
    parent.add(skinned);
    // (its place among its siblings kept)
    parent.children.splice(parent.children.indexOf(skinned), 1);
    parent.children.splice(at, 0, skinned);
  }
  return found.length;
}

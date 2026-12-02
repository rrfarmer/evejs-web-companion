import * as THREE from "three";
import { dnaModel, graphicModel } from "../three/hullModel.ts";
import type { HangarGraphics } from "./hangarRegistry.ts";
import { gfx } from "./gfxSettings.ts";
import { sampleGrannyTrack, type GrannyTrack } from "../three/grannyTrack.ts";

type Pose = [number[], number[], number[]];
interface Part { name: string; hull: string; pose: Pose; display?: number[]; background?: boolean; children?: Part[] }

/**
 * EveSOF's GRAPHIC_SETTING_MAP placement condition for the shader quality (gfxSettings: 1 low - TR2SM_3_0_LO, 2 medium -
 * TR2SM_3_0_HI, 3 high - TR2SM_3_0_DEPTH): 0 low only, 1 low or medium, 2 medium, 3 medium or high, 4 high, 5 all, 6
 * reflections only (never). The small docks: mgenh_mh01 (with its mgenh_mh01_fx_01a dock effects) at 3, the
 * mgenh_mh01_simple "potato" at 0.
 */
function shownAtQuality(display: readonly number[] | undefined, quality: number): boolean {
  return (display ?? []).every((filter) => filter === 0 ? quality === 1 : filter === 1 ? quality <= 2 : filter === 2 ? quality === 2
    : filter === 3 ? quality >= 2 : filter === 4 ? quality === 3 : filter === 5);
}
interface Layout { root: string; parts: Part[]; capital?: Pose; paths?: Record<string, number[][]> }

/** A skinned hull's skeleton as the extractor writes it (extract.mjs extractHullSkeleton: <stem>.skeleton.json). */
interface HullSkeleton {
  bones: { name: string; parent: number; position: number[]; orientation: number[]; scaleShear: number[]; inverseWorld: number[] | null; masks: Record<string, number> }[];
  meshes: { name: string | null; count: number; vertexBones: number[] | null }[];
  animations: { name: string; duration: number; tracks: Record<string, { position: GrannyTrack | null; orientation: GrannyTrack | null; scaleShear: GrannyTrack | null }> }[];
}
const skeletons = new Map<string, Promise<HullSkeleton | null>>();
function hullSkeleton(dna: string): Promise<HullSkeleton | null> {
  if (!skeletons.has(dna)) {
    // (a failed read is not kept: the BFF can answer late while it starts)
    let failed = false;
    const read = fetch(`/client-assets/dna/${encodeURIComponent(dna)}`).then((r) => { if (!r.ok) failed = true; return r.ok ? r.json() : null; })
      .then((info: { skeleton?: string | null } | null) => (info?.skeleton ? fetch(info.skeleton).then((r) => { if (!r.ok) failed = true; return r.ok ? r.json() : null; }) : null))
      .catch(() => { failed = true; return null; })
      .then((sk: HullSkeleton | null) => { if (failed) skeletons.delete(dna); return sk; });
    skeletons.set(dna, read);
  }
  return skeletons.get(dna)!;
}

/**
 * The small docks' instanced controller (mgenh_mh01/ctrl/ctrl_dock_mesh_01a_instanced.black, Dock_Mesh_Instanced_CTRL):
 * its one state, inactive, plays each animation on its track mask's layer (Tr2ActionPlayMeshAnimation; a layer's bones
 * are those whose ExtendedData weight for the mask is set). Bones in no layer keep their rest transform.
 */
const INACTIVE_LAYERS = [["InActive", "TrackMask_Hangar"], ["RepairOff", "TrackMask_Repair"], ["ChargingOff", "TrackMask_Charging"], ["HatchOff", "TrackMask_Hatch"]] as const;

/** Each bone's skinning matrix for a pose (its posed world x its bind inverse world), in EVE's space. */
function poseMatrices(sk: HullSkeleton, layers: readonly (readonly [string, string])[]): THREE.Matrix4[] {
  const world: THREE.Matrix4[] = [];
  const v: number[] = [];
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  return sk.bones.map((bone, i) => {
    p.fromArray(bone.position); q.fromArray(bone.orientation).normalize(); s.set(bone.scaleShear[0] ?? 1, bone.scaleShear[4] ?? 1, bone.scaleShear[8] ?? 1);
    for (const [name, mask] of layers) {
      if (!(bone.masks[mask]! > 0)) continue;
      const track = sk.animations.find((a) => a.name === name)?.tracks[bone.name];
      if (!track) continue;
      if (track.position) { sampleGrannyTrack(track.position, 0, v); p.set(v[0]!, v[1]!, v[2]!); }
      if (track.orientation) { sampleGrannyTrack(track.orientation, 0, v); q.set(v[0]!, v[1]!, v[2]!, v[3]!).normalize(); }
      if (track.scaleShear) { sampleGrannyTrack(track.scaleShear, 0, v); s.set(v[0]!, v[4]!, v[8]!); }
    }
    const local = new THREE.Matrix4().compose(p, q, s);
    world[i] = bone.parent >= 0 && world[bone.parent] ? world[bone.parent]!.clone().multiply(local) : local;
    return bone.inverseWorld ? world[i]!.clone().multiply(new THREE.Matrix4().fromArray(bone.inverseWorld)) : world[i]!.clone();
  });
}

/**
 * A background dock's low LOD posed as its instanced controller leaves it: each vertex moved by its bone's skinning
 * matrix (the binding is rigid; the extracted geometry mirrors EVE's z), on a copy of the geometry (the hull's own LOD
 * is shared with the docks that animate).
 */
async function bakeInactivePose(dna: string, low: THREE.Object3D): Promise<void> {
  const sk = await hullSkeleton(dna);
  if (!sk) return;
  // (the hull's LOD meshes can come in after its model: wait for them, a while)
  for (let tries = 0; tries < 240; tries++) {
    if (bakeInactiveMeshes(sk, low)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** The pose baked once per source geometry (the docks share their LOD's). */
const bakedInactive = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

function bakeInactiveMeshes(sk: HullSkeleton, low: THREE.Object3D): number {
  let mats: THREE.Matrix4[] | null = null, normalMats: THREE.Matrix3[] | null = null;
  const v = new THREE.Vector3();
  let posed = 0;
  low.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData.posedInactive) { posed++; return; }
    const position = mesh.geometry.attributes.position;
    if (!position) return;
    const bones = sk.meshes.find((m) => m.count === position.count)?.vertexBones;
    if (!bones) return;
    const kept = bakedInactive.get(mesh.geometry);
    if (kept) { mesh.geometry = kept; mesh.userData.posedInactive = true; posed++; return; }
    mats ??= poseMatrices(sk, INACTIVE_LAYERS);
    normalMats ??= mats.map((m) => new THREE.Matrix3().getNormalMatrix(m));
    const source = mesh.geometry;
    const g = source.clone();
    const move = (name: string, matrices: (THREE.Matrix4 | THREE.Matrix3)[], normal: boolean) => {
      const a = g.attributes[name] as THREE.BufferAttribute | undefined;
      if (!a) return;
      for (let i = 0; i < a.count; i++) {
        const m = matrices[bones[i] ?? 0];
        if (!m) continue;
        v.set(a.getX(i), a.getY(i), -a.getZ(i));
        if (normal) v.applyMatrix3(m as THREE.Matrix3).normalize(); else v.applyMatrix4(m as THREE.Matrix4);
        a.setXYZ(i, v.x, v.y, -v.z);
      }
      a.needsUpdate = true;
    };
    move("position", mats!, false);
    move("normal", normalMats!, true);
    move("tangent", normalMats!, true);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    bakedInactive.set(source, g);
    mesh.geometry = g;
    mesh.userData.posedInactive = true;
    posed++;
  });
  return posed;
}

function applyPose(object: THREE.Object3D, [[x, y, z], [qx, qy, qz, qw], scale]: Pose): void {
  // Extracted geometry mirrors Z. Reflect both the locator position and rotation into that coordinate system.
  object.position.set(x!, y!, -z!);
  object.quaternion.set(-qx!, -qy!, qz!, qw!).normalize();
  object.scale.fromArray(scale);
}

/**
 * hangarView._LoadSOFHangarModel's faction for a modular hangar: hangarRegistry's factionOverrideMap (refineries,
 * engineering complexes), else the structure type's own graphic's SOF faction (GetSofFactionName(outerStationGID): an
 * Astrahus's upwell - the native capital hangar is mgenh_ch01:upwell:generic), else the hangar graphic's.
 */
export async function hangarFaction(graphics: HangarGraphics, graphicFaction: string | null): Promise<string | null> {
  if (graphics.modular?.faction) return graphics.modular.faction;
  const typeID = graphics.modular?.structureTypeID;
  if (typeID) {
    const info = await fetch(`/client-assets/type/${typeID}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { faction?: string | null } | null;
    if (info?.faction) return info.faction;
  }
  return graphicFaction;
}

export async function modularHangar(graphics: HangarGraphics): Promise<THREE.Object3D | null> {
  const response = await fetch(`/client-assets/graphic/${graphics.model}`);
  if (!response.ok) return null;
  const { hangarLayout, faction } = await response.json() as { hangarLayout?: Layout; faction: string };
  // (a faction whose hull is not extracted keeps the graphic's own)
  let material = (await hangarFaction(graphics, faction)) ?? faction;
  let root = material !== faction && hangarLayout ? await dnaModel(`${hangarLayout.root}:${material}:generic`).catch(() => null) : null;
  if (!root) {
    material = faction;
    root = await graphicModel(graphics.model);
  }
  if (!root || !hangarLayout) return root;
  const layout = new THREE.Group();
  layout.name = "Upwell layout";
  const quality = gfx().shaderQuality;
  const addParts = async (parent: THREE.Object3D, parts: Part[]): Promise<void> => {
    await Promise.all(parts.filter((part) => shownAtQuality(part.display, quality)).map(async part => {
      const attachment = new THREE.Group();
      attachment.name = part.name;
      applyPose(attachment, part.pose);
      parent.add(attachment);
      const [model] = await Promise.all([
        dnaModel(`${part.hull}:${material}:generic`).catch(() => material === faction ? null : dnaModel(`${part.hull}:${faction}:generic`).catch(() => null)),
        part.children ? addParts(attachment, part.children) : null,
      ]);
      if (!model) return;
      // These placements are instanced scenery in the client. Keep their low LOD mesh without the dock effects.
      const lod = part.background ? model.getObjectByProperty("type", "LOD") as THREE.LOD | undefined : undefined;
      const low = lod?.levels[Math.min(2, lod.levels.length - 1)]?.object;
      if (low) {
        low.visible = true;
        low.userData.hull = part.hull;
        // (its Dock_Mesh_Instanced_CTRL's one state: the inactive pose, baked - the part never moves)
        void bakeInactivePose(`${part.hull}:${material}:generic`, low).catch(() => {});
      }
      attachment.add(low ?? model);
    }));
  };
  await addParts(layout, hangarLayout.parts);
  if (hangarLayout.capital) {
    const dock = new THREE.Object3D();
    dock.name = "ship_placement";
    applyPose(dock, hangarLayout.capital);
    layout.add(dock);
  }
  root.add(layout);
  // the exit, camera transition and hallway points of the assembled hangar, for the flight between docks
  root.userData.dockPaths = hangarLayout.paths ?? null;
  return root;
}

/**
 * ModularHangarShipBehaviour._CreateDocks: the layout's dock containers by size, small (small_dock_ships and its
 * _potato variant) and medium (medium_dock_ships), in layout order.
 */
export function modularDocks(hangar: THREE.Object3D): { small: THREE.Object3D[]; medium: THREE.Object3D[] } {
  const layout = hangar.getObjectByName("Upwell layout");
  const small: THREE.Object3D[] = [], medium: THREE.Object3D[] = [];
  layout?.traverse((object) => {
    if (object.name === "small_dock_ships" || object.name === "small_dock_ships_potato") small.push(object);
    else if (object.name === "medium_dock_ships") medium.push(object);
  });
  return { small, medium };
}

/**
 * ModularHangarShipBehaviour._CreateDocks: a dock's camera exit point (the camera transition point of its size nearest
 * the dock) and hallway point (the hallway point nearest that), in the scene's coordinates; null without the paths.
 */
export function dockFlightPoints(hangar: THREE.Object3D, dock: THREE.Object3D): { cameraExit: THREE.Vector3; hallway: THREE.Vector3 } | null {
  const paths = hangar.userData.dockPaths as Record<string, number[][]> | null | undefined;
  const size = dock.name.startsWith("medium") ? "medium" : "small";
  const toScene = (p: number[]) => new THREE.Vector3(p[0] ?? 0, p[1] ?? 0, -(p[2] ?? 0));
  const nearest = (set: number[][] | undefined, to: THREE.Vector3) => (set ?? []).map(toScene)
    .reduce<THREE.Vector3 | null>((best, p) => (!best || p.distanceToSquared(to) < best.distanceToSquared(to) ? p : best), null);
  const at = dock.getWorldPosition(new THREE.Vector3());
  const cameraExit = nearest(paths?.[`${size}_dock_camera_transition_points`], at);
  const hallway = cameraExit ? nearest(paths?.hallway_path, cameraExit) : null;
  return cameraExit && hallway ? { cameraExit, hallway } : null;
}

export function modularDock(hangar: THREE.Object3D, kind: NonNullable<HangarGraphics["modular"]>["dock"]): THREE.Object3D | undefined {
  const layout = hangar.getObjectByName("Upwell layout");
  if (kind === "capital") return layout?.getObjectByName("ship_placement");
  const small = layout?.getObjectByName("small_dock_ships") ?? layout?.getObjectByName("small_dock_ships_potato");
  const medium = layout?.getObjectByName("medium_dock_ships");
  return kind === "medium" ? medium ?? small : small ?? medium;
}

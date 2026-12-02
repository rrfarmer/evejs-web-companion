import * as THREE from "three";
import { dnaModel, graphicModel } from "../three/hullModel.ts";
import type { HangarGraphics } from "./hangarRegistry.ts";
import { gfx } from "./gfxSettings.ts";
import { attachMeshRig, hullSkeleton } from "../three/meshRig.ts";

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

/** A dock hull's mesh rig, its LOD meshes taken as they come in (they follow the model; a while). */
async function rigWhenLoaded(dna: string, model: THREE.Object3D): Promise<void> {
  const sk = await hullSkeleton(dna).catch(() => null);
  for (let tries = 0; sk && tries < 120; tries++) {
    attachMeshRig(sk, model);
    await new Promise((r) => setTimeout(r, 1000));
  }
  // (a hull of one bone and no animations - mgenh_mh01_simple, mgenh_pl01, mgenh_ow01, mgenh_ch01: its controllers'
  // mesh animations find nothing to play, natively too; their plays are not kept)
  if (!model.userData.meshRig) {
    delete model.userData.meshRigHost;
    delete model.userData.meshRigQueue;
  }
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
      }
      // (a dock that animates: its hull's bones, for its controllers' mesh animations)
      if (!low) {
        model.userData.meshRigHost = true;
        void rigWhenLoaded(`${part.hull}:${material}:generic`, model);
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

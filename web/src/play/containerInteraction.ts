import { MIN_WARP_DISTANCE } from "../bridge/probeResults.ts";
import { isActiveComponent, type SpaceComponents } from "../space/deployables.ts";
import { distanceMeters, surfaceDistanceMeters } from "../space/overview.ts";
import type { SpaceEntity } from "../store/types.ts";

export const OPEN_CARGO_LABEL = "UI/Commands/OpenCargo";
export const OPEN_CARGO_ICON = "res:/UI/Texture/icons/44_32_35.png";
export const SCOOP_CARGO_LABEL = "UI/Inflight/ScoopToCargoHold";
export const FITTING_SERVICE_LABEL = "UI/Fitting/UseFittingService";

const MISSION_CONTAINER_GROUP = 952;

// Installed spacecomponentsbytype 3698585, itemTrader types among container groups.
const containerTraders = new Set([34498, 34499, 34500, 34501, 34502, 36903, 36904, 36905, 36906, 36907, 40542]);

interface CargoTarget {
  readonly kind: string;
  readonly groupID: number | null;
  readonly typeID: number | null;
}

function isContainer(target: CargoTarget): boolean {
  return target.kind === "container" || target.kind === "wreck";
}

/** selectedItemConst declares the button. OfferOpenCargo determines if it is enabled. */
export function selectedCargo(target: CargoTarget, warping: boolean): "hidden" | "disabled" | "enabled" {
  if (!isContainer(target)) return "hidden";
  return warping || (target.typeID !== null && containerTraders.has(target.typeID)) ? "disabled" : "enabled";
}

/** menusvc.Activate checks surface distance before opening the cargo of a non-mission container. */
export function activateCargoTarget(target: CargoTarget, distance: number): "open" | "approach" | "align" {
  if (!isContainer(target)) return "approach";
  if (distance >= MIN_WARP_DISTANCE) return "align";
  return target.groupID === MISSION_CONTAINER_GROUP ? "approach" : "open";
}

interface ServiceTarget extends CargoTarget {
  readonly ownerID?: number | null;
  readonly componentActive?: boolean;
  readonly isMoribund?: boolean;
}

interface ServiceContext {
  readonly flying: boolean;
  readonly ownerID: number | null;
  readonly warping: boolean;
  readonly distance: number;
  readonly slim?: ReadonlyMap<unknown, unknown>;
}

/** A component defines a slot on the wheel even while its command is unavailable.
 * A depot's fitting service needs an active, unreinforced depot within surface
 * range. Its inventory can be chosen further away and approached on demand. */
export function spaceServices(target: ServiceTarget, components: SpaceComponents, context: ServiceContext) {
  const type = target.typeID;
  const { slim, distance, ownerID, flying, warping } = context;
  const mine = ownerID != null && ownerID === target.ownerID;
  const active = isActiveComponent(components, type, target.componentActive);
  const bay = type === null ? undefined : components.cargoBay.get(type);
  const fittingRange = type === null ? undefined : components.fitting.get(type);
  const reinforcement = slim?.get("component_reinforce");
  const [reinforced] = Array.isArray(reinforcement) ? reinforcement
    : reinforcement && typeof reinforcement === "object" && "items" in reinforcement && Array.isArray(reinforcement.items)
      ? reinforcement.items : [];
  const special = (type !== null && containerTraders.has(type)) ||
    slim?.has("component_underConstruction_progress") || slim?.has("component_underConstruction_completed");
  const ordinary = selectedCargo(target, warping || !flying);
  const access = bay ? flying && active && (mine || bay[1]) : ordinary === "enabled";
  return {
    cargoSlot: !special && (!!bay || ordinary !== "hidden"),
    canOpen: !special && access,
    scoopSlot: type !== null && components.scoop.has(type),
    fittingSlot: fittingRange !== undefined,
    canFit: flying && mine && active && !target.isMoribund && reinforced !== true && reinforced !== 1 &&
      fittingRange !== undefined && distance >= 0 && distance <= fittingRange,
  };
}

type GridItem = Pick<SpaceEntity, "itemID" | "isSelf" | "kind" | "name" | "ownerID" | "position" | "radius" |
  "geometryAvailable" | "typeID" | "groupID" | "categoryID" | "isMoribund" | "componentActive" | "controlTowerID">;

export type ArrayRanges = Readonly<Record<number, Readonly<Record<number, number>>>>;

/** Request operational distance and shield radius only for an open array.
 * A stable key keeps movement from triggering fresh dogma reads. */
export function arrayRangeTypes(entities: readonly GridItem[], temporary: readonly number[]): string {
  if (!temporary.length) return "";
  const types = new Set<number>();
  for (const array of entities) {
    if (array.groupID !== 363 || !array.typeID || !temporary.includes(array.itemID)) continue;
    types.add(array.typeID);
    const tower = array.controlTowerID && entities.find(e => e.itemID === array.controlTowerID);
    if (tower && tower.typeID) types.add(tower.typeID);
  }
  return [...types].sort((a, b) => a - b).join(",");
}

/** inventorysvc.GetInvLocationTreeData puts owned and public bays ahead of the
 * temporary locations. Access and range affect the action, not membership. */
export function gridInventory(entities: readonly GridItem[], components: SpaceComponents, pilotID: number | null, temporary: readonly number[], ranges: ArrayRanges = {}) {
  const own = entities.find(e => e.isSelf);
  const live = new Map<number, GridItem>();
  const result: { entity: GridItem; removable: boolean; surface: number | null; inRange: boolean }[] = [];
  const append = (entity: GridItem, removable: boolean, range: number) => {
    const surface = !own || own.geometryAvailable === false || entity.geometryAvailable === false ? null :
      surfaceDistanceMeters(own.position, own.radius, entity.position, entity.radius);
    // BaseCelestialContainer.IsInRange also accepts the linked tower's shield.
    const tower = entity.groupID === 363 && entity.controlTowerID && entities.find(e => e.itemID === entity.controlTowerID);
    const shield = !!(own && tower && tower.typeID && !tower.isMoribund && tower.geometryAvailable !== false &&
      distanceMeters(own.position, tower.position) < (ranges[tower.typeID]?.[680] ?? 0));
    const inRange = surface !== null && (surface <= range || shield) && isActiveComponent(components, entity.typeID, entity.componentActive);
    result.push({ entity, removable, surface, inRange });
  };
  for (const e of entities) {
    if (e.isSelf || e.isMoribund) continue;
    const bay = e.typeID === null ? undefined : components.cargoBay.get(e.typeID);
    if (bay) {
      if (bay[1] || (pilotID !== null && pilotID === e.ownerID)) append(e, false, bay[0]);
    } else if (temporary.length && (e.kind === "container" || e.kind === "wreck" || e.categoryID === 6 || e.groupID === 363)) live.set(e.itemID, e);
  }
  for (const id of temporary) {
    const item = live.get(id);
    if (item) append(item, true, item.groupID === 363 && item.typeID ? ranges[item.typeID]?.[715] ?? 2500 : 2500);
    live.delete(id);
  }
  return result;
}

/** Explicit tree commands keep their destination through the inventory read.
 * Space commands use Inventory.OpenOrShow's primary tree preferences. */
export function primaryInventory(treeVisible: boolean, alwaysSeparate: boolean, requested?: "primary" | "secondary"): boolean {
  return requested ? requested === "primary" : treeVisible && !alwaysSeparate;
}

import { MIN_WARP_DISTANCE } from "../bridge/probeResults.ts";
import { isActiveComponent, type SpaceComponents } from "../space/deployables.ts";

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

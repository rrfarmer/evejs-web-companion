// ballparkCommon.docking (3698585): whether a ship can dock in a structure (CanDock), from the installed client's
// tables and each structure type's directional undock locators, read by Gridcheck (unit 13915,
// tools/gridcheck-plugin/probes/docked-structure-undock-categories.py).

export type UndockCategory = "small" | "large" | "capital" | "supercapital" | "undockPoint";

/** GetUndockDirections: the undock categories of each structure type's locators. */
const STRUCTURE_UNDOCK_CATEGORIES: Readonly<Record<number, readonly UndockCategory[]>> = {
  35825: ["large", "small"],
  35826: ["capital", "large", "small"],
  35827: ["capital", "large", "small", "supercapital"],
  35832: ["large", "small"],
  35833: ["capital", "large", "small"],
  35834: ["capital", "large", "small", "supercapital"],
  35835: ["large", "small"],
  35836: ["capital", "large", "small"],
  37535: ["large", "small"],
  37536: ["large", "small"],
  40340: ["capital", "large", "small", "supercapital"],
  45006: ["capital", "large", "small", "supercapital"],
  46363: ["undockPoint"],
  46364: ["undockPoint"],
  47512: ["capital", "large", "small"],
  47513: ["capital", "large", "small"],
  47514: ["capital", "large", "small"],
  47515: ["capital", "large", "small"],
  47516: ["capital", "large", "small"],
  71116: ["capital", "large", "small"],
  71117: ["capital", "large", "small"],
  71118: ["capital", "large", "small"],
  71119: ["capital", "large", "small"],
  78260: ["large", "small"],
  79172: ["large", "small"],
};

/** GROUP_MAPPING: a ship group's undock category; any other group is small (DEFAULT_MAPPING). */
const SHIP_GROUP_CATEGORY: Readonly<Record<number, UndockCategory>> = {
  27: "large",
  28: "large",
  30: "supercapital",
  380: "large",
  381: "large",
  485: "capital",
  513: "large",
  547: "capital",
  659: "supercapital",
  883: "capital",
  898: "large",
  900: "large",
  902: "large",
  941: "large",
  1202: "large",
  1538: "capital",
  4594: "capital",
  5120: "capital",
};

/** ONE_WAY_UNDOCKS_BY_STRUCTURE_TYPE: categories that may undock but not dock. */
const ONE_WAY_UNDOCKS: Readonly<Record<number, readonly UndockCategory[]>> = {
  35825: ["capital", "supercapital"],
  35826: ["capital", "supercapital"],
  35827: ["supercapital"],
};

/** EXCLUDED_DOCKS_BY_STRUCTURE_TYPE: ship groups that may not dock. */
const EXCLUDED_DOCKS: Readonly<Record<number, readonly number[]>> = {
  35836: [547, 5120, 1538, 485, 4594],
  78260: [513, 902],
  79172: [513, 902],
};

/** EveSharper's NpcStationDockingRules permits a ship already inside to leave. */
export function stationDockingRestriction(groupID: number | null | undefined): string | null {
  const hull = groupID === 30 ? "titan" : groupID === 659 ? "supercarrier" : null;
  return hull ? `Your ${hull} cannot dock at NPC stations. You need docking access to a structure that accepts supercapitals, such as a Keepstar.` : null;
}

/** CanDock(typeID, shipTypeID), with the ship's group in place of its type. */
export function canDockInStructure(structureTypeID: number, shipGroupID: number | null): boolean {
  const directions = STRUCTURE_UNDOCK_CATEGORIES[structureTypeID] ?? [];
  const category = (shipGroupID !== null ? SHIP_GROUP_CATEGORY[shipGroupID] : undefined) ?? "small";
  if (!directions.includes(category)) return false;
  if (shipGroupID !== null && (EXCLUDED_DOCKS[structureTypeID] ?? []).includes(shipGroupID)) return false;
  return !(ONE_WAY_UNDOCKS[structureTypeID] ?? []).includes(category);
}

import { CARGO_HOLD, SHIP_HOLDS } from "../bridge/shipHolds.ts";
import type { FittingState, OpenShipState } from "../store/types.ts";

// eveCommands.Open…OfActiveShip opens a separate, toggleable view. Keep flag,
// attribute and localization lookups in the same table as the cargo tracker.
const commands = {
  OpenCargoHoldOfActiveShip: ["cargo", "Cargo hold"],
  OpenDroneBayOfActiveShip: ["drone", "Drone bay"],
  OpenFighterBayOfActiveShip: ["fighter", "Fighter bay"],
  OpenFuelBayOfActiveShip: ["fuel", "Fuel bay"],
  OpenGeneralMiningHoldOfActiveShip: ["ore", "Mining hold"],
  OpenMineralHoldOfActiveShip: ["mineral", "Mineral hold"],
  OpenPlanetaryCommoditiesHoldOfActiveShip: ["planetary", "Planetary commodities hold"],
  OpenAmmoHoldOfActiveShip: ["ammo", "Ammo hold"],
  OpenFleetHangarOfActiveShip: ["fleet", "Fleet hangar"],
  OpenShipMaintenanceOfBayActiveShip: ["shipMaintenance", "Ship maintenance bay"],
  OpenInfrastructureBayOfActiveShip: ["colony", "Infrastructure hold"],
  OpenFrigateEscapeBay: ["frigateEscape", "Frigate escape bay"],
} as const;

export function activeHoldCommand(cmd: string) {
  if (!Object.hasOwn(commands, cmd)) return null;
  const [key, title] = commands[cmd as keyof typeof commands];
  const def = key === "cargo" ? CARGO_HOLD : SHIP_HOLDS.find(h => h.bayKey === key)!;
  return { key, title, label: def.label, attributeID: def.attributeID };
}

export type HoldTarget = NonNullable<ReturnType<typeof activeHoldCommand>>;
type Attributes = Readonly<Record<number, number | null>>;

export function holdAccess(hold: HoldTarget, attributes: Attributes | null | undefined, modular = false) {
  if (hold.attributeID === null || (attributes?.[hold.attributeID] ?? 0) > 0 ||
      (hold.key === "drone" && modular)) return "open";
  if (hold.key === "drone") return "ShipHasNoDroneBay";
  if (hold.key === "fighter") return "ShipHasNoFighterBay";
  return "unavailable";
}

// These already arrive in loadMiningHolds and loadDrones in space.
const separateReads = new Set(["cargo", "ore", "gas", "ice", "asteroid", "drone"]);
// TreeDataShip.GetChildren applies a fixed order independent of label or cargo flag.
const treeOrder = ["cargo", "drone", "fighter", "shipMaintenance", "frigateEscape", "fleet", "fuel", "ore", "asteroid", "ice", "gas", "mineral",
  "salvage", "ship", "smallShip", "mediumShip", "largeShip", "industrialShip", "ammo", "commandCenter", "planetary", "quafe", "corpse",
  "booster", "subsystem", "mobileDepot", "colony", "expedition"];
export function treeRank(key: string): number {
  const index = treeOrder.indexOf(key);
  return index < 0 ? treeOrder.length : index;
}
// The menu and hold tracker follow the flying hull, even before its bay
// contents arrive. A service flag (907 or 911) is never a volume in m³.
export function hudBayReadings(shipID: number, fit: Pick<FittingState, "activeShipID" | "shipAttributes">,
  open: Pick<OpenShipState, "itemID" | "bays"> | null) {
  const bays = new Map<string, { key: string; used: number | null; capacity: number | null }>();
  if (fit.activeShipID === shipID && fit.shipAttributes) {
    for (const { bayKey: key, attributeID } of SHIP_HOLDS) {
      if (key && attributeID && (fit.shipAttributes[attributeID] ?? 0) > 0) bays.set(key, { key, used: null, capacity: null });
    }
  }
  if (open?.itemID === shipID) {
    for (const { key, present, capacity } of open.bays) {
      if (present !== true) continue;
      bays.set(key, { key, used: capacity?.used ?? null, capacity: capacity?.capacity ?? null });
    }
  }
  return [...bays.values()];
}

export function additionalSpaceBays(attributes: Attributes | null | undefined, windowBay: string | null) {
  // The cargo button opens the ship tree, which includes every fitted hold.
  const only = windowBay === "cargo" ? null : windowBay;
  return SHIP_HOLDS.flatMap(hold => {
    const key = hold.bayKey;
    if (!key || separateReads.has(key) || (only && key !== only)) return [];
    return only || (attributes?.[hold.attributeID!] ?? 0) > 0 ? [key] : [];
  });
}

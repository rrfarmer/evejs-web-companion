// The fitting window's module browser: which types its filters let through (fittingScreen/browsers/filtering.py
// GetValidTypeIDs, fittingSearchUtil.SearchFittingHelper, shipfitting/fittingStuff.py), and the market's groups it lists
// them under (hardwareBrowser.HardwareBrowserListProvider).
//
// The client holds every type's facts. The page asks for them, 50 types at a time, so a market group not opened yet is
// judged by a few of its types (SAMPLES): the types of one group go in the same slot. An opened group's and a search's
// types are all asked, and judged each.

import type { DogmaTypeFacts } from "../bridge/dogma/location.ts";
import { getDogmaTypes, type ApiOptions, type MarketGroupNode, type MarketTypeMatch } from "../app/api.ts";
import { CAPITAL_GROUPS, MAX_NON_CAPITAL_MODULE_SIZE } from "../bridge/dogma/simulation.ts";
import type { ModuleFilters } from "./fittingPanels.ts";
import { decodeFittingChargeType } from "./dragDrop.ts";

/** appConst.marketCategory*: the browser's roots, and the group it leaves out (bannedMarketGroups). */
export const MARKET_SHIP_EQUIPMENT = 9;
export const MARKET_SHIP_MODIFICATIONS = 955;
export const MARKET_DRONES = 157;
export const MARKET_SPECIAL_ASSETS = 1659;
export const MARKET_MUTAPLASMIDS = 2436;

/** A module dragged out of the browser (GenericMarketItem's drag data): its type alone. */
export const FITTING_MODULE_DRAG_MIME = "application/x-companion-fitting-module";
/** The type dragged, or null (written as a charge's is). */
export const decodeFittingModuleType = decodeFittingChargeType;

const EFFECT_LOW = 11, EFFECT_HIGH = 12, EFFECT_MID = 13, EFFECT_RIG = 2663, EFFECT_SUBSYSTEM = 3772;
const EFFECT_LAUNCHER = 40, EFFECT_TURRET = 42;
const CATEGORY_MODULE = 7, CATEGORY_CHARGE = 8, CATEGORY_DRONE = 18, CATEGORY_STRUCTURE = 65, CATEGORY_STRUCTURE_MODULE = 66, CATEGORY_FIGHTER = 87;
const ATTR = {
  low: 12, mid: 13, high: 14, rig: 1137, launchers: 101, turrets: 102, rigSize: 1547, droneCapacity: 283, fighterCapacity: 2055,
  cpu: 50, power: 30, upgradeCost: 1153, volume: 161, techLevel: 422, metaLevel: 633,
} as const;

export type HardwareSlot = "low" | "mid" | "high" | "rig" | "subsystem" | "drone" | "fighter" | "charge" | null;

/** GetSlotTypeForModuleType, IsDrone, IsFighter and IsCharge. */
export function hardwareSlot(facts: DogmaTypeFacts): HardwareSlot {
  if (facts.categoryID === CATEGORY_DRONE) return "drone";
  if (facts.categoryID === CATEGORY_FIGHTER) return "fighter";
  if (facts.categoryID === CATEGORY_CHARGE) return "charge";
  if (facts.effects.includes(EFFECT_HIGH)) return "high";
  if (facts.effects.includes(EFFECT_MID)) return "mid";
  if (facts.effects.includes(EFFECT_LOW)) return "low";
  if (facts.effects.includes(EFFECT_RIG)) return "rig";
  if (facts.effects.includes(EFFECT_SUBSYSTEM)) return "subsystem";
  return null;
}

const attribute = (facts: DogmaTypeFacts, id: number): number | null => facts.attributes.find(([attributeID]) => attributeID === id)?.[1] ?? null;

/** What the ship is, for the "can be fitted to the ship" filter. */
export interface HardwareShip {
  readonly typeID: number;
  readonly facts: DogmaTypeFacts;
  /** IsModularShip: a ship of subsystems, whose slots its subsystems give. */
  readonly modular: boolean;
}

/**
 * The "ship" filter of GetValidTypeIDs: its groups and types, the rig's size, a capital module on a smaller
 * hull (fittingStuff.IsModuleTooBigForShip), the drone bay, and a slot of its kind.
 */
export function shipTakes(ship: HardwareShip, type: DogmaTypeFacts): boolean {
  const groups = type.fitsShipGroups ?? [], types = type.fitsShipTypes ?? [];
  if ((groups.length > 0 || types.length > 0) && !groups.includes(ship.facts.groupID ?? -1) && !types.includes(ship.typeID)) return false;
  const structure = ship.facts.categoryID === CATEGORY_STRUCTURE;
  if (structure !== (type.categoryID === CATEGORY_STRUCTURE_MODULE) && type.categoryID !== CATEGORY_FIGHTER) return false;
  if (!structure && !CAPITAL_GROUPS.has(ship.facts.groupID ?? -1) && (attribute(type, ATTR.volume) ?? 0) > MAX_NON_CAPITAL_MODULE_SIZE) return false;
  const slot = hardwareSlot(type);
  if (slot === "drone") return ship.modular || (attribute(ship.facts, ATTR.droneCapacity) ?? 0) > 0;
  if (slot === "fighter") return (attribute(ship.facts, ATTR.fighterCapacity) ?? 0) > 0;
  if (slot === "subsystem") return ship.modular;
  if (slot === "rig" && attribute(ship.facts, ATTR.rigSize) !== attribute(type, ATTR.rigSize)) return false;
  if (slot === null || slot === "charge" || ship.modular) return true;
  const places = type.effects.includes(EFFECT_TURRET) ? ATTR.turrets : type.effects.includes(EFFECT_LAUNCHER) ? ATTR.launchers : ATTR[slot];
  return (attribute(ship.facts, places) ?? 0) > 0;
}

/** What is left of the ship's CPU, power grid and calibration (GetCpuAndPowerLeft), in a simulation. */
export interface HardwareResources {
  readonly cpu: number;
  readonly power: number;
  readonly calibration: number;
}

/** GetValidTypeIDs for one type: every filter set lets it through. `skilled` is null while the skills are not read. */
export function hardwareShown(
  type: DogmaTypeFacts, filters: ModuleFilters, ship: HardwareShip | null, left: HardwareResources | null, skilled: boolean | null,
): boolean {
  if (filters.ship && ship !== null && !shipTakes(ship, type)) return false;
  // DoSlotTypeFiltering: with no slot set, every slot's; the rig filter lets the subsystems through too.
  if (filters.low || filters.mid || filters.high || filters.rig || filters.drones) {
    const slot = hardwareSlot(type);
    const through = slot === "low" ? filters.low : slot === "mid" ? filters.mid : slot === "high" ? filters.high
      : slot === "rig" || slot === "subsystem" ? filters.rig : slot === "drone" || slot === "fighter" ? filters.drones : false;
    if (!through) return false;
  }
  if (filters.skills && skilled === false) return false;
  if (filters.resources && left !== null) {
    if ((attribute(type, ATTR.cpu) ?? 0) > left.cpu) return false;
    if ((attribute(type, ATTR.power) ?? 0) > left.power) return false;
    if ((attribute(type, ATTR.upgradeCost) ?? 0) > left.calibration) return false;
  }
  return true;
}

/** One market group of the browser, its groups in their order, and the types it holds itself. */
export interface HardwareGroup {
  readonly id: number;
  readonly name: string;
  readonly icon: string | null;
  readonly groups: readonly HardwareGroup[];
  readonly types: readonly MarketTypeMatch[];
}

/** SortScolllist: the groups with groups before those with types, each by name. */
export function sortedGroups<T extends { readonly name: string; readonly types: readonly unknown[] }>(groups: readonly T[]): T[] {
  return [...groups].sort((a, b) => Number(a.types.length > 0) - Number(b.types.length > 0) || a.name.localeCompare(b.name));
}

export interface HardwareReads {
  readonly groups: (parentID: number) => Promise<readonly MarketGroupNode[]>;
  readonly types: (groupID: number) => Promise<{ readonly types: readonly MarketTypeMatch[] }>;
}

/** The market's tree under a root, whole, as marketutils.GetMarketGroups holds it. */
export async function readHardwareTree(rootID: number, reads: HardwareReads): Promise<readonly HardwareGroup[]> {
  const nodes = (await reads.groups(rootID)).filter((node) => node.marketGroupID !== MARKET_MUTAPLASMIDS);
  return sortedGroups(await Promise.all(nodes.map(async (node): Promise<HardwareGroup> => {
    const [groups, own] = await Promise.all([
      readHardwareTree(node.marketGroupID, reads),
      node.hasTypes ? reads.types(node.marketGroupID) : null,
    ]);
    return { id: node.marketGroupID, name: node.name, icon: node.iconFile ?? null, groups, types: own?.types ?? [] };
  })));
}

/** Every type under a group, its groups' with its own. */
export function typesUnder(group: HardwareGroup): readonly MarketTypeMatch[] {
  return group.groups.length === 0 ? group.types : [...group.types, ...group.groups.flatMap(typesUnder)];
}

const SAMPLES = 3;
/**
 * GetSubfoldersForScrolllist's order of the types in no folder: those that are no variation first, then by meta group
 * (Tech I, Tech II). The facts hold the levels, not the parent: a variation has a meta level above nought.
 */
export function typeOrder(facts: DogmaTypeFacts | null | undefined): number {
  if (!facts) return 0;
  const tech = attribute(facts, ATTR.techLevel) ?? 1;
  return tech > 1 ? tech : (attribute(facts, ATTR.metaLevel) ?? 0) > 0 ? 1 : 0;
}

/** A few types of each group that holds types: the first, the last and one between. */
export function sampleTypes(groups: readonly HardwareGroup[]): number[] {
  return groups.flatMap((group) => {
    const at = new Set([0, group.types.length >> 1, group.types.length - 1].slice(0, SAMPLES).filter((i) => i >= 0 && i < group.types.length));
    return [...[...at].map((i) => group.types[i]!.typeID), ...sampleTypes(group.groups)];
  });
}

export const isModuleCategory = (categoryID: number | null): boolean => categoryID === CATEGORY_MODULE || categoryID === CATEGORY_STRUCTURE_MODULE;

/** The types' facts read so far; null for a type the tables do not know. Static data, kept while the page is open. */
export const hardwareFacts = new Map<number, DogmaTypeFacts | null>();
/** Reads the facts not held yet, 50 types a read and four reads at a time; `onPart` after each four. */
export async function readHardwareFacts(typeIDs: readonly number[], options: ApiOptions, onPart: () => void = () => {}): Promise<void> {
  const wanted = [...new Set(typeIDs)].filter((typeID) => !hardwareFacts.has(typeID));
  const parts = Array.from({ length: Math.ceil(wanted.length / 50) }, (_, i) => wanted.slice(i * 50, i * 50 + 50));
  for (let at = 0; at < parts.length; at += 4) {
    await Promise.all(parts.slice(at, at + 4).map(async (part) => {
      const read = await getDogmaTypes(part, [], options);
      if (read.available) for (const typeID of part) hardwareFacts.set(typeID, read.types[typeID] ?? null);
    }));
    onPart();
  }
}

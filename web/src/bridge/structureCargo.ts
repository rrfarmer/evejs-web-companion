import type { FittingState, InventoryItemRow } from "../store/types.ts";
import type { Ask } from "./ask.ts";
import { decodeInventoryRowsChecked } from "./inventoryShip.ts";
import { mergeStacks, moveItems, stackAll } from "./inventoryWrites.ts";
import { readRowField, unwrapLong } from "./wire.ts";

// treeData.TreeDataStructure.GetChildren and the dockable StructureBay controllers.
// These are structure flags. A ship's fuel and ammunition holds have different flags.
export const STRUCTURE_BAYS = [
  { flag: 5, label: "UI/Ship/AmmoHold", name: "Ammo Hold", icon: "itemHangar" },
  { flag: 158, label: "UI/Ship/FighterBay", name: "Fighter Bay", icon: "dronebay" },
  { flag: 172, label: "UI/Ship/FuelBay", name: "Fuel Bay", icon: "fuelbay" },
  { flag: 180, label: "UI/Ship/StructureDeedBay", name: "Quantum Core Room", icon: "fuelbay" },
] as const;
export type StructureBayFlag = typeof STRUCTURE_BAYS[number]["flag"];
export const STRUCTURE_HANGAR = 4;
export type StructurePlace = StructureBayFlag | typeof STRUCTURE_HANGAR;

export function structureBayAccepts(flag: StructureBayFlag, item: InventoryItemRow): boolean {
  switch (flag) {
    case 5: return item.categoryID === 8;
    case 158: return item.categoryID === 87;
    case 172: return item.groupID === 1136;
    case 180: return item.groupID === 4086;
  }
}

export interface StructureCargo {
  structureID: number;
  typeID: number;
  ownerID: number;
  pilotID: number;
  fighterCapacity: number;
  rows: readonly InventoryItemRow[];
}

export function structurePlaces(capacity: number): StructurePlace[] {
  return [STRUCTURE_HANGAR, ...STRUCTURE_BAYS.filter(b => b.flag !== 158 || capacity > 0).map(b => b.flag)];
}

/** Use the same cargo snapshot for occupied volume and the partial-stack prompt.
 * A missing unit volume must not be counted as spare room. */
export function structureBayVolume(rows: readonly InventoryItemRow[]): number | null {
  let used = 0;
  for (const { quantity, volume } of rows) {
    if (volume == null || !Number.isFinite(volume) || volume < 0) return null;
    used += quantity * volume;
  }
  return used;
}

/** The server reserves against the active gunner's fitted capacity. A
 * previous hull's attributes must never override this structure's base. */
export function fittedFighterCapacity(structureID: number, fit: Pick<FittingState, "activeShipID" | "shipAttributes">): number | null {
  const value = fit.activeShipID === structureID ? fit.shipAttributes?.[2055] : null;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

interface CargoReader {
  ask: Ask;
  current: () => void;
  capacity: (typeID: number) => Promise<number>;
  volumes: (types: readonly number[]) => Promise<Record<string, number>>;
}

export async function readStructureCargo(reader: CargoReader, structureID: number, pilotID: number): Promise<StructureCargo> {
  const { ask, current } = reader;
  current();
  const root = await ask("invbroker", "GetSelfInvItem", [], null, structureID);
  current();
  const field = (name: string) => Number(unwrapLong(readRowField(root, name)));
  const ownerID = field("ownerID"), typeID = field("typeID");
  if (field("itemID") !== structureID || !(structureID > 0 && pilotID > 0) ||
      !Number.isSafeInteger(ownerID) || ownerID <= 0 || !Number.isSafeInteger(typeID) || typeID <= 0) {
    throw new Error("Could not identify the controlled structure.");
  }
  const fighterCapacity = await reader.capacity(typeID);
  current();
  const lists = await Promise.all(structurePlaces(fighterCapacity).map(async flag => {
    const answer = await ask("invbroker", "List", [], { flag }, structureID);
    current();
    const items = decodeInventoryRowsChecked(answer);
    if (!items) throw new Error("Could not read the structure inventory.");
    const owner = flag === STRUCTURE_HANGAR ? pilotID : ownerID;
    return items.filter(r => r.locationID === structureID && r.ownerID === owner && r.flagID === flag);
  }));
  const items = lists.flat();
  if (new Set(items.map(r => r.itemID)).size !== items.length) throw new Error("Items changed location during the read. Refresh the inventory.");
  const volumes = await reader.volumes([...new Set(items.map(i => i.typeID))]);
  current();
  return { structureID, typeID, ownerID, pilotID, fighterCapacity,
    rows: items.map(row => ({ ...row, volume: volumes[row.typeID] ?? null })) };
}

export type StructureOrder =
  | { kind: "stack"; flag: 172 }
  | { kind: "move"; to: StructurePlace; rows: readonly InventoryItemRow[]; quantity?: number; mergeInto?: number };

export function checkedStructureRows(cargo: StructureCargo, requested: readonly InventoryItemRow[]): InventoryItemRow[] {
  if (!requested.length || new Set(requested.map(r => r.itemID)).size !== requested.length) {
    throw new Error("Select one or more stacks.");
  }
  const inventory = new Map(cargo.rows.map(row => [row.itemID, row]));
  const source = requested[0]!.flagID;
  return requested.map(item => {
    const row = inventory.get(item.itemID);
    if (!row || row.typeID !== item.typeID || row.quantity !== item.quantity || row.flagID !== item.flagID ||
        row.flagID !== source || item.locationID !== cargo.structureID || row.locationID !== cargo.structureID || row.ownerID !== item.ownerID ||
        row.ownerID !== (source === STRUCTURE_HANGAR ? cargo.pilotID : cargo.ownerID)) {
      throw new Error("The selected stacks changed. Refresh the inventory and select them again.");
    }
    return row;
  });
}

/** Both sides use the same bound inventory. Access and capacity are checked at the server's write. */
export async function changeStructureCargo(act: Ask, cargo: StructureCargo, order: StructureOrder): Promise<void> {
  const id = cargo.structureID;
  if (order.kind === "stack") {
    return stackAll(act, id, { kind: "structureBay", flag: 172 });
  }
  const { to, quantity, mergeInto } = order;
  const rows = checkedStructureRows(cargo, order.rows);
  const first = rows[0]!;
  const from = first.flagID;
  const places = structurePlaces(cargo.fighterCapacity);
  if (!places.includes(to) || !places.some(p => p === from) || from === 180) {
    throw new Error("This bay is unavailable for that move.");
  }
  if (from !== STRUCTURE_HANGAR && to !== STRUCTURE_HANGAR && !(from === 172 && to === 172)) {
    throw new Error("Move the items to the item hangar first.");
  }
  if (to !== STRUCTURE_HANGAR && !rows.every(item => structureBayAccepts(to, item))) {
    throw new Error("That type of item does not belong in this bay.");
  }
  if (quantity !== undefined && (rows.length !== 1 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > first.quantity)) {
    throw new Error("Choose a whole quantity from one stack.");
  }
  if (to === 180 && (rows.length !== 1 || (quantity ?? first.quantity) !== 1 || cargo.rows.some(r => r.flagID === 180))) {
    throw new Error("Install one Quantum Core in an empty core room.");
  }
  if (mergeInto !== undefined) {
    const other = cargo.rows.find(r => r.itemID === mergeInto);
    if (rows.length !== 1 || !other || other.flagID !== to || other.typeID !== first.typeID ||
        other.singleton || first.singleton || (to !== 172 && from !== 172)) {
      throw new Error("Choose another stack of the same fuel.");
    }
    return mergeStacks(act, id, id, first.itemID, other.itemID, quantity ?? first.quantity);
  }
  if (from === to && (from !== 172 || quantity === undefined || quantity >= first.quantity)) {
    throw new Error("Choose a smaller quantity to split off this stack.");
  }
  return moveItems(act, id, to === STRUCTURE_HANGAR ? { kind: "hangar" } : { kind: "structureBay", flag: to },
    id, rows, quantity ?? null);
}

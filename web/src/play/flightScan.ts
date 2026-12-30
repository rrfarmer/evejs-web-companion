import type { CargoScanWindow, ShipScanWindow } from "../app/flow.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import type { WordsState } from "../store/names.ts";
import type { WindowRect } from "../ui/windowResize.ts";

export type FlightScan = CargoScanWindow | ShipScanWindow;
export type ScanGroup = "shipscan" | "cargoscanner";
export const scanGroup = (scan: FlightScan): ScanGroup => "groups" in scan ? "shipscan" : "cargoscanner";
export const scanID = (scan: FlightScan) => `${scanGroup(scan)}:${scan.targetID}`;
export const scanTexture = (group: ScanGroup) =>
  group === "shipscan" ? "res:/ui/Texture/WindowIcons/shipScan.png" : "res:/ui/Texture/WindowIcons/cargoScan.png";

const slotHeaders: Readonly<Record<string, readonly [number | null, string, string]>> = {
  "High slots": [14, "UI/InfoWindow/FittingHighPowerSlot", "High Power Slots"],
  "Medium slots": [13, "UI/InfoWindow/FittingMediumPowerSlots", "Medium Power Slots"],
  "Low slots": [12, "UI/InfoWindow/FittingLowPowerSlots", "Low Power Slots"],
  Subsystems: [1366, "UI/InfoWindow/FittingSubsystemSlots", "Subsystem Slots"],
  "Rig slots": [1154, "UI/Corporations/Wars/Killmails/RigSlots", "Rig Slots"],
  "Service slots": [2056, "UI/InfoWindow/FittingServiceSlots", "Service Slots"],
  Charges: [null, "UI/Common/ItemTypes/Charges", "Charges"],
  Other: [null, "UI/Common/Other", "Other"],
};
export const SCAN_ATTRIBUTES = Object.values(slotHeaders).flatMap(([id]) => id === null ? [] : [id]);
const prefix = "UI/Ship/ShipScan/";
export const SCAN_WORDS = [
  "UI/Inflight/ScanWindowName", "UI/Inflight/ScanResult", "UI/Common/Buttons/Close",
  "UI/Inventory/NumItems", "UI/Inventory/NumItemsAndSelected", "UI/Inventory/EstIskPrice",
  ...Object.values(slotHeaders).map(([, path]) => path),
  ...["FoundTypes", "BlueprintOriginal", "BlueprintCopy", "ShipNameCargo", "hdrCargoScan", "NoBookmarksFound",
    "CapacityResults", "hdrModulesFitted", "hintNoModulesDetected"].map(key => prefix + key),
];

type TypeName = (id: number) => string;
export function scanWords(templates: WordsState["templates"], typeName: TypeName) {
  return (path: string, fallback: string, args: Record<string, number | string> = {}) => {
    const raw = templates[path];
    return (raw && plainText(formatTemplate(raw, args, { nameOf: (_, id) => typeName(id) })).trim()) || fallback;
  };
}
type Say = ReturnType<typeof scanWords>;

export function scanTitle(scan: FlightScan, typeName: TypeName, say: Say) {
  const target = scan.targetName?.trim() || (scan.targetTypeID ? typeName(scan.targetTypeID) : `Target ${scan.targetID}`);
  if ("groups" in scan) {
    const title = say("UI/Inflight/ScanResult", "Scan Result");
    return say("UI/Inflight/ScanWindowName", `${target} ${title}`, { itemName: target, title });
  }
  return say(prefix + "ShipNameCargo", `${target} Cargo Scan Results [${scan.rows.length}]`,
    { shipName: target, cargoListLen: scan.rows.length });
}

export interface ScanLine {
  readonly typeID: number;
  readonly quantity: number;
  readonly blueprint: "original" | "copy" | null;
  readonly label: string;
  readonly header?: { name: string; label: string; attributeID: number | null };
}

/** A fitted item has its own row, even when two modules share a weapon bank.
 * Charges are already distinct by type. Only unslotted items show a stack count. */
export function hardwareLines(scan: ShipScanWindow, typeName: TypeName, say: Say): ScanLine[] {
  return scan.groups.flatMap(group => {
    const [attributeID, path, fallback] = slotHeaders[group.name] ?? slotHeaders.Other!;
    const header = { name: group.name, label: say(path, fallback), attributeID };
    const rows: ScanLine[] = [];
    for (const entry of [...group.rows].sort((a, b) => typeName(a.typeID).localeCompare(typeName(b.typeID)))) {
      const { typeID } = entry;
      const name = typeName(typeID);
      const count = entry.quantity ?? 1;
      // A rack has at most eight positions. Keep an impossible count as a
      // single stack so corrupt data cannot allocate an arbitrarily large list.
      const single = attributeID !== null && count <= 8;
      for (let i = 0; i < (single ? count : 1); i++) {
        rows.push({ typeID, quantity: single ? 1 : count, blueprint: null,
          label: single || entry.quantity === null ? name : `${count}x ${name}`,
          ...(rows.length ? {} : { header }) });
      }
    }
    return rows;
  });
}

/** Preserve the server's stack order. The same type can be in multiple stacks
 * and a negative singleton flag means one item, including a blueprint copy. */
export function cargoLines(scan: CargoScanWindow, typeName: TypeName, say: Say,
  facts: ReadonlyMap<number, { readonly categoryID: number | null } | null>): ScanLine[] {
  return scan.rows.map(({ typeID, quantity }) => {
    const blueprint = facts.get(typeID)?.categoryID === 9 ? (quantity === -2 ? "copy" : "original") : null;
    const qty = Math.max(1, quantity);
    const label = blueprint === "copy" ? "BlueprintCopy" : blueprint ? "BlueprintOriginal" : "FoundTypes";
    const suffix = blueprint === "copy" ? " (Copy)" : blueprint ? " (Original)" : "";
    const fallback = `${qty.toLocaleString("en-US")} ${typeName(typeID)}${suffix}`;
    return { typeID, quantity: qty, blueprint, label: say(prefix + label, fallback, { qty, typeID }) };
  });
}

export function scanValue(lines: readonly ScanLine[], selected: ReadonlySet<number>, prices: ReadonlyMap<number, number | null>) {
  return lines.reduce((sum, row, index) =>
    row.blueprint === "copy" || (selected.size && !selected.has(index))
      ? sum : sum + (prices.get(row.typeID) ?? 0) * row.quantity, 0);
}

export function scanCapacitor(scan: ShipScanWindow, say: Say) {
  const full = scan.capacitorCharge, total = scan.capacitorCapacity;
  const fraction = total ? Math.max(0, Math.min(1, full / total)) : 1;
  const reading = say(prefix + "CapacityResults", `${full.toFixed(2)}/${total.toFixed(2)} GJ`, { full, total, units: "GJ" });
  return { reading, percent: Math.floor(100 * fraction) };
}

export interface ScanSelection {
  readonly anchor: number | null;
  readonly indices: ReadonlySet<number>;
}

export const noScanSelection: ScanSelection = { anchor: null, indices: new Set() };

export function selectScanRow(selection: ScanSelection, index: number, toggle: boolean, range: boolean): ScanSelection {
  const indices = new Set(toggle ? selection.indices : []);
  if (range && selection.anchor !== null) {
    const anchor = selection.anchor;
    for (let i = Math.min(index, anchor); i <= Math.max(index, anchor); i++) indices.add(i);
    return { anchor, indices };
  }
  if (indices.has(index)) indices.delete(index);
  else indices.add(index);
  return { anchor: index, indices };
}

/** Keep the title bar reachable after a resolution change. Stagger new
 * windows when two scanner modules finish together on the same target. */
export function scanPlacement(kept: WindowRect | null, desktop: Pick<WindowRect, "w" | "h">, above: number): WindowRect {
  const w = Math.min(desktop.w, Math.max(200, kept?.w ?? 400));
  const h = Math.min(desktop.h, Math.max(200, kept?.h ?? 300));
  const dx = desktop.w - w, dy = desktop.h - h;
  const cascade = (above % 6) * 28;
  return {
    x: Math.max(0, Math.min(dx, kept?.x ?? Math.round(dx / 2) + cascade)),
    y: Math.max(0, Math.min(dy, kept?.y ?? Math.round(dy / 2) + cascade)), w, h,
  };
}

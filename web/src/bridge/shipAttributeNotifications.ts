// The hull, rack and ammunition share one dogma feed. Its pushes can arrive
// after a command has already returned, including the initial CPU and power
// changes after bringing a fitted module online.
//
// One EveSharper dogma change, as consumed by godma.OnModuleAttributeChange
//
//   ["OnModuleAttributeChange", ownerID, itemID, attributeID, simulationTime, newValue, oldValue, wallclockTime]
//
// OnModuleAttributeChange carries it as its arguments; OnModuleAttributeChanges as a list in its first; an
// OnMultiEvent as entries of its first, each [the change, when it was made].

import { unwrapLong, unwrapReal } from "./wire.ts";

/** Dogma attributes for a precursor turret's spool. The deadline on the wire is a simulation FILETIME. */
export const PRECURSOR_SPOOL = { maximum: 2734, current: 5804, deadline: 5818 } as const;

function itemsOf(value: unknown): readonly unknown[] | null {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null && Array.isArray((value as { items?: unknown }).items)) {
    return (value as { items: unknown[] }).items;
  }
  return null;
}

/** A whole number or a real off the wire, as a number; null for anything else. */
function numberOf(value: unknown): number | null {
  const real = unwrapReal(value);
  if (real !== null) return real;
  const whole = unwrapLong(value);
  return whole === null ? null : Number(whole);
}

/** A fitted charge has a location key, even when its inventory item has no usable item ID. */
function loadedChargeKey(value: unknown): readonly [number, number, number] | null {
  const parts = itemsOf(value);
  if (parts?.length !== 3) return null;
  const ship = Number(unwrapLong(parts[0])), flag = Number(unwrapLong(parts[1])), type = Number(unwrapLong(parts[2]));
  return [ship, flag, type].every(id => Number.isSafeInteger(id) && id > 0) ? [ship, flag, type] : null;
}

export interface ModuleAttributeChange {
  readonly owner: bigint | null;
  readonly item: bigint | readonly [number, number, number];
  readonly attribute: number;
  readonly value: number;
  readonly time: bigint;
  readonly wall: bigint | null;
}

export const ATTRIBUTE_QUANTITY = 805;

function readChange(row: readonly unknown[] | null): ModuleAttributeChange | null {
  if (row?.[0] !== "OnModuleAttributeChange") return null;
  const item = unwrapLong(row[2]) ?? loadedChargeKey(row[2]);
  const attribute = unwrapLong(row[3]);
  const value = numberOf(row[5]);
  if (item === null || attribute === null || value === null || !Number.isFinite(value)) return null;
  return { owner: unwrapLong(row[1]), item, attribute: Number(attribute), value,
    time: unwrapLong(row[4]) ?? 0n, wall: unwrapLong(row[7]) };
}

function batch(value: unknown): ModuleAttributeChange[] {
  const result: ModuleAttributeChange[] = [];
  for (const row of itemsOf(value) ?? []) {
    const change = readChange(itemsOf(row));
    if (change) result.push(change);
  }
  return result;
}

// godma.OnModuleAttributeChanges discards other edits to a charge being
// removed in this batch. A later moment can load that same type again.
function withoutEmptyCharges(changes: ModuleAttributeChange[]): ModuleAttributeChange[] {
  const empty = new Set<string>();
  for (const change of changes) {
    if (typeof change.item !== "bigint" && change.attribute === ATTRIBUTE_QUANTITY && change.value === 0) {
      empty.add(`${change.owner}|${change.item}`);
    }
  }
  return empty.size ? changes.filter(change => change.attribute === ATTRIBUTE_QUANTITY ||
    !empty.has(`${change.owner}|${change.item}`)) : changes;
}

const byTime = (a: ModuleAttributeChange, b: ModuleAttributeChange) => a.time < b.time ? -1 : a.time > b.time ? 1 : 0;

/** One ordered pass for the rack, hull, ammunition and dogma location.
 * OnMultiEvent scatters explicit batches and then BroadcastFilteredMAC
 * keeps the last change per owner, item and attribute at each moment. */
export function moduleAttributeChanges(method: string | null, args: readonly unknown[]): readonly ModuleAttributeChange[] {
  if (method === "OnModuleAttributeChange") {
    const change = readChange([method, ...args]);
    return change ? [change] : [];
  }
  if (method === "OnModuleAttributeChanges") return withoutEmptyCharges(batch(args[0]));
  if (method !== "OnMultiEvent") return [];
  const moments = new Map<bigint, (readonly unknown[])[]>();
  for (const entry of itemsOf(args[0]) ?? []) {
    const pair = itemsOf(entry);
    const row = itemsOf(pair?.[0]);
    if (row?.[0] !== "OnModuleAttributeChange" && row?.[0] !== "OnModuleAttributeChanges") continue;
    const when = unwrapLong(pair?.[1]) ?? 0n;
    if (!moments.has(when)) moments.set(when, []);
    moments.get(when)!.push(row);
  }
  const changes: ModuleAttributeChange[] = [];
  for (const when of [...moments.keys()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)) {
    const last = new Map<string, ModuleAttributeChange>();
    for (const row of moments.get(when)!) {
      if (row[0] === "OnModuleAttributeChanges") {
        changes.push(...withoutEmptyCharges(batch(row[1])));
        continue;
      }
      const change = readChange(row);
      if (!change) continue;
      const key = `${change.owner}|${change.item}|${change.attribute}`;
      const previous = last.get(key);
      if (!previous || previous.time <= change.time) last.set(key, change);
    }
    changes.push(...withoutEmptyCharges([...last.values()].sort(byTime)));
  }
  return changes;
}

export function decodeItemAttributeChanges(
  method: string | null, args: readonly unknown[], itemID: number, changes = moduleAttributeChanges(method, args),
): ReadonlyMap<number, number> | null {
  const found = new Map<number, number>();
  for (const { item, attribute, value } of changes) {
    if (typeof item === "bigint" && Number(item) === itemID) found.set(attribute, value);
  }
  return found.size > 0 ? found : null;
}

export interface AttributeChange {
  readonly itemID: number;
  readonly attributeID: number;
  readonly value: number;
}

/** clientDogmaLocation takes numeric items from batches ordered by simulation
 * time. Single notices and sublocations belong to godma alone. */
export function locationAttributeChanges(
  method: string | null, args: readonly unknown[], changes = moduleAttributeChanges(method, args),
): readonly AttributeChange[] {
  if (method === "OnModuleAttributeChange") return [];
  const ordered = method === "OnModuleAttributeChanges" ? changes.slice().sort(byTime) : changes;
  const heard: AttributeChange[] = [];
  for (const { item, attribute, value } of ordered) {
    if (typeof item === "bigint") heard.push({ itemID: Number(item), attributeID: attribute, value });
  }
  return heard;
}

/**
 * The effects' starts and stops riding an OnMultiEvent, as godma hands them on: a moment at a time (OnMultiEvent:
 * grouped by when they were made, oldest first), and of each moment only the last told for each item's effect,
 * sorted by the effect's own time (BroadcastFilteredGSF), each scattered as an OnGodmaShipEffect of its own. Each is
 * that notice's arguments: [itemID, effectID, when, isStart, ...].
 */
export function multiEventShipEffects(args: readonly unknown[]): readonly (readonly unknown[])[] {
  const moments = new Map<bigint, (readonly unknown[])[]>();
  for (const entry of itemsOf(args[0]) ?? []) {
    const pair = itemsOf(entry);
    const event = itemsOf(pair?.[0]);
    if (!pair || pair.length < 2 || !event || event[0] !== "OnGodmaShipEffect") continue;
    const when = unwrapLong(pair[pair.length - 1]) ?? 0n;
    if (!moments.has(when)) moments.set(when, []);
    moments.get(when)!.push(event);
  }
  const time = (event: readonly unknown[]): bigint => unwrapLong(event[3]) ?? 0n;
  const out: (readonly unknown[])[] = [];
  for (const when of [...moments.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const last = new Map<string, readonly unknown[]>();
    for (const event of moments.get(when)!.sort((a, b) => (time(a) < time(b) ? -1 : time(a) > time(b) ? 1 : 0))) {
      last.set(`${String(unwrapLong(event[1]))}:${String(unwrapLong(event[2]))}`, event);
    }
    for (const event of last.values()) out.push(event.slice(1));
  }
  return out;
}

/** godma.OnMultiEvent_ scatters OnCombatMessage before the collected
 * OnDamageMessages at each timestamp. Both lists preserve duplicates and
 * arrival order within that moment. */
export function multiEventCombatMessages(args: readonly unknown[]) {
  type Message = { method: "OnDamageMessage" | "OnCombatMessage"; args: readonly unknown[] };
  const moments = new Map<bigint, { notices: Message[]; damage: Message[] }>();
  for (const entry of itemsOf(args[0]) ?? []) {
    const pair = itemsOf(entry);
    const event = itemsOf(pair?.[0]);
    if (!pair || pair.length < 2 || !event || (event[0] !== "OnDamageMessage" && event[0] !== "OnCombatMessage")) continue;
    const when = unwrapLong(pair[pair.length - 1]) ?? 0n;
    let group = moments.get(when);
    if (!group) moments.set(when, group = { notices: [], damage: [] });
    const lines = event[0] === "OnDamageMessage" ? group.damage : group.notices;
    lines.push({ method: event[0], args: event.slice(1) });
  }
  return [...moments.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([, { notices, damage }]) => notices.concat(damage));
}

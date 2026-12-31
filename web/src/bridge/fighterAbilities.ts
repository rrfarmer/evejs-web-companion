import { filetimeToUnixMs } from "./activity.ts";
import { readDictPairs, unwrapLong, type JsonValue } from "./wire.ts";
import type { FighterAbilitySlot } from "./dogma/fighters.ts";
import type { ShipSquadron } from "./shipFighters.ts";

export type AimPoint = readonly [number, number, number];
export interface AbilityState {
  readonly charges: number | null;
  readonly cooldown: readonly [number, number] | null;
  /** One retry if a roster sampled before the next simulation step still has the old count. */
  readonly retryAt?: number;
  /** Activation notices carry the timing, while the command supplies the assigned item. */
  readonly cycle: { start: number; duration: number; readonly targetID?: number } | null;
  /** A distinct reference for each order, retained across roster reads until its notice arrives. */
  readonly pending: { readonly kind: "start" | "stop"; readonly targetID?: number } | null;
}
export type AbilityStates = ReadonlyMap<string, AbilityState>;
export type FighterSlots = ReadonlyMap<number, readonly (FighterAbilitySlot | null)[]>;
export const slotKey = (id: number, slot: number) => id + "/" + slot;
const idle: AbilityState = { charges: null, cooldown: null, cycle: null, pending: null };

function whole(raw: unknown): number | null {
  const n = unwrapLong(raw);
  return n != null && n >= 0 && Number.isSafeInteger(Number(n)) ? Number(n) : null;
}
const slotOf = (raw: unknown) => {
  const slot = whole(raw);
  return slot != null && slot < 3 ? slot : null;
};
function timer(raw: unknown): AbilityState["cooldown"] {
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const start = filetimeToUnixMs(unwrapLong(raw[0])), end = filetimeToUnixMs(unwrapLong(raw[1]));
  return start !== null && end !== null && end > start ? [start, end] : null;
}

/** The third part of GetFightersForShip contains per-fighter charge and cooldown dictionaries.
 * The service replays active cycles separately, sometimes before this response. */
export function readAbilityStates(answer: JsonValue, inSpace: readonly ShipSquadron[], previous: AbilityStates) {
  const result = new Map<string, AbilityState>();
  for (const fighter of inSpace) {
    for (let slot = 0; slot < 3; slot++) {
      const key = slotKey(fighter.itemID, slot);
      const state = previous.get(key);
      result.set(key, state ?? idle);
    }
  }
  const parts = Array.isArray(answer) ? answer : (answer as { items?: unknown[] } | null)?.items;
  for (const [rawID, data] of readDictPairs(parts?.[2])) {
    const id = whole(rawID);
    if (!id || !Array.isArray(data) || data.length !== 2) continue;
    for (const [index, dictionary] of data.entries()) {
      for (const [rawSlot, value] of readDictPairs(dictionary)) {
        const slot = slotOf(rawSlot);
        if (slot == null) continue;
        const key = slotKey(id, slot), state = result.get(key);
        // Charged slots without a new window have finished rearming. The next
        // dictionary supplies the window for those that still have rounds to gain.
        if (state) result.set(key, index ? { ...state, cooldown: timer(value) } :
          { ...state, charges: whole(value), cooldown: null, retryAt: undefined });
      }
    }
  }
  return result;
}

export function abilityUpdate(current: AbilityStates, active: boolean, args: readonly unknown[]) {
  const id = whole(args[0]), slot = slotOf(args[1]);
  if (!id || slot == null) return null;
  const key = slotKey(id, slot);
  const prev = current.get(key) ?? idle;
  let next: AbilityState;
  if (active) {
    const start = filetimeToUnixMs(unwrapLong(args[3])), duration = whole(args[4]);
    if (start === null || !duration || args.length < 6) return null;
    // OnFighterAbilitySlotActivated can precede the reply or replay a still-running cycle.
    const targetID = prev.pending?.kind === "start" ? prev.pending.targetID : prev.cycle?.targetID;
    next = {
      charges: whole(args[2]), cooldown: timer(args[5]),
      cycle: targetID ? { start, duration, targetID } : { start, duration },
      pending: prev.pending?.kind === "stop" ? prev.pending : null,
    };
  } else {
    next = { ...prev, cycle: null, pending: null };
  }
  return new Map(current).set(key, next);
}

/** While the activation is live, each completed cycle starts the next ramp on the simulation clock. */
export function cycleRemaining(cycle: NonNullable<AbilityState["cycle"]>, now: number): number {
  const elapsed = Math.max(0, now - cycle.start);
  return cycle.duration - elapsed % cycle.duration;
}

export function rearmAt(row: AbilityState): number | null {
  if (row.cycle || row.pending || row.charges === null || !row.cooldown) return null;
  return row.retryAt ?? row.cooldown[1];
}

export function cooldownRemaining(state: AbilityState | undefined, now: number): number {
  return state?.cooldown ? Math.max(0, state.cooldown[1] - now) : 0;
}

/** Validate the target form against the slot before building the positional parameters. */
export function abilityArgs(spec: FighterAbilitySlot, slot: number, ids: readonly number[],
  target?: number | AimPoint): JsonValue[] | null {
  if (!ids.length || ids.length > 5 || new Set(ids).size !== ids.length ||
      ids.some(id => !Number.isSafeInteger(id) || id <= 0) || slotOf(slot) == null) return null;
  const base: JsonValue[] = [{ type: "list", items: ids }, slot];
  switch (spec.targetMode) {
    case "untargeted": return target === undefined ? base : null;
    case "itemTargeted": return typeof target === "number" && Number.isSafeInteger(target) && target > 0 ? [...base, target] : null;
    case "pointTargeted": return Array.isArray(target) && target.length === 3 && target.every(Number.isFinite) ? [...base, target] : null;
    default: return null;
  }
}

export function abilityRestriction(spec: FighterAbilitySlot, security: number | null) {
  if (security == null) return null;
  if (security >= 0.45) return spec.disallowInHighSec ? "CannotActivateAbilityDisallowedInHighSec" : null;
  return security >= 0.05 && spec.disallowInLowSec ? "CannotActivateAbilityDisallowedInLowSec" : null;
}

export function restrictedAbility(spec: FighterAbilitySlot, security: number | null): boolean {
  return abilityRestriction(spec, security) !== null;
}

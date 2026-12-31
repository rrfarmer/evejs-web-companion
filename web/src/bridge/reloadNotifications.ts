// EveSharper sends OnChargeBeingLoadedToModule with the module IDs, the
// charge type (or null) and duration in milliseconds. The inventory can
// reserve that stack before the effective charge appears on the module.

import { isListValue, unwrapLong } from "./wire.ts";
import { ATTRIBUTE_QUANTITY, moduleAttributeChanges } from "./shipAttributeNotifications.ts";
import { slotFlagOf } from "./fitting.ts";
import type { FittingSlot } from "../store/types.ts";

export interface ChargeLoadEvent {
  readonly moduleIDs: readonly number[];
  readonly chargeTypeID: number | null;
  readonly durationMs: number;
}

function positiveID(value: unknown): number | null {
  const unwrapped = unwrapLong(value);
  return unwrapped !== null && unwrapped > 0n && unwrapped <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(unwrapped)
    : null;
}

export function decodeChargeLoadNotification(
  method: string | null,
  args: readonly unknown[],
): ChargeLoadEvent | null {
  if (method !== "OnChargeBeingLoadedToModule") {
    return null;
  }
  const rawList = isListValue(args[0]) ? args[0].items : Array.isArray(args[0]) ? args[0] : [];
  const moduleIDs = [...new Set(rawList.map(positiveID).filter((id): id is number => id !== null))];
  const durationMs = Number(unwrapLong(args[2]) ?? Number.NaN);
  // An explicit None cancels the named animation, including at zero duration.
  // Missing fields and invalid type IDs must not clear an unrelated reload.
  const chargeTypeID = positiveID(args[1]);
  if (!moduleIDs.length || !Number.isSafeInteger(durationMs) || durationMs < 0) return null;
  if (args[1] !== null && (chargeTypeID === null || durationMs === 0)) return null;
  return { moduleIDs, chargeTypeID, durationMs };
}

export interface ChargeQuantityChange {
  readonly shipID: number;
  readonly flagID: number;
  readonly chargeTypeID: number;
  readonly quantity: number;
}

/**
 * The round counts a notice tells of: an OnModuleAttributeChanges batch, one
 * OnModuleAttributeChange, or the changes inside an OnMultiEvent. In space the
 * server can report each change separately inside the same event.
 */
export function decodeChargeQuantityChanges(
  method: string | null,
  args: readonly unknown[],
  rows = moduleAttributeChanges(method, args),
): readonly ChargeQuantityChange[] {
  const changes: ChargeQuantityChange[] = [];
  for (const { item, attribute, value } of rows) {
    if (attribute !== ATTRIBUTE_QUANTITY || typeof item === "bigint" || value < 0) continue;
    const [shipID, flagID, chargeTypeID] = item;
    changes.push({ shipID, flagID, chargeTypeID, quantity: Math.trunc(value) });
  }
  return changes;
}

/**
 * The fit's slots with those round counts applied, or the SAME array when
 * nothing changed (so a push about another ship costs no redraw).
 *
 * A count of 0 empties the gun. A count for a type the slot does not hold is a
 * charge that has just gone in, and is recorded as loaded. A change for
 * another ship, or a slot with no module, is ignored.
 */
export function applyChargeQuantityChanges(
  slots: readonly FittingSlot[],
  activeShipID: number | null,
  changes: readonly ChargeQuantityChange[],
): readonly FittingSlot[] {
  let next: FittingSlot[] | null = null;
  for (const change of changes) {
    if (activeShipID === null || change.shipID !== activeShipID) {
      continue;
    }
    const current = next ?? slots;
    const at = current.findIndex((slot) => slotFlagOf(slot.family, slot.index) === change.flagID);
    const slot = at >= 0 ? current[at]! : null;
    if (!slot?.module) {
      continue;
    }
    const held = slot.module.charge;
    let charge = held;
    if (change.quantity === 0) {
      // Only empty the gun of the type that ran out: a swap sends the old
      // type to 0 and the new one up, in either order.
      charge = held && held.typeID === change.chargeTypeID ? null : held;
    } else if (!held || held.typeID !== change.chargeTypeID || held.quantity !== change.quantity) {
      charge = {
        itemID: [change.shipID, change.flagID, change.chargeTypeID],
        typeID: change.chargeTypeID,
        quantity: change.quantity,
      };
    }
    if (charge === held) {
      continue;
    }
    next ??= [...slots];
    next[at] = { ...slot, module: { ...slot.module, charge } };
  }
  return next ?? slots;
}

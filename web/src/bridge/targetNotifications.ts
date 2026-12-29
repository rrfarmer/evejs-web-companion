// EveSharper sends lock updates directly or inside timed event batches.
// OnTargetClear can preserve an explicit set of existing outgoing locks.
// Other ships' locks on this one are tracked independently.
import { readPythonSetItems, unwrapLong } from "./wire.ts";

/** What one `OnTarget` push says about THIS ship's own lock list. */
export type TargetEventKind = "locked" | "lost" | "cleared";

/** A change to our ship's outgoing locks. */
export interface TargetEvent {
  readonly kind: TargetEventKind;
  /**
   * The ship whose lock changed. `null` only for `cleared`, which names
   * nothing because it is about all of them at once.
   */
  readonly targetID: number | null;
  /** The server's exceptions to OnTargetClear. Never adds a lock. */
  readonly preservedIDs?: readonly number[];
  /**
   * The server's own word for why a lock ended, verbatim and un-narrowed
   * (`TargetingAttemptCancelled`, and its siblings). Null on every other kind
   * and on a `lost` that carried none. Nothing decides on it today; it is kept
   * because dropping the only explanation the server offers, in the decoder,
   * would mean re-reading the wire to get it back.
   */
  readonly reason: string | null;
}

/**
 * A positive game id as a Number, accepting the `{type:"long"}` wrapper, a bare
 * integer, or a bare decimal string. Every bridge decoder keeps its own copy of
 * this coercer rather than sharing one (see `fleetBroadcasts.ts`'s note).
 */
function positiveSafeID(value: unknown): number | null {
  const unwrapped = unwrapLong(value);
  if (unwrapped !== null && unwrapped > 0n && unwrapped <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(unwrapped);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = BigInt(value);
    return parsed > 0n && parsed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(parsed) : null;
  }
  return null;
}

/**
 * Decode one `OnTarget` push, or null when this is a different method, a `what`
 * about somebody else's lock, or a payload this client cannot use.
 *
 * ⚠ AN `add` OR `lost` WITH NO READABLE ID IS DROPPED, NOT GUESSED. Both are
 * statements about ONE ship, and a fold that could not say which ship would
 * have to touch the whole list — adding a lock nothing can name, or dropping
 * one that is still held. Either is worse than waiting for the tick's own
 * `GetTargets` read, which is what returning null leaves this client doing.
 */
export function decodeTargetNotification(
  method: string | null,
  args: readonly unknown[],
): TargetEvent | null {
  if (method === "OnTargetClear") {
    const arg = args[0];
    const raw = arg == null ? [] : Array.isArray(arg) ? arg : readPythonSetItems(arg);
    if (raw === null) return null;
    const preservedIDs: number[] = [];
    for (const item of raw) {
      const id = positiveSafeID(item);
      if (id === null) return null;
      preservedIDs.push(id);
    }
    return { kind: "cleared", targetID: null, reason: null, preservedIDs };
  }
  if (method !== "OnTarget") {
    return null;
  }
  const what = typeof args[0] === "string" ? args[0].trim() : "";
  if (what === "clear") {
    return { kind: "cleared", targetID: null, reason: null };
  }
  if (what !== "add" && what !== "lost") {
    return null;
  }
  const targetID = positiveSafeID(args[1]);
  if (targetID === null) {
    return null;
  }
  const reason = typeof args[2] === "string" && args[2].trim() !== "" ? args[2].trim() : null;
  return {
    kind: what === "add" ? "locked" : "lost",
    targetID,
    reason: what === "lost" ? reason : null,
  };
}

/**
 * The thing a lock was being made on, from the target service's `FailLockTarget(id)`, or null for anything else. The
 * server sends it, and no `OnTarget`, when a lock still being made ends: its target has left the grid, gone out of
 * range, or the ship has no slot left for it (targetMgr.FailLockTarget, 1287). It says nothing of locks already made.
 */
export function decodeLockFailure(method: string | null, args: readonly unknown[]): number | null {
  return method === "FailLockTarget" ? positiveSafeID(args[0]) : null;
}

/** One `OnTarget` push about a ship that has this one locked: it has (`otheradd`), or no longer has (`otherlost`). */
export interface TargeterEvent {
  readonly locking: boolean;
  /** The ship that locked this one, or let it go. */
  readonly sourceID: number;
}

/**
 * Decode one `OnTarget` push about a ship locking this one, or null when it is another method, another `what`, or
 * names no ship that can be read. The client's target service takes it (targetMgr.OnTarget, 593 to 596) whether or
 * not the ship's ball has come: `targetedBy` holds it at once.
 */
export function decodeTargeterNotification(
  method: string | null,
  args: readonly unknown[],
): TargeterEvent | null {
  if (method !== "OnTarget") {
    return null;
  }
  const what = typeof args[0] === "string" ? args[0].trim() : "";
  if (what !== "otheradd" && what !== "otherlost") {
    return null;
  }
  const sourceID = positiveSafeID(args[1]);
  return sourceID === null ? null : { locking: what === "otheradd", sourceID };
}

/**
 * Fold one such push into the list of ships that have this one locked. The same array back when nothing changed. A
 * ship named twice is listed once (the client logs it and keeps one, OnTargetByOther 1164).
 */
export function applyTargeterEvent(
  lockedByIDs: readonly number[],
  event: TargeterEvent,
): readonly number[] {
  if (event.locking) {
    return lockedByIDs.includes(event.sourceID) ? lockedByIDs : [...lockedByIDs, event.sourceID];
  }
  const remaining = lockedByIDs.filter((id) => id !== event.sourceID);
  return remaining.length === lockedByIDs.length ? lockedByIDs : remaining;
}

/**
 * Fold one event into the locked-target list.
 *
 * Pure, and returns the SAME array reference when nothing changed, so a store
 * can skip a needless notify — the shape `applyJamEvent` uses, for the same
 * reason.
 *
 * ⚠ THIS IS A FOLD OVER A POLLED LIST, WHICH IS WHY IT MAY BE WRONG FOR A TICK
 * AND MUST NEVER BE TREATED AS THE AUTHORITY. `GetTargets` overwrites whatever
 * this produced on the very next read (`targeting/targets`), so a push that was
 * lost, doubled, or arrived out of order costs at most one tick of freshness.
 * Nothing downstream may invert that: this is here to make a lock visible
 * SOONER, never to let the client stop asking.
 */
export function applyTargetEvent(
  lockedTargetIDs: readonly number[],
  event: TargetEvent,
): readonly number[] {
  if (event.kind === "cleared") {
    if (!event.preservedIDs?.length) return lockedTargetIDs.length === 0 ? lockedTargetIDs : [];
    const keep = new Set(event.preservedIDs);
    const remaining = lockedTargetIDs.filter(id => keep.has(id));
    return remaining.length === lockedTargetIDs.length ? lockedTargetIDs : remaining;
  }
  if (event.targetID === null) {
    return lockedTargetIDs;
  }
  if (event.kind === "locked") {
    return lockedTargetIDs.includes(event.targetID)
      ? lockedTargetIDs
      : [...lockedTargetIDs, event.targetID];
  }
  const remaining = lockedTargetIDs.filter((id) => id !== event.targetID);
  return remaining.length === lockedTargetIDs.length ? lockedTargetIDs : remaining;
}

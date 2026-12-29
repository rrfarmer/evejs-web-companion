// EveSharper sends the same successful ECM cycle to the fitted pilot and
// the affected ship. Only the target of a notice has an incoming effect.
// The simulation runs on the BlueNet clock, which can slow down or pause.
import { filetimeToUnixMs } from "./activity.ts";
import { unwrapLong } from "./wire.ts";

// A disruptor and a scrambler both prevent warp. Only a scrambler also
// stops a microwarpdrive. No other effect is evidence of tackle.
export const TACKLE_JAMMING_TYPES = ["warpScramblerMWD", "warpScrambler"] as const;

export type TackleJammingType = (typeof TACKLE_JAMMING_TYPES)[number];

export function isTackleJammingType(value: unknown): value is TackleJammingType {
  return (
    typeof value === "string" && (TACKLE_JAMMING_TYPES as readonly string[]).includes(value)
  );
}

// --- decoding -------------------------------------------------------------

export interface JamEvent {
  readonly active: boolean;
  readonly sourceBallID: number;
  readonly moduleID: number;
  readonly targetBallID: number;
  readonly jammingType: string;
  /** Receipt time for the local event log and untimed notifications. */
  readonly receivedAtMs: number;
  /** The paid cycle's FILETIME converted to simulation milliseconds. */
  readonly startSimMs?: number;
  readonly durationMs: number | null;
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

/** A positive whole number of milliseconds, or null. */
function positiveDurationMs(value: unknown): number | null {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return Math.trunc(numeric);
}

// Natural expiry uses OnJamStop. The UI can also expire the timer on its
// own, or clear it early when the server sends OnJamEnd.
export function decodeJamNotification(
  method: string | null,
  args: readonly unknown[],
  receivedAtMs: number,
): JamEvent | null {
  if (method !== "OnJamStart" && method !== "OnJamEnd" && method !== "OnJamStop") {
    return null;
  }
  const sourceBallID = positiveSafeID(args[0]);
  const moduleID = positiveSafeID(args[1]);
  const targetBallID = positiveSafeID(args[2]);
  const jammingType = args[3];
  if (
    sourceBallID === null ||
    moduleID === null ||
    targetBallID === null ||
    typeof jammingType !== "string" ||
    jammingType.trim() === ""
  ) {
    return null;
  }
  const active = method === "OnJamStart";
  const start = active ? filetimeToUnixMs(unwrapLong(args[4])) : null;
  return {
    ...(start !== null ? { startSimMs: start } : {}),
    active,
    sourceBallID,
    moduleID,
    targetBallID,
    jammingType: jammingType.trim(),
    receivedAtMs: Number.isFinite(receivedAtMs) && receivedAtMs > 0 ? receivedAtMs : Date.now(),
    durationMs: active ? positiveDurationMs(args[5]) : null,
  };
}

// --- the standing set -----------------------------------------------------

/** One jam currently held on this ship. The fold of every event seen so far. */
export interface ActiveJam {
  readonly sourceBallID: number;
  readonly moduleID: number;
  readonly jammingType: string;
  /**
   * When the most recent cycle of this jam was received. Refreshed on every
   * re-cycle.
   */
  readonly receivedAtMs: number;
  readonly durationMs: number | null;
}

// Bound the lifetime of a notification whose duration was unreadable.
export const JAM_ASSUMED_DURATION_MS = 20_000;

// Fleet tackle reports allow one short gap between cycle notifications.
// The combat timers themselves expire at the end of the paid duration.
export const JAM_REFRESH_GRACE_MS = 5_000;

/** When this jam stops being believed, absent an `OnJamEnd`. */
function jamExpiresAtMs(jam: ActiveJam): number {
  return jam.receivedAtMs + (jam.durationMs ?? JAM_ASSUMED_DURATION_MS) + JAM_REFRESH_GRACE_MS;
}

/**
 * Whether a jam is still believed at `nowMs`.
 *
 * ⚠ CHECKED AT READ TIME, NEVER ON A TIMER — the same discipline
 * `isFleetBroadcastFresh` follows. The store keeps what the wire said; deciding
 * whether it still holds is the reader's job, and a reader that asks gets one
 * consistent answer for the whole tick.
 */
export function isJamLive(jam: ActiveJam, nowMs: number): boolean {
  return nowMs < jamExpiresAtMs(jam);
}

/** The identity of a jam: ONE ship may hold another with two modules at once. */
function sameJam(
  a: { readonly sourceBallID: number; readonly moduleID: number },
  b: JamEvent,
): boolean {
  return a.sourceBallID === b.sourceBallID && a.moduleID === b.moduleID;
}

/**
 * Fold one event into the standing set: a start adds or REFRESHES, an end
 * removes. Pure, and returns the same array reference when nothing changed so a
 * store can skip a needless notify.
 */
export function applyJamEvent(
  jams: readonly ActiveJam[],
  event: JamEvent,
): readonly ActiveJam[] {
  if (!event.active) {
    const remaining = jams.filter((jam) => !sameJam(jam, event));
    return remaining.length === jams.length ? jams : remaining;
  }
  const refreshed: ActiveJam = {
    sourceBallID: event.sourceBallID,
    moduleID: event.moduleID,
    jammingType: event.jammingType,
    receivedAtMs: event.receivedAtMs,
    durationMs: event.durationMs,
  };
  const index = jams.findIndex((jam) => sameJam(jam, event));
  if (index < 0) {
    return [...jams, refreshed];
  }
  const next = [...jams];
  next[index] = refreshed;
  return next;
}

/**
 * The entity ids currently TACKLING this ship — deduplicated, in the order
 * their jams were first seen, and narrowed to the two tackle types.
 *
 * Deduplicated because one ship holding another with both a scrambler and a
 * disruptor is two jams and one tagging candidate; a caller that counted jams
 * would try to letter the same ship twice.
 */
export function tacklersHolding(
  jams: readonly ActiveJam[],
  nowMs: number,
): readonly number[] {
  const holding: number[] = [];
  for (const jam of jams) {
    if (!isTackleJammingType(jam.jammingType) || !isJamLive(jam, nowMs)) {
      continue;
    }
    if (!holding.includes(jam.sourceBallID)) {
      holding.push(jam.sourceBallID);
    }
  }
  return holding;
}

/**
 * Whether a live WARP SCRAMBLER is on this ship — the narrower half of
 * `tacklersHolding` above, and the only jam that turns a microwarpdrive off.
 *
 * ⚠ ONE OF THE TWO TACKLE TYPES, NOT BOTH, AND THE NAMES ARE THE WRONG WAY
 * ROUND. `warpScramblerMWD` is the SCRAM (the definition carrying
 * `blocksMicrowarpdrive`) and `warpScrambler` is the DISRUPTOR, which stops a
 * warp and leaves the prop mod alone — see `TACKLE_JAMMING_TYPES`'s own header.
 * Reusing `tacklersHolding` here would read a disruptor as an MWD kill and
 * stand a bot's propulsion down for a jam that never touched it.
 *
 * ⚠ AND IT SAYS NOTHING ABOUT AFTERBURNERS, which no jam in this vocabulary
 * stops. A caller must know which prop mod it is holding before it acts on
 * this; `propulsionEffect` (store/names.ts) is where that answer comes from.
 */
export function scrammedByWarpScrambler(
  jams: readonly ActiveJam[],
  nowMs: number,
): boolean {
  return jams.some((jam) => jam.jammingType === "warpScramblerMWD" && isJamLive(jam, nowMs));
}

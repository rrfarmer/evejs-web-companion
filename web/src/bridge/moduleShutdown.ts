import { isTransportTransient } from "./refusals.ts";
import { BridgeCallError } from "./callMethod.ts";
import { readDictEntry, unwrapLong, type JsonValue } from "./wire.ts";

export interface ModuleStop {
  readonly shipID: number;
  readonly startedAtMs: number;
  readonly startedAtSimMs?: number;
  readonly durationMs: number;
}

/** moduleController._HoldStopUntilCycleEnds. timeLeft is a duration in
 * 100 ns ticks. A running effect is not confirmation of a completed stop. */
export function deferredStop(error: unknown, shipID: number, typeID: number | undefined, receivedAt: number): ModuleStop | null {
  if (!(error instanceof BridgeCallError) || error.code !== "CALL_REFUSED" || error.refusal?.key !== "EffectStillActive") return null;
  const values = error.refusal.values;
  const type = readDictEntry(values, "moduleTypeID");
  if (typeID !== undefined && type !== undefined && Number(unwrapLong(type)) !== typeID) return null;
  const ticks = unwrapLong(readDictEntry(values, "timeLeft"));
  if (ticks === null || ticks < 10000n) return null;
  const durationMs = Number(ticks / 10000n);
  if (!Number.isSafeInteger(durationMs) || !Number.isSafeInteger(receivedAt + durationMs)) return null;
  return { shipID, startedAtMs: receivedAt, durationMs };
}

/** The legacy button waits for timeLeft in simulation time. Give its wall-clock
 * consumers a window aligned to the current frame, retaining the original stamp. */
export function currentStop(stop: ModuleStop | undefined, shipID: number | null | undefined, now: number, sim?: number): ModuleStop | null {
  if (!stop || stop.shipID !== shipID) return null;
  const start = stop.startedAtSimMs;
  if (sim !== undefined && start !== undefined && Number.isFinite(sim) && Number.isFinite(start) && sim > 0 && start > 0) {
    const elapsed = Math.max(0, sim - start);
    return elapsed < stop.durationMs ? { ...stop, startedAtMs: now - elapsed } : null;
  }
  return now >= stop.startedAtMs && now < stop.startedAtMs + stop.durationMs ? stop : null;
}

type Evidence = Record<string, JsonValue>;
interface ObservationDeps {
  read: (shipID: number) => Promise<Evidence>;
  current: () => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Extend only authoritative pending OFF; never dispatch another mutation.
 * The last read is made at the deadline itself, so the verdict is never an older reading than the wait allows.
 */
export async function observeDeferredShutdown(initial: Evidence, itemID: number, deps: ObservationDeps): Promise<Evidence> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const remaining = initial.remainingMs, shipID = initial.shipID;
  if (initial.itemID !== itemID || initial.stopped !== false ||
      typeof remaining !== "number" || !Number.isFinite(remaining) || remaining <= 0 || remaining > 305_000 ||
      typeof shipID !== "number" || !Number.isSafeInteger(shipID) || shipID <= 0) return initial;
  const deadline = now() + remaining;
  let result = initial;
  for (;;) {
    deps.current();
    await sleep(Math.max(0, Math.min(1000, deadline - now())));
    deps.current();
    let fresh: Evidence;
    try {
      fresh = await deps.read(shipID);
    } catch (reason) {
      // A gateway timing out says nothing of the module, and a frozen server is what this wait outlasts.
      if (!isTransportTransient(reason)) throw reason;
      deps.current();
      if (now() >= deadline) return result;
      continue;
    }
    deps.current();
    if (fresh.itemID !== itemID || fresh.shipID !== shipID) return { ...fresh, stopped: null };
    result = fresh;
    if (fresh.stopped !== false || now() >= deadline) return fresh;
  }
}

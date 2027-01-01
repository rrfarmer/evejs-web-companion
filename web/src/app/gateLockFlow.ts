import { createSignal, readonlySignal } from "../store/signals.ts";
import { sameAccess, type StargateAccess } from "../nav/stargateAccess.ts";

export const GATE_LOCK_API = "eve_public.stargate.lock.api.";
export const GATE_LOCK_DURATION_MS = 6 * 60 * 60 * 1000;

export interface GateLock {
  readonly systemID: number;
  readonly gateID: number;
  readonly expiresMs: number;
}

function fields(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

// The protobuf codec preserves uint64 and int64 values as decimal strings.
function integer(value: unknown): number | null {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function id(value: unknown) {
  return integer(fields(value)?.sequential) || null;
}

function systemList(payload: unknown): Set<number> | null {
  const body = fields(payload);
  if (!body) return null;
  const result = new Set<number>();
  // An empty repeated field is absent on the wire.
  if (body.solarsystems === undefined) return result;
  if (!Array.isArray(body.solarsystems)) return null;
  for (const system of body.solarsystems) {
    const systemID = id(system);
    if (!systemID) return null;
    result.add(systemID);
  }
  return result;
}

function readLock(systemID: number, payload: unknown): GateLock | null {
  const body = fields(payload);
  const gateID = id(body?.gate);
  const expiry = fields(body?.expiry);
  const seconds = integer(expiry?.seconds);
  const nanos = expiry?.nanos === undefined ? 0 : integer(expiry.nanos);
  if (!gateID || !seconds || nanos === null || nanos >= 1_000_000_000) return null;
  const expiresMs = seconds * 1000 + Math.floor(nanos / 1_000_000);
  return Number.isSafeInteger(expiresMs) ? { systemID, gateID, expiresMs } : null;
}

/** GateLockController. GetResponse has no system ID, so bind each read to
 * the visit that issued it. The character's notices can beat either reply. */
export function createGateLockFlow(options: {
  read: (request: string) => Promise<{ statusCode: number; payload: unknown }>;
  serverNow: () => number;
}) {
  const lock = createSignal<GateLock | null>(null);
  let systems: Set<number> | null = null;
  let current: number | null = null;
  let listRevision = 0;
  let visit = 0;
  let expiry: ReturnType<typeof setTimeout> | null = null;
  const unlisted = new Set<number>();
  const routes = createSignal<StargateAccess>({ restricted: unlisted, inside: null, exitGateID: null }, sameAccess);
  function updateRoutes() {
    const active = lock.get();
    routes.set({
      restricted: systems ?? unlisted,
      inside: current !== null && (systems?.has(current) || active) ? current : null,
      exitGateID: active?.gateID ?? null,
    });
  }

  // Publish a complete route policy only after both reads. A newer
  // visit or a pushed lock can finish the wait even if the old read stalls.
  let pending: Promise<void> | null = null;
  const waiting = new Set<(value: StargateAccess) => void>();
  function publish() {
    pending = null;
    updateRoutes();
    for (const resolve of waiting) resolve(routes.get());
    waiting.clear();
  }
  function query(task: Promise<void>) {
    pending = task;
    void task.then(() => { if (pending === task) publish(); });
  }
  function ready(): Promise<StargateAccess> {
    return pending ? new Promise(resolve => waiting.add(resolve)) : Promise.resolve(routes.get());
  }

  function replace(next: GateLock | null, deferRoutes = false) {
    visit++;
    if (expiry !== null) clearTimeout(expiry);
    expiry = null;
    function expire() {
      const remaining = next ? next.expiresMs - options.serverNow() : 0;
      if (remaining <= 0) {
        expiry = null;
        lock.set(null);
      } else {
        expiry = setTimeout(expire, Math.min(remaining, GATE_LOCK_DURATION_MS));
        lock.set(next);
      }
      if (!deferRoutes) publish();
    }
    expire();
  }

  async function check(systemID: number) {
    const revision = visit;
    try {
      const answer = await options.read(GATE_LOCK_API + "GetRequest");
      if (revision !== visit || systemID !== current) return;
      // 404 is the usual response on an unrestricted visit to a listed system.
      if (answer.statusCode === 404) replace(null);
      if (answer.statusCode === 200) replace(readLock(systemID, answer.payload));
    } catch { /* A later notice or a new visit can supply the lock. */ }
  }

  function updateSystems(next: Set<number> | null) {
    if (!next) return;
    listRevision++;
    const alreadyChecked = current && systems?.has(current);
    systems = next;
    if (!current || !systems.has(current)) replace(null);
    else if (!alreadyChecked && !lock.get()) query(check(current));
    else if (!pending) publish();
  }

  async function discover() {
    const revision = ++listRevision;
    try {
      const answer = await options.read(GATE_LOCK_API + "GetRestrictedSystemsRequest");
      if (revision !== listRevision) return;
      if (answer.statusCode === 200) updateSystems(systemList(answer.payload));
      if (answer.statusCode === 404) updateSystems(new Set());
    } catch { /* Try again on the next system change. */ }
  }

  function enterSystem(systemID: number | null) {
    if (systemID === current) return;
    current = systemID;
    if (!systemID || systems && !systems.has(systemID)) return replace(null);
    replace(null, true);
    query(systems ? check(systemID) : discover());
  }

  function notice(name: string, payload: unknown) {
    if (name === GATE_LOCK_API + "RestrictedSystemsNotice") {
      updateSystems(systemList(payload));
      return;
    }
    const body = fields(payload);
    if (!current || id(body?.solarsystem) !== current) return;
    if (name === GATE_LOCK_API + "ActivatedNotice") {
      const next = readLock(current, body);
      if (next) replace(next);
    } else if (name === GATE_LOCK_API + "DeactivatedNotice") {
      const gate = id(body?.gate);
      if (gate && (!lock.get() || lock.get()?.gateID === gate)) replace(null);
    }
  }

  function reset() {
    listRevision++;
    systems = null;
    current = null;
    replace(null);
  }

  return {
    lock: readonlySignal(lock), routes: readonlySignal(routes), ready,
    enterSystem, notice, reset, isRestricted: (systemID: number) => systems?.has(systemID) === true,
  };
}

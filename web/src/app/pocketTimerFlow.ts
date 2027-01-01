import { ABYSSAL_COLLAPSE_WARNING_SECONDS, EXPIRATION_INDICATION_MS, abyssalExpiryMs } from "../bridge/abyssalKeys.ts";
import { pocketAfter, pocketID, samePocketSpace, type Pocket, type PocketTimer, type PocketType } from "../bridge/pocketTimer.ts";
import { isAbyssalSystem, isVoidSystem } from "../bridge/systemRestrictions.ts";
import type { JsonValue } from "../bridge/wire.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";

interface HeldPocket {
  readonly timerType: PocketType | null;
  readonly room: JsonValue | null;
  readonly endTime: JsonValue | null;
}

/** The game-port stream supplies the deadline once. Only read the bridge's
 * held copy when reattaching to a pilot already inside a pocket. */
export function createPocketTimerFlow(options: {
  read: () => Promise<HeldPocket>;
  serverNow: () => number;
  effectSimNow?: () => number | undefined;
  restoreRoom: (data: JsonValue) => void;
}) {
  const timer = createSignal<PocketTimer | null>(null);
  const warning = createSignal<{ seconds: number } | null>(null);
  let pocket: Pocket | null = null;
  let systemSeen: number | null = null;
  let revision = 0;
  let askedFor: number | null = null;
  let tick: ReturnType<typeof setInterval> | null = null;
  let hide: ReturnType<typeof setTimeout> | null = null;

  function cancel() {
    if (tick !== null) clearInterval(tick);
    if (hide !== null) clearTimeout(hide);
    tick = hide = null;
    warning.set(null);
  }

  function apply(next: Pocket | null) {
    revision++;
    pocket = next;
    const endMs = abyssalExpiryMs(next?.endTime);
    const active = timer.get();
    if (active && next && active.endMs === endMs && active.timerType === next.timerType) return;
    cancel();
    if (!next || endMs === null) { timer.set(null); return; }
    timer.set({ timerType: next.timerType, endMs, clockOffsetMs: options.serverNow() - Date.now() });

    // The thresholds use simulation time. The temporary caption itself
    // lasts eight real seconds even if the grid stalls or slows down.
    let index = 0;
    const check = () => {
      const at = options.effectSimNow ? options.effectSimNow() : options.serverNow();
      if (at === undefined || !Number.isFinite(at)) return;
      const remaining = endMs - at;
      if (remaining <= 0) { cancel(); timer.set(null); return; }
      let seconds: number | undefined;
      while (index < ABYSSAL_COLLAPSE_WARNING_SECONDS.length && remaining <= ABYSSAL_COLLAPSE_WARNING_SECONDS[index]! * 1000) {
        seconds = ABYSSAL_COLLAPSE_WARNING_SECONDS[index++];
      }
      if (seconds === undefined) return;
      if (hide !== null) clearTimeout(hide);
      warning.set({ seconds });
      hide = setTimeout(() => { warning.set(null); hide = null; }, EXPIRATION_INDICATION_MS);
    };
    tick = setInterval(check, 200);
    check();
  }

  function reset() {
    systemSeen = null;
    askedFor = null;
    apply(null);
  }

  function hear(method: string, args: readonly JsonValue[]) {
    const next = pocketAfter(pocket, method, args);
    if (pocket !== next) apply(next);
    else if (pocket === null && (method === "OnAbyssalContentFinished" || method === "OnVoidSpaceContentFinished")) revision++;
  }

  function enterSystem(system: number | null) {
    // The next run's expiry may beat the session change. An unchanged
    // flight-status read from the previous system is not a departure.
    if (systemSeen !== system && pocket && !samePocketSpace(pocket.timerType, system)) reset();
    systemSeen = system;
    if (system === null || !(isAbyssalSystem(system) || isVoidSystem(system))) {
      if (askedFor !== null) reset();
      return;
    }
    if (askedFor === system || (pocket?.room && pocket.endTime)) return;
    askedFor = system;
    const start = revision;
    void options.read().then(({ timerType, room, endTime }) => {
      if (askedFor !== system || revision !== start) return;
      const kind = timerType ?? (isVoidSystem(system) ? 16 : 11);
      if (!samePocketSpace(kind, system) || (!room && !endTime)) return;
      const saved = pocket;
      if (saved?.room && pocketID(saved.room) !== pocketID(room)) return;
      if (saved?.endTime && (saved.timerType !== kind || abyssalExpiryMs(saved.endTime) !== abyssalExpiryMs(endTime))) return;
      apply({ timerType: kind, room: saved?.room ?? room, endTime: saved?.endTime ?? endTime });
      if (!saved?.room && room && kind !== 16) options.restoreRoom(room);
    }).catch(() => {
      if (askedFor === system && revision === start) askedFor = null;
    });
  }

  return { timer: readonlySignal(timer), warning: readonlySignal(warning), hear, enterSystem, reset };
}

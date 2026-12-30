import { MOON_FRACTURE_MS, sameMoonPull, type MoonPull, type MoonSchedule } from "../bridge/moonMining.ts";
import { fractureDeadline, type MoonDrillEffect } from "../bridge/moonDrillFx.ts";
import { createSignal, type ReadableSignal } from "../store/signals.ts";

export type MoonFracture = {
  structureID: number;
  pull: MoonPull;
  endsAtMs: number;
  recovered?: true;
};

// A controller joining during a fracture receives a ready schedule and
// the in-progress effect on separate streams, in either order. The schedule
// carries no firing timestamp. Never infer a running laser from readiness.
export function createMoonLaser() {
  const current = createSignal<MoonFracture | null>(null);
  let seen: { effect: MoonDrillEffect; endsAtMs: number } | null = null;
  let confirmed: MoonFracture | null = null;
  let seat: { structureID: number; pull: MoonPull } | null = null;

  function restore(now: number): void {
    if (!seat || current.get()) return;
    // The chunk is gone during the last five seconds. A controller who
    // fired and immediately returned still knows the acknowledged order.
    if (confirmed?.structureID === seat.structureID && confirmed.endsAtMs > now && sameMoonPull(confirmed.pull, seat.pull)) {
      current.set({ ...confirmed, recovered: true });
      return;
    }
    if (!seen || seen.effect.structureID !== seat.structureID || seen.endsAtMs <= now) return;
    const fired = seen.endsAtMs - MOON_FRACTURE_MS;
    if (seat.pull.readyAtMs > now || seat.pull.readyAtMs > fired + 2000 || seat.pull.automaticAtMs <= fired) return;
    current.set({ ...seat, endsAtMs: seen.endsAtMs, recovered: true });
  }

  function receive(effect: MoonDrillEffect, simNow: number, now: number): void {
    if (seen && seen.effect.structureID === effect.structureID &&
        seen.effect.startedAtSimMs >= effect.startedAtSimMs) return;
    const endsAtMs = fractureDeadline(effect, simNow, now);
    seen = endsAtMs === null ? null : { effect, endsAtMs };
    restore(now);
  }

  function schedule(structureID: number, result: MoonSchedule, atRequest: MoonFracture | null): void {
    if (atRequest !== current.get()) return;
    seat = result.pull ? { structureID, pull: result.pull } : null;
    if (confirmed && (confirmed.structureID !== structureID || !sameMoonPull(confirmed.pull, result.pull))) confirmed = null;
    if (atRequest && (structureID !== atRequest.structureID || !sameMoonPull(atRequest.pull, result.pull))) current.set(null);
    if (!result.pull && seen?.effect.structureID === structureID) seen = null;
    restore(result.nowMs);
  }

  function leave(): void {
    seat = null;
    current.set(null);
  }

  return { current, receive, schedule, leave, confirm(cycle: MoonFracture) { confirmed = cycle; } };
}

type Update = { schedule: MoonSchedule; error: null } | { schedule: null; error: string };

// The HUD and scheduler both follow the controlled structure. Keep the
// fallback poll alive only while there is a view on that seat.
export function createMoonScheduleWatch(
  revision: ReadableSignal<number>, read: (id: number) => Promise<MoonSchedule>,
  hasControl: (id: number) => boolean = () => true,
) {
  const feeds = new Map<number, ReturnType<typeof start>>();

  function start(id: number) {
    const latest = createSignal<{ value: Update; at: number } | null>(null);
    let reading = false;
    let changed = false;
    let closed = false;
    async function refresh(notified: boolean): Promise<void> {
      if (closed || !hasControl(id)) return;
      if (reading) {
        if (notified) changed = true;
        return;
      }
      reading = true;
      try {
        do {
          changed = false;
          let value: Update;
          try {
            value = { schedule: await read(id), error: null };
          } catch (error) {
            value = { schedule: null, error: error instanceof Error ? error.message : String(error) };
          }
          // A push during the read makes the reply obsolete.
          if (closed || !hasControl(id)) return;
          if (!changed) latest.set({ value, at: Date.now() });
        } while (changed);
      } finally {
        reading = false;
      }
    }
    const stop = revision.subscribe(() => { void refresh(true); });
    const poll = setInterval(() => { void refresh(false); }, 5000);
    return {
      latest, count: 0, close() {
        closed = true;
        clearInterval(poll);
        stop();
      },
    };
  }

  return function watchMoonSchedule(id: number, receive: (update: Update) => void): () => void {
    const feed = feeds.get(id) ?? start(id);
    feeds.set(id, feed);
    feed.count++;
    const unsubscribe = feed.latest.subscribe(result => {
      if (!result) return;
      const { value, at } = result;
      // A second view may open between polls. Preserve the server clock offset.
      if (!value.schedule) receive(value);
      else receive({ schedule: { ...value.schedule, nowMs: value.schedule.nowMs + (Date.now() - at) }, error: null });
    });
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      unsubscribe();
      if (--feed.count === 0) {
        feed.close();
        feeds.delete(id);
      }
    };
  };
}

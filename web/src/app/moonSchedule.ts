import type { MoonSchedule } from "../bridge/moonMining.ts";
import { createSignal, type ReadableSignal } from "../store/signals.ts";

type Update = { schedule: MoonSchedule; error: null } | { schedule: null; error: string };

// The HUD and scheduler both follow the controlled structure. Keep the
// fallback poll alive only while there is a view on that seat.
export function createMoonScheduleWatch(revision: ReadableSignal<number>, read: (id: number) => Promise<MoonSchedule>) {
  const feeds = new Map<number, ReturnType<typeof start>>();

  function start(id: number) {
    const latest = createSignal<{ value: Update; at: number } | null>(null);
    let reading = false;
    let changed = false;
    let closed = false;
    async function refresh(notified: boolean): Promise<void> {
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
          if (!closed && !changed) latest.set({ value, at: Date.now() });
        } while (!closed && changed);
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

/** Coalesce notifications landing together. A longer reload must never postpone a shorter one. */
export function reloadRefreshes(read: () => Promise<unknown>) {
  const pending = new Map<number, ReturnType<typeof setTimeout>>();
  return {
    start(durationMs: number) {
      if (!Number.isFinite(durationMs) || durationMs < 0) return;
      const now = Date.now();
      // The game clock can reach zero just before the next server tick.
      const due = Math.ceil((now + durationMs) / 250) * 250 + 750;
      if (pending.has(due)) return;
      const timer = setTimeout(() => {
        pending.delete(due);
        void read().catch(() => {});
      }, due - now);
      if (typeof timer === "object" && "unref" in timer) timer.unref();
      pending.set(due, timer);
    },
    clear() {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    },
  };
}

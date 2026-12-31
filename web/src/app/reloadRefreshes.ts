/** Coalesce reads that land together. An earlier reload can finish while the
 * clock for another is still running. A cancelled or replaced reload returns null. */
type Remaining = () => number | null;

export function reloadRefreshes(read: () => Promise<unknown>) {
  const pending = new Map<number, { timer: ReturnType<typeof setTimeout>; checks: Set<Remaining> }>();
  const ready = () => 0;

  function start(durationMs: number, remaining: Remaining = ready): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    const now = Date.now();
    // The charge can land on the next server tick.
    const due = Math.ceil((now + durationMs) / 250) * 250 + 750;
    const batch = pending.get(due);
    if (batch) {
      batch.checks.add(remaining);
      return;
    }
    const checks = new Set([remaining]);
    const timer = setTimeout(() => {
      pending.delete(due);
      let refresh = false;
      for (const check of checks) {
        const left = check();
        if (left === null) continue;
        if (left > 0) start(left, check);
        else refresh = true;
      }
      if (refresh) void read().catch(() => {});
    }, due - now);
    if (typeof timer === "object" && "unref" in timer) timer.unref();
    pending.set(due, { timer, checks });
  }

  return {
    start,
    clear() {
      for (const { timer } of pending.values()) clearTimeout(timer);
      pending.clear();
    },
  };
}

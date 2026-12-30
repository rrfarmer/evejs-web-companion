import type { DronesResult } from "./api.ts";

/** Item changes and Destiny can announce the same launch or landing. Refresh
 * the window once per simulation tick, or sooner when fitting needs the bay.
 * Commands still read their own results until the grid confirms the action. */
export function droneRefreshes(readWindow: (current: () => boolean) => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Promise<void> | null = null;
  let readVersion = 0;
  let notice = 0;
  let session = 0;
  const orders = new Set<Promise<unknown>>();
  const snapshots = new WeakMap<DronesResult, number>();

  function cancelTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function read(): Promise<void> {
    cancelTimer();
    const version = ++readVersion;
    const request = readWindow(() => version === readVersion).finally(() => {
      if (pending === request) pending = null;
    });
    pending = request;
    return request;
  }

  async function flush(): Promise<void> {
    // During launch the drone may briefly be absent from both lists.
    const original = session;
    if (orders.size) await Promise.allSettled([...orders]);
    if (session !== original) return;
    if (timer !== null) await read();
    else if (pending) await pending;
  }

  return {
    read,
    flush,
    get session() { return session; },
    schedule() {
      notice++;
      if (timer !== null) return;
      timer = setTimeout(() => { void flush().catch(() => {}); }, 1_000);
      if (typeof timer === "object" && "unref" in timer) timer.unref();
    },
    track<T>(order: Promise<T>): Promise<T> {
      const result = order.finally(() => orders.delete(result));
      orders.add(result);
      return result;
    },
    async verify(fetch: () => Promise<DronesResult>): Promise<DronesResult> {
      const seen = notice;
      const result = await fetch();
      if (Array.isArray(result.bay) && Array.isArray(result.inSpace)) snapshots.set(result, seen);
      return result;
    },
    commit(result: DronesResult | null) {
      // A later notice can describe a landing after a successful return order.
      if (result && snapshots.get(result) === notice) cancelTimer();
      readVersion++;
      pending = null;
    },
    reset() {
      cancelTimer();
      orders.clear();
      pending = null;
      readVersion++;
      session++;
      notice++;
    },
  };
}

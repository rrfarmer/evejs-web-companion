/** A module lookup can finish after its button is clicked again or the pilot changes ship.
 * Only the original request may arm its button. A target click binds the waiting buttons
 * together, leaving later orders free to choose a different target. */
type TargetMode = "lock" | "passive";
type Order = { mode: TargetMode | null; targetID: number | null };
type RackItem = { itemID: number; online: boolean; active: boolean };

export class ModuleTargetOrders {
  private readonly orders = new Map<number, Order>();

  get size(): number { return this.orders.size; }

  get waitingForClick(): boolean {
    for (const order of this.orders.values()) if (order.mode && order.targetID === null) return true;
    return false;
  }

  prepare(moduleID: number): Order {
    const entry = { mode: null, targetID: null };
    this.orders.set(moduleID, entry);
    return entry;
  }

  current(moduleID: number, entry: Order): boolean { return this.orders.get(moduleID) === entry; }
  waiting(moduleID: number): boolean { return !!this.orders.get(moduleID)?.mode; }
  cancel(moduleID: number): boolean { return this.orders.delete(moduleID); }
  clear(): void { this.orders.clear(); }

  choose(targetID: number): { moduleID: number; mode: TargetMode } | null {
    let first = null;
    for (const [moduleID, order] of this.orders) {
      if (!order.mode || order.targetID !== null) continue;
      first ??= { moduleID, mode: order.mode };
      order.targetID = targetID;
    }
    return first;
  }

  /** CancelTargetOrder releases unassigned buttons. OnFailLockTarget releases those
   * waiting on the failed acquisition, even if that object is locked again later. */
  release(targetID: number | null): void {
    for (const [id, order] of this.orders) {
      if (order.mode && order.targetID === targetID) this.orders.delete(id);
    }
  }

  reconcile(locked: ReadonlySet<number>, acquiring: ReadonlyMap<number, number>,
    nextLocked: ReadonlySet<number>, nextAcquiring: ReadonlyMap<number, number>): void {
    for (const [id, { targetID }] of this.orders) {
      if (targetID === null || nextLocked.has(targetID)) continue;
      if (locked.has(targetID) || (acquiring.has(targetID) && !nextAcquiring.has(targetID))) this.orders.delete(id);
    }
  }

  /** Only a confirmed target on the current grid can consume an activation. */
  takeReady<T extends RackItem>(
    modules: readonly T[], active: number | null, confirmed: (id: number) => boolean,
  ): { module: T; targetID: number }[] {
    const ready: { module: T; targetID: number }[] = [];
    for (const [id, order] of this.orders) {
      const module = modules.find(m => m.itemID === id);
      if (!module?.online || module.active) {
        this.orders.delete(id);
        continue;
      }
      const targetID = order.targetID ?? active;
      if (!order.mode || targetID === null || !confirmed(targetID)) continue;
      this.orders.delete(id);
      ready.push({ module, targetID });
    }
    return ready;
  }
}

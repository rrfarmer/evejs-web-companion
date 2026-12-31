/** A module lookup can finish after its button is clicked again or the pilot changes ship.
 * Only the original request may arm its button. A target click binds the waiting buttons
 * together, leaving later orders free to choose a different target. */
type TargetMode = "lock" | "passive";
type Order = { mode: TargetMode | null; targetID: number | null; cancelTarget?: boolean };
type RackItem = { itemID: number; online: boolean; active: boolean };

export class ModuleTargetOrders {
  private readonly orders = new Map<number, Order>();

  private readonly onWaiting?: (moduleID: number, waiting: boolean) => void;

  constructor(onWaiting?: (moduleID: number, waiting: boolean) => void) {
    this.onWaiting = onWaiting;
  }

  get size(): number { return this.orders.size; }

  get waitingForClick(): boolean {
    for (const order of this.orders.values()) if (order.mode && order.targetID === null) return true;
    return false;
  }

  /** Keep the answer attached to this click. Right-clicking space while the
   * effect is loading cancels a target request, but leaves a local action
   * (e.g. switching on the afterburner) alone. */
  prepare(moduleID: number) {
    if (this.orders.has(moduleID)) this.cancel(moduleID);
    const entry: Order = { mode: null, targetID: null };
    this.orders.set(moduleID, entry);
    return (mode: TargetMode | null, canWait: boolean): "canceled" | "waiting" | "use" => {
      if (this.orders.get(moduleID) !== entry || entry.mode) return "canceled";
      if (mode && canWait && !entry.cancelTarget) {
        entry.mode = mode;
        this.onWaiting?.(moduleID, true);
        return "waiting";
      }
      this.orders.delete(moduleID);
      return mode && entry.cancelTarget ? "canceled" : "use";
    };
  }

  waiting(moduleID: number): boolean { return !!this.orders.get(moduleID)?.mode; }

  /** A lookup in progress has no cursor to cancel yet. After right-click a
   * fresh press may replace that lookup without waiting for its answer. */
  preparing(moduleID: number): boolean {
    const order = this.orders.get(moduleID);
    return !!order && !order.mode && !order.cancelTarget;
  }

  /** Whether this press was consumed by canceling a previous press. */
  cancel(moduleID: number): boolean {
    const order = this.orders.get(moduleID);
    if (!order) return false;
    this.orders.delete(moduleID);
    if (order.mode) this.onWaiting?.(moduleID, false);
    return !order.cancelTarget;
  }

  clear(): void {
    for (const id of this.orders.keys()) this.cancel(id);
  }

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
      if (order.targetID !== targetID) continue;
      if (order.mode) this.cancel(id);
      else order.cancelTarget = true;
    }
  }

  reconcile(locked: ReadonlySet<number>, acquiring: ReadonlyMap<number, number>,
    nextLocked: ReadonlySet<number>, nextAcquiring: ReadonlyMap<number, number>): void {
    for (const [id, { targetID }] of this.orders) {
      if (targetID === null || nextLocked.has(targetID)) continue;
      if (locked.has(targetID) || (acquiring.has(targetID) && !nextAcquiring.has(targetID))) this.cancel(id);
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
        this.cancel(id);
        continue;
      }
      const targetID = order.targetID ?? active;
      if (!order.mode || targetID === null || !confirmed(targetID)) continue;
      this.cancel(id);
      ready.push({ module, targetID });
    }
    return ready;
  }
}

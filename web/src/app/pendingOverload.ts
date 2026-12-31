import type { SpaceShipStatus } from "../store/types.ts";

type HeatReading = Pick<SpaceShipStatus, "itemID" | "activeModuleIDs" | "overloadedModuleIDs" | "moduleDamage">;

/**
 * godma.GetOverloadState distinguishes a dogma receipt from the effect itself.
 * EveSharper settles a running module at its next boundary. The slot can be
 * rebuilt (or hidden) in the meantime, so keep that receipt with the flight.
 */
export class PendingOverloads {
  private sequence = 0;
  private retired = 0;
  private readonly latest = new Map<number, number>();
  private readonly waiting = new Map<number, { shipID: number; on: boolean }>();

  begin(): number { return ++this.sequence; }

  reset(): void {
    this.retired = this.sequence;
    this.latest.clear();
    this.waiting.clear();
  }

  current(order: number, id: number): boolean {
    return order > this.retired && order >= (this.latest.get(id) ?? 0);
  }

  /** An older rack response may still name modules untouched by a later order. */
  accept(order: number, ids: readonly number[], on: boolean, ship: HeatReading | null): void {
    for (const id of ids) {
      if (!this.current(order, id)) continue;
      this.latest.set(id, order);
      this.waiting.delete(id);
      // A burnout can reach the HUD ahead of both the heat receipt and the stop effect.
      if (ship?.itemID && (ship.moduleDamage?.[id] ?? 0) < 1 &&
          ship.activeModuleIDs?.includes(id) && ship.overloadedModuleIDs?.includes(id) !== on) {
        this.waiting.set(id, { shipID: ship.itemID, on });
      }
    }
  }

  /** Empty lists are authoritative. Missing lists during a scene refresh are not. */
  observe(ship: HeatReading): void {
    for (const [id, order] of this.waiting) {
      if (ship.itemID !== order.shipID || ship.overloadedModuleIDs?.includes(id) === order.on ||
          ship.activeModuleIDs?.includes(id) === false || (ship.moduleDamage?.[id] ?? 0) >= 1) {
        this.waiting.delete(id);
      }
    }
  }

  pending(id: number): boolean | null {
    return this.waiting.get(id)?.on ?? null;
  }
}

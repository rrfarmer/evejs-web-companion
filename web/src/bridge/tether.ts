import { fxGuid, graphicInfoValue } from "./graphicInfo.ts";
import { unwrapLong } from "./wire.ts";

export interface TetherLink {
  readonly shipID: number;
  readonly structureID: number;
  readonly targetRadius: number;
  readonly linkBarrier: number;
}

function ballID(value: unknown): number | null {
  const id = Number(typeof value === "bigint" ? value : unwrapLong(value));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Standing links belong to the park. The first SetState can precede both the ship model and the view. */
export class Tethers {
  private readonly links = new Map<number, TetherLink>();
  get active(): ReadonlyMap<number, TetherLink> { return this.links; }

  hear(args: readonly unknown[]): void {
    // Repair has its own lifetime and HUD slot. Ending a repair leaves the protective link intact.
    if (fxGuid(args[5]) !== "effects.Tethering") return;
    const shipID = ballID(args[0]);
    const structureID = ballID(args[3]);
    if (!shipID || !structureID || shipID === structureID) return;
    const current = this.links.get(shipID);
    if (args[7] === false || args[7] === 0) {
      if (current?.structureID === structureID) this.links.delete(shipID);
      return;
    }
    if (args[7] !== true && args[7] !== 1) return;
    const targetRadius = graphicInfoValue(args[13], "targetRadius");
    const linkBarrier = graphicInfoValue(args[13], "linkBarrier");
    if (typeof targetRadius !== "number" || !Number.isFinite(targetRadius) || targetRadius < 0 ||
        typeof linkBarrier !== "number" || !Number.isFinite(linkBarrier) || linkBarrier <= 0) return;
    if (current?.structureID !== structureID || current.targetRadius !== targetRadius || current.linkBarrier !== linkBarrier) {
      this.links.set(shipID, { shipID, structureID, targetRadius, linkBarrier });
    }
  }

  prune(balls: ReadonlyMap<number | bigint, unknown>): void {
    if (!this.links.size) return;
    const present = (id: number) => balls.has(id) || balls.has(BigInt(id));
    for (const [id, link] of this.links) {
      if (!present(id) || !present(link.structureID)) this.links.delete(id);
    }
  }

  reset(): void { this.links.clear(); }
}

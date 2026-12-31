import { isNpcOwner } from "../bridge/mail.ts";
import type { SpaceEntity, SpaceSnapshot } from "../store/types.ts";

// consider.ShowNPCAtttackConfirmationWindowIfAppropriate and appConst.legalOffensiveTargetOwnerIDs.
// System, unknown, Triglavian and EDENCOM ownership is exempt, as are large collidables,
// control bunkers, wormholes and pirate forward operating bases.
const exemptOwners = new Set([0, 1, 3006, 500021, 500026, 500027]);
const exemptGroups = new Set([226, 925, 988, 4644]);
const killBonus = 252;
type Target = Pick<SpaceEntity, "itemID" | "typeID" | "ownerID" | "groupID" | "hostileResponseThreshold">;
type Grid = Pick<SpaceSnapshot, "solarSystemID" | "shipID" | "stateValid"> & { readonly entities: readonly Target[] };
type Attributes = Readonly<Record<number, Readonly<Record<number, number>>>>;

export function considerNpc(target: Target, standing: (ownerID: number) => number): boolean {
  const { ownerID, groupID, hostileResponseThreshold: threshold } = target;
  if (ownerID === null || !isNpcOwner(ownerID) || exemptOwners.has(ownerID) || exemptGroups.has(groupID ?? -1)) return false;
  // A missing threshold is neutral. Zero is an actual boundary for this pilot's standing.
  return threshold == null || (threshold <= 0 && standing(ownerID) > threshold);
}

interface Request {
  ownerID: number | null;
  typeID: number | null;
  systemID: number | null;
  shipID: number | null;
  result: Promise<boolean>;
}

/** consider.ConfirmationRequest shares one dialog per target. A positive answer lasts until
 * that ball leaves the park. A late answer cannot authorize a new ball with the same ID. */
export class NpcAttackConfirmations {
  private readonly requests = new Map<number, Request>();
  private readonly pendingModules = new Set<number>();

  observe(grid: Grid | null): void {
    for (const [id, entry] of this.requests) {
      if (!grid || grid.stateValid === false || grid.solarSystemID !== entry.systemID || grid.shipID !== entry.shipID ||
        !grid.entities.some(e => e.itemID === id && e.ownerID === entry.ownerID && e.typeID === entry.typeID)) {
        this.requests.delete(id);
      }
    }
  }

  async allow(moduleID: number, target: Target, grid: Grid,
    attributes: (types: number[], ids: number[]) => Promise<Attributes>,
    ask: (targetID: number) => Promise<boolean>): Promise<boolean> {
    if (grid.stateValid === false || this.pendingModules.has(moduleID)) return false;
    this.pendingModules.add(moduleID);
    const { itemID, ownerID, typeID } = target;
    try {
      this.observe(grid);
      let entry = this.requests.get(itemID);
      if (!entry) {
        const result = Promise.resolve().then(async () => {
          if (typeID !== null) {
            const row = (await attributes([typeID], [killBonus]).catch(() => ({} as Attributes)))[typeID];
            if (row && Object.hasOwn(row, killBonus)) return true;
          }
          if (this.requests.get(itemID) !== entry) return false;
          return ask(itemID);
        });
        entry = { ownerID, typeID, systemID: grid.solarSystemID, shipID: grid.shipID, result };
        this.requests.set(itemID, entry);
      }
      let allowed = false;
      try {
        allowed = await entry.result;
        return allowed && this.requests.get(itemID) === entry;
      } finally {
        if (!allowed && this.requests.get(itemID) === entry) this.requests.delete(itemID);
      }
    } finally {
      this.pendingModules.delete(moduleID);
    }
  }
}

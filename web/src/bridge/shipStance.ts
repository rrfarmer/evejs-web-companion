import type { Ask } from "./ask.ts";
import { decodeInventoryRowsChecked } from "./inventoryShip.ts";
import { readCRowset, unwrapLong } from "./wire.ts";

export type Stance = 1 | 2 | 3;
export interface StanceHull { readonly id: number; readonly type: number }

// EveSharper SHP-08. The tuple is indexed by stance ID minus one. The HUD
// orders its commands differently (defense, sharpshooter, propulsion).
const hulls = new Map<number, readonly number[]>([
  [34317, [34319, 34323, 34321]], [34562, [34564, 34566, 34570]],
  [34828, [35676, 35677, 35678]], [35683, [35686, 35687, 35688]],
  [89808, [90060, 90062, 90064]], [89807, [90061, 90065, 90063]],
]);
export const stanceCommands = [
  { id: 1, command: "CmdSetDefenceStance", name: "Defense", alternate: "Primary", icon: "defence" },
  { id: 3, command: "CmdSetSniperStance", name: "Sharpshooter", alternate: "Secondary", icon: "target" },
  { id: 2, command: "CmdSetSpeedStance", name: "Propulsion", alternate: "Tertiary", icon: "speed" },
] as const;
export function stanceName(type: number, mode: typeof stanceCommands[number]) {
  return type === 89807 ? mode.alternate : mode.name;
}

export function asStance(id: unknown): Stance | null {
  return id === 1 || id === 2 || id === 3 ? id : null;
}

export function installedStance(hull: StanceHull, rows: readonly {
  readonly itemID: number; readonly typeID: number; readonly flagID: number | null; readonly locationID?: number;
}[]): Stance | null {
  const types = hulls.get(hull.type);
  if (!types) return null;
  const first = rows.filter(row => row.flagID === 156 && row.locationID === hull.id && types.includes(row.typeID))
    .sort((a, b) => a.itemID - b.itemID)[0];
  return first ? asStance(types.indexOf(first.typeID) + 1) : null;
}

/** A pilot's own modes. No selection is inferred from the return value of
 * SetShipStance, which names the previous mode. OnStanceActive wins races
 * with the initial read and with inventory changes in the same tick. */
export class ShipStances {
  private readonly ask: Ask;
  private readonly act: Ask;
  private revision = 0;
  private now = () => 0;
  private duration = 0;
  private changedAt: number | null = null;
  hull: StanceHull | null = null;
  active: Stance | null = null;
  pending: Stance | null = null;
  readError = false;

  constructor(ask: Ask, act: Ask) {
    this.ask = ask;
    this.act = act;
  }

  async attach(id: number | null, type: number | null, clock: () => number, duration?: number): Promise<void> {
    this.now = clock;
    this.duration = duration && duration > 0 ? duration : type === 89808 ? 2000 : 10000;
    if (this.hull && id === this.hull.id && type === this.hull.type) return;
    this.revision++;
    this.active = this.pending = this.changedAt = null;
    this.readError = false;
    this.hull = id && type && hulls.has(type) ? { id, type } : null;
    if (this.hull) await this.read(this.hull);
  }

  private async read(hull: StanceHull) {
    const version = ++this.revision;
    try {
      const answer = await this.ask("invbroker", "List", [], { flag: 156 }, hull.id);
      if (version !== this.revision) return;
      const packed = readCRowset(answer);
      const rows = decodeInventoryRowsChecked(packed ? { type: "list", items: packed } : answer);
      if (!rows) throw new Error("Unreadable tactical mode inventory.");
      this.active = installedStance(hull, rows);
      this.readError = false;
    } catch {
      if (version === this.revision) this.readError = true;
    }
  }

  onActive(args: readonly unknown[]): boolean {
    const id = Number(unwrapLong(args[0]));
    const mode = asStance(Number(unwrapLong(args[1])));
    if (!this.hull || this.hull.id !== id || !mode || args.length !== 2) return false;
    this.revision++;
    this.active = mode;
    this.readError = false;
    const now = this.now();
    this.changedAt = now > 0 ? now : null;
    return true;
  }

  remainingMs(): number {
    if (this.changedAt === null) return 0;
    return Math.max(0, this.duration - Math.max(0, this.now() - this.changedAt));
  }

  async change(mode: Stance): Promise<void> {
    const hull = this.hull;
    if (!hull || !asStance(mode) || mode === this.active || this.pending !== null || this.remainingMs() > 0) return;
    this.pending = mode;
    const version = ++this.revision;
    try {
      await this.act("shipStanceMgr", "SetShipStance", [hull.id, mode]);
      // Same-mode requests and reconnects may not supply a notice.
      if (this.revision === version) await this.read(hull);
    } finally {
      if (this.hull === hull) this.pending = null;
    }
  }
}

import type { DamageEvent } from "../store/types.ts";

type Report = Pick<DamageEvent, "direction" | "otherPartyID" | "weaponTypeID" | "amount">;
export interface MissileRoute {
  readonly sourceShipID: number | null;
  readonly targetID: number | null;
  readonly typeID: number;
}

export function sameMissileRoute(a: MissileRoute, b: MissileRoute): boolean {
  return a.typeID === b.typeID && a.sourceShipID === b.sourceShipID && a.targetID === b.targetID;
}

interface Pending {
  readonly route: MissileRoute;
  readonly until: number;
  /** Missing for a visual impact which arrived ahead of its damage message. */
  readonly resolve?: (show: boolean) => void;
}

// The grid clock, asset reads and damage feed run independently. In particular
// a target can receive its damage before the first frame of a short flight.
// Bound the wait if the projectile never makes it into the rendered grid.
const MAX_WAIT = 5000;
const MAX_PENDING = 256;

/** One private damage message per volley, including grouped launchers.
 * The message has no projectile ID. Pair in arrival order per source, target
 * and charge type. Only the in-space feedback waits, never the game state. */
export class MissileReports {
  private readonly pending: Pending[] = [];

  private readonly inFlight?: (route: MissileRoute) => boolean;
  constructor(inFlight?: (route: MissileRoute) => boolean) { this.inFlight = inFlight; }

  wait(own: number | null, report: Report, weaponKind: string | null, now: number): Promise<boolean> | undefined {
    const { otherPartyID: other, weaponTypeID: type, amount, direction } = report;
    if (!own || !other || !type || amount <= 0 || weaponKind !== "missile") return;
    this.step(now);
    const route = direction === "dealt"
      ? { sourceShipID: own, targetID: other, typeID: type }
      : { sourceShipID: other, targetID: own, typeID: type };
    const seen = this.pending.findIndex(p => !p.resolve && sameMissileRoute(p.route, route));
    if (seen >= 0) {
      this.pending.splice(seen, 1);
      return;
    }
    return new Promise<boolean>(resolve => this.remember({ route, until: now + MAX_WAIT, resolve }));
  }

  impact(own: number | null, { sourceShipID, targetID, typeID }: MissileRoute, now: number): void {
    if (!sourceShipID || !targetID || (own !== sourceShipID && own !== targetID)) return;
    const route = { sourceShipID, targetID, typeID };
    const index = this.pending.findIndex(p => p.resolve && sameMissileRoute(p.route, route));
    if (index < 0) this.remember({ route, until: now + MAX_WAIT });
    else this.pending.splice(index, 1)[0]!.resolve!(true);
  }

  private remember(entry: Pending): void {
    if (this.pending.length >= MAX_PENDING) this.pending.shift()!.resolve?.(true);
    this.pending.push(entry);
  }

  step(now: number): void {
    // A slow frame can outlast the fallback even after the ball was removed.
    // Let that warhead finish, without holding up other routes or waiting forever.
    for (let i = 0; i < this.pending.length;) {
      const p = this.pending[i]!;
      if (p.until > now) break;
      if (p.resolve && now < p.until + MAX_WAIT && this.inFlight?.(p.route)) {
        i++;
        continue;
      }
      this.pending.splice(i, 1);
      p.resolve?.(true);
    }
  }

  /** Turning off missile effects releases captions. Leaving the ship cancels them. */
  reset(action: "cancel" | "display" = "cancel"): void {
    for (const entry of this.pending) entry.resolve?.(action === "display");
    this.pending.length = 0;
  }
}

import { fxGuid } from "../bridge/graphicInfo.ts";

const effects = ["WarpScramble", "WarpDisrupt"] as const;
const roles = ["Attacker", "Defender", "Other"] as const;
export const WARP_ATTEMPT_WORDS = effects.flatMap(effect => roles.map(role => `dialog:On${effect}${role}/body`));

export interface WarpAttempt {
  readonly effect: typeof effects[number];
  readonly role: typeof roles[number];
  readonly attacker: string;
  readonly defender: string;
}

interface Start {
  readonly effect: WarpAttempt["effect"];
  readonly hull: number;
  readonly source: number;
  readonly target: number;
}

function ballID(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "bigint") return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** TacticalSvc reads starts from OnSpecialFX, including a SetState replay
 * before the view has a snapshot. Resolve both bracket names on the first
 * matching frame and discard starts if the grid or the pilot's hull changed. */
export class WarpAttempts {
  private starts: Start[] = [];

  hear(ego: unknown, args: readonly unknown[]): void {
    if (args[7] !== 1 && args[7] !== true && args[7] !== 1n) return;
    const guid = fxGuid(args[5]);
    const effect = guid === "effects.WarpDisrupt" ? "WarpDisrupt" : guid === "effects.WarpScramble" ? "WarpScramble" : null;
    if (!effect) return;
    const hull = ballID(ego), source = ballID(args[0]), target = ballID(args[3]);
    if (hull && source && target) this.starts.push({ effect, hull, source, target });
  }

  flush(shipID: number, name: (id: number) => string | null, send: (attempt: WarpAttempt) => void): void {
    if (!this.starts.length) return;
    const starts = this.starts;
    this.starts = [];
    for (const { effect, hull, source, target } of starts) {
      if (shipID !== hull) continue;
      const attacker = name(source), defender = name(target);
      if (!attacker || !defender) continue;
      const role = hull === target ? "Defender" : hull === source ? "Attacker" : "Other";
      send({ effect, role, attacker, defender });
    }
  }

  clear(): void { this.starts.length = 0; }
}

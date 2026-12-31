import { filetimeToUnixMs } from "./activity.ts";
import { fxGuid, graphicInfoValue } from "./graphicInfo.ts";
import { unwrapLong } from "./wire.ts";
import type { Offset } from "./pointWeapons.ts";

type Source = {
  guid: string;
  shipID: number;
  moduleID: number;
  started: number | null;
};
export type MountedPhase = Source & {
  active: true;
  warning: boolean;
  started: number;
  duration: number;
  first: Offset;
  last: Offset | null;
};
export type MountedEvent = MountedPhase | (Source & { active: false });

const directional = /^effects\.(?:SWDamageBeam(?:Amarr|Caldari|Gallente|Minmatar)|SuperWeaponCone|IndicatorBeamStationary)$/;
const moving = /^effects\.(?:SWSlashBeam(?:Amarr|Caldari|Gallente|Minmatar)|IndicatorBeamMoving)$/;
const idOf = (v: unknown) => Number(typeof v === "bigint" ? v : unwrapLong(v));
const tick = (v: unknown) => typeof v === "bigint" ? v : unwrapLong(v);

function offset(value: unknown): Offset | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) return null;
  const [x, y, z] = value;
  const length = Math.hypot(x, y, z);
  return length > 0 && length <= 4_000_000 ? [x, y, z] : null;
}

/** DestinyGrid.TargetedModuleVisual. Both phases use the graphic's own duration, independent
 * of the much longer module cycle. A snapshot may replay an effect already in progress. */
export function mountedEvent(args: readonly unknown[], now: number): MountedEvent | null {
  const guid = fxGuid(args[5]).split(",").map(x => x.trim()).find(g => directional.test(g) || moving.test(g));
  if (!guid) return null;
  const shipID = idOf(args[0]), moduleID = idOf(args[1]);
  if (!Number.isSafeInteger(shipID) || shipID <= 0 || !Number.isSafeInteger(moduleID) || moduleID <= 0) return null;
  const time = filetimeToUnixMs(tick(args[11]));
  if (args[7] === 0 || args[7] === false) return { guid, shipID, moduleID, active: false, started: time };
  if (args[7] !== 1 && args[7] !== true) return null;
  const info = (key: string) => graphicInfoValue(args[13], key);
  const duration = info("duration");
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0 || duration > 600_000) return null;
  const elapsed = tick(args[12]) ?? 0n;
  const started = time ?? now - Number(elapsed) / 10_000;
  if (!Number.isFinite(now) || !Number.isFinite(started) || started + duration <= now || started > now + 30_000) return null;
  const sweep = moving.test(guid);
  const first = offset(info(sweep ? "startTargetOffset" : "targetOffset"));
  const last = sweep ? offset(info("endTargetOffset")) : null;
  if (!first || (sweep && !last)) return null;
  if (last) {
    const dot = first[0] * last[0] + first[1] * last[1] + first[2] * last[2];
    if (dot / Math.hypot(...first) / Math.hypot(...last) <= -1 + 1e-12) return null;
  }
  return { guid, shipID, moduleID, active: true, warning: guid.startsWith("effects.Indicator"),
    started, duration, first, last };
}

/** Keep effects with the park. SetState may deliver them before the view is attached. */
export class MountedEffects {
  private readonly phases = new Map<number, MountedPhase>();
  private readonly ended = new Map<number, { started: number; until: number }>();
  get active(): ReadonlyMap<number, MountedPhase> { return this.phases; }

  hear(args: readonly unknown[], now: number): void {
    const event = mountedEvent(args, now);
    if (!event) return;
    const { moduleID, started } = event;
    const current = this.phases.get(moduleID);
    if (started !== null && started <= (this.ended.get(moduleID)?.started ?? -Infinity)) return;
    if (event.active) {
      if (!current || event.started > current.started) this.phases.set(moduleID, event);
      return;
    }
    if (current && (current.guid !== event.guid || current.shipID !== event.shipID ||
        (started !== null && started !== current.started))) return;
    this.phases.delete(moduleID);
    // A late replay of an interrupted phase must not restart it.
    const stamp = current?.started ?? started;
    if (stamp !== null) this.ended.set(moduleID, { started: stamp, until: stamp + (current?.duration ?? 600_000) });
  }

  step(now: number, balls: ReadonlyMap<number | bigint, unknown>): void {
    for (const [id, phase] of this.phases) {
      if (now >= phase.started + phase.duration || (!balls.has(phase.shipID) && !balls.has(BigInt(phase.shipID)))) this.phases.delete(id);
    }
    for (const [id, stop] of this.ended) if (now >= stop.until) this.ended.delete(id);
  }

  adjustTimes(delta: number): void {
    for (const phase of this.phases.values()) phase.started += delta;
    for (const stop of this.ended.values()) { stop.started += delta; stop.until += delta; }
  }

  reset(): void {
    this.phases.clear();
    this.ended.clear();
  }
}

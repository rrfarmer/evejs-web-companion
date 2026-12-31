import { fxGuid } from "../bridge/graphicInfo.ts";

/** The fitted module reports a subtype after the generic FX. The generic stop,
 * private Dogma stop and physical reveal can arrive in different simulation ticks. */
export type CloakGraphic = "effects.Cloak" | "effects.CloakingPrototype" | "effects.CloakingCovertOps" | "effects.CloakNoAmim";
export type CloakSound = "ship_cloak_play" | "ship_uncloak_play";
export interface CloakSample {
  graphic: CloakGraphic;
  /** Seconds into the local overlay's curves. */
  time: number;
  revealing: boolean;
}

const TRANSITION_MS = 6000;
const LAST_KEY_MS = 60000; // The calibration curve outlasts the six-second sweep.
const cloakEvents = new Set(["effects.Cloak", "effects.CloakRegardless", "effects.Cloaking",
  "effects.CloakingPrototype", "effects.CloakingCovertOps", "effects.CloakNoAmim", "effects.Uncloak"]);

export const isCloakEvent = (guid: string): boolean => cloakEvents.has(guid);

interface Phase {
  graphic: CloakGraphic;
  /** Simulated time at the zero of the curve, in either direction. */
  zero: number;
  revealing: boolean;
  sound?: CloakSound | null;
}

export class CloakTransitions {
  private readonly phases = new Map<number, Phase>();

  hear(name: string, args: readonly unknown[], now: number): void {
    const id = Number(args[0]);
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(now)) return;
    if (name === "UncloakBall") {
      if (this.phases.has(id)) this.reveal(id, now);
      return;
    }
    if (name === "CloakBall") {
      if (Number(args[1]) > 0) this.conceal(id, "effects.Cloak", now);
      return;
    }
    if (name !== "OnSpecialFX" || Number(args[7]) !== 1) return;
    for (const event of fxGuid(args[5]).split(",")) {
      const guid = event.trim();
      if (!isCloakEvent(guid)) continue;
      if (guid === "effects.Uncloak") return this.reveal(id, now);
      const graphic = guid === "effects.CloakingPrototype" || guid === "effects.CloakingCovertOps" ||
        guid === "effects.CloakNoAmim" ? guid : "effects.Cloak";
      this.conceal(id, graphic, now);
    }
  }

  /** Dispatch once, when the space view has an emitter for this ball. */
  takeSound(id: number): CloakSound | null {
    const phase = this.phases.get(id);
    if (!phase?.sound) return null;
    const { sound } = phase;
    phase.sound = null;
    return sound;
  }

  private conceal(id: number, graphic: CloakGraphic, now: number): void {
    const current = this.phases.get(id);
    if (current && !current.revealing) {
      if (graphic !== "effects.Cloak") current.graphic = graphic;
      if (graphic === "effects.CloakNoAmim") current.zero = now - LAST_KEY_MS;
      return;
    }
    const elapsed = graphic === "effects.CloakNoAmim" ? LAST_KEY_MS : Math.max(0, (current?.zero ?? now) - now);
    this.phases.set(id, { graphic, zero: now - elapsed, revealing: false, sound: "ship_cloak_play" });
  }

  private reveal(id: number, now: number): void {
    const current = this.phases.get(id);
    if (current?.revealing) return;
    // Uncloak starts where the original sweep got to. An observer can first
    // see the hull in the reveal batch, already at the end of the sweep.
    const elapsed = current ? Math.min(TRANSITION_MS, Math.max(0, now - current.zero)) : TRANSITION_MS;
    this.phases.set(id, { graphic: current?.graphic ?? "effects.Cloak", zero: now + elapsed, revealing: true, sound: "ship_uncloak_play" });
  }

  /** A SetState can put a concealed ego back on grid without a new start. */
  recover(id: number, now: number): void {
    if (!this.phases.has(id)) this.phases.set(id, { graphic: "effects.CloakNoAmim", zero: now - LAST_KEY_MS, revealing: false });
  }

  sample(id: number, now: number): CloakSample | null {
    const phase = this.phases.get(id);
    if (!phase || (phase.revealing && now >= phase.zero)) return null;
    const ms = phase.revealing ? phase.zero - now : now - phase.zero;
    return { graphic: phase.graphic, time: Math.max(0, Math.min(LAST_KEY_MS, ms)) / 1000, revealing: phase.revealing };
  }

  prune(balls: ReadonlyMap<number | bigint, unknown>, now: number): void {
    for (const [id, p] of this.phases) {
      if ((p.revealing && now >= p.zero) || !(balls.has(id) || balls.has(BigInt(id)))) this.phases.delete(id);
    }
  }

  adjustTimes(delta: number): void {
    for (const phase of this.phases.values()) phase.zero += delta;
  }

  reset(): void { this.phases.clear(); }
}

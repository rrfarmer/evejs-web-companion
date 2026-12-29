import { jamRemaining, type ActiveJamCycle } from "../bridge/buffBar.ts";
import type { HudModule } from "./shipHud.ts";

export const ECM_TIME_LEFT = "UI/Inflight/Target/ECMTimeLeft";
const ECM_GROUP = 201;

export interface TargetWeapon {
  readonly itemID: number;
  readonly typeID: number;
  /** A dim attempt has no remaining time. Other module groups omit this. */
  readonly ecm?: { readonly fraction: number; readonly hint: string };
}

type FittedModule = Pick<HudModule, "itemID" | "typeID" | "groupID" | "active" | "targetID">;

// A running module is only an attempt. The success receipt can arrive before
// its activation, and can outlive the rack's winding-down animation.
export function targetWeapons(
  rack: readonly FittedModule[], cycles: readonly ActiveJamCycle[],
  shipID: number | undefined, targetID: number, nowMs: number, simNowMs: number | undefined,
  timeLeft: (seconds: number) => string | null | undefined,
): TargetWeapon[] {
  const weapons: TargetWeapon[] = [];
  for (const { itemID, typeID, groupID, active, targetID: current } of rack) {
    const running = active && current === targetID;
    if (groupID !== ECM_GROUP) {
      if (running) weapons.push({ itemID, typeID });
      continue;
    }
    const cycle = cycles.find(jam => jam.jammingType === "electronic" && jam.sourceID === shipID &&
      jam.targetID === targetID && jam.moduleID === itemID);
    const left = cycle ? jamRemaining(cycle, nowMs, simNowMs) : 0;
    if (cycle && left > 0) {
      const seconds = Math.ceil(left / 100) / 10;
      const hint = timeLeft(seconds) || `ECM active for ${seconds} s`;
      weapons.push({ itemID, typeID, ecm: { fraction: left / (cycle.endMs - cycle.startMs), hint } });
    } else if (running) {
      weapons.push({ itemID, typeID, ecm: { fraction: 0, hint: "" } });
    }
  }
  return weapons;
}

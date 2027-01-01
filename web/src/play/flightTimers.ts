import { boosterTimer, type ActiveBooster } from "../bridge/boosters.ts";
import { crimewatchTimers, type CrimewatchReading } from "../space/crimewatch.ts";
import { engagementTimer } from "./engagementTimers.ts";
import { jumpTimerViews, type JumpTimers } from "./jumpTimers.ts";
import { protectionViews, type ProtectionTimers } from "./protectionTimers.ts";
import type { PocketTimer } from "../bridge/pocketTimer.ts";
import { pocketDial } from "./pocketWarning.ts";
import { GATE_LOCK_DURATION_MS, type GateLock } from "../app/gateLockFlow.ts";

interface TimerSources {
  readonly reading: CrimewatchReading | null;
  readonly boosters: readonly ActiveBooster[] | null;
  readonly jumps: JumpTimers | null;
  readonly protection: ProtectionTimers;
  readonly pocket?: PocketTimer | null;
  readonly gateLock?: GateLock | null;
  readonly shipID?: number | null;
}

interface Dial {
  readonly kind: string;
  readonly remainingMs: number | null;
  readonly maxMs?: number;
  readonly word?: string;
  readonly count?: number;
}

export interface DisplayTimer extends Dial {
  readonly endMs: number | null;
}

/** CRIMEWATCH_TIMER_DATA assigns a clock to each dial. Use the same clock for
 * its renewal check so a stalled or dilated grid cannot retrigger the cue. */
export function flightTimers(sources: TimerSources, nowMs: number, simNowMs?: number) {
  const { reading, boosters, jumps, protection, shipID } = sources;
  const wall = nowMs + (reading?.clockOffsetMs ?? 0);
  const sim = simNowMs ?? wall;
  const engagement = engagementTimer(reading?.states.engagements ?? [], wall);
  const booster = boosterTimer(boosters, wall);
  const views: DisplayTimer[] = [];
  const add = (v: Dial, at: number) => {
    views.push({ ...v, endMs: v.remainingMs === null ? null : at + v.remainingMs });
  };
  for (const v of crimewatchTimers(reading?.states ?? null, sim)) add(v, sim);
  if (engagement) add(engagement, wall);
  if (booster) add(booster, wall);
  for (const v of jumpTimerViews(jumps, wall)) add(v, wall);
  for (const v of protectionViews(protection, shipID, sim)) add(v, sim);
  if (sources.pocket && simNowMs !== undefined) {
    const expiry = pocketDial(sources.pocket, simNowMs);
    if (expiry) add(expiry, simNowMs);
  }
  const lock = sources.gateLock;
  if (lock && lock.expiresMs > wall) {
    add({ kind: "emanation", remainingMs: lock.expiresMs - wall, maxMs: GATE_LOCK_DURATION_MS, word: "Emanation Lock" }, wall);
  }
  return { engagement, booster, views };
}

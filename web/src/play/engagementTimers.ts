import type { CrimewatchClientStates } from "../bridge/boundCrimewatch.ts";
import { filetimeToMs } from "../space/crimewatch.ts";

export const ENGAGEMENT_DURATION_MS = 5 * 60 * 1000;
export interface Engagement {
  readonly characterID: number;
  /** An ongoing exchange has no countdown until aggression stops. */
  readonly remainingMs: number | null;
}

/** CrimewatchTimers.OnCrimewatchEngagementUpdated and EngagementTimerHint.
 * FILETIME deadlines use the server's wall clock. A stopped timeout (-1)
 * keeps the group dial active while other pilot timers continue to expire. */
export function engagementTimer(engagements: CrimewatchClientStates["engagements"], nowMs: number) {
  if (!engagements.length) return null;
  const rows: Engagement[] = [];
  for (const { characterID, expiry } of engagements) {
    const id = Number(characterID);
    if (!Number.isSafeInteger(id) || id < 1) continue;
    if (expiry === "-1") rows.push({ characterID: id, remainingMs: null });
    else {
      const end = filetimeToMs(expiry);
      if (end !== null && Number.isSafeInteger(end) && end > nowMs) rows.push({ characterID: id, remainingMs: end - nowMs });
    }
  }
  if (!rows.length) return null;
  rows.sort((a, b) => (a.remainingMs ?? 0) - (b.remainingMs ?? 0) || a.characterID - b.characterID);
  return {
    kind: "engagement" as const,
    word: "Limited engagement",
    remainingMs: rows[0]!.remainingMs === null ? null : rows[rows.length - 1]!.remainingMs,
    maxMs: ENGAGEMENT_DURATION_MS,
    count: rows.length,
    rows,
  };
}

/** The native dial leaves the counter empty for one pilot. */
export function timerCounter(count: number): string {
  return count > 9 ? "9+" : count > 1 ? String(count) : "";
}

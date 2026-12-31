// DestinyGrid.PackDotUpdate sends a complete set of applications for one hull.
// An empty set clears just that target. A bad envelope must not clear a live set.
import { filetimeToUnixMs } from "./activity.ts";
import { readObjectState, readPythonSetItems, unwrapLong } from "./wire.ts";

export interface DotApplication {
  readonly attackerID: number;
  readonly targetID: number;
  readonly weaponTypeID: number;
  readonly expiresMs: number;
  readonly maxDamage: number;
  readonly hpRatio: number;
  readonly active: boolean;
}

export type DotByTarget = ReadonlyMap<number, readonly DotApplication[]>;

function id(value: unknown): number | null {
  const parsed = Number(unwrapLong(value));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function decodeApplication(value: unknown, targetID: number): DotApplication | null {
  const state = readObjectState(value, "dotWeapons.common.dotAppInfo.DotApplicationInfo");
  if (!state || id(state.get("_targetID")) !== targetID) return null;
  const attackerID = id(state.get("_attackerID"));
  const weaponTypeID = id(state.get("_weaponTypeID"));
  const expiresMs = filetimeToUnixMs(unwrapLong(state.get("_expiryTime")));
  const maxDamage = state.get("_maxDamage");
  const hpRatio = state.get("_maxHPNormalizedRatio");
  const activity = state.get("_activityState");
  if (attackerID === null || weaponTypeID === null || expiresMs === null ||
    typeof maxDamage !== "number" || !Number.isFinite(maxDamage) || maxDamage < 0 ||
    typeof hpRatio !== "number" || !Number.isFinite(hpRatio) || hpRatio < 0 ||
    (activity !== 1 && activity !== 2)) return null;
  return { attackerID, weaponTypeID, targetID, expiresMs, maxDamage, hpRatio, active: activity === 2 };
}

export function dotVictimUpdated(before: DotByTarget, args: readonly unknown[]): DotByTarget {
  const targetID = id(args[0]);
  const set = readPythonSetItems(args[1]);
  if (targetID === null || !set || (!set.length && !before.has(targetID))) return before;
  const rows: DotApplication[] = [];
  for (const item of set) {
    const row = decodeApplication(item, targetID);
    if (!row) return before;
    rows.push(row);
  }
  const next = new Map(before);
  if (rows.length) next.set(targetID, rows);
  else next.delete(targetID);
  return next;
}

export interface DotEffects {
  readonly incoming: readonly DotApplication[];
  readonly outgoing: readonly DotApplication[];
  readonly latestExpiryMs: number | null;
}

/** incomingDotTracker keeps the victim's indicators after the attacker leaves.
 * On the attacker, only this pilot's applications on visible hulls count. */
export function visibleDots(
  byTarget: DotByTarget, shipID: number | null, characterID: number | null,
  onGrid: (id: number) => boolean, simNowMs: number,
): DotEffects {
  const incoming: DotApplication[] = [], outgoing: DotApplication[] = [];
  let latestExpiryMs: number | null = null;
  for (const [targetID, rows] of byTarget) {
    if (targetID !== shipID && !onGrid(targetID)) continue;
    for (const row of rows) {
      if (row.expiresMs <= simNowMs) continue;
      if (targetID === shipID) {
        incoming.push(row);
        latestExpiryMs = Math.max(latestExpiryMs ?? 0, row.expiresMs);
      } else if (row.attackerID === characterID) outgoing.push(row);
    }
  }
  return { incoming, outgoing, latestExpiryMs };
}

import type { HintRow } from "../bridge/buffBar.ts";
import type { DotApplication, DotEffects } from "../bridge/dotWeapons.ts";

export const DOT_LABELS = {
  current: "UI/Inflight/DotWeaponsCurrent",
  pending: "UI/Inflight/DotWeaponsPending",
  dps: "UI/Inflight/DotWeaponsDps",
  total: "UI/Inflight/DotWeaponsPendingTotalDuration",
} as const;

export interface DotHintWriter {
  current: string;
  pending: string;
  dps: (damage: number) => string;
  total: (duration: string) => string;
  interval: (ms: number) => string;
  character: (characterID: number) => string;
  target: (targetID: number) => string;
}

export function maximumHitPoints(values: Readonly<Record<number, number | null>> | null | undefined): number | null {
  // ActiveShipController.GetTotalHpMax uses capacity, even on a damaged ship.
  let total = 0;
  for (const id of [263, 265, 9]) {
    const capacity = values?.[id];
    if (typeof capacity !== "number" || !Number.isFinite(capacity) || capacity < 0) return null;
    total += capacity;
  }
  return total > 0 ? total : null;
}

function effective(row: DotApplication, hp: number): number {
  return Math.floor(Math.min(row.maxDamage, hp * row.hpRatio));
}

/** dotClientUtil.PruneAndOrderDamageInfo. Another application from the same
 * pilot masks a pending one if it hits at least as hard and lasts as long. */
function pendingHits(rows: readonly DotApplication[], hp: number | null): DotApplication[] {
  const waiting = rows.filter(row => !row.active);
  if (hp === null) return waiting;
  const active = rows.filter(row => row.active);
  waiting.sort((a, b) => effective(b, hp) - effective(a, hp) || b.expiresMs - a.expiresMs);
  return waiting.filter((row, index) => {
    const masks = (other: DotApplication) => other.attackerID === row.attackerID &&
      effective(other, hp) >= effective(row, hp) && other.expiresMs >= row.expiresMs;
    return !active.some(masks) && !waiting.some((other, i) => i < index && masks(other));
  });
}

/** On the attacking ship show only the longest pending application per target. */
function pendingTargets(rows: readonly DotApplication[]): DotApplication[] {
  const longest = new Map<number, DotApplication>();
  for (const row of rows) {
    if (!row.active && row.expiresMs > (longest.get(row.targetID)?.expiresMs ?? 0)) longest.set(row.targetID, row);
  }
  return [...longest.values()].sort((a, b) => a.expiresMs - b.expiresMs);
}

export function dotHintRows(
  slot: string, dots: DotEffects, hitPoints: number | null, nowMs: number, write: DotHintWriter,
): HintRow[] {
  const incoming = slot === "dotWeaponTarget";
  if (!incoming && slot !== "dotWeaponAttacker") return [];
  const rows = incoming ? dots.incoming : dots.outgoing;
  const result: HintRow[] = [];
  const header = (fullRowText: string) => result.push({ col1: "", col2: "", col3: "", fullRowText });
  const remaining = (expiresMs: number) => write.interval(Math.max(0, expiresMs - nowMs));
  if (incoming && dots.latestExpiryMs !== null) header(write.total(remaining(dots.latestExpiryMs)));
  function group(title: string, entries: readonly DotApplication[]) {
    if (!entries.length) return;
    header(title);
    for (const row of entries) {
      const damage = incoming ? (hitPoints === null ? null : effective(row, hitPoints)) : Math.floor(row.maxDamage);
      result.push({ col1: damage === null ? "—" : write.dps(damage),
        col2: incoming ? write.character(row.attackerID) : write.target(row.targetID),
        col3: remaining(row.expiresMs), fullRowText: null });
    }
  }
  group(write.current, rows.filter(row => row.active));
  group(write.pending, incoming ? pendingHits(rows, hitPoints) : pendingTargets(rows));
  return result;
}

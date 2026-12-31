import { filetimeToUnixMs } from "./activity.ts";
import { readObjectState, unwrapLong } from "./wire.ts";

/** No notice is different from a notice explicitly declaring the ship protected. */
export type DeathZone = "protected" | { readonly graceEndsMs: number };
export type DeathZoneSlot = "deathZoneProtected" | "deathZoneGracePeriod" | "deathZoneDamage";

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** deathzoneSvc.OnDeathzoneStateUpdate. Ignore foreign or incomplete notices.
 * Only the server can move the pilot into a safe zone or apply hull damage. */
export function decodeDeathZone(args: readonly unknown[], systemID: number | null, shipID: number | null): DeathZone | null {
  if (!systemID || !shipID || Number(unwrapLong(args[0])) !== systemID || Number(unwrapLong(args[1])) !== shipID) return null;
  if (args[2] === null) return "protected";
  const data = readObjectState(args[2], "deathzone.targetTrackingState.TargetTrackingState");
  if (!data) return null;
  const start = filetimeToUnixMs(unwrapLong(data.get("_trackedSinceTimestamp")));
  const grace = data.get("_safetyDuration");
  if (start === null || !positive(grace) || !positive(data.get("_damageTickPeriod"))
      || !positive(data.get("_peakHullDamageFractionPerTick")) || !positive(data.get("_hullDamageFractionIncreasePerTick"))) return null;
  const graceEndsMs = start + grace * 1000;
  return graceEndsMs <= Number.MAX_SAFE_INTEGER ? { graceEndsMs } : null;
}

/** TargetTrackingState.IsDamageActive keeps the exact end of grace inside it. */
export function deathZoneSlot(zone: DeathZone | null, simNowMs: number): DeathZoneSlot | null {
  if (!zone) return null;
  if (zone === "protected") return "deathZoneProtected";
  return simNowMs > zone.graceEndsMs ? "deathZoneDamage" : "deathZoneGracePeriod";
}

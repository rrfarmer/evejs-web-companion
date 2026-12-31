import { unwrapLong } from "../bridge/wire.ts";
import { filetimeToMs } from "../space/crimewatch.ts";
import type { LiveNotification } from "../store/types.ts";

type ProtectionKind = "jumpcloak" | "invulnerable";
interface ProtectionTimer {
  readonly kind: ProtectionKind;
  readonly shipID: number;
  readonly endMs: number;
  readonly maxMs: number;
}

/** At most one jump cloak and one location change timer (crimewatchTimers.py).
 * The feed can replay both updates and cancellations while the HUD is mounting. */
export type ProtectionTimers = Readonly<Partial<Record<ProtectionKind, ProtectionTimer>>>;

export function protectionNoticed(current: ProtectionTimers, notice: Pick<LiveNotification, "method" | "args">): ProtectionTimers {
  const { method, args } = notice;
  let kind: ProtectionKind;
  switch (method) {
    case "OnJumpCloakUpdated":
    case "OnJumpCloakCancelled":
      kind = "jumpcloak";
      break;
    case "OnInvulunOnUndockingUpdated":
    case "OnRestoringInvulnUpdated":
    case "OnInvulnCancelled":
      kind = "invulnerable";
      break;
    default: return current;
  }
  if (!Array.isArray(args)) return current;
  const shipID = Number(unwrapLong(args[0]));
  if (!Number.isSafeInteger(shipID) || shipID <= 0) return current;
  if (method === "OnJumpCloakCancelled" || method === "OnInvulnCancelled") {
    if (current[kind]?.shipID !== shipID) return current;
    const { [kind]: removed, ...kept } = current;
    return kept;
  }
  const end = unwrapLong(args[1]), duration = unwrapLong(args[2]);
  if (end === null || end <= 0n || end > 0x7fff_ffff_ffff_ffffn ||
      duration === null || duration < 10000n || duration > 0x7fff_ffff_ffff_ffffn) return current;
  const endMs = filetimeToMs(String(end));
  if (endMs === null) return current;
  return { ...current, [kind]: { kind, shipID, endMs, maxMs: Number(duration / 10000n) } };
}

/** The server supplies the full span even when reconnecting partway through it. */
export function protectionViews(timers: ProtectionTimers, shipID: number | null | undefined, now: number) {
  return Object.values(timers).flatMap(({ kind, shipID: owner, endMs, maxMs }) => {
    const remainingMs = endMs - now;
    return owner === shipID && remainingMs > 0 ? [{ kind, remainingMs, maxMs }] : [];
  });
}

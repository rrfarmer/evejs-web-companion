import type { PilotSession } from "../../../web/src/plugin-api/pilotSession.ts";
import type { decodeModuleObservation } from "../shared/moduleObservation.ts";
import { readNativeShipHolds, type NativeInventoryRow } from "../shared/nativeInventory.ts";
import { FleetObservationUnavailable } from "./stopSignal.ts";

export const iceMiningBays = [["ice", 181], ["ore", 134], ["cargo", 5]] as const;
export const iceHoldFlags = iceMiningBays.map(([, flag]) => flag);

export function readIceHolds(
  session: PilotSession,
  current: () => void,
  characterID: number,
  shipID: number,
) {
  return readNativeShipHolds(session, current, characterID, shipID, iceHoldFlags, "if-supported");
}

export function iceQuantity(rows: readonly NativeInventoryRow[], typeID: number) {
  const quantity = rows.reduce((sum, row) => row.typeID === typeID ? sum + row.quantity : sum, 0);
  if (!Number.isSafeInteger(quantity)) throw Error("Native ice quantity is invalid.");
  return quantity;
}

type ModuleObservation = ReturnType<typeof decodeModuleObservation>;

const sameModule = (active: ModuleObservation, after: ModuleObservation) =>
  after.moduleID === active.moduleID &&
  after.typeID === active.typeID &&
  after.ownerID === active.ownerID &&
  after.shipID === active.shipID &&
  after.flagID === active.flagID;

/** Require the original target and the effective native duration. */
export function iceCycleTiming(
  active: ModuleObservation,
  after: ModuleObservation,
  targetID: number,
  gain: number,
  targetDepleted = false,
) {
  const matching = active.activeTargets.filter((e) => e.targetID === targetID);
  if (
    matching.length !== 1 ||
    !Number.isSafeInteger(gain) ||
    gain < 0 ||
    (gain === 0 && !targetDepleted) ||
    !sameModule(active, after) ||
    after.activeTargets.length !== 0
  )
    return null;
  const effect = matching[0]!;
  if (
    !Number.isFinite(effect.durationMs) ||
    effect.durationMs <= 0 ||
    !/^\d+$/.test(effect.startFiletime) ||
    !/^\d+$/.test(after.timeFiletime)
  )
    return null;
  const elapsed = BigInt(after.timeFiletime) - BigInt(effect.startFiletime);
  if (elapsed < 0n || (gain > 0 && elapsed < BigInt(Math.ceil(effect.durationMs * 10000))))
    return null;
  return {
    targetID,
    effectID: effect.effectID,
    startFiletime: effect.startFiletime,
    durationMs: effect.durationMs,
    afterTimeFiletime: after.timeFiletime,
    gain,
  };
}

export async function readIceCycleSettlement(
  active: ModuleObservation,
  after: ModuleObservation,
  targetID: number,
  beforeQuantity: number,
  readQuantity: () => Promise<number>,
  confirmDepleted: () => Promise<void>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const original = active.activeTargets.find((effect) => effect.targetID === targetID);
  if (
    original &&
    sameModule(active, after) &&
    after.activeTargets.some((effect) =>
      effect.targetID === targetID &&
      effect.effectID === original.effectID &&
      effect.startFiletime === original.startFiletime,
    )
  )
    throw new FleetObservationUnavailable("Waiting for the original Ice Harvester effect to finish.");
  // Validate the original effect and its inactive readback before querying the hold.
  if (!iceCycleTiming(active, after, targetID, 0, true)) return null;
  let afterQuantity = await readQuantity();
  if (afterQuantity === beforeQuantity) {
    await confirmDepleted();
    // The server credits cargo first, but the effect and inventory reach GamePort separately.
    await wait(300);
    afterQuantity = await readQuantity();
  }
  const timing = iceCycleTiming(active, after, targetID, afterQuantity - beforeQuantity, true);
  return timing ? { timing, afterQuantity } : null;
}

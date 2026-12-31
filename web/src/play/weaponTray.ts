import { GROUPABLE_GROUP_IDS } from "../bridge/fitModule.ts";
import type { FittingSlot } from "../store/types.ts";

type Banks = Readonly<Record<number, readonly number[]>>;

/** The legacy Click path checks the whole bank before any target or activation order.
 * A stop is still valid while the last cycle winds down. The dialog keys use the
 * original spelling from the local message table. */
export function offlineActivation(module: { online: boolean; groupSize?: number }, running: boolean) {
  if (running || module.online) return null;
  return (module.groupSize ?? 1) > 1
    ? { dialog: "ClickOffllineGroup", fallback: "One or more weapons in this group are offline. Use the fitting window to bring each weapon online." }
    : { dialog: "ClickOffllineModule", fallback: "This module is offline. Right-click it and choose Put Online." };
}

/** A bank uses one module controller (and one keyboard shortcut), on its master flag. */
export function weaponTray(banks: Banks) {
  const masters = new Map<number, number>();
  for (const [id, members] of Object.entries(banks)) {
    for (const member of members) masters.set(member, Number(id));
  }
  return {
    /** ModulesCollectionOwner omits the other flags, even if one of their weapons has gone offline. */
    isMember: (itemID: number) => masters.has(itemID),
    size: (itemID: number) => 1 + (banks[itemID]?.length ?? 0),
    /** AreModulesOffline checks every gun. GetModuleGroupDamage shows the
     * worst one even when it is hidden behind the master's button. */
    condition(weapon: NonNullable<FittingSlot["module"]>, slots: readonly FittingSlot[],
      damage: Readonly<Record<number, number>>, overheated: ReadonlySet<number>) {
      // The trigger needs the entire bank. The rack button counts every working gun,
      // including a linked gun hidden behind a burned-out master.
      const members = banks[weapon.itemID] ?? [];
      let worst = damage[weapon.itemID] ?? 0;
      let working = weapon.online && worst < 1 ? 1 : 0;
      let hot = working > 0 && overheated.has(weapon.itemID) ? 1 : 0;
      for (const id of members) {
        const share = damage[id] ?? 0;
        worst = Math.max(worst, share);
        if (share >= 1 || !slots.some(slot => slot.module?.itemID === id && slot.module.online)) continue;
        working++;
        if (overheated.has(id)) hot++;
      }
      return {
        online: working === members.length + 1,
        damage: worst,
        bankOverloaded: members.length > 0 && working > 0 ? hot === working : null,
      };
    },
    /** GetGroupableTypes / CanGroupAll. Null hides the button, false offers to unlink. */
    canGroup(slots: readonly FittingSlot[], damage: Readonly<Record<number, number>> = {}): boolean | null {
      const first = new Map<number, number>();
      let grouped = false;
      for (const { family, module: weapon } of slots) {
        if (family !== "high" || !weapon?.online || (damage[weapon.itemID] ?? 0) >= 1 || !GROUPABLE_GROUP_IDS.has(weapon.groupID ?? -1)) continue;
        const master = masters.get(weapon.itemID) ?? weapon.itemID;
        const previous = first.get(weapon.typeID);
        if (previous === undefined) first.set(weapon.typeID, master);
        else if (previous !== master) return true;
        else grouped = true;
      }
      return grouped ? false : null;
    },
  };
}

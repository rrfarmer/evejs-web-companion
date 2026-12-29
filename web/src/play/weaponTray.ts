import { GROUPABLE_GROUP_IDS } from "../bridge/fitModule.ts";
import type { FittingSlot } from "../store/types.ts";

type Banks = Readonly<Record<number, readonly number[]>>;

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
    /** GetGroupableTypes / CanGroupAll. Null hides the button, false offers to unlink. */
    canGroup(slots: readonly FittingSlot[]): boolean | null {
      const first = new Map<number, number>();
      let grouped = false;
      for (const { family, module: weapon } of slots) {
        if (family !== "high" || !weapon?.online || !GROUPABLE_GROUP_IDS.has(weapon.groupID ?? -1)) continue;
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

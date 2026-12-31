// godma.OnModuleAttributeChange_ updates a fitted module by item ID and a
// loaded charge by (ship, flag, type). Both feed the rack and tactical overlay.
// Use the pilot's effective values, including skill, script and stacking effects.
import type { BoundDogmaAllInfo, DogmaItemInfo } from "./boundDogma.ts";
import { ATTRIBUTE_QUANTITY, type ModuleAttributeChange } from "./shipAttributeNotifications.ts";
import { unwrapLong } from "./wire.ts";

const MODULE = new Set([54, 158, 160]); // optimal, falloff, tracking
const CHARGE = new Set([3, 37, 281, 653, 654]); // crystal wear, missile speed, flight time, explosion velocity and radius

function identity(item: DogmaItemInfo, info: BoundDogmaAllInfo): string | null {
  if (item.ownerID != null && String(item.ownerID) !== String(info.characterID)) return null;
  if (item.sublocation) return item.sublocation[0] === Number(info.activeShipID) ? item.sublocation.join(",") : null;
  if (String(item.locationID) !== String(info.activeShipID) || !item.flagID || !item.typeID) return null;
  if (item.categoryID === 8) return [info.activeShipID, item.flagID, item.typeID].join(",");
  return item.itemID != null && String(item.itemID) !== String(info.activeShipID) ? String(item.itemID) : null;
}

export class FittedAttributeChanges {
  // Keep at most one stamped update per fitted attribute. A GetAllInfo reply
  // already in flight can predate a push. A newer prime supersedes it.
  private readonly latest = new Map<string, ModuleAttributeChange>();

  clear(): void {
    this.latest.clear();
  }

  prime(info: BoundDogmaAllInfo | null): BoundDogmaAllInfo | null {
    if (!info || !this.latest.size) return info;
    const pending = [...this.latest.values()];
    this.clear();
    return this.receive(info, pending);
  }

  receive(info: BoundDogmaAllInfo, changes: readonly ModuleAttributeChange[]): BoundDogmaAllInfo {
    if (!changes.length || info.activeShipID == null || info.characterID == null) return info;
    let ships: DogmaItemInfo[] | undefined;
    for (const change of changes) {
      if (String(change.owner) !== String(info.characterID)) continue;
      const numeric = typeof change.item === "bigint";
      const id = String(change.item);
      if (!numeric && change.attribute === ATTRIBUTE_QUANTITY && change.value === 0) {
        // Replacing a crystal with another of the same type reuses this tuple.
        // Don't replay its wear onto the next stack during a dogma refresh.
        for (const attribute of CHARGE) {
          const key = `${id}|${attribute}`;
          const last = this.latest.get(key)?.wall;
          if (last != null && (change.wall === null || last <= change.wall)) this.latest.delete(key);
        }
        continue;
      }
      if (!(numeric ? MODULE : CHARGE).has(change.attribute)) continue;
      const index = info.ships.findIndex(item => identity(item, info) === id);
      if (index < 0) continue;
      const item = (ships ?? info.ships)[index]!;
      const position = item.attributes.findIndex(entry => entry.attributeID === change.attribute);
      if (position < 0) continue;
      const key = `${change.item}|${change.attribute}`;
      if (change.wall !== null) {
        const last = this.latest.get(key)?.wall ?? unwrapLong(item.wallclockTime);
        if (last !== null && change.wall <= last) continue;
        this.latest.set(key, change);
      }
      if (item.attributes[position]!.value === change.value) continue;
      const attributes = item.attributes.slice();
      attributes[position] = { attributeID: change.attribute, value: change.value };
      ships ??= info.ships.slice();
      ships[index] = { ...item, attributes };
    }
    return ships ? { ...info, ships } : info;
  }
}

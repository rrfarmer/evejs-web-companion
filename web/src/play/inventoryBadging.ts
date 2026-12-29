// Keep the active hold or hangar visible while retaining remote purchases
// for the receiving character at their destination. Station ships and other
// items have separate markers. An item is new when the server made it, when it
// was handed over from the system owner or another character, or when it was crate loot - unless it is mined ore,
// ammo, salvage or PLEX from the vault (customInfo), the pilot's ship or capsule, an emptied or removed stack,
// something come in from space or from the ship itself; and never while an Inventory window is open on that storage.
// The unseen ones are kept per storage as the client keeps settings.char.unseenInventoryItems
// ('<location>_<storageID>'); the Inventory button is important with UI/Neocom/UnseenItemsHint while there are any, a
// location's tree entry carries its tag and each unseen item its line. A location is seen when the Inventory shows
// another place after it or is closed (OnInventoryContainerShown / OnInventoryClosed / OnStationServicesHangarDeselected),
// an item when it is selected (InvItem.Select -> MarkAsSeen).
import { writable, derived, get } from "svelte/store";
import type { AppFlow } from "../app/flow.ts";
import type { InventoryState } from "../store/types.ts";
import { isStation } from "../bridge/placeChanges.ts";
import { PLEX_TYPE_ID } from "../bridge/plexVault.ts";
import { readDictPairs, readRowField, unwrapLong } from "../bridge/wire.ts";

const FLAG_HANGAR = 4;
const FLAG_CARGO = 5;
const FLAG_CRATE_LOOT = 174;
const LOCATION_ABSTRACT = 0;
const LOCATION_JUNKYARD = 10;
const OWNER_SYSTEM = 1;
const GROUP_CAPSULE = 29;
const CATEGORY_SHIP = 6;
const IX_OWNER = 2, IX_LOCATION = 3, IX_FLAG = 4;

/** INVENTORY_ID_SHIP_CARGO, INVENTORY_ID_STATION_ITEMS, INVENTORY_ID_STATION_SHIPS. */
export type BadgePlace = "ShipCargo" | "StationItems" | "StationShips";
interface Unseen { readonly itemID: number; readonly place: BadgePlace }

interface BadgeStorage {
  readonly kind: "ship" | "station";
  readonly id: number;
  readonly characterID: number;
}
const badgedStorage = writable<BadgeStorage | null>(null);
export const unseenItems = writable<readonly Unseen[]>([]);
export const unseenCargo = derived(unseenItems, (all) => all.filter(u => u.place === "ShipCargo").map(u => u.itemID));
export const inventoryWindowsOpen = writable(0);

function same(a: BadgeStorage | null, b: BadgeStorage | null): boolean {
  return a?.kind === b?.kind && a?.id === b?.id && a?.characterID === b?.characterID;
}

// settings.char.unseenInventoryItems is personal even when pilots share a dock.
const key = (s: BadgeStorage) => `companion.unseenInventoryItems.${s.characterID}.${s.kind === "ship" ? "ShipCargo" : "Station"}_${s.id}`;
function load(storage: BadgeStorage): Unseen[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key(storage)) ?? "[]");
    return Array.isArray(list) ? list.filter(entry => entry && Number.isSafeInteger(entry.itemID) && entry.itemID > 0 &&
      (storage.kind === "ship" ? entry.place === "ShipCargo" && entry.itemID !== storage.id :
        entry.place === "StationShips" || entry.place === "StationItems")) : [];
  } catch { return []; }
}

function setUnseen(list: readonly Unseen[], storage = get(badgedStorage)): void {
  if (!storage) return;
  if (same(storage, get(badgedStorage))) unseenItems.set(list);
  try {
    if (list.length) localStorage.setItem(key(storage), JSON.stringify(list));
    else localStorage.removeItem(key(storage));
  } catch { /* Storage can be unavailable. */ }
}

let restored = new Set<number>();

export function trackStorage(storage: BadgeStorage | null): void {
  if (same(get(badgedStorage), storage)) return;
  badgedStorage.set(storage);
  const list = storage ? load(storage) : [];
  restored = new Set(list.map(entry => entry.itemID));
  unseenItems.set(list);
}

// start_tracking removes obsolete markers. Only reconcile restored IDs on
// the first successful read of that place. A live change can lead the read.
export function reconcileBadges(inventory: InventoryState): void {
  const storage = get(badgedStorage);
  if (!storage || !restored.size || !inventory.loaded) return;
  const ship = storage.kind === "ship";
  const where = ship ? inventory.activeShipID : inventory.structureID ?? inventory.stationID;
  const container = ship ? inventory.cargo : inventory.hangar;
  if (storage.id !== where || container.error !== null) return;
  const present = new Set(container.rows.map(row => row.itemID));
  const list = get(unseenItems);
  const kept = list.filter(entry => !restored.has(entry.itemID) || present.has(entry.itemID));
  restored.clear();
  if (kept.length !== list.length) setUnseen(kept);
}

function integer(value: unknown): number {
  const n = Number(unwrapLong(value) ?? NaN);
  return Number.isSafeInteger(n) ? n : NaN;
}

/** neocomInventoryBadging.OnClientEvent_MarketItemReceived
 * Local deliveries already have an item-change event. For remote deliveries,
 * use the receiving pilot and place captured before resolving the item type. */
export async function marketItemReceived(
  args: readonly unknown[], characterID: number, here: number | null,
  flow: Pick<AppFlow, "typeFacts" | "structureInfo">,
): Promise<void> {
  const itemID = integer(args[0]), typeID = integer(args[1]), flagID = integer(args[2]), locationID = integer(args[3]);
  if (args.length !== 4 || !(itemID > 0 && typeID > 0 && locationID > 0) || flagID !== FLAG_HANGAR ||
      typeID === PLEX_TYPE_ID || locationID === here || !Number.isSafeInteger(characterID) || characterID <= 0) return;
  if (!isStation(locationID) && !(locationID >= 100_000_000 && await flow.structureInfo(locationID))) return;
  const categoryID = (await flow.typeFacts([typeID]))?.get(typeID)?.categoryID;
  if (!categoryID) return;
  const storage: BadgeStorage = { kind: "station", id: locationID, characterID };
  const list = same(storage, get(badgedStorage)) ? get(unseenItems) : load(storage);
  if (list.some(row => row.itemID === itemID)) return;
  setUnseen([...list, { itemID, place: categoryID === CATEGORY_SHIP ? "StationShips" : "StationItems" }], storage);
}

const isSolarSystem = (id: number) => id >= 30000000 && id <= 32999999;
const isCharacter = (id: number) => (id >= 3000000 && id < 4000000) || (id >= 90000000 && id < 98000000)
  || (id >= 100000000 && id <= 2147483647);

/**
 * process_item_change for one item of an OnItemChange / OnItemsChanged: marks it unseen or seen in the tracked storage.
 * `inventoryOpen` is Inventory.IsOpenByWindowClass(); `charID` the pilot; `shipID` the ship flown or boarded.
 */
export function itemChanged(row: unknown, change: unknown, inventoryOpen: boolean, charID: number | null, shipID: number | null = null): void {
  const storage = get(badgedStorage);
  if (storage === null || storage.characterID !== charID) return;
  const num = (k: string) => integer(readRowField(row, k));
  const itemID = num("itemID"), flagID = num("flagID"), locationID = num("locationID");
  if (!(itemID > 0)) return;
  const was = new Map<number, number>();
  for (const [k, v] of readDictPairs(change)) was.set(integer(k), integer(v));
  const list = get(unseenItems);
  const drop = () => { if (list.some((u) => u.itemID === itemID)) setUnseen(list.filter((u) => u.itemID !== itemID)); };
  // _get_item_location: the place of the storage tracked, or none
  const place: BadgePlace | null = storage.kind === "ship"
    ? (flagID === FLAG_CARGO && locationID === storage.id ? "ShipCargo" : null)
    : (flagID === FLAG_HANGAR && locationID === storage.id ? (num("categoryID") === CATEGORY_SHIP ? "StationShips" : "StationItems") : null);
  const ownerID = num("ownerID");
  if (place === null || (ownerID > 0 && ownerID !== charID)) { drop(); return; }
  const ship = storage.kind === "ship" ? storage.id : shipID;
  let custom = "";
  try { custom = JSON.stringify(readRowField(row, "customInfo") ?? null); } catch { /* none */ }
  const automatic = was.get(IX_LOCATION) === LOCATION_ABSTRACT;
  const seen = (automatic && num("groupID") === GROUP_CAPSULE)
    || itemID === ship
    || /isPlexFromVault|isMined|isAmmo|isSalvaged/.test(custom)
    || (num("quantity") === 0 && !(num("stacksize") > 0))
    || locationID === LOCATION_JUNKYARD
    || (was.has(IX_LOCATION) && isSolarSystem(was.get(IX_LOCATION)!))
    || (ship !== null && was.has(IX_LOCATION) && was.get(IX_LOCATION) === ship);
  const prevOwner = was.get(IX_OWNER);
  const fresh = automatic
    || prevOwner === OWNER_SYSTEM
    || (prevOwner !== undefined && prevOwner !== charID && isCharacter(prevOwner))
    || was.get(IX_FLAG) === FLAG_CRATE_LOOT;
  const unseen = !inventoryOpen && !seen && fresh;
  if (unseen && !list.some((u) => u.itemID === itemID)) setUnseen([...list, { itemID, place }]);
  else if (!unseen) drop();
}

/** mark_items_seen_in_location: a location shown and left, or its window closed. */
export function markPlaceSeen(place: BadgePlace): void {
  const list = get(unseenItems);
  if (list.some((u) => u.place === place)) setUnseen(list.filter((u) => u.place !== place));
}
/** mark_items_seen_in_location('ShipCargo'). */
export function markCargoSeen(): void { markPlaceSeen("ShipCargo"); }

/** mark_item_seen: an unseen item selected. */
export function markItemSeen(itemID: number): void {
  const list = get(unseenItems);
  if (list.some((u) => u.itemID === itemID)) setUnseen(list.filter((u) => u.itemID !== itemID));
}


import type { AppFlow } from "../app/flow.ts";
import { inventoryDrag } from "../bridge/inventoryDrag.ts";
import type { InventoryState } from "../store/types.ts";

type CargoActions = Pick<AppFlow, "loadInventory" | "openShipBays" | "askMoveQuantity" | "transferItems" | "loadMiningHolds">;

/** ShipCargo.OnDropData always goes to cargo, even while the HUD tracks a different hold. */
export async function dropOnShipCargo(flow: CargoActions, shipID: number, current: () => InventoryState | null,
  rawItems: string, rawSource: string, shift: boolean) {
  const drag = inventoryDrag(rawItems, rawSource);
  if (!drag || !current()) return;
  const { items, source } = drag;
  if (source.kind !== "container" && source.kind !== "shipBay") return;
  if (source.kind === "shipBay" && source.bay === "cargo") return;
  await flow.loadInventory();
  if (current()?.activeShipID !== shipID) return;
  if (source.kind === "shipBay") await flow.openShipBays(shipID);
  const read = () => {
    const inventory = current();
    if (inventory?.activeShipID !== shipID) return null;
    const { openShip, container } = inventory;
    const rows = source.kind === "shipBay"
      ? openShip?.itemID === shipID && openShip.bays.find(b => b.key === source.bay && b.present)?.items
      : container && container.itemID === source.itemID && container.rows;
    if (!rows) return null;
    const byID = new Map(rows.map(row => [row.itemID, row]));
    if (items.some(i => byID.get(i.itemID)?.typeID !== i.typeID)) return null;
    return byID.get(items[0]!.itemID)!;
  };
  const first = read();
  if (!first) return;
  const to = { kind: "cargo" } as const;
  let quantity: number | null = null;
  if (shift && items.length === 1 && !first.singleton && first.quantity > 1) {
    quantity = await flow.askMoveQuantity(first.itemID, source, to);
    const live = read();
    if (!live || live.singleton || quantity === null || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > live.quantity) return;
  }
  await flow.transferItems(items.map(i => i.itemID), source, to, quantity);
  const result = current();
  if (result) await flow.loadMiningHolds();
  return result?.actionErrorSaid ? null : result?.actionError;
}

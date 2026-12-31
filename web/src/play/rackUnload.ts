import type { VolumeStack } from "../bridge/inventoryShip.ts";
import { validRackCharge, type RackUnload } from "../bridge/rackCharges.ts";
import type { HudModule } from "./shipHud.ts";
import { carriesRackLink, HUD_SLOT_DRAG_TYPE, rackLink } from "./rackDrag.ts";

interface Held {
  source: RackUnload;
  stacks: VolumeStack[];
}

/** ShipUIModule carries the displayed item's reference. Only the live source
 * button can also offer that fitting to an inventory in this window. */
export function rackUnloadDrag() {
  let active: Held | null = null;

  function start(shipID: number | null, flag: number, module: Pick<HudModule, "itemID" | "typeID" | "charge">) {
    active = null;
    const shown = module.charge && module.charge.quantity > 0 ? module.charge : null;
    if (!shipID || (shown && !shown.itemID)) return;
    const charge = shown?.itemID ? { itemID: shown.itemID, typeID: shown.typeID } : null;
    if (charge && !validRackCharge(shipID, flag, charge)) return;
    const source = { shipID, flag, moduleID: module.itemID, moduleTypeID: module.typeID, charge };
    const stacks = shown ? [{ typeID: shown.typeID, quantity: shown.quantity }] :
      [{ typeID: module.typeID, quantity: 1, singleton: true }];
    const held = { source, stacks };
    active = held;
    return () => { if (active === held) active = null; };
  }

  function preview(data: Pick<DataTransfer, "types"> | null, shipID?: number | null) {
    return active && active.source.shipID === shipID && carriesRackLink(data?.types) ? active : null;
  }

  function take(data: Pick<DataTransfer, "types" | "getData"> | null, shipID?: number | null) {
    const held = preview(data, shipID);
    active = null;
    if (!held || !data) return null;
    const link = rackLink(data);
    const { flag, charge, moduleID, moduleTypeID } = held.source;
    if (!link || data.getData(HUD_SLOT_DRAG_TYPE) !== String(flag)) return null;
    const id = charge?.itemID ?? moduleID;
    if (link.typeID !== (charge?.typeID ?? moduleTypeID) ||
      link.itemID !== (typeof id === "number" ? id : null)) return null;
    return held.source;
  }

  return { start, preview, take };
}

export const rackUnload = rackUnloadDrag();

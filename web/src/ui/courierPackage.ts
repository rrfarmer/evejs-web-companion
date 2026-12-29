import type { AppFlow } from "../app/flow.ts";
import type { InventoryItemRow } from "../store/types.ts";

type PackageFlow = Pick<AppFlow, "courierWrapContractID" | "sayDialog" | "askClientDialogWith" | "endContract">;

export const COURIER_PACKAGE_WORDS = {
  find: "UI/Inventory/ItemActions/FindContract",
  deliver: "UI/Inventory/ItemActions/ContractsDelieverCourierPackage",
} as const;

/** menucheckers.ItemChecker allows finding the contract in transit. Delivery
 * needs the sealed singleton directly in this pilot's local item hangar. */
export function courierPackageActions(
  item: { readonly typeID: number; readonly groupID?: number | null; readonly itemID: number },
  hangarRow: InventoryItemRow | undefined,
  locationID: number | null,
  pilotID: number | undefined,
): { find: boolean; deliver: boolean } {
  const find = item.typeID === 3468 && item.groupID === 649;
  return {
    find,
    deliver: find && !!locationID && !!pilotID && !!hangarRow && hangarRow.itemID === item.itemID &&
      hangarRow.typeID === item.typeID && hangarRow.singleton && hangarRow.ownerID === pilotID &&
      hangarRow.flagID === 4 && hangarRow.locationID === locationID,
  };
}

/** The inventory menu and the contract details window ask the same question. */
export async function completeCourier(flow: Pick<PackageFlow, "sayDialog" | "askClientDialogWith" | "endContract">, contractID: number): Promise<void> {
  if (!(contractID > 0)) return;
  if (!await flow.askClientDialogWith("ConConfirmComplete", {}, "Complete this contract?", true)) return;
  if (await flow.endContract(contractID, 4)) {
    flow.sayDialog("ConCourierContractDelivered", null, "The contract has been delivered.");
  }
}

export async function useCourierPackage(
  flow: PackageFlow,
  itemID: number,
  action: "find" | "deliver",
  showContract: (contractID: number) => void,
): Promise<void> {
  const id = await flow.courierWrapContractID(itemID);
  if (id === null) {
    flow.sayDialog("ConContractNotFoundForCrate", null, "No active contract was found for this courier package.");
    return;
  }
  if (action === "find") showContract(id);
  else await completeCourier(flow, id);
}

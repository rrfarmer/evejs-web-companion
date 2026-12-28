// Keys are FlyInventoryWindow's actual inventory locations. These commands
// open independent inventory windows scoped to the current docking location.
export const dockedInventoryCommands = {
  OpenHangarFloor: { key: "itemHangar", label: "UI/Inventory/ItemHangar", title: "Item hangar", icon: "itemHangar" },
  OpenShipHangar: { key: "shipHangar", label: "UI/Inventory/ShipHangar", title: "Ship hangar", icon: "shiphangar" },
  OpenCorpHangar: { key: "corpHangar", label: "UI/Inventory/CorporationHangars", title: "Corporation hangars", icon: "corpHangar" },
  OpenCorpDeliveries: { key: "corpDeliveries", label: "UI/Inventory/CorpDeliveries", title: "Corp Deliveries", icon: "corpdeliveries" },
  OpenCorporationItemDeliveries: {
    key: "capsuleerDeliveries", label: "UI/Corporations/DeliverItem/CapsuleerDeliveries", title: "Capsuleer Deliveries", icon: "goalDeliveries",
  },
} as const;
export type DockedInventoryTarget = typeof dockedInventoryCommands[keyof typeof dockedInventoryCommands];

export function dockedInventoryCommand(cmd: string): DockedInventoryTarget | null {
  return Object.hasOwn(dockedInventoryCommands, cmd) ? dockedInventoryCommands[cmd as keyof typeof dockedInventoryCommands] : null;
}

// HasCorpDeliveryRoles and HasCorpProjectManagerRoles also control the tree.
export function deliveryAccess(corpRole: string | null | undefined) {
  const mask = corpRole && /^\d+$/.test(corpRole) ? BigInt(corpRole) : 0n;
  return {
    corpDeliveries: (mask & (256n | 4503599627370496n | 18014398509481984n)) !== 0n,
    capsuleerDeliveries: (mask & (1n | 1152921504606846976n)) !== 0n,
  };
}

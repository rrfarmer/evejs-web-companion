// menucheckers/itemCheckers.py:1285 and menuSvcExtras/menuFunctions.py:388.
// The inventory authority accepts only the pilot's hangar and current ship's cargo where docked.
export const RESCULPT_CERTIFICATE_LABEL = "UI/Commands/ActivateCharacterReSculptToken";

export function offersResculpt(item: { typeID: number; ownerID?: number | null; quantity: number },
  pilotID: number | null | undefined, docked: boolean, bay: string): boolean {
  return docked && (bay === "itemHangar" || bay === "cargo") &&
    (item.typeID === 34132 || item.typeID === 89956) && item.quantity > 0 &&
    typeof pilotID === "number" && pilotID > 0 && item.ownerID === pilotID;
}

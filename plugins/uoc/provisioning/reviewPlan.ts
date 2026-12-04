import type { ExistingHull } from "./existingHull.ts";

const positive = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const object = (x: unknown): x is Record<string, any> =>
  !!x && typeof x === "object" && !Array.isArray(x);

function normalize(value: any): any {
  if (Array.isArray(value)) return value.map(normalize);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key])]));
}

type StockRow = [number, number, number, number, number, number, boolean];

/** Stable physical inputs of the selected plan. Core verifies its own fresh inventory snapshot. */
export function reviewedPlanIdentity(
  r: any,
  storage?: { officeID: number; division: number } | null,
  existing?: ExistingHull | null,
  savedFittingSupplies = false,
): string {
  const pin = r?.source?.pin,
    plan = r?.plan;
  if (
    !positive(r?.context?.characterID) ||
    !positive(r?.context?.shipID) ||
    !positive(r?.context?.locationID) ||
    !positive(pin?.ownerID) ||
    !(pin?.locationID === null || positive(pin?.locationID)) ||
    !Number.isSafeInteger(pin?.flag) ||
    !object(pin?.descriptor) ||
    !(
      typeof pin?.office === "string" ||
      (pin?.descriptor?.kind === "hangar" && pin?.office === null)
    ) ||
    !Array.isArray(r?.source?.rows) ||
    !Array.isArray(plan?.requirements) ||
    !Array.isArray(plan?.supplies) ||
    !Array.isArray(plan?.optionalSavedCargo) ||
    !Array.isArray(plan?.destructiveActions) ||
    typeof plan?.mode !== "string" ||
    !positive(plan?.targetHullTypeID) ||
    !Number.isSafeInteger(plan?.hullQuantity) ||
    !(plan?.hullSourceItemID === null || positive(plan?.hullSourceItemID)) ||
    !(plan?.targetHullID === null || positive(plan?.targetHullID)) ||
    typeof r?.contract?.definition?.fingerprint !== "string"
  )
    throw Error("Physical provisioning plan is incomplete.");

  const rows = (r.source.rows as any[])
    .map((row): StockRow => {
      if (
        !positive(row.itemID) ||
        !positive(row.typeID) ||
        !positive(row.ownerID) ||
        !positive(row.locationID) ||
        !Number.isSafeInteger(row.flagID) ||
        !positive(row.quantity) ||
        typeof row.singleton !== "boolean"
      )
        throw Error("Physical provisioning source is incomplete.");
      return [row.itemID, row.typeID, row.ownerID, row.locationID, row.flagID, row.quantity, row.singleton];
    })
    .sort((a, b) => a[0] - b[0]);
  if (new Set(rows.map(([itemID]) => itemID)).size !== rows.length)
    throw Error("Physical provisioning source is ambiguous.");

  const corporate = pin.descriptor.kind === "corp";
  const sourceHullID = corporate || plan.hullQuantity > 0 ? plan.hullSourceItemID : null;
  const requirements = new Set(plan.requirements.map((row: any) => row.typeID));
  const supplies = new Set(plan.supplies.map((row: any) => row.typeID));
  const selectedItems = new Set([sourceHullID, existing?.itemID, ...(existing?.moves ?? []).map((move) => move.itemID)]);
  const sourceRows = rows.filter(([itemID, typeID, , , , , singleton]) => {
    if (corporate) return typeID === plan.targetHullTypeID || requirements.has(typeID) || supplies.has(typeID);
    return selectedItems.has(itemID) || (!singleton && (
      (plan.mode === "NEW_HULL" && requirements.has(typeID)) ||
      ((plan.mode === "NEW_HULL" || savedFittingSupplies) && supplies.has(typeID))
    ));
  });
  return JSON.stringify(normalize({
    characterID: r.context.characterID,
    corporationID: r.context.corporationID,
    shipID: r.context.shipID,
    locationID: r.context.locationID,
    fitFingerprint: r.contract.definition.fingerprint,
    fitProvider: r.contract.definition.characterID,
    fitCorporation: r.contract.definition.corporationID,
    source: {
      descriptor: pin.descriptor,
      ownerID: pin.ownerID,
      locationID: pin.locationID,
      flag: pin.flag,
      office: pin.office,
      dockedLocationID: pin.dockedLocationID ?? null,
      rows: sourceRows,
    },
    ...(storage
      ? { previousShipStorage: { officeID: storage.officeID, division: storage.division } }
      : {}),
    ...(existing ? { existing } : {}),
    ...(savedFittingSupplies ? { savedFittingSupplies: true } : {}),
    plan: {
      mode: plan.mode,
      targetHullTypeID: plan.targetHullTypeID,
      targetHullID: plan.targetHullID,
      hullQuantity: plan.hullQuantity,
      hullSourceItemID: sourceHullID,
      requirements: plan.requirements,
      candidateEquipment: plan.candidateEquipment ?? null,
      oldShipDestination: plan.oldShipDestination ?? null,
      oldShipContents: plan.oldShipContents ?? null,
      supplies: plan.supplies,
      optionalSavedCargo: plan.optionalSavedCargo,
      destructiveActions: plan.destructiveActions,
      ...(Array.isArray(r.contract.charges) ? { charges: r.contract.charges } : {}),
    },
  }));
}

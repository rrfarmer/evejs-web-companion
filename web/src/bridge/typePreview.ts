import { loadApparelPreview, type ApiOptions, type ApparelPreview, type TypeMetaFacts } from "../app/api.ts";
import { hasPreviewGraphic, isCombatReportSpacePreview } from "./combatReportBreakdown.ts";
import { loadSkinLicenseTypes } from "./firstPartySkins.ts";

// inventorycommon.const.turretModuleGroups in client build 3724492.
const turretGroups = new Set([
  53, 54, 55, 74, 464, 483, 501, 506, 507, 508, 509, 510, 511, 512, 524, 650, 737, 771,
  815, 862, 1122, 1245, 1327, 1328, 1329, 1330, 1331, 1332, 1333, 1426, 1431, 1432, 1433,
  1434, 1441, 1442, 1562, 1673, 1674, 1719, 1887, 1974, 1986, 2004, 2018, 4060, 4138, 4807,
]);

export function isTurretPreviewGroup(groupID: number | null): boolean {
  return groupID !== null && turretGroups.has(groupID);
}

export interface PreviewSkin {
  licenseTypeID: number;
  materialSetID: number;
}

export interface TypePreviewTarget {
  typeID: number;
  skin?: PreviewSkin;
  garment?: ApparelPreview;
}

export function parsePreviewUrl(url: string): number | null {
  const match = /^preview:\s*\+?(\d+)\s*$/i.exec(url);
  const typeID = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(typeID) && typeID > 0 ? typeID : null;
}

export async function resolveTypePreview(typeID: number, facts: Pick<TypeMetaFacts, "categoryID" | "groupID"> | null | undefined,
  options: ApiOptions & { signal: AbortSignal }): Promise<TypePreviewTarget | null> {
  const { signal } = options;
  if (!facts || signal.aborted) return null;
  if (facts.categoryID === 30) {
    const garment = await loadApparelPreview(typeID, options);
    return garment && !signal.aborted ? { typeID, garment } : null;
  }
  if (isTurretPreviewGroup(facts.groupID)) {
    const { turretModelInfo } = await import("../three/turretModel.ts");
    return await turretModelInfo(typeID) && !signal.aborted ? { typeID } : null;
  }
  if (facts.categoryID === 91) {
    const license = (await loadSkinLicenseTypes()).get(typeID);
    const hull = license?.hulls[0];
    const materialSetID = license?.materialSetID;
    if (hull === undefined || typeof materialSetID !== "number" || materialSetID <= 0 || !await hasPreviewGraphic(hull, signal)) return null;
    return { typeID: hull, skin: { licenseTypeID: typeID, materialSetID } };
  }
  if (facts.categoryID !== 6 && !isCombatReportSpacePreview(facts.categoryID, facts.groupID)) return null;
  return await hasPreviewGraphic(typeID, signal) ? { typeID } : null;
}

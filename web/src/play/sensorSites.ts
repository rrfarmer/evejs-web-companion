import type { ScanFullState, ScanSite } from "../bridge/boundSmallServices.ts";
import { MIN_WARP_DISTANCE } from "../bridge/probeResults.ts";

/** Column order of the legacy compass controls, independent of site discovery order. */
export const siteKinds = ["anomaly", "landmark", "bookmark", "sharedBookmark", "signature", "structure", "mission"] as const;
export type SiteKind = typeof siteKinds[number];

const suite = "res:/UI/Texture/classes/SensorSuite/";
const diamond = suite + "diamond2.png";
function site(label: string, fallback: string, icon: string, outer: string, color: string) {
  return { label: "UI/Inflight/Scanner/" + label + "FilterLabel", fallback, icon, outer: "bracket_" + outer, color };
}
export const siteDisplay = {
  anomaly: site("AnomalySite", "Anomalies", diamond, "anomaly", "#528311"),
  landmark: site("LandmarkSite", "Landmarks", diamond, "landmark", "#eba833"),
  bookmark: site("PersonalSite", "Personal", "res:/UI/Texture/Icons/38_16_150.png", "bookmark", "#29b5bf"),
  sharedBookmark: site("SharedSite", "Shared", "res:/UI/Texture/classes/Bookmarks/sharedBookmarkSensorOverlay.png", "bookmark_corp", "#29b5bf"),
  signature: site("SignatureSite", "Signatures", diamond, "sig_accurate", "#ff3300"),
  structure: site("Structure", "Structures", "res:/UI/Texture/Shared/Brackets/citadelLarge.png", "structure", "#266dca"),
  mission: site("MissionSite", "Agent Objectives", suite + "missions.png", "mission", "#00ffff"),
} satisfies Record<SiteKind, ReturnType<typeof site>>;

export function waitsForSweep(kind: SiteKind): boolean {
  return kind !== "bookmark" && kind !== "sharedBookmark" && kind !== "mission";
}

export function siteCorners(kind: SiteKind, accurate = true): string {
  return kind === "signature" && !accurate ? "bracket_sig_inaccurate" : siteDisplay[kind].outer;
}

export interface SensorLocation {
  readonly kind: "structure" | "landmark";
  readonly itemID: number;
  readonly typeID: number | null;
  readonly groupID: number | null;
  readonly categoryID: number | null;
  readonly position: readonly [number, number, number];
  readonly targetID: string;
  readonly code: string;
  readonly dungeonName: string;
  readonly strength: number;
}

function gameID(value: unknown): number | null {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** StaticSiteData uses the celestial ID directly. A structure also has a scan code.
 * structureProximityTracker suppresses sensor duplicates of accessible or nearby structures. */
export function sensorLocations(
  scan: Pick<ScanFullState, "structures" | "staticSites">,
  dockable: ReadonlySet<number> | null,
  structureName: (itemID: number, typeID: number) => string | null,
  dungeonName: (messageID: number) => string | null,
): SensorLocation[] {
  const locations: SensorLocation[] = [];
  function append(site: ScanSite, kind: SensorLocation["kind"]) {
    const itemID = gameID(site.siteID);
    const p = site.position;
    if (!itemID || !p || p.length !== 3 || !p.every(Number.isFinite)) return;
    const typeID = gameID(site.fields.typeID);
    const groupID = gameID(site.fields.groupID);
    const categoryID = gameID(site.fields.categoryID);
    let code: string;
    let targetID: string;
    if (kind === "structure") {
      if (!typeID || categoryID !== 65 || !site.targetID || !dockable || dockable.has(itemID)) return;
      targetID = site.targetID;
      code = structureName(itemID, typeID) || targetID;
    } else {
      const messageID = gameID(site.fields.dungeonNameID);
      if (!messageID) return;
      targetID = "landmark:" + itemID;
      code = dungeonName(messageID) || "Landmark";
    }
    locations.push({ kind, itemID, typeID, groupID, categoryID, position: [p[0]!, p[1]!, p[2]!],
      targetID, code, dungeonName: "", strength: 0 });
  }
  for (const site of scan.staticSites) append(site, "landmark");
  for (const site of scan.structures) append(site, "structure");
  return locations;
}

export function visibleSensorLocations(locations: readonly SensorLocation[], grid: readonly { itemID: number }[]) {
  return locations.filter(site => site.kind !== "structure" || !grid.some(ball => ball.itemID === site.itemID));
}

export interface SensorMark {
  readonly kind: SiteKind;
  readonly targetID: string;
  readonly position?: readonly [number, number, number] | null;
  readonly code?: string;
  readonly dungeonName: string;
  readonly accurate?: boolean;
  readonly bookmarkID?: number;
  readonly location?: SensorLocation;
}

/** The structure menu comes from its celestial. The wheel and S call WarpToAction
 * on its scan result, even when the tracker resolves that code to the same item. */
export function sensorWarpTarget(site: SensorMark, source: "menu" | "bracket") {
  if (site.location && (site.location.kind === "landmark" || source === "menu")) {
    return { kind: "item", id: site.location.itemID } as const;
  }
  return { kind: "scan", id: site.targetID } as const;
}

export function sensorOrders(site: SensorMark, origin: { x: number; y: number; z: number } | null, piloting: boolean) {
  const p = site.position;
  const known = !!p && p.every(Number.isFinite) && (site.kind !== "signature" || site.accurate === true);
  const align = piloting && known && !!origin;
  const warp = align && Math.hypot(p[0] - origin.x, p[1] - origin.y, p[2] - origin.z) > MIN_WARP_DISTANCE;
  return { warp, align, bookmark: known };
}

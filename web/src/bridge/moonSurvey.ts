import type { SpaceEntity, SpaceVector } from "../store/types.ts";
import { filetimeToUnixMs } from "./activity.ts";
import { decodeMoonResources, moonMiningID, type MoonResource } from "./moonMining.ts";
import { readKeyVal, unwrapLong, unwrapReal } from "./wire.ts";

export const SURVEY_LAUNCHER_GROUP = 1226;
export const MOON_GROUP = 8;

export interface SurveyLaunch {
  readonly probeID: number;
  readonly typeID: number;
  readonly origin: SpaceVector;
  readonly range: number;
  readonly delayMs: number;
  readonly expiryMs: number;
}

export type SurveyNotice =
  | { readonly kind: "launch"; readonly launch: SurveyLaunch }
  | { readonly kind: "remove"; readonly probeID: number }
  | { readonly kind: "empty"; readonly celestialID: number }
  | { readonly kind: "result"; readonly moonID: number; readonly products: readonly MoonResource[] };

/** Only the launching pilot receives these. The probe itself arrives separately in the ballpark. */
export function decodeSurveyNotice(method: string, args: readonly unknown[]): SurveyNotice | null {
  const first = args[0];
  switch (method) {
    case "OnNewMoonProbe": {
      const probeID = moonMiningID(readKeyVal(first, "probeID"));
      const typeID = moonMiningID(readKeyVal(first, "typeID"));
      const pos = readKeyVal(first, "pos");
      const range = unwrapReal(readKeyVal(first, "maxScanRange"));
      const delayMs = Number(unwrapLong(readKeyVal(first, "delay")));
      const expiryMs = filetimeToUnixMs(unwrapLong(readKeyVal(first, "expiry")));
      if (!probeID || !typeID || !Array.isArray(pos) || pos.length !== 3 || !range || range <= 0 ||
          !Number.isSafeInteger(delayMs) || delayMs <= 0 || expiryMs === null) return null;
      const x = unwrapReal(pos[0]), y = unwrapReal(pos[1]), z = unwrapReal(pos[2]);
      if (x === null || y === null || z === null) return null;
      return { kind: "launch", launch: { probeID, typeID, origin: { x, y, z }, range, delayMs, expiryMs } };
    }
    case "OnRemoveMoonProbe": {
      const probeID = moonMiningID(first);
      return probeID ? { kind: "remove", probeID } : null;
    }
    case "OnScanNoMaterials": {
      const celestialID = moonMiningID(first);
      return celestialID ? { kind: "empty", celestialID } : null;
    }
    case "OnMoonScanComplete": {
      const moonID = moonMiningID(first);
      const products = decodeMoonResources(args[1]);
      return moonID && products.length ? { kind: "result", moonID, products } : null;
    }
    default: return null;
  }
}

/** A probe's first velocity determines the ray. Use the launch position even after the pilot warps.
 * The first global surface can obscure a moon. The range limit applies to each sphere's centre. */
export function surveyDestination(
  launch: SurveyLaunch, velocity: SpaceVector,
  bodies: readonly Pick<SpaceEntity, "itemID" | "groupID" | "position" | "radius" | "isGlobal" | "geometryAvailable">[],
): number | null {
  const length = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (!Number.isFinite(length) || length <= 0) return null;
  let nearest: (typeof bodies)[number] | undefined;
  let best = Infinity;
  for (const body of bodies) {
    if (!body.isGlobal || body.geometryAvailable === false || !(body.radius > 0)) continue;
    const x = launch.origin.x - body.position.x;
    const y = launch.origin.y - body.position.y;
    const z = launch.origin.z - body.position.z;
    const distanceSquared = x * x + y * y + z * z;
    if (distanceSquared > launch.range * launch.range) continue;
    const dot = (x * velocity.x + y * velocity.y + z * velocity.z) / length;
    const determinant = dot * dot - distanceSquared + body.radius * body.radius;
    if (dot > 0 || determinant < 0) continue;
    const t = -dot - Math.sqrt(determinant);
    if (t * t < best || (t * t === best && nearest && body.itemID < nearest.itemID)) {
      best = t * t;
      nearest = body;
    }
  }
  return nearest?.groupID === MOON_GROUP ? nearest.itemID : null;
}

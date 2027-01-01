import { isCircle, isPlace, type ProbeResultEntry, type Vec3 } from "../bridge/probeResults.ts";

type LocatedResult = Pick<ProbeResultEntry, "id" | "pos" | "data">;

// ScanResultNew.OnClick aims at result.pos. Map markers instead represent
// individual points. Look up the current result again before acting on a row
// or an overlapping-marker menu which may have outlived that scan.
export function probeResultTarget(
  visible: readonly LocatedResult[], siteID: string, markerIndex?: number,
): { x: number; y: number; z: number } | null {
  const result = visible.find(r => r.id === siteID);
  if (!result || result.data === null || (Array.isArray(result.data) && !result.data.length)) return null;
  const { data } = result;
  let point: Vec3 | null = result.pos;
  if (markerIndex !== undefined) {
    if (!Number.isInteger(markerIndex) || markerIndex < 0) return null;
    if (typeof data === "number" || isCircle(data) || isPlace(data)) {
      if (markerIndex !== 0) return null;
      if (typeof data !== "number") point = isCircle(data) ? data.point : data;
    } else point = data[markerIndex] ?? null;
  }
  if (!point || point.length !== 3 || !point.every(Number.isFinite)) return null;
  return { x: point[0], y: point[1], z: point[2] };
}

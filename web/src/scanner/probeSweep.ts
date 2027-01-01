import type { ScanFullState } from "../bridge/boundSmallServices.ts";

export interface ProbeAnalysis {
  readonly solarSystemID: number;
  readonly began: number;
  readonly duration: number;
}

export interface ProbeSiteArrival {
  readonly solarSystemID: number;
  readonly ids: readonly string[];
}

// OnSystemScanStarted arrives after the probes have moved. Its second
// argument is simulation milliseconds. Match ScanResults' wall-clock sweep.
export function probeAnalysis(
  solarSystemID: number | null, milliseconds: unknown, dilation: number | null | undefined, began: number,
): ProbeAnalysis | null {
  if (!solarSystemID || typeof milliseconds !== "number" || !Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  const speed = typeof dilation === "number" && Number.isFinite(dilation) ? Math.max(dilation, 0.1) : 1;
  return { solarSystemID, began, duration: milliseconds / speed };
}

// Only tracker deltas announce new contacts. Baseline reads, filters, sorting,
// stronger results and updates to an existing site leave the list alone.
type Sites = Pick<ScanFullState, "anomalies" | "signatures">;
export function probeArrivals(previous: Sites | null, next: Sites, method: string): string[] {
  const key = method === "OnSignalTrackerAnomalyUpdate" ? "anomalies" :
    method === "OnSignalTrackerSignatureUpdate" ? "signatures" : null;
  if (!previous || !key || previous[key] === next[key]) return [];
  const known = new Set(previous[key].map(site => site.targetID));
  const ids = new Set<string>();
  for (const { targetID } of next[key]) if (targetID && !known.has(targetID)) ids.add(targetID);
  return [...ids];
}

export const QUICK_SWIPE = { travel: 1000, fade: 150, flash: 90, out: 150, restore: 210 } as const;
export function analysisSwipe(scan: ProbeAnalysis) {
  return { travel: scan.duration + 500, fade: 500, flash: 300, out: 500, restore: 700 };
}
export type ProbeSwipe = ReturnType<typeof analysisSwipe>;

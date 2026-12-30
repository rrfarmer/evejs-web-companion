// The scanner's sites, asked by the page itself (the plan's Phase 6b).
//
// Until 2026-10-10 they were one route of the BFF (GET /api/bridge/scan-full-state), which made the one call and
// put the BFF's word for the pilot's system beside its answer.
//
// THE CALL, as the client makes it:
//
//   sensorSuiteService.UpdateSignalTracker (722)                the agency's signatures, as they are shown
//   sensorSuiteService.FullyUpdateSignalTrackerDebounced (718)  the anomaly tracker, at most once a second
//
// each of which is self.scanSvc.GetScanMan().GetFullState(), and hands the answer on with session.solarsystemid2,
// read before the call is made. scanSvc.GetScanMan (113 to 116) is the object sm.RemoteSvc('scanMgr')
// .GetSystemScanMgr() answered, kept while the session is in that system. Tranquility's recording has
// GetSystemScanMgr() once and GetFullState() on what it answered, twice, with an empty tuple.
//
// THE OBJECT IS THE BFF'S TO FIND. The session has one scan manager, so the call names none (it takes no `of`):
// the BFF asks the object it keeps for the pilot, which the scanner's other calls are made on too, and through
// the web gateway asks the service by its name, as the route did (src/server.js, systemScanCall).
//
// WHAT THE SERVER TAKES FROM THE CALLER: nothing. It answers the sites of the system the session is in, docked or
// in space, and registers nothing.
//
// The answer is a tuple of four: anomalies, signatures, static sites, structures, each a dict by site. A system
// with none has four empty ones. A read that fails is the caller's to hear of: no sites are made up in its place.

import type { Ask } from "./ask.ts";
import { decodeFullState, decodeScanSites, type ScanFullState, type ScanSite } from "./boundSmallServices.ts";
import { readPythonSetItems, unwrapLong, type JsonValue } from "./wire.ts";

/** The sites the system's scan manager knows of, in the system the pilot's session is in. Fails as the call fails. */
export async function readScanFullState(ask: Ask): Promise<ScanFullState> {
  return decodeFullState(await ask("scanMgr", "GetFullState", []));
}

const slots = {
  OnSignalTrackerAnomalyUpdate: "anomalies",
  OnSignalTrackerSignatureUpdate: "signatures",
  OnSignalTrackerStructureUpdate: "structures",
} as const;

function patchSites(previous: readonly ScanSite[], added: readonly ScanSite[], removed: readonly unknown[]) {
  const rows = new Map(previous.map(site => [String(site.siteID), site]));
  // A moved site occurs in both parts of the same update. The new position wins.
  for (const raw of removed) {
    const id = unwrapLong(raw);
    if (id !== null) rows.delete(String(id));
  }
  for (const site of added) if (site.siteID !== null) rows.set(String(site.siteID), site);
  return [...rows.values()];
}

function siteDict(value: unknown): boolean {
  return !!value && typeof value === "object" && "type" in value && value.type === "dict" &&
    "entries" in value && Array.isArray(value.entries);
}

/** The scanner sends an initial four-part state and then dict/set changes for that system. */
export function applySiteSignals(
  current: ScanFullState | null, solarSystemID: number, method: string, args: readonly unknown[],
): ScanFullState | null {
  if (Number(unwrapLong(args[0])) !== solarSystemID) return null;
  if (method === "OnSignalTrackerFullState") {
    const parts = args[1];
    if (!Array.isArray(parts) || parts.length !== 4 || !parts.every(siteDict)) return null;
    const next = decodeFullState(parts as JsonValue);
    if (!current || args[2] === true || args[2] === 1) return next;
    return {
      anomalies: patchSites(current.anomalies, next.anomalies, []),
      signatures: patchSites(current.signatures, next.signatures, []),
      staticSites: patchSites(current.staticSites, next.staticSites, []),
      structures: patchSites(current.structures, next.structures, []),
    };
  }
  if (!current || !Object.hasOwn(slots, method) || !siteDict(args[1])) return null;
  const slot = slots[method as keyof typeof slots];
  const removed = readPythonSetItems(args[2]);
  if (!removed) return null;
  return { ...current, [slot]: patchSites(current[slot], decodeScanSites(args[1] as JsonValue), removed) };
}

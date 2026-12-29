// The Industry window's job as the client's industry service sends it and watches what its place has
// (eve/client/script/industry/industrySvc.py), made by the page itself since 2026-10-14. Until then the BFF's
// preview route made these, and the transport kept the window's job for it.
//
//   facilitySvc.GetFacilityLocations(facilityID, ownerID)   the places a job at the facility may take from and put
//   (114, Memoize(1); industrySvc.LoadLocations, 317)       to: kept a minute by the client, and by the game port
//   industrySvc.ConnectJob(job) (305 to 307)                RemoteSvc('industryMonitor').ConnectJob(job.dump()),
//                                                           answered (monitorID, available); the job is the one
//                                                           monitored from then (self.monitoring = weakref.ref(job))
//   OnIndustryMaterials(jobID, materials) (324)             what the monitored job's place has, as the server says it
//                                                           (the store keeps the notice; the window reads it)
//   industrySvc.DisconnectJob(job) (311 to 313)             at the window's close (industryWnd.Close, 107 to 108):
//                                                           DisconnectJob(job.monitorID if job else None), where the
//                                                           job is None or the one monitored, and nothing else
//
// The job's dump is industry.Job.dump() (industry/job.py 624 to 640): its seventeen names, held here as a plain
// object, which the game port makes the client's own dict and its places the client's own objects
// (src/gamePort/retailCalls.js, jobDumped) and the web gateway takes as it is.

import type { Ask } from "./ask.ts";
import type { JsonValue } from "./wire.ts";

/** inventorycommon.const.accountingKeyCash: the wallet key of a character's own ISK. */
const CASH_ACCOUNT_KEY = 1000;


// The monitor and install preview share one decoder for the six native fields.
export { decodeFacilityLocations as decodeFacilityPlaces } from "./industry.ts";
import type { IndustryLocationChoice as FacilityPlace } from "./industry.ts";
export type { FacilityPlace };

/** The job's two places, as the client's job has them where it was given none of its own: the first it may take from, and the first. */
export function jobPlaces(places: readonly FacilityPlace[]): { readonly input: FacilityPlace | null; readonly output: FacilityPlace | null } {
  return { input: places.find((place) => place.canTake) ?? places[0] ?? null, output: places[0] ?? null };
}

/**
 * industryCommon.MatchLocation (421 to 446): the facility's place with this item and flag, else the first with the flag
 * owned by the job's owner; null where none (the caller keeps its own).
 */
export function matchPlace(places: readonly FacilityPlace[], wanted: { readonly itemID: number; readonly flagID: number } | undefined, ownerID: number): FacilityPlace | null {
  if (!wanted) return null;
  return places.find((place) => place.itemID === wanted.itemID && place.flagID === wanted.flagID)
    ?? places.find((place) => place.flagID === wanted.flagID && place.ownerID === ownerID) ?? null;
}

/** What a job's dump is made of. */
export interface JobDumped {
  readonly blueprintItemID: number;
  readonly blueprintTypeID: number;
  readonly activityID: number;
  readonly facilityID: number;
  readonly characterID: number;
  /** The session's corporation (industryCommon.AttachSessionToJob). */
  readonly corporationID: number;
  /** The pilot's own system, where the facility gave no place. */
  readonly solarSystemID: number;
  readonly runs: number;
  readonly licensedRuns: number;
  /** The job's reckoning, each nought (or none) where it was not reckoned whole: the server works it out then. */
  readonly cost: number | null;
  readonly tax: number | null;
  readonly time: number | null;
  readonly materials: Readonly<Record<string, number>> | null;
  readonly input: FacilityPlace | null;
  readonly output: FacilityPlace | null;
  readonly productTypeID: number | null;
  /** The wallet the job is paid from (job.account): its owner and its key. The character's own cash where not given. */
  readonly account?: readonly [number, number];
}

/**
 * industry.Job.dump() (job.py 624 to 640), as the client sends its job: the facility's solar system (629: each of its
 * places says it; the pilot's own where it gave none), the wallet it is paid from, the character's own cash unless
 * another was chosen (industrySvc._UpdateAccounts), the job's reckonings, its places, and its product where one was chosen.
 */
export function jobDump(job: JobDumped): Record<string, JsonValue> {
  const place = (each: FacilityPlace | null): JsonValue => {
    if (each === null) return null;
    const { itemID, typeID, ownerID, flagID, canView, canTake } = each;
    return { itemID, typeID, ownerID, flagID, canView, canTake };
  };
  return {
    blueprintID: job.blueprintItemID,
    blueprintTypeID: job.blueprintTypeID || 0,
    activityID: job.activityID,
    facilityID: job.facilityID,
    solarSystemID: job.solarSystemID || job.input?.solarSystemID || 0,
    characterID: job.characterID,
    corporationID: job.corporationID || 0,
    account: job.account ? [job.account[0], job.account[1]] : [job.characterID, CASH_ACCOUNT_KEY],
    runs: job.runs,
    licensedRuns: job.licensedRuns,
    cost: job.cost || 0,
    tax: job.tax || 0,
    time: job.time || 0,
    materials: job.materials ? { ...job.materials } : {},
    inputLocation: place(job.input),
    outputLocation: place(job.output),
    productTypeID: job.productTypeID || null,
  };
}

/** By what a job is the one monitored: what it was made as, and the place it takes from. */
export function monitoredAs(dump: Record<string, JsonValue>): string {
  const input = dump.inputLocation as { itemID?: unknown; flagID?: unknown } | null;
  return `${dump.blueprintID}:${dump.activityID}:${dump.facilityID}:${input ? `${input.itemID}:${input.flagID}` : "nowhere"}`;
}

/** What a monitor answered: its number, and what the job's place has of each material, by type. */
export interface Monitored {
  readonly monitorID: number | null;
  readonly available: Readonly<Record<string, number>>;
}

/** industrySvc.ConnectJob: ConnectJob(job.dump()), answered (monitorID, available). */
export async function connectJob(act: Ask, dump: Record<string, JsonValue>): Promise<Monitored> {
  const answer = await act("industryMonitor", "ConnectJob", [dump]);
  const pair = Array.isArray(answer) ? answer : [];
  const monitorID = typeof pair[0] === "number" && Number.isSafeInteger(pair[0]) && pair[0] > 0 ? pair[0] : null;
  const dict = pair[1] as { entries?: unknown } | null | undefined;
  const available: Record<string, number> = {};
  for (const entry of dict && Array.isArray(dict.entries) ? (dict.entries as unknown[]) : []) {
    if (Array.isArray(entry)) available[String(Number(entry[0]) || 0)] = Number(entry[1]) || 0;
  }
  return { monitorID, available };
}

/** industrySvc.DisconnectJob: DisconnectJob(job.monitorID if job else None). */
export async function disconnectJob(act: Ask, monitorID: number | null): Promise<void> {
  await act("industryMonitor", "DisconnectJob", [monitorID]);
}

/**
 * industrySvc.InstallJob (139 to 144), from the window's Start (submitButton.py 221):
 * RemoteSvc('industryManager').InstallJob(job.dump()), answered the job's number. A refusal stands (its
 * IndustryValidationError names what is wrong); the client asks the facility afresh then (facilitySvc.Reload), which
 * is the caller's to do. Null where no job's number was answered: the server started none.
 */
export async function installJob(act: Ask, dump: Record<string, JsonValue>): Promise<number | null> {
  const answer = await act("industryManager", "InstallJob", [dump]);
  return typeof answer === "number" && Number.isSafeInteger(answer) && answer > 0 ? answer : null;
}

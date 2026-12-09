import type { AppFlow, FreelanceJob, FreelanceProject } from "../app/flow.ts";
import { closestSolarSystem, contentTagWeight, contributionContentTags, relevanceTagType, type SystemParents } from "../bridge/jobBoardTags.ts";

export const FREELANCE_FEATURE = "feature_freelance_projects";
export const FREELANCE_BOARD_NOTICES = new Set(["CreatedNotice", "CompletedNotice", "ClosedNotice", "ExpiredNotice", "ProgressedNotice",
  "ParticipantAddedNotice", "ParticipantRemovedNotice", "ParticipantContributedNotice", "ParticipantRewardRedeemedNotice", "ParticipantKickedNotice"]
  .map(name => `eve_public.freelance.project.api.${name}`));
export const FREELANCE_CLOSE_HEADER = "UI/Corporations/FreelanceProjects/Dialogs/ConfirmClosureHeader";
export const FREELANCE_CLOSE_BODY = "UI/Corporations/FreelanceProjects/Dialogs/ConfirmClosureBody";

export type FreelanceStationSystems = Readonly<Record<string, readonly [number, number | null]>>;

export function freelanceJobLocations(job: FreelanceJob, stations: FreelanceStationSystems | null): readonly number[] {
  return job.participation === 1
    ? job.project.deliveryStations.map(id => stations?.[id]?.[0] ?? 0).filter(id => id > 0)
    : job.project.broadcastSystems;
}

export function freelanceJobSystem(
  locations: readonly number[], origin: number | null, parents: SystemParents | null, jumps: (systemID: number) => number | null,
): number | null {
  if (origin !== null && locations.includes(origin)) return origin;
  return parents ? closestSolarSystem(origin, locations, parents, jumps) : null;
}

export function canManageFreelanceJob(corporationID: number, ownCorporationID: number | null | undefined, role: string | undefined): boolean {
  return corporationID === ownCorporationID && (BigInt(role ?? "0") & (1n | 1152921504606846976n)) !== 0n;
}

export async function closeFreelanceJob(
  flow: AppFlow,
  project: FreelanceProject,
  word: (label: string, args?: Record<string, unknown>) => string,
): Promise<"closed" | "cancelled" | { readonly label: string }> {
  const body = word(FREELANCE_CLOSE_BODY, { project_name: project.name });
  if (!await flow.askClientWarning(word(FREELANCE_CLOSE_HEADER), body || "Close?")) return "cancelled";
  return await flow.freelanceManagerAction("close", project.projectID) ?? "closed";
}

export function freelanceJobTags(job: FreelanceJob, methodTags: readonly string[]): readonly string[] {
  return contributionContentTags(FREELANCE_FEATURE, job.project.careerPath, methodTags);
}

export function freelanceJobProfile(tags: readonly string[], tagType = relevanceTagType): ReadonlyMap<string, number> {
  return new Map(tags.map(id => [id, id === FREELANCE_FEATURE ? 15 : contentTagWeight(id, tagType(id))]));
}

export interface RelatedFreelanceJobs {
  readonly entries: readonly { readonly job: FreelanceJob; readonly tags: readonly string[]; readonly systemID: number | null }[];
  readonly open: (job: FreelanceJob, separate: boolean) => void;
}

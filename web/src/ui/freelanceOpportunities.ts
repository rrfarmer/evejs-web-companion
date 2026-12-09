import type { FreelanceJob } from "../app/flow.ts";
import { contentTagWeight, contributionContentTags, relevanceTagType } from "../bridge/jobBoardTags.ts";

export const FREELANCE_FEATURE = "feature_freelance_projects";

export function freelanceJobTags(job: FreelanceJob, methodTags: readonly string[]): readonly string[] {
  return contributionContentTags(FREELANCE_FEATURE, job.project.careerPath, methodTags);
}

export function freelanceJobProfile(tags: readonly string[], tagType = relevanceTagType): ReadonlyMap<string, number> {
  return new Map(tags.map(id => [id, id === FREELANCE_FEATURE ? 15 : contentTagWeight(id, tagType(id))]));
}

export interface RelatedFreelanceJobs {
  readonly entries: readonly { readonly job: FreelanceJob; readonly tags: readonly string[]; readonly systemID: number | null }[];
  readonly open: (job: FreelanceJob) => void;
}

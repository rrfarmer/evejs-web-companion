// industrySvc.CompleteJob and CancelJob send (jobID, solarSystemID).
// EveSharper raises UserError on failure and returns None on success.
// OnIndustryJob and the owner refresh supply the resulting state.

import type { IndustryJobRow, IndustryJobStatus } from "../store/types.ts";
import type { Ask } from "./ask.ts";
import { decodeJob } from "./industry.ts";

/** What a delivery or a stop is asked with: the job, and the solar system the job is in. */
export interface JobAsked {
  readonly jobID: number;
  readonly solarSystemID: number;
}

/** What came of it: whether the job is as the call meant it to be, and the job as the server answered it. */
export interface JobChange {
  readonly applied: boolean;
  readonly job: IndustryJobRow | null;
}

const anID = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
/** idCheckers.IsSolarSystem, by the number alone. */
const isSolarSystem = (value: number): boolean => Number.isSafeInteger(value) && value >= 30_000_000 && value <= 39_999_999;

function jobPair(asked: JobAsked): [number, number] {
  if (!anID(asked.jobID)) {
    throw new Error("That is no industry job.");
  }
  if (!isSolarSystem(asked.solarSystemID)) {
    throw new Error("That job's solar system is not known.");
  }
  return [asked.jobID, asked.solarSystemID];
}

/** The Jobs browser delivers its selection in one call, including a one-row selection. */
export async function deliverIndustryJobs(act: Ask, jobs: readonly JobAsked[]): Promise<void> {
  if (!jobs.length) return;
  const pairs = jobs.map(jobPair);
  await act("industryManager", "CompleteManyJobs", [pairs]);
}

async function askOfTheJob(act: Ask, method: "CompleteJob" | "CancelJob", asked: JobAsked, meant: IndustryJobStatus): Promise<JobChange> {
  const result = await act("industryManager", method, jobPair(asked));
  if (result === null) return { applied: true, job: null };
  const answered = decodeJob(result);
  const job = answered !== null && answered.jobID === asked.jobID ? answered : null;
  return { applied: job !== null && job.status === meant, job };
}

/** Deliver a finished job. A rejection propagates as a UserError. */
export function deliverIndustryJob(act: Ask, asked: JobAsked): Promise<JobChange> {
  return askOfTheJob(act, "CompleteJob", asked, "delivered");
}

/** Cancelling consumes the fee and materials. The window requests confirmation. */
export function cancelIndustryJob(act: Ask, asked: JobAsked): Promise<JobChange> {
  return askOfTheJob(act, "CancelJob", asked, "cancelled");
}

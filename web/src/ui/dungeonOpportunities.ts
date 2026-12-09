import type { DungeonJob, ObjectiveDungeonJob } from "../app/flow.ts";
import { contentTagWeight } from "../bridge/jobBoardTags.ts";

export { dungeonOpportunityKey } from "../bridge/dungeonJobs.ts";

export const DUNGEON_OPPORTUNITIES = Symbol("dungeon opportunities");

export interface RelatedDungeonJobs {
  readonly jobs: readonly DungeonJob[];
  readonly open: (job: DungeonJob, separate: boolean) => void;
}

export function dungeonLinkTitle(job: DungeonJob, title: string, localSystem: number | null | undefined): string {
  const targetID = "targetID" in job ? job.targetID : null;
  return title && targetID && job.solarSystemID === localSystem ? `${title} [${targetID}]` : title;
}

export function isObjectiveDungeonJob(job: DungeonJob): job is ObjectiveDungeonJob {
  return (job.kind === "signature" || job.kind === "combat") && "targetID" in job && job.active;
}

export function isDungeonInBrowse(job: DungeonJob): boolean {
  return job.kind !== "signature" && (!("canBrowse" in job) || job.canBrowse);
}

export function dungeonTitleLabels(job: DungeonJob): readonly [number | null, number | null] {
  const name = ("nameID" in job ? job.nameID : null) ?? job.data?.nameID ?? null;
  const feature = job.data?.contentTags.find(tag => tag.type === "feature")?.title ?? null;
  return [name, feature];
}

export function dungeonJobTags(job: DungeonJob): readonly string[] {
  return (job.data?.contentTags ?? []).map(tag => tag.id);
}

export function dungeonJobProfile(job: DungeonJob): ReadonlyMap<string, number> {
  const tags = job.data?.contentTags ?? [];
  const feature = tags.find(tag => tag.type === "feature");
  return new Map(tags.map(tag => [tag.id, tag === feature ? 15 : contentTagWeight(tag.id, tag.type)]));
}

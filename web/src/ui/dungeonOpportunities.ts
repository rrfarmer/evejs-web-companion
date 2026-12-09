import type { DungeonJob } from "../app/flow.ts";
import { contentTagWeight } from "../bridge/jobBoardTags.ts";

const providers = {
  combat: "combat_anomalies",
  ore: "ore_anomalies",
  ice: "ice_belts",
  signature: "cosmic_signatures",
  homefront: "homefront_operations",
  factional_warfare: "factional_warfare",
  pirate_insurgencies: "pirate_insurgencies",
} satisfies Record<DungeonJob["kind"], string>;

export const DUNGEON_OPPORTUNITIES = Symbol("dungeon opportunities");

export interface RelatedDungeonJobs {
  readonly jobs: readonly DungeonJob[];
  readonly open: (job: DungeonJob, separate: boolean) => void;
}

export function dungeonOpportunityKey(job: DungeonJob): string {
  return `${providers[job.kind]}:${job.instanceID}`;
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

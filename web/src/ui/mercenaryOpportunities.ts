import { contentTagWeight } from "../bridge/jobBoardTags.ts";
import type { MercenaryDenActivity } from "../bridge/mercenaryDens.ts";

export const MERCENARY_FEATURE = "feature_mercenary_tactical_ops";
export const RELATED_MERCENARY_OPERATIONS = Symbol("related mercenary operations");

export interface RelatedMercenaryOperations {
  readonly entries: readonly { operation: MercenaryDenActivity; name: string; tags: readonly string[] }[];
  readonly open: (id: string) => void;
}

export function mercenaryOpportunityKey(id: string): string {
  return `mercenary_tactical_ops:${id}`;
}

export function mercenaryOperationProfile(
  tags: readonly string[],
  tagType: (id: string) => string | null,
): ReadonlyMap<string, number> {
  return new Map(tags.map(id => [id, id === MERCENARY_FEATURE ? 15 : contentTagWeight(id, tagType(id))]));
}

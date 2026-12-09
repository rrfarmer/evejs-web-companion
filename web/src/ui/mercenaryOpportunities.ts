import { loadDungeons } from "../app/api.ts";
import { contentTagWeight } from "../bridge/jobBoardTags.ts";
import type { MercenaryDenActivity } from "../bridge/mercenaryDens.ts";

export const MERCENARY_CATEGORY_LABEL = "UI/Sovereignty/MercenaryDen/ConfigurationWindow/ActivitiesTitle";
export const MERCENARY_FEATURE = "feature_mercenary_tactical_ops";
export const RELATED_MERCENARY_OPERATIONS = Symbol("related mercenary operations");

export interface RelatedMercenaryOperations {
  readonly entries: readonly { operation: MercenaryDenActivity; name: string; tags: readonly string[] }[];
  readonly open: (id: string, separate: boolean) => void;
}

export function mercenaryOpportunityKey(id: string): string {
  return `mercenary_tactical_ops:${id}`;
}

export function mercenaryOperationName(
  operation: MercenaryDenActivity,
  operations: readonly MercenaryDenActivity[],
  word: (label: string) => string,
): string {
  const index = operations.filter(row => row.denID === operation.denID).findIndex(row => row.id === operation.id);
  const category = word(MERCENARY_CATEGORY_LABEL) || "Mercenary Tactical Operations";
  return word(`#${operation.nameID}`) || `${category} ${Math.max(0, index) + 1}`;
}

export async function readMercenaryOperationTags(dungeonIDs: readonly number[]): Promise<ReadonlyMap<number, readonly string[]>> {
  if (!dungeonIDs.length) return new Map();
  const rows = await loadDungeons(dungeonIDs);
  return new Map(dungeonIDs.map(id => [id, (rows?.[id]?.contentTags ?? []).map(tag => tag.id)]));
}

export function mercenaryOperationTags(
  operation: MercenaryDenActivity,
  dungeonTags: ReadonlyMap<number, readonly string[]>,
): readonly string[] {
  return [MERCENARY_FEATURE, ...(dungeonTags.get(operation.dungeonID) ?? [])];
}

export function mercenaryOperationProfile(
  tags: readonly string[],
  tagType: (id: string) => string | null,
): ReadonlyMap<string, number> {
  return new Map(tags.map(id => [id, id === MERCENARY_FEATURE ? 15 : contentTagWeight(id, tagType(id))]));
}

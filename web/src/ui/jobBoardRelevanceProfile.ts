// The job board's stored relevance profile (jobboard/client/relevance_profile.py PlayerRelevanceProfile): what
// settings.char.ui opportunitiesRelevanceProfile keeps, here the page's storage per character. add_content_tag_scores
// adds each tag's weighted score (_get_weighted_score) and saves; the flow calls it on OnIndustryJobClient
// (STATUS_INSTALLED: career_path_industrialist) and OnDungeonCompleted (the dungeon's tags). The revision signal lets
// the job board read the profile again.

import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";
import { contentTagWeight } from "../bridge/jobBoardTags.ts";

const PROFILE_KEY = "companion.jobBoard.opportunitiesRelevanceProfile";
const revision = createSignal(0);
export const relevanceProfileRevision: ReadableSignal<number> = readonlySignal(revision);

/** The stored content tag scores of the character (empty where none or unreadable). */
export function storedRelevanceProfile(characterID: number | null): Map<string, number> {
  const profile = new Map<string, number>();
  try {
    const stored = JSON.parse(localStorage.getItem(`${PROFILE_KEY}.${characterID ?? 0}`) ?? "{}") as Record<string, unknown>;
    for (const [tag, score] of Object.entries(stored)) if (typeof score === "number") profile.set(tag, score);
  } catch { /* the profile is a convenience */ }
  return profile;
}

/** PlayerRelevanceProfile.add_content_tag_scores: each tag's weighted score added to the stored one, then saved. */
export function addRelevanceScores(characterID: number | null, tags: readonly { readonly id: string; readonly type: string | null }[]): void {
  if (!tags.length) return;
  const profile = storedRelevanceProfile(characterID);
  for (const tag of tags) profile.set(tag.id, (profile.get(tag.id) ?? 0) + contentTagWeight(tag.id, tag.type));
  try {
    localStorage.setItem(`${PROFILE_KEY}.${characterID ?? 0}`, JSON.stringify(Object.fromEntries(profile)));
  } catch { /* the profile is a convenience */ }
  revision.set(revision.get() + 1);
}

import { writable } from "svelte/store";
import type { AchievementLinkTarget } from "../bridge/achievementLinks.ts";

/** A pending destination survives loading the catalogue on first open. */
export const achievementRequest = writable<
  { kind: "window" } | { kind: "rewards" } | AchievementLinkTarget | null
>(null);

export const achievementCommands = {
  OpenAchievement: (id: string) => achievementRequest.set({ kind: "achievement", id }),
  OpenAchievementCategory: (id: string) => achievementRequest.set({ kind: "category", id }),
};

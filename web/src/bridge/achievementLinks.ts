import { formatTemplate, plainText } from "./clientWords.ts";
import { labelEscaped } from "./labelMarkup.ts";

/** Build 3724492 registers distinct handlers in achievement_system/client/ui/link. */
export const ACHIEVEMENT_LINKS = {
  achievement: {
    scheme: "achievement", command: "OpenAchievement",
    label: "UI/Achievements/Link/AchievementLinkText", hint: "UI/Achievements/Link/AchievementLinkHint",
    error: "UI/Achievements/Link/AchievementLinkError",
  },
  category: {
    scheme: "achievementCategory", command: "OpenAchievementCategory",
    label: "UI/Achievements/Link/CategoryLinkText", hint: "UI/Achievements/Link/CategoryLinkHint",
    error: "UI/Achievements/Link/CategoryLinkError",
  },
} as const;

export type AchievementLinkKind = keyof typeof ACHIEVEMENT_LINKS;
export interface AchievementLinkTarget {
  readonly kind: AchievementLinkKind;
  readonly id: string;
}

function definitionID(value: string): string | null {
  if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) return value.toLowerCase();
  const compact = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(value);
  return compact ? compact.slice(1).join("-").toLowerCase() : null;
}

export function parseAchievementLink(url: string): AchievementLinkTarget | null {
  const match = /^(achievement|achievementCategory):([a-f0-9-]+)$/i.exec(url);
  if (!match) return null;
  const id = definitionID(match[2]!);
  if (!id) return null;
  return { kind: match[1]!.toLowerCase() === "achievement" ? "achievement" : "category", id };
}

export function achievementLink(kind: AchievementLinkKind, id: string, name: string, template?: string) {
  const uuid = definitionID(id);
  if (!uuid) return null;
  const text = plainText(formatTemplate(template || "{name}", { name: labelEscaped(name) }, { nameOf: () => "" }));
  return { url: `${ACHIEVEMENT_LINKS[kind].scheme}:${uuid}`, text: text || name };
}

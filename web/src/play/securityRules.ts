import { SECURITY_LEVELS, securityLevelColors, type SecurityLevel } from "../bridge/starMapFilters.ts";
import { securityStatusRgb, shownSecurity } from "../bridge/systemSecurity.ts";
import { plainText } from "../bridge/clientWords.ts";

const labels = {
  safe_sec: "StarterSec", high_sec: "HighSec", low_sec: "LowSec", null_sec: "NullSec",
  wormhole: "Wormhole", pochven: "Pochven",
} as const;
const prefix = "UI/SecurityStatus/";
export const securityRulesWords = [
  prefix + "ShowOnMap", prefix + "LinkText",
  ...Object.values(labels).flatMap(id => [prefix + id + "Tagline", prefix + id + "Description"]),
];

export type SecurityRange = keyof typeof labels;

/** security.client.const.get_range_id_by_security_status. The display ranges
 * use the raw rating, with Pochven and wormhole space taking precedence. */
export function securityRangeOf(security: number | null, pochven: boolean, wormhole: boolean): SecurityRange | null {
  if (pochven) return "pochven";
  if (wormhole) return "wormhole";
  if (security === null) return null;
  for (const row of SECURITY_LEVELS) {
    if (row.id !== "all_sec" && !row.unclassified && row.min <= security && security <= row.max) return row.id;
  }
  return null;
}

export function rangeIconPath(range: SecurityRange | null) {
  const icon = SECURITY_LEVELS.find(row => row.id === range)?.icon;
  return icon ? `eveicon/${icon}_16px.png` : null;
}

type Word = (label: string, fallback: string) => string;

const defaults: Record<SecurityRange, [string, string]> = {
  safe_sec: ["Elevated security", "In {1.0} starter space, ship safety stays fully enabled."],
  high_sec: ["High security", "CONCORD responds to illegal attacks. Your ship can still take damage before help arrives."],
  low_sec: ["Low security", "CONCORD does not respond to attacks here. Sentry guns still protect some gates and stations."],
  null_sec: ["Null security", "Pilots can attack without a CONCORD response. Warp disruption bubbles are permitted."],
  wormhole: ["Wormhole space", "CONCORD does not patrol wormhole space. Local chat hides pilots until they speak."],
  pochven: ["Pochven", "Triglavian standings affect access and travel. CONCORD does not patrol this region."],
};

export function securityRuleText(range: SecurityRange | null, word: Word) {
  if (!range) return { tagline: "", body: "" };
  const id = prefix + labels[range];
  const [title, detail] = defaults[range];
  const tagline = plainText(word(id + "Tagline", title));
  const body = plainText(word(id + "Description", detail).replace(/<color=\{color\}>1\.0<\/color>/gi, "{1.0}"));
  return { tagline, body };
}

export function securityMapText(say: Word, outer = "{link}") {
  const map = say(prefix + "ShowOnMap", "Show {link} on map.");
  const link = say(prefix + "LinkText", "security rules");
  const text = outer.includes("{link}") ? outer.replace("{link}", map) : outer + " " + map;
  const [before, after] = text.split("{link}");
  return after === undefined ? { before: outer.replace("{link}", ""), link: map, after: "" } : { before, link, after };
}

export type OpenSecurityMap = (level: SecurityLevel["id"]) => void;

/** MapFilterSecurityStatus filters the displayed tenth. Route highlights
 * use the same effective color even when the filter excludes a star. */
export function mapSecurityColour(systemID: number, base: number | null | undefined, modified: ReadonlyMap<number, number>,
  level?: SecurityLevel["id"], factionID = 0) {
  const status = shownSecurity(modified.get(systemID) ?? base ?? 0);
  if (level && !securityLevelColors(level, status, factionID)) return null;
  return securityStatusRgb(status);
}

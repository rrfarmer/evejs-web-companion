import { parseDungeonOpportunityKey, type DungeonOpportunityIdentity } from "./dungeonJobs.ts";
import { formatTemplate, plainText } from "./clientWords.ts";
import { labelEscaped } from "./labelMarkup.ts";

export const OPPORTUNITY_LINK_LABEL = "UI/Opportunities/ChatLinkLabel";
export const OPPORTUNITY_LINK_HINT = "UI/Opportunities/ChatLinkHint";
export const OPPORTUNITY_DRAG_HINT = "UI/Opportunities/LinkButtonHint";

export function opportunityLinkText(title: string, template: string): string {
  return plainText(formatTemplate(template, { title: labelEscaped(title) }, { nameOf: () => "" }));
}

export function opportunityLink(jobKey: string, title: string, template?: string): { url: string; text: string } {
  return { url: `opportunity:${jobKey}`, text: opportunityLinkText(title, template || "Opportunity: {title}") };
}

export function epicArcLink(arcID: number, title: string, template?: string): { url: string; text: string } {
  return opportunityLink(`epic_arcs:${arcID}`, title, template);
}

function parseEpicArcLink(url: string): number | null {
  const match = /^opportunity:epic_arcs:([1-9]\d*)$/.exec(url);
  const id = Number(match?.[1]);
  return Number.isSafeInteger(id) ? id : null;
}

export type OpportunityLinkTarget =
  | { readonly kind: "epicArc"; readonly id: number }
  | { readonly kind: "dungeon"; readonly dungeon: DungeonOpportunityIdentity }
  | { readonly kind: "operation"; readonly id: string };

export function parseOpportunityLink(url: string): OpportunityLinkTarget | null {
  const prefix = "opportunity:";
  if (!url.startsWith(prefix)) return null;
  const arcID = parseEpicArcLink(url);
  if (arcID !== null) return { kind: "epicArc", id: arcID };
  const key = url.slice(prefix.length);
  const operation = /^mercenary_tactical_ops:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(key);
  if (operation?.[1]) return { kind: "operation", id: operation[1].toLowerCase() };
  const dungeon = parseDungeonOpportunityKey(key);
  return dungeon ? { kind: "dungeon", dungeon } : null;
}

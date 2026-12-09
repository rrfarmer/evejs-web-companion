import { formatTemplate, plainText } from "./clientWords.ts";
import { labelEscaped } from "./labelMarkup.ts";

export const OPPORTUNITY_LINK_LABEL = "UI/Opportunities/ChatLinkLabel";
export const OPPORTUNITY_LINK_HINT = "UI/Opportunities/ChatLinkHint";
export const OPPORTUNITY_DRAG_HINT = "UI/Opportunities/LinkButtonHint";

export function opportunityLinkText(title: string, template: string): string {
  return plainText(formatTemplate(template, { title: labelEscaped(title) }, { nameOf: () => "" }));
}

export function epicArcLink(arcID: number, title: string, template?: string): { url: string; text: string } {
  return { url: `opportunity:epic_arcs:${arcID}`, text: opportunityLinkText(title, template || "Opportunity: {title}") };
}

export function parseEpicArcLink(url: string): number | null {
  const match = /^opportunity:epic_arcs:([1-9]\d*)$/.exec(url);
  const id = Number(match?.[1]);
  return Number.isSafeInteger(id) ? id : null;
}

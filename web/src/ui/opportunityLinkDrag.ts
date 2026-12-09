import { opportunityLink } from "../bridge/opportunityLink.ts";
import { startLinkDrag } from "./linkFollowers.ts";

export function dragOpportunityLink(event: DragEvent, jobKey: string, title: string, template?: string): void {
  if (!title) {
    event.preventDefault();
    return;
  }
  const { url, text } = opportunityLink(jobKey, title, template);
  startLinkDrag(event, url, text);
}

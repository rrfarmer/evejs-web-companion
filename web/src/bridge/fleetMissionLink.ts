import { opportunityLinkText } from "./opportunityLink.ts";

export {
  OPPORTUNITY_LINK_LABEL as FLEET_MISSION_LINK_LABEL,
  OPPORTUNITY_LINK_HINT as FLEET_MISSION_LINK_HINT,
  OPPORTUNITY_DRAG_HINT as FLEET_MISSION_DRAG_HINT,
} from "./opportunityLink.ts";

export function fleetMissionUrl(agentID: number, characterID: number): string {
  return `fleetmission:${agentID}//${characterID}`;
}

export function fleetMissionLink(agentID: number, characterID: number, agent: string, mission: string, template?: string): {
  url: string; text: string;
} {
  return {
    url: fleetMissionUrl(agentID, characterID),
    text: opportunityLinkText(`${agent} - ${mission}`, template || "Mission: {title}"),
  };
}

export function parseFleetMissionLink(url: string): { agentID: number; characterID: number } | null {
  const match = /^fleetmission:(\d+)\/\/(\d+)$/i.exec(url);
  if (!match) return null;
  const agentID = Number(match[1]), characterID = Number(match[2]);
  return [agentID, characterID].every(id => Number.isSafeInteger(id) && id > 0) ? { agentID, characterID } : null;
}

import { formatTemplate, plainText } from "./clientWords.ts";
import { labelEscaped } from "./labelMarkup.ts";

export const FLEET_MISSION_LINK_LABEL = "UI/Opportunities/ChatLinkLabel";
export const FLEET_MISSION_LINK_HINT = "UI/Opportunities/ChatLinkHint";
export const FLEET_MISSION_DRAG_HINT = "UI/Opportunities/LinkButtonHint";

export function fleetMissionLink(agentID: number, characterID: number, agent: string, mission: string, template?: string): {
  url: string; text: string;
} {
  return {
    url: `fleetmission:${agentID}//${characterID}`,
    text: plainText(formatTemplate(template || "Mission: {title}", { title: labelEscaped(`${agent} - ${mission}`) }, { nameOf: () => "" })),
  };
}

export function parseFleetMissionLink(url: string): { agentID: number; characterID: number } | null {
  const match = /^fleetmission:(\d+)\/\/(\d+)$/i.exec(url);
  if (!match) return null;
  const agentID = Number(match[1]), characterID = Number(match[2]);
  return [agentID, characterID].every(id => Number.isSafeInteger(id) && id > 0) ? { agentID, characterID } : null;
}

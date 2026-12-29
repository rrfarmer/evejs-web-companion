import type { AppFlow } from "../app/flow.ts";
import type { ContextEntry } from "./contextMenu.ts";

const labels = {
  info: "UI/Commands/ShowInfo",
  talk: "UI/Chat/StartConversationAgent",
  add: "UI/PeopleAndPlaces/AddToAddressbook",
  remove: "UI/PeopleAndPlaces/RemoveFromAddressbook",
  destination: "UI/Inflight/SetDestination",
  waypoint: "UI/Inflight/AddWaypoint",
  clear: "UI/Inflight/RemoveWaypoint",
} as const;
export const agentMenuLabels = Object.values(labels);

type AgentMenu = {
  agentID: number;
  stationID: number | null;
  currentStation: number | null;
  inBook: boolean | null;
  waypoint: boolean;
  word: (path: string, fallback: string) => string;
  show: () => void;
  talk: () => void;
  flow: Pick<AppFlow, "deleteContacts" | "addAgentToAddressBook" | "setDestination" | "addWaypoint" | "clearWaypoints">;
};

/** CharacterMenu for an NPC agent, shared by the station roster and research entries.
 * A failed address book read leaves the mutating contact action out of the menu. */
export function agentMenu({ agentID, stationID, currentStation, inBook, waypoint, word, show, talk, flow }: AgentMenu): (ContextEntry | null)[] {
  const entries: (ContextEntry | null)[] = [
    { label: word(labels.info, "Show Info"), path: labels.info, info: true, run: show },
    { label: word(labels.talk, "Start Conversation"), path: labels.talk, run: talk },
  ];
  if (inBook !== null) {
    entries.push(inBook
      ? { label: word(labels.remove, "Remove from Address Book"), path: labels.remove,
          run: () => { void flow.deleteContacts([agentID]).catch(() => {}); } }
      : { label: word(labels.add, "Add to Address Book"), path: labels.add,
          run: () => { void flow.addAgentToAddressBook(agentID).catch(() => {}); } });
  }
  if (stationID !== null) {
    entries.push(null);
    if (stationID !== currentStation) entries.push({
      label: word(labels.destination, "Set Destination"), path: labels.destination, run: () => flow.setDestination(stationID),
    });
    entries.push(waypoint
      ? { label: word(labels.clear, "Remove Waypoint"), path: labels.clear, run: () => flow.clearWaypoints(stationID) }
      : { label: word(labels.waypoint, "Add Waypoint"), path: labels.waypoint, run: () => flow.addWaypoint(stationID) });
  }
  return entries;
}

export async function agentInAddressBook(flow: Pick<AppFlow, "addressBook">, agentID: number): Promise<boolean | null> {
  try {
    return (await flow.addressBook("contact")).agents.some(agent => agent.agentID === agentID);
  } catch {
    return null;
  }
}

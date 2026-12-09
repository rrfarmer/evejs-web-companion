import type { AppFlow } from "../app/flow.ts";
import { plainText } from "../bridge/clientWords.ts";
import type { BookmarkPlace } from "../bridge/locationsList.ts";
import { isStation } from "../bridge/placeChanges.ts";
import { sessionPlace } from "../bridge/sessionPlace.ts";
import { celestialRouteEntries, isWaypointPlace } from "../nav/waypoints.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import type { ClientStore } from "../store/clientStore.ts";
import { resolvedName } from "../store/names.ts";

export const agentActionsLabels = {
  talk: ["UI/Chat/StartConversationAgent", "Start Conversation"],
  destination: ["UI/Inflight/SetDestination", "Set Destination"],
  add: ["UI/Inflight/AddWaypoint", "Add Waypoint"],
  remove: ["UI/Inflight/RemoveWaypoint", "Remove Waypoint"],
  save: ["UI/Inflight/BookmarkLocation", "Save Location…"],
  addAgent: ["UI/PeopleAndPlaces/AddToAddressbook", "Add to Address Book"],
  removeAgent: ["UI/PeopleAndPlaces/RemoveFromAddressbook", "Remove from Address Book"],
} as const;

export async function opportunityAgentActions(store: ClientStore, flow: AppFlow, agentID: number,
  talk: () => void, save: (place: BookmarkPlace) => void, run: (action: () => Promise<void>) => void,
): Promise<ContextEntry[]> {
  const word = (path: string, fallback: string) => plainText(store.words.get().templates[path] ?? "") || fallback;
  const entry = ([path, fallback]: readonly [string, string], action: () => void): ContextEntry =>
    ({ path, label: word(path, fallback), run: action });
  const record = store.agents.get().agentRecords[agentID];
  const location = record?.stationID ?? record?.solarSystemID ?? null;
  const entries = [entry(agentActionsLabels.talk, talk)];
  if (location !== null) {
    const kind = isStation(location) ? "station" : "system";
    const place = sessionPlace(store.flight.get().status, store.station.get().online);
    const route = celestialRouteEntries(location, isWaypointPlace(location), place.locationID, flow.waypoints.get());
    if (route.setDestination) entries.push(entry(agentActionsLabels.destination, () => flow.setDestination(location)));
    if (route.addWaypoint) entries.push(entry(agentActionsLabels.add, () => flow.addWaypoint(location)));
    if (route.removeWaypoint) entries.push(entry(agentActionsLabels.remove, () => flow.clearWaypoints(location)));
    entries.push(entry(agentActionsLabels.save, () => save({
      itemID: location, askIfKnown: true,
      name: () => resolvedName(store.names.get().resolved, kind, location, `${kind} ${location}`),
      typeName: () => word(kind === "station" ? "UI/Common/LocationTypes/Station" : "UI/Common/SolarSystem", kind === "station" ? "Station" : "Solar System"),
    })));
  }
  const book = await flow.addressBook().catch(() => null);
  if (book) {
    const exists = book.agents.some(agent => agent.agentID === agentID);
    entries.push(entry(exists ? agentActionsLabels.removeAgent : agentActionsLabels.addAgent, () => run(async () => {
      if (!exists) return flow.addAgentToAddressBook(agentID);
      if (!await flow.askDialog("RemoveAgents", null, "Remove the selected agent from the address book?")) return;
      await flow.deleteContacts([agentID]);
      const folders = flow.agentFolders();
      flow.keepAgentFolders({
        ...folders,
        folders: folders.folders.map(folder => ({ ...folder, groupItems: folder.groupItems.filter(id => id !== agentID) })),
      });
    })));
  }
  return entries;
}
